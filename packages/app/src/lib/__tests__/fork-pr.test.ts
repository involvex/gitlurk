import { describe, expect, test } from 'bun:test';
import {
  formatForkPrHead,
  resolveForkListRepo,
  resolvePullRequestTarget,
} from '../fork-pr';

const originRemote = {
  name: 'origin',
  fetchUrl: 'https://github.com/alice/app.git',
};
const upstreamRemote = {
  name: 'upstream',
  fetchUrl: 'git@github.com:acme/app.git',
};

describe('formatForkPrHead', () => {
  test('uses owner:branch for GitHub cross-repo heads', () => {
    expect(formatForkPrHead('alice', 'feature')).toBe('alice:feature');
  });
});

describe('resolveForkListRepo', () => {
  test('prefers upstream when it differs from origin', () => {
    expect(
      resolveForkListRepo({
        origin: { owner: 'alice', repo: 'app' },
        remotes: [originRemote, upstreamRemote],
      }),
    ).toEqual({ owner: 'acme', repo: 'app' });
  });

  test('falls back to GitHub parent metadata', () => {
    expect(
      resolveForkListRepo({
        origin: { owner: 'alice', repo: 'app' },
        remotes: [originRemote],
        repoInfo: {
          fork: true,
          parentOwner: 'acme',
          parentRepo: 'app',
        },
      }),
    ).toEqual({ owner: 'acme', repo: 'app' });
  });

  test('lists forks of origin when the clone is the parent', () => {
    expect(
      resolveForkListRepo({
        origin: { owner: 'acme', repo: 'app' },
        remotes: [
          {
            name: 'origin',
            fetchUrl: 'https://github.com/acme/app.git',
          },
        ],
        repoInfo: { fork: false, parentOwner: null, parentRepo: null },
      }),
    ).toEqual({ owner: 'acme', repo: 'app' });
  });
});

describe('resolvePullRequestTarget', () => {
  test('creates a same-repo PR when the clone is not a fork', () => {
    expect(
      resolvePullRequestTarget({
        origin: { owner: 'acme', repo: 'app' },
        remotes: [
          {
            name: 'origin',
            fetchUrl: 'https://github.com/acme/app.git',
          },
        ],
        branch: 'feature',
        repoInfo: { fork: false, parentOwner: null, parentRepo: null },
      }),
    ).toEqual({
      owner: 'acme',
      repo: 'app',
      head: 'feature',
      fromFork: false,
      forkOwner: null,
    });
  });

  test('opens the PR on upstream with owner:branch head', () => {
    expect(
      resolvePullRequestTarget({
        origin: { owner: 'alice', repo: 'app' },
        remotes: [originRemote, upstreamRemote],
        branch: 'feature',
      }),
    ).toEqual({
      owner: 'acme',
      repo: 'app',
      head: 'alice:feature',
      fromFork: true,
      forkOwner: 'alice',
    });
  });

  test('uses GitHub parent metadata when upstream is missing', () => {
    expect(
      resolvePullRequestTarget({
        origin: { owner: 'alice', repo: 'renamed' },
        remotes: [
          {
            name: 'origin',
            fetchUrl: 'https://github.com/alice/renamed.git',
          },
        ],
        branch: 'fix',
        repoInfo: {
          fork: true,
          parentOwner: 'acme',
          parentRepo: 'app',
        },
      }),
    ).toEqual({
      owner: 'acme',
      repo: 'app',
      head: 'alice:fix',
      fromFork: true,
      forkOwner: 'alice',
    });
  });

  test('refuses to guess a parent when the fork has no metadata', () => {
    expect(() =>
      resolvePullRequestTarget({
        origin: { owner: 'alice', repo: 'app' },
        remotes: [originRemote],
        branch: 'feature',
        repoInfo: { fork: true, parentOwner: null, parentRepo: null },
      }),
    ).toThrow(/upstream remote/);
  });

  test('keeps same-repo create when parent lookup fails and upstream is missing', () => {
    expect(
      resolvePullRequestTarget({
        origin: { owner: 'alice', repo: 'app' },
        remotes: [originRemote],
        branch: 'feature',
      }),
    ).toEqual({
      owner: 'alice',
      repo: 'app',
      head: 'feature',
      fromFork: false,
      forkOwner: null,
    });
  });
});
