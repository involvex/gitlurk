import type { Repository } from '../stores/repos';

export const CROSS_REPO_SEARCH_DEFAULT_LIMIT = 50;
export const CROSS_REPO_SEARCH_MAX_LIMIT = 200;
export const CROSS_REPO_SEARCH_MIN_QUERY_LENGTH = 2;

export interface CrossRepoCommitHitRef {
  repoPath: string;
  sha: string;
}

export interface CrossRepoCommitOpenPlan {
  repoPath: string;
  sha: string;
  needsSelectRepo: boolean;
}

let searchSequence = 0;

export function normalizeCrossRepoQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ');
}

export function isCommitShaQuery(query: string): boolean {
  const normalized = normalizeCrossRepoQuery(query).toLowerCase();
  return (
    normalized.length >= 4 &&
    normalized.length <= 40 &&
    /^[0-9a-f]+$/.test(normalized)
  );
}

export function nextCrossRepoSearchId(): string {
  searchSequence += 1;
  return `cross-repo-search-${searchSequence}-${Date.now()}`;
}

function clampInt(
  value: number | undefined,
  fallback: number,
  max: number,
): number {
  if (value == null || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(value)));
}

export function buildCrossRepoSearchPayload(
  repos: Array<Pick<Repository, 'path' | 'name'>>,
  query: string,
  options?: { limit?: number; concurrency?: number },
): {
  query: string;
  repos: Array<{ path: string; name: string }>;
  limit: number;
  concurrency: number;
} {
  return {
    query: normalizeCrossRepoQuery(query),
    repos: repos.map((repo) => ({ path: repo.path, name: repo.name })),
    limit: clampInt(
      options?.limit,
      CROSS_REPO_SEARCH_DEFAULT_LIMIT,
      CROSS_REPO_SEARCH_MAX_LIMIT,
    ),
    concurrency: clampInt(options?.concurrency, 4, 8),
  };
}

export function planCrossRepoCommitOpen(
  activeRepoPath: string | null,
  hit: CrossRepoCommitHitRef,
): CrossRepoCommitOpenPlan | null {
  const repoPath = hit.repoPath.trim();
  const sha = hit.sha.trim();
  if (!repoPath || !sha) return null;
  return {
    repoPath,
    sha,
    needsSelectRepo: activeRepoPath !== repoPath,
  };
}
