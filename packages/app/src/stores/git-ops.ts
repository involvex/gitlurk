import type { StateCreator } from 'zustand';
import type { IpcResponses } from '@gitlurk/shared';
import type { PendingSecretScan } from '../lib/secret-scan';

export interface GitStatus {
  staged: string[];
  unstaged: string[];
  untracked: string[];
  branch: string;
}

export interface PullRequest {
  number: number;
  title: string;
  url: string;
  state: string;
  user: string;
}

export interface IssueItem {
  number: number;
  title: string;
  url: string;
  state: string;
  user: string;
  labels: Array<{ name: string; color: string }>;
}

export type IssueListState = 'open' | 'closed';

export type CrossRepoSearchRepoHit =
  IpcResponses['git:search-repos']['repos'][number];
export type CrossRepoSearchCommitHit =
  IpcResponses['git:search-repos']['commits'][number];
export type CrossRepoSearchWarningItem =
  IpcResponses['git:search-repos']['warnings'][number];

export type PullRequestDetail = IpcResponses['github:get-pr'];
export type PullRequestFile = IpcResponses['github:pr-files']['files'][number];
export type PullRequestReview =
  IpcResponses['github:list-reviews']['reviews'][number];
export type PullRequestReviewComment =
  IpcResponses['github:list-review-comments']['comments'][number];
export type PullRequestCheckRun =
  IpcResponses['github:list-runs']['runs'][number];

export type DiffKind = 'staged' | 'unstaged' | 'untracked';

export interface FileDiff {
  patch: string;
  isBinary: boolean;
}

export type CommitLogRefKind = 'head' | 'branch' | 'remote' | 'tag' | 'other';

export interface CommitLogRef {
  name: string;
  kind: CommitLogRefKind;
}

export interface CommitLogEntry {
  sha: string;
  subject: string;
  author: string;
  date: string;
  graph: string;
  graphExtra?: string[];
  refs?: CommitLogRef[];
}

export interface StashEntry {
  index: number;
  message: string;
}

export interface TagEntry {
  name: string;
  message?: string;
}

export interface GitignoreTemplate {
  id: string;
  name: string;
  content: string;
}

export interface GitOpsSlice {
  status: GitStatus | null;
  branches: string[];
  currentBranch: string;
  pulls: PullRequest[];
  issues: IssueItem[];
  issueListState: IssueListState;
  activePullNumber: number | null;
  activePullOwner: string | null;
  activePullRepo: string | null;
  pullDetail: PullRequestDetail | null;
  pullFiles: PullRequestFile[];
  pullReviews: PullRequestReview[];
  pullReviewComments: PullRequestReviewComment[];
  pullChecks: PullRequestCheckRun[];
  pullSelectedFile: string | null;
  pullDetailLoading: boolean;
  /** Full unified diff from `github:pr-diff` (lazy-loaded). */
  pullRawDiff: string | null;
  pullRawDiffLoading: boolean;
  pullShowRawDiff: boolean;
  loading: boolean;
  error: string | null;
  commitMessage: string;
  selectedFile: string | null;
  diffKind: DiffKind | null;
  fileDiff: FileDiff | null;
  diffLoading: boolean;
  diffIgnoreWhitespace: boolean;
  /** Redacted findings waiting for anyway / Cancel; null = none. */
  pendingSecretScan: PendingSecretScan | null;
  stashes: StashEntry[];
  tags: TagEntry[];
  commitLog: CommitLogEntry[];
  commitLogLimit: number;
  commitLogHasMore: boolean;
  commitLogLoading: boolean;
  /** Relative repo path when History is filtered to one file; null = full history. */
  commitLogFile: string | null;
  /** History all-branches graph; default false so other commitLog consumers stay HEAD-only. */
  commitLogAllBranches: boolean;
  selectedCommitSha: string | null;
  commitDiff: FileDiff | null;
  commitDiffLoading: boolean;
  /** Repo-relative path when blame panel is open; null = closed. */
  blameFile: string | null;
  blameLines: IpcResponses['git:blame']['lines'];
  blameLoading: boolean;
  /** When set with compareHead, Changes shows the branch compare panel. */
  compareBase: string | null;
  compareHead: string | null;
  compareDiff: FileDiff | null;
  compareAhead: number;
  compareBehind: number;
  compareLoading: boolean;
  /** Cross-repo search (repo names + commits over all stored repos). */
  crossRepoSearchQuery: string;
  crossRepoSearchRepos: CrossRepoSearchRepoHit[];
  crossRepoSearchCommits: CrossRepoSearchCommitHit[];
  crossRepoSearchWarnings: CrossRepoSearchWarningItem[];
  crossRepoSearchLoading: boolean;
  crossRepoSearchTruncated: boolean;
  crossRepoSearchCancelled: boolean;
  // Gitignore Editor
  gitignoreTemplates: GitignoreTemplate[];
  gitignoreTemplatesLoading: boolean;
  gitignoreEditorContent: string;
  gitignoreEditorPath: string | null;
  showGitignoreEditor: boolean;
  setStatus: (status: GitStatus | null) => void;
  setBranches: (branches: string[], current: string) => void;
  setPulls: (pulls: PullRequest[]) => void;
  setIssues: (issues: IssueItem[]) => void;
  setIssueListState: (issueListState: IssueListState) => void;
  setActivePull: (
    number: number | null,
    owner?: string | null,
    repo?: string | null,
  ) => void;
  setPullDetail: (detail: PullRequestDetail | null) => void;
  setPullFiles: (files: PullRequestFile[]) => void;
  setPullReviews: (reviews: PullRequestReview[]) => void;
  setPullReviewComments: (comments: PullRequestReviewComment[]) => void;
  setPullChecks: (checks: PullRequestCheckRun[]) => void;
  setPullSelectedFile: (file: string | null) => void;
  setPullDetailLoading: (loading: boolean) => void;
  setPullRawDiff: (diff: string | null) => void;
  setPullRawDiffLoading: (loading: boolean) => void;
  setPullShowRawDiff: (show: boolean) => void;
  clearPullDetail: () => void;
  setGitOpLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setCommitMessage: (message: string) => void;
  setSelectedFile: (file: string | null, kind: DiffKind | null) => void;
  setFileDiff: (diff: FileDiff | null) => void;
  setDiffLoading: (loading: boolean) => void;
  setDiffIgnoreWhitespace: (ignore: boolean) => void;
  setPendingSecretScan: (pending: PendingSecretScan | null) => void;
  clearPendingSecretScan: () => void;
  setStashes: (stashes: StashEntry[]) => void;
  setTags: (tags: TagEntry[]) => void;
  setCommitLog: (commitLog: CommitLogEntry[]) => void;
  setCommitLogLimit: (commitLogLimit: number) => void;
  setCommitLogHasMore: (commitLogHasMore: boolean) => void;
  setCommitLogLoading: (commitLogLoading: boolean) => void;
  setCommitLogFile: (commitLogFile: string | null) => void;
  setCommitLogAllBranches: (commitLogAllBranches: boolean) => void;
  setSelectedCommitSha: (sha: string | null) => void;
  setCommitDiff: (diff: FileDiff | null) => void;
  setCommitDiffLoading: (commitDiffLoading: boolean) => void;
  setBlameFile: (blameFile: string | null) => void;
  setBlameLines: (blameLines: IpcResponses['git:blame']['lines']) => void;
  setBlameLoading: (blameLoading: boolean) => void;
  clearBlame: () => void;
  setCompareBase: (compareBase: string | null) => void;
  setCompareHead: (compareHead: string | null) => void;
  setCompareDiff: (compareDiff: FileDiff | null) => void;
  setCompareAhead: (compareAhead: number) => void;
  setCompareBehind: (compareBehind: number) => void;
  setCompareLoading: (compareLoading: boolean) => void;
  clearCompare: () => void;
  setCrossRepoSearchQuery: (query: string) => void;
  setCrossRepoSearchResult: (result: IpcResponses['git:search-repos']) => void;
  setCrossRepoSearchLoading: (loading: boolean) => void;
  setCrossRepoSearchCancelled: (cancelled: boolean) => void;
  clearCrossRepoSearch: () => void;
  // Gitignore Editor actions
  setGitignoreTemplates: (templates: GitignoreTemplate[]) => void;
  setGitignoreTemplatesLoading: (loading: boolean) => void;
  setGitignoreEditorContent: (content: string) => void;
  setGitignoreEditorPath: (path: string | null) => void;
  setShowGitignoreEditor: (show: boolean) => void;
  openGitignoreEditor: (repoPath: string, initialContent?: string) => void;
  closeGitignoreEditor: () => void;
}

export const createGitOpsSlice: StateCreator<GitOpsSlice> = (set) => ({
  status: null,
  branches: [],
  currentBranch: '',
  pulls: [],
  issues: [],
  issueListState: 'open',
  activePullNumber: null,
  activePullOwner: null,
  activePullRepo: null,
  pullDetail: null,
  pullFiles: [],
  pullReviews: [],
  pullReviewComments: [],
  pullChecks: [],
  pullSelectedFile: null,
  pullDetailLoading: false,
  pullRawDiff: null,
  pullRawDiffLoading: false,
  pullShowRawDiff: false,
  loading: false,
  error: null,
  commitMessage: '',
  selectedFile: null,
  diffKind: null,
  fileDiff: null,
  diffLoading: false,
  diffIgnoreWhitespace: false,
  pendingSecretScan: null,
  stashes: [],
  tags: [],
  commitLog: [],
  commitLogLimit: 80,
  commitLogHasMore: false,
  commitLogLoading: false,
  commitLogFile: null,
  commitLogAllBranches: false,
  selectedCommitSha: null,
  commitDiff: null,
  commitDiffLoading: false,
  blameFile: null,
  blameLines: [],
  blameLoading: false,
  compareBase: null,
  compareHead: null,
  compareDiff: null,
  compareAhead: 0,
  compareBehind: 0,
  compareLoading: false,
  crossRepoSearchQuery: '',
  crossRepoSearchRepos: [],
  crossRepoSearchCommits: [],
  crossRepoSearchWarnings: [],
  crossRepoSearchLoading: false,
  crossRepoSearchTruncated: false,
  crossRepoSearchCancelled: false,
  // Gitignore Editor
  gitignoreTemplates: [],
  gitignoreTemplatesLoading: false,
  gitignoreEditorContent: '',
  gitignoreEditorPath: null,
  showGitignoreEditor: false,
  setStatus: (status) => set({ status }),
  setBranches: (branches, current) => set({ branches, currentBranch: current }),
  setPulls: (pulls) => set({ pulls }),
  setIssues: (issues) => set({ issues }),
  setIssueListState: (issueListState) => set({ issueListState }),
  setActivePull: (number, owner = null, repo = null) =>
    set({
      activePullNumber: number,
      activePullOwner: number == null ? null : (owner ?? null),
      activePullRepo: number == null ? null : (repo ?? null),
    }),
  setPullDetail: (pullDetail) => set({ pullDetail }),
  setPullFiles: (pullFiles) => set({ pullFiles }),
  setPullReviews: (pullReviews) => set({ pullReviews }),
  setPullReviewComments: (pullReviewComments) => set({ pullReviewComments }),
  setPullChecks: (pullChecks) => set({ pullChecks }),
  setPullSelectedFile: (pullSelectedFile) => set({ pullSelectedFile }),
  setPullDetailLoading: (pullDetailLoading) => set({ pullDetailLoading }),
  setPullRawDiff: (pullRawDiff) => set({ pullRawDiff }),
  setPullRawDiffLoading: (pullRawDiffLoading) => set({ pullRawDiffLoading }),
  setPullShowRawDiff: (pullShowRawDiff) => set({ pullShowRawDiff }),
  clearPullDetail: () =>
    set({
      activePullNumber: null,
      activePullOwner: null,
      activePullRepo: null,
      pullDetail: null,
      pullFiles: [],
      pullReviews: [],
      pullReviewComments: [],
      pullChecks: [],
      pullSelectedFile: null,
      pullDetailLoading: false,
      pullRawDiff: null,
      pullRawDiffLoading: false,
      pullShowRawDiff: false,
    }),
  setGitOpLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setCommitMessage: (message) => set({ commitMessage: message }),
  setSelectedFile: (file, kind) => set({ selectedFile: file, diffKind: kind }),
  setFileDiff: (diff) => set({ fileDiff: diff }),
  setDiffLoading: (loading) => set({ diffLoading: loading }),
  setDiffIgnoreWhitespace: (diffIgnoreWhitespace) =>
    set({ diffIgnoreWhitespace }),
  setPendingSecretScan: (pendingSecretScan) => set({ pendingSecretScan }),
  clearPendingSecretScan: () => set({ pendingSecretScan: null }),
  setStashes: (stashes) => set({ stashes }),
  setTags: (tags) => set({ tags }),
  setCommitLog: (commitLog) => set({ commitLog }),
  setCommitLogLimit: (commitLogLimit) => set({ commitLogLimit }),
  setCommitLogHasMore: (commitLogHasMore) => set({ commitLogHasMore }),
  setCommitLogLoading: (commitLogLoading) => set({ commitLogLoading }),
  setCommitLogFile: (commitLogFile) => set({ commitLogFile }),
  setCommitLogAllBranches: (commitLogAllBranches) =>
    set({ commitLogAllBranches }),
  setSelectedCommitSha: (selectedCommitSha) => set({ selectedCommitSha }),
  setCommitDiff: (commitDiff) => set({ commitDiff }),
  setCommitDiffLoading: (commitDiffLoading) => set({ commitDiffLoading }),
  setBlameFile: (blameFile) => set({ blameFile }),
  setBlameLines: (blameLines) => set({ blameLines }),
  setBlameLoading: (blameLoading) => set({ blameLoading }),
  clearBlame: () =>
    set({ blameFile: null, blameLines: [], blameLoading: false }),
  setCompareBase: (compareBase) => set({ compareBase }),
  setCompareHead: (compareHead) => set({ compareHead }),
  setCompareDiff: (compareDiff) => set({ compareDiff }),
  setCompareAhead: (compareAhead) => set({ compareAhead }),
  setCompareBehind: (compareBehind) => set({ compareBehind }),
  setCompareLoading: (compareLoading) => set({ compareLoading }),
  clearCompare: () =>
    set({
      compareBase: null,
      compareHead: null,
      compareDiff: null,
      compareAhead: 0,
      compareBehind: 0,
      compareLoading: false,
    }),
  setCrossRepoSearchQuery: (crossRepoSearchQuery) =>
    set({ crossRepoSearchQuery }),
  setCrossRepoSearchResult: (result) =>
    set({
      crossRepoSearchRepos: result.repos,
      crossRepoSearchCommits: result.commits,
      crossRepoSearchWarnings: result.warnings,
      crossRepoSearchTruncated: result.truncated,
      crossRepoSearchCancelled: result.cancelled,
    }),
  setCrossRepoSearchLoading: (crossRepoSearchLoading) =>
    set({ crossRepoSearchLoading }),
  setCrossRepoSearchCancelled: (crossRepoSearchCancelled) =>
    set({ crossRepoSearchCancelled }),
  clearCrossRepoSearch: () =>
    set({
      crossRepoSearchQuery: '',
      crossRepoSearchRepos: [],
      crossRepoSearchCommits: [],
      crossRepoSearchWarnings: [],
      crossRepoSearchLoading: false,
      crossRepoSearchTruncated: false,
      crossRepoSearchCancelled: false,
    }),
  // Gitignore Editor actions
  setGitignoreTemplates: (templates) => set({ gitignoreTemplates: templates }),
  setGitignoreTemplatesLoading: (loading) =>
    set({ gitignoreTemplatesLoading: loading }),
  setGitignoreEditorContent: (content) =>
    set({ gitignoreEditorContent: content }),
  setGitignoreEditorPath: (path) => set({ gitignoreEditorPath: path }),
  setShowGitignoreEditor: (show) => set({ showGitignoreEditor: show }),
  openGitignoreEditor: (repoPath, initialContent = '') =>
    set({
      gitignoreEditorPath: repoPath,
      gitignoreEditorContent: initialContent,
      showGitignoreEditor: true,
    }),
  closeGitignoreEditor: () =>
    set({
      gitignoreEditorPath: null,
      gitignoreEditorContent: '',
      showGitignoreEditor: false,
    }),
});
