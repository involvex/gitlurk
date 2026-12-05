import { describe, expect, test } from 'bun:test';
import {
  buildPartialHunkPatch,
  changeLineIndexes,
  parseHunk,
} from '../partial-hunk';

const SAMPLE = [
  'diff --git a/foo.txt b/foo.txt',
  '--- a/foo.txt',
  '+++ b/foo.txt',
  '@@ -1,5 +1,6 @@',
  ' line1',
  '-old',
  '+new',
  '+extra',
  ' line3',
  '-gone',
  ' line5',
].join('\n');

describe('parseHunk', () => {
  test('splits file header, hunk header, and body kinds', () => {
    const parsed = parseHunk(SAMPLE);
    expect(parsed).not.toBeNull();
    expect(parsed!.fileHeader[0]).toBe('diff --git a/foo.txt b/foo.txt');
    expect(parsed!.hunkHeader).toBe('@@ -1,5 +1,6 @@');
    expect(parsed!.body.map((l) => l.kind)).toEqual([
      'context',
      'del',
      'add',
      'add',
      'context',
      'del',
      'context',
    ]);
  });
});

describe('buildPartialHunkPatch', () => {
  test('stages only selected add/del lines and recomputes @@ counts', () => {
    const parsed = parseHunk(SAMPLE)!;
    // Select: -old, +new  (indexes 1 and 2); leave +extra and -gone unselected
    const patch = buildPartialHunkPatch(SAMPLE, [1, 2]);
    expect(patch).not.toBeNull();
    const lines = patch!.split('\n');
    expect(lines[0]).toBe('diff --git a/foo.txt b/foo.txt');
    expect(lines.find((l) => l.startsWith('@@'))).toBe('@@ -1,5 +1,5 @@');
    expect(lines).toContain('-old');
    expect(lines).toContain('+new');
    expect(lines).not.toContain('+extra');
    expect(lines).toContain(' gone'); // unselected del → context
    expect(changeLineIndexes(parsed.body)).toEqual([1, 2, 3, 5]);
  });

  test('returns null when nothing selected', () => {
    expect(buildPartialHunkPatch(SAMPLE, [])).toBeNull();
  });

  test('omits unselected additions only', () => {
    const patch = buildPartialHunkPatch(SAMPLE, [3]); // +extra only
    expect(patch).not.toBeNull();
    const body = patch!.split('\n').slice(4);
    expect(body.some((l) => l === '+extra')).toBe(true);
    expect(body.some((l) => l.startsWith('-'))).toBe(false);
    expect(body.filter((l) => l.startsWith('+'))).toEqual(['+extra']);
  });
});
