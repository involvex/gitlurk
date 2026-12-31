import { describe, expect, test } from 'bun:test';
import { firstDroppedPath } from '../folder-drop';

describe('firstDroppedPath', () => {
  test('returns the first path and ignores the rest', () => {
    expect(
      firstDroppedPath(['/repos/app', '/repos/other', '/tmp/readme.md']),
    ).toBe('/repos/app');
  });

  test('trims whitespace and rejects empty payloads', () => {
    expect(firstDroppedPath(['  D:\\repos\\app  '])).toBe('D:\\repos\\app');
    expect(firstDroppedPath([])).toBeNull();
    expect(firstDroppedPath(['', '  '])).toBeNull();
  });
});
