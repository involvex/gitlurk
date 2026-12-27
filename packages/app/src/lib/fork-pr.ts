import { parseGitHubRemoteUrl } from '@gitlurk/shared';

export type GitHubRepoRef = { owner: string; repo: string };

export type RemoteRef = {
  name: string;
  fetchUrl: string;
  pushUrl?: string;
};

export type RepoParentInfo = {
  fork: boolean;
  parentOwner: string | null;
  parentRepo: string | null;
};

export type PullRequestTarget = {
  owner: string;
  repo: string;
  head: string;
  fromFork: boolean;
  forkOwner: string | null;
};

export function sameGitHubRepo(a: GitHubRepoRef, b: GitHubRepoRef): boolean {
  return (
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.repo.toLowerCase() === b.repo.toLowerCase()
  );
}

export function findRemote(
  remotes: RemoteRef[],
  name: string,
): RemoteRef | undefined {
  const wanted = name.toLowerCase();
  return remotes.find((remote) => remote.name.toLowerCase() === wanted);
}

export function parseRemoteRepo(
  remote: RemoteRef | undefined,
): GitHubRepoRef | null {
  if (!remote) return null;
  return (
    parseGitHubRemoteUrl(remote.fetchUrl) ??
    (remote.pushUrl ? parseGitHubRemoteUrl(remote.pushUrl) : null)
  );
}

/** GitHub create-PR head for a branch that lives on a fork. */
export function formatForkPrHead(forkOwner: string, branch: string): string {
  return `${forkOwner}:${branch}`;
}

/**
 * Resolve the GitHub repo whose forks should be listed for the active clone.
 * Prefer `upstream`, then GitHub parent metadata, then origin.
 */
export function resolveForkListRepo(input: {
  origin: GitHubRepoRef | null;
  remotes: RemoteRef[];
  repoInfo?: RepoParentInfo | null;
}): GitHubRepoRef | null {
  const origin = input.origin;
  const upstream = parseRemoteRepo(findRemote(input.remotes, 'upstream'));
  if (upstream && (!origin || !sameGitHubRepo(upstream, origin))) {
    return upstream;
  }
  const parentOwner = input.repoInfo?.parentOwner?.trim() ?? '';
  const parentRepo = input.repoInfo?.parentRepo?.trim() ?? '';
  if (input.repoInfo?.fork && parentOwner && parentRepo) {
    return { owner: parentOwner, repo: parentRepo };
  }
  return origin;
}

/**
 * Decide where to open a pull request from the active clone.
 * Forks target the parent with `head` as `forkOwner:branch`.
 */
export function resolvePullRequestTarget(input: {
  origin: GitHubRepoRef | null;
  remotes: RemoteRef[];
  branch: string;
  repoInfo?: RepoParentInfo | null;
}): PullRequestTarget {
  const origin = input.origin;
  if (!origin) {
    throw new Error('No GitHub remote configured');
  }
  const branch = input.branch.trim();
  if (!branch) {
    throw new Error('Head branch is required');
  }

  const upstream = parseRemoteRepo(findRemote(input.remotes, 'upstream'));
  if (upstream && !sameGitHubRepo(upstream, origin)) {
    return {
      owner: upstream.owner,
      repo: upstream.repo,
      head: formatForkPrHead(origin.owner, branch),
      fromFork: true,
      forkOwner: origin.owner,
    };
  }

  if (input.repoInfo?.fork) {
    const parentOwner = input.repoInfo.parentOwner?.trim() ?? '';
    const parentRepo = input.repoInfo.parentRepo?.trim() ?? '';
    if (!parentOwner || !parentRepo) {
      throw new Error(
        'This repository is a fork, but the parent could not be resolved. Add an upstream remote.',
      );
    }
    const parent = { owner: parentOwner, repo: parentRepo };
    if (sameGitHubRepo(parent, origin)) {
      return {
        owner: origin.owner,
        repo: origin.repo,
        head: branch,
        fromFork: false,
        forkOwner: null,
      };
    }
    return {
      owner: parent.owner,
      repo: parent.repo,
      head: formatForkPrHead(origin.owner, branch),
      fromFork: true,
      forkOwner: origin.owner,
    };
  }

  return {
    owner: origin.owner,
    repo: origin.repo,
    head: branch,
    fromFork: false,
    forkOwner: null,
  };
}
