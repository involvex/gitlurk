import { describe, expect, test } from 'bun:test';
import {
  buildCrossRepoSearchPayload,
  isCommitShaQuery,
  nextCrossRepoSearchId,
  normalizeCrossRepoQuery,
  planCrossRepoCommitOpen,
} from '../cross-repo-search';

describe('normalizeCrossRepoQuery', () => {
  test('trims and collapses whitespace', () => {
    expect(normalizeCrossRepoQuery('  fix   login  ')).toBe('fix login');
    expect(normalizeCrossRepoQuery('   ')).toBe('');
  });
});

describe('isCommitShaQuery', () => {
  test('accepts short and full lowercase hex hashes', () => {
    expect(isCommitShaQuery('abc1234')).toBe(true);
    expect(isCommitShaQuery('a'.repeat(40))).toBe(true);
    expect(isCommitShaQuery('ABC1234')).toBe(true);
  });

  test('rejects non-hex, too short, and too long queries', () => {
    expect(isCommitShaQuery('abc')).toBe(false);
    expect(isCommitShaQuery('zzzz1234')).toBe(false);
    expect(isCommitShaQuery('a'.repeat(41))).toBe(false);
    expect(isCommitShaQuery('fix login')).toBe(false);
    expect(isCommitShaQuery('')).toBe(false);
  });
});

describe('buildCrossRepoSearchPayload', () => {
  test('maps stored repos to path/name refs and normalizes the query', () => {
    const payload = buildCrossRepoSearchPayload(
      [
        { path: 'C:/repos/alpha', name: 'alpha' },
        { path: 'C:/repos/beta', name: 'beta' },
      ],
      '  login  fix ',
    );
    expect(payload.query).toBe('login fix');
    expect(payload.repos).toEqual([
      { path: 'C:/repos/alpha', name: 'alpha' },
      { path: 'C:/repos/beta', name: 'beta' },
    ]);
    expect(payload.limit).toBe(50);
    expect(payload.concurrency).toBe(4);
  });

  test('clamps limit and concurrency', () => {
    expect(buildCrossRepoSearchPayload([], 'x', { limit: 0 }).limit).toBe(1);
    expect(buildCrossRepoSearchPayload([], 'x', { limit: 9999 }).limit).toBe(
      200,
    );
    expect(
      buildCrossRepoSearchPayload([], 'x', { concurrency: 99 }).concurrency,
    ).toBe(8);
    expect(
      buildCrossRepoSearchPayload([], 'x', { concurrency: 0 }).concurrency,
    ).toBe(1);
  });
});

describe('planCrossRepoCommitOpen', () => {
  test('selects the repo first when the hit lives elsewhere', () => {
    expect(
      planCrossRepoCommitOpen('C:/repos/alpha', {
        repoPath: 'C:/repos/beta',
        sha: 'abc1234',
      }),
    ).toEqual({
      repoPath: 'C:/repos/beta',
      sha: 'abc1234',
      needsSelectRepo: true,
    });
  });

  test('stays in the active repo when the hit is local', () => {
    expect(
      planCrossRepoCommitOpen('C:/repos/alpha', {
        repoPath: 'C:/repos/alpha',
        sha: 'abc1234',
      })?.needsSelectRepo,
    ).toBe(false);
    expect(
      planCrossRepoCommitOpen(null, { repoPath: ' ', sha: 'abc' }),
    ).toBeNull();
    expect(
      planCrossRepoCommitOpen(null, { repoPath: 'C:/x', sha: ' ' }),
    ).toBeNull();
  });
});

describe('nextCrossRepoSearchId', () => {
  test('generates unique ids per call', () => {
    const first = nextCrossRepoSearchId();
    const second = nextCrossRepoSearchId();
    expect(first).not.toBe(second);
    expect(first.startsWith('cross-repo-search-')).toBe(true);
  });
});
