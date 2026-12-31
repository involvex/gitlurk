import { describe, expect, test } from 'bun:test';
import {
  formatSecretScanMessage,
  scanStagedPatch,
  secretScanConfirmLabel,
} from '../secret-scan';

function patchFor(file: string, added: string[], start = 1): string {
  const body = added.map((line) => `+${line}`).join('\n');
  return [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -${start},0 +${start},${added.length} @@`,
    body,
  ].join('\n');
}

function secretsInFindings(
  findings: ReturnType<typeof scanStagedPatch>,
  secret: string,
): boolean {
  return findings.some(
    (finding) =>
      finding.preview.includes(secret) || finding.rule.includes(secret),
  );
}

/** Assemble detector-shaped fixtures at runtime so source files stay inert. */
function awsAccessKey(): string {
  return ['AK', 'IA', 'QWERTYUIOPASDFGH'].join('');
}

function awsExampleKey(): string {
  return ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
}

function githubClassicToken(): string {
  return ['gh', 'p_', 'a'.repeat(36)].join('');
}

function githubFineGrainedToken(): string {
  return ['github', '_pat_', 'b'.repeat(22)].join('');
}

function slackBotToken(): string {
  return ['xox', 'b-', '1234567890-', 'abcdefghij'].join('');
}

function googleApiKey(): string {
  return ['AI', 'za', 'C'.repeat(35)].join('');
}

function sampleJwt(): string {
  return [
    ['eyJ', 'hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'].join(''),
    ['eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0'].join(''),
    'signaturepart',
  ].join('.');
}

function privateKeyHeader(): string {
  return ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ');
}

describe('scanStagedPatch', () => {
  test('detects an AWS access key on an added line', () => {
    const secret = awsAccessKey();
    const findings = scanStagedPatch(
      patchFor('config.ts', [`export const key = '${secret}';`]),
      'config.ts',
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe('AWS access key');
    expect(findings[0]?.line).toBe(1);
    expect(findings[0]?.preview).toBe('AKIA••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a GitHub token', () => {
    const secret = githubClassicToken();
    const findings = scanStagedPatch(
      patchFor('.env.local', [`TOKEN=${secret}`]),
      '.env.local',
    );
    expect(findings[0]?.rule).toBe('GitHub token');
    expect(findings[0]?.preview).toBe('ghp_••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a GitHub fine-grained token', () => {
    const secret = githubFineGrainedToken();
    const findings = scanStagedPatch(
      patchFor('notes.md', [secret]),
      'notes.md',
    );
    expect(findings[0]?.preview).toBe('github_pat_••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a Slack token', () => {
    const secret = slackBotToken();
    const findings = scanStagedPatch(
      patchFor('bot.ts', [`const token = '${secret}';`]),
      'bot.ts',
    );
    expect(findings[0]?.rule).toBe('Slack token');
    expect(findings[0]?.preview.startsWith('xoxb-')).toBe(true);
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a Google API key', () => {
    const secret = googleApiKey();
    const findings = scanStagedPatch(
      patchFor('maps.ts', [`const key = '${secret}';`]),
      'maps.ts',
    );
    expect(findings[0]?.rule).toBe('Google API key');
    expect(findings[0]?.preview).toBe('AIza••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a private key header', () => {
    const findings = scanStagedPatch(
      patchFor('id_rsa', [privateKeyHeader()]),
      'id_rsa',
    );
    expect(findings[0]?.rule).toBe('private key');
    expect(findings[0]?.preview).toBe('-----BEGIN •••• PRIVATE KEY-----');
  });

  test('detects a JWT', () => {
    const secret = sampleJwt();
    const findings = scanStagedPatch(
      patchFor('auth.ts', [`const jwt = '${secret}';`]),
      'auth.ts',
    );
    expect(findings[0]?.rule).toBe('JWT');
    expect(findings[0]?.preview).toBe('eyJ••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('detects a quoted credential assignment and hides the value', () => {
    const secret = 'correct-horse-battery';
    const findings = scanStagedPatch(
      patchFor('app.ts', [`const password = '${secret}';`]),
      'app.ts',
    );
    expect(findings[0]?.rule).toBe('credential assignment');
    expect(findings[0]?.preview).toBe('password=••••');
    expect(secretsInFindings(findings, secret)).toBe(false);
  });

  test('ignores deletions and context lines', () => {
    const secret = awsAccessKey();
    const patch = [
      'diff --git a/config.ts b/config.ts',
      '--- a/config.ts',
      '+++ b/config.ts',
      '@@ -10,3 +10,3 @@',
      ` const keep = '${secret}';`,
      `-const old = '${secret}';`,
      '+const next = 1;',
      ' export const done = true;',
    ].join('\n');
    expect(scanStagedPatch(patch, 'config.ts')).toEqual([]);
  });

  test('tracks new-side line numbers across hunks', () => {
    const secret = awsAccessKey();
    const patch = [
      'diff --git a/config.ts b/config.ts',
      '--- a/config.ts',
      '+++ b/config.ts',
      '@@ -1,2 +1,3 @@',
      ' const a = 1;',
      '+const b = 2;',
      ' const c = 3;',
      '@@ -20,1 +21,2 @@',
      ' const later = true;',
      `+const key = '${secret}';`,
    ].join('\n');
    const findings = scanStagedPatch(patch, 'config.ts');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.line).toBe(22);
  });

  test('skips obvious placeholders', () => {
    const findings = scanStagedPatch(
      patchFor('config.ts', [
        `const key = '${awsExampleKey()}';`,
        "const password = 'changeme123';",
        "const secret = '${MY_SECRET}';",
        'const api_key = process.env.API_KEY;',
        "const token = '<replace-me>';",
        "const password = 'test';",
      ]),
      'config.ts',
    );
    expect(findings).toEqual([]);
  });

  test('returns no findings for an empty patch', () => {
    expect(scanStagedPatch('', 'empty.ts')).toEqual([]);
  });
});

describe('formatSecretScanMessage', () => {
  test('lists redacted findings and skipped files', () => {
    const message = formatSecretScanMessage(
      [
        {
          file: 'config.ts',
          line: 4,
          rule: 'AWS access key',
          preview: 'AKIA••••',
        },
      ],
      2,
    );
    expect(message).toContain('possible secrets');
    expect(message).toContain('advisory');
    expect(message).toContain(
      'config.ts:4 — possible AWS access key (AKIA••••)',
    );
    expect(message).toContain('2 staged file(s) were not scanned');
    expect(message).toContain(
      'Commit anyway only if you are sure these values are safe.',
    );
    expect(message).not.toContain(awsAccessKey());
  });

  test('uses amend and fixup wording for those actions', () => {
    const findings = [
      {
        file: 'config.ts',
        line: 4,
        rule: 'AWS access key',
        preview: 'AKIA••••',
      },
    ];
    expect(formatSecretScanMessage(findings, 0, { type: 'amend' })).toContain(
      'Amend anyway only if you are sure these values are safe.',
    );
    expect(
      formatSecretScanMessage(findings, 0, {
        type: 'fixup',
        sha: 'abc1234deadbeef',
      }),
    ).toContain(
      'Create the fixup anyway only if you are sure these values are safe.',
    );
  });
});

describe('secretScanConfirmLabel', () => {
  test('names the paused git action', () => {
    expect(secretScanConfirmLabel({ type: 'commit' })).toBe('Commit anyway');
    expect(secretScanConfirmLabel({ type: 'amend' })).toBe('Amend anyway');
    expect(
      secretScanConfirmLabel({ type: 'fixup', sha: 'abc1234deadbeef' }),
    ).toBe('Create fixup anyway');
  });
});
