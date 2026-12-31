/**
 * Advisory regex scan of staged unified diffs for possible secrets.
 * Examines added (`+`) lines only. Findings never include the matched value.
 */

export const SECRET_SCAN_MAX_FILES = 50;
export const SECRET_SCAN_MAX_PATCH_CHARS = 512 * 1024;
export const SECRET_SCAN_DISPLAY_LIMIT = 10;

export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
  preview: string;
}

export type SecretScanAction =
  | { type: 'commit' }
  | { type: 'amend'; message?: string }
  | { type: 'fixup'; sha: string };

export interface PendingSecretScan {
  findings: SecretFinding[];
  skippedFiles: number;
  action: SecretScanAction;
}

interface SecretRule {
  id: string;
  label: string;
  /** Must use the `g` flag. Credential rules capture the secret in group 2. */
  pattern: RegExp;
  redact: (match: RegExpExecArray) => string;
}

const PLACEHOLDER_RE =
  /example|changeme|xxxx|\$\{|process\.env|<[A-Za-z0-9._-]+>/i;

const RULES: SecretRule[] = [
  {
    id: 'aws-access-key',
    label: 'AWS access key',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    redact: () => 'AKIA••••',
  },
  {
    id: 'github-token',
    label: 'GitHub token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    redact: (match) => {
      const value = match[0] ?? '';
      const prefix = value.startsWith('github_pat_')
        ? 'github_pat_'
        : value.slice(0, 4);
      return `${prefix}••••`;
    },
  },
  {
    id: 'slack-token',
    label: 'Slack token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    redact: (match) => `${(match[0] ?? '').slice(0, 5)}••••`,
  },
  {
    id: 'google-api-key',
    label: 'Google API key',
    pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    redact: () => 'AIza••••',
  },
  {
    id: 'private-key',
    label: 'private key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
    redact: () => '-----BEGIN •••• PRIVATE KEY-----',
  },
  {
    id: 'jwt',
    label: 'JWT',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    redact: () => 'eyJ••••',
  },
  {
    id: 'credential-assignment',
    label: 'credential assignment',
    pattern:
      /\b(password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"]([^'"]{8,})['"]/gi,
    redact: (match) => `${match[1] ?? 'secret'}=••••`,
  },
];

function isPlaceholder(value: string): boolean {
  if (PLACEHOLDER_RE.test(value)) return true;
  const trimmed = value.trim().toLowerCase();
  return trimmed === 'test' || /^test([_-]|$)/.test(trimmed);
}

function matchedSecret(match: RegExpExecArray, rule: SecretRule): string {
  if (rule.id === 'credential-assignment') {
    return match[2] ?? '';
  }
  return match[0] ?? '';
}

function scanLine(
  content: string,
  file: string,
  line: number,
  findings: SecretFinding[],
  seen: Set<string>,
): void {
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(content)) !== null) {
      const secret = matchedSecret(match, rule);
      if (!secret || isPlaceholder(secret) || isPlaceholder(content)) {
        continue;
      }
      const key = `${file}:${line}:${rule.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        file,
        line,
        rule: rule.label,
        preview: rule.redact(match),
      });
    }
  }
}

/**
 * Scan added lines in a staged unified patch.
 * Deletions, context, and `+++` headers are ignored.
 */
export function scanStagedPatch(patch: string, file: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const seen = new Set<string>();
  let newLine = 0;
  let inHunk = false;

  for (const raw of patch.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith('@@')) {
      const header = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s*@@/.exec(raw);
      if (!header) {
        inHunk = false;
        continue;
      }
      newLine = Number(header[2]);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (raw.startsWith('\\')) continue;

    const prefix = raw[0];
    const content = raw.length > 0 ? raw.slice(1) : '';

    if (prefix === ' ' || prefix === undefined) {
      newLine += 1;
      continue;
    }
    if (prefix === '-') {
      continue;
    }
    if (prefix === '+') {
      scanLine(content, file, newLine, findings, seen);
      newLine += 1;
    }
  }

  return findings;
}

export function secretScanConfirmLabel(action: SecretScanAction): string {
  switch (action.type) {
    case 'commit':
      return 'Commit anyway';
    case 'amend':
      return 'Amend anyway';
    case 'fixup':
      return 'Create fixup anyway';
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

function secretScanAnywayHint(action: SecretScanAction): string {
  switch (action.type) {
    case 'commit':
      return 'Commit anyway only if you are sure these values are safe.';
    case 'amend':
      return 'Amend anyway only if you are sure these values are safe.';
    case 'fixup':
      return 'Create the fixup anyway only if you are sure these values are safe.';
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/** Format redacted findings for the commit confirm dialog. */
export function formatSecretScanMessage(
  findings: SecretFinding[],
  skippedFiles: number,
  action: SecretScanAction = { type: 'commit' },
): string {
  const lines = [
    'Staged changes include possible secrets. This scan is advisory and can miss matches or flag harmless text.',
    '',
  ];
  const shown = findings.slice(0, SECRET_SCAN_DISPLAY_LIMIT);
  for (const finding of shown) {
    lines.push(
      `${finding.file}:${finding.line} — possible ${finding.rule} (${finding.preview})`,
    );
  }
  const hidden = findings.length - shown.length;
  if (hidden > 0) {
    lines.push(`…and ${hidden} more`);
  }
  if (skippedFiles > 0) {
    lines.push('');
    lines.push(
      `${skippedFiles} staged file(s) were not scanned (binary, oversized, or over the ${SECRET_SCAN_MAX_FILES}-file cap).`,
    );
  }
  lines.push('');
  lines.push(secretScanAnywayHint(action));
  return lines.join('\n');
}
