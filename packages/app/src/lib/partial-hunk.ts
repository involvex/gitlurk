/**
 * Build a partial unified-diff hunk for `git apply --cached` line staging.
 *
 * Selected deletions stay as `-`; unselected deletions become context.
 * Selected additions stay as `+`; unselected additions are omitted.
 * Context lines are always kept. Hunk `@@` counts are recomputed.
 */

export type HunkBodyLineKind = 'context' | 'add' | 'del' | 'meta';

export interface HunkBodyLine {
  /** Index within the hunk body (after the `@@` header), 0-based. */
  index: number;
  kind: HunkBodyLineKind;
  /** Full line including leading marker (` `, `+`, `-`, `\`). */
  raw: string;
  /** Line text without the one-character marker (empty for `meta`). */
  text: string;
}

export interface ParsedHunk {
  /** File headers (`diff --git`, `---`, `+++`, …) before the first `@@`. */
  fileHeader: string[];
  /** The `@@ -a,b +c,d @@ …` line. */
  hunkHeader: string;
  body: HunkBodyLine[];
}

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s@@(.*)$/;

export function parseHunk(hunk: string): ParsedHunk | null {
  const lines = hunk.replace(/\r\n/g, '\n').split('\n');
  const fileHeader: string[] = [];
  let hunkHeader = '';
  const body: HunkBodyLine[] = [];
  let inBody = false;

  for (const line of lines) {
    if (!inBody) {
      if (line.startsWith('@@')) {
        hunkHeader = line;
        inBody = true;
        continue;
      }
      fileHeader.push(line);
      continue;
    }

    const index = body.length;
    if (line.startsWith('\\')) {
      body.push({ index, kind: 'meta', raw: line, text: '' });
      continue;
    }
    if (line.startsWith('+')) {
      body.push({ index, kind: 'add', raw: line, text: line.slice(1) });
      continue;
    }
    if (line.startsWith('-')) {
      body.push({ index, kind: 'del', raw: line, text: line.slice(1) });
      continue;
    }
    // Context (leading space) or empty marker-less trailing line
    if (line.startsWith(' ') || line === '') {
      body.push({
        index,
        kind: 'context',
        raw: line.startsWith(' ') ? line : ` ${line}`,
        text: line.startsWith(' ') ? line.slice(1) : line,
      });
      continue;
    }
    // Unknown — keep as context-ish raw
    body.push({ index, kind: 'context', raw: ` ${line}`, text: line });
  }

  if (!hunkHeader) return null;
  return { fileHeader, hunkHeader, body };
}

export function changeLineIndexes(body: HunkBodyLine[]): number[] {
  return body
    .filter((l) => l.kind === 'add' || l.kind === 'del')
    .map((l) => l.index);
}

/**
 * @param selectedIndexes Body indexes of add/del lines to include as changes.
 *   Context/meta indexes are ignored if passed.
 */
export function buildPartialHunkPatch(
  hunk: string,
  selectedIndexes: Iterable<number>,
): string | null {
  const parsed = parseHunk(hunk);
  if (!parsed) return null;

  const selected = new Set(
    [...selectedIndexes].filter((i) => {
      const line = parsed.body[i];
      return line?.kind === 'add' || line?.kind === 'del';
    }),
  );
  if (selected.size === 0) return null;

  const match = HUNK_HEADER_RE.exec(parsed.hunkHeader);
  if (!match) return null;

  const oldStart = Number(match[1]);
  const newStart = Number(match[3]);
  const suffix = match[5] ?? '';

  const outBody: string[] = [];
  let oldCount = 0;
  let newCount = 0;

  for (const line of parsed.body) {
    if (line.kind === 'meta') {
      // Only keep "No newline" markers that follow an included line.
      if (outBody.length > 0) {
        outBody.push(line.raw);
      }
      continue;
    }

    if (line.kind === 'context') {
      outBody.push(line.raw.startsWith(' ') ? line.raw : ` ${line.text}`);
      oldCount += 1;
      newCount += 1;
      continue;
    }

    if (line.kind === 'del') {
      if (selected.has(line.index)) {
        outBody.push(`-${line.text}`);
        oldCount += 1;
      } else {
        // Unselected deletion → keep the old line as context
        outBody.push(` ${line.text}`);
        oldCount += 1;
        newCount += 1;
      }
      continue;
    }

    if (line.kind === 'add') {
      if (selected.has(line.index)) {
        outBody.push(`+${line.text}`);
        newCount += 1;
      }
      // Unselected addition → omit
      continue;
    }
  }

  if (oldCount === 0 && newCount === 0) return null;

  const oldRange = oldCount === 1 ? `${oldStart}` : `${oldStart},${oldCount}`;
  const newRange = newCount === 1 ? `${newStart}` : `${newStart},${newCount}`;
  const header = `@@ -${oldRange} +${newRange} @@${suffix}`;

  return [...parsed.fileHeader, header, ...outBody].join('\n');
}
