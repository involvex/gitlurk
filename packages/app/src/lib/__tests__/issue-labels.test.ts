import { describe, expect, test } from 'bun:test';
import { normalizeLabelNames, sameLabelSet } from '../issue-labels';

describe('normalizeLabelNames', () => {
  test('trims, drops empties, and dedupes case-insensitively', () => {
    expect(normalizeLabelNames([' bug ', '', 'Bug', 'help wanted'])).toEqual([
      'bug',
      'help wanted',
    ]);
  });
});

describe('sameLabelSet', () => {
  test('ignores order and case', () => {
    expect(sameLabelSet(['Bug', 'docs'], ['docs', 'bug'])).toBe(true);
  });

  test('detects a missing label so a partial send cannot look unchanged', () => {
    expect(sameLabelSet(['bug', 'docs'], ['bug'])).toBe(false);
  });
});
