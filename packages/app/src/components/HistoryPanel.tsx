import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DiffView, DiffModeEnum } from '@git-diff-view/react';
import '@git-diff-view/react/styles/diff-view.css';
import { dispatcher } from '../dispatcher';
import { useAppStore } from '../stores';
import { ConfirmDialog } from './ConfirmDialog';
import { CommitGraphRow } from './CommitGraphRow';
import { layoutCommitGraph, maxGraphColumns } from '../lib/graph-layout';
import type { CommitLogRef, CommitLogRefKind } from '../stores/git-ops';

/** Approximate row height for windowed history list (padding + text). */
const HISTORY_ROW_HEIGHT = 56;
const HISTORY_OVERSCAN = 12;
const REF_CHIP_LIMIT = 3;

function refChipClass(kind: CommitLogRefKind): string {
  switch (kind) {
    case 'head':
      return 'bg-primary/20 text-primary';
    case 'tag':
      return 'border border-border text-foreground';
    case 'remote':
      return 'text-muted';
    case 'branch':
      return 'bg-surface text-foreground';
    case 'other':
      return 'text-muted';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function RefChips({ refs }: { refs?: CommitLogRef[] }) {
  if (!refs?.length) return null;
  const shown = refs.slice(0, REF_CHIP_LIMIT);
  const extra = refs.length - shown.length;
  return (
    <span
      className="flex min-w-0 flex-wrap items-center gap-0.5"
      title={refs.map((ref) => ref.name).join(', ')}
    >
      {shown.map((ref) => (
        <span
          key={`${ref.kind}-${ref.name}`}
          className={`max-w-[5.5rem] truncate rounded px-1 text-[9px] ${refChipClass(ref.kind)}`}
        >
          {ref.name}
        </span>
      ))}
      {extra > 0 ? (
        <span className="text-[9px] text-muted">+{extra}</span>
      ) : null}
    </span>
  );
}

type ReflogRow = {
  sha: string;
  selector: string;
  subject: string;
  relativeTime: string;
};

export function HistoryPanel() {
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const commitLog = useAppStore((s) => s.commitLog);
  const commitLogHasMore = useAppStore((s) => s.commitLogHasMore);
  const commitLogLoading = useAppStore((s) => s.commitLogLoading);
  const commitLogFile = useAppStore((s) => s.commitLogFile);
  const commitLogAllBranches = useAppStore((s) => s.commitLogAllBranches);
  const selectedCommitSha = useAppStore((s) => s.selectedCommitSha);
  const commitDiff = useAppStore((s) => s.commitDiff);
  const commitDiffLoading = useAppStore((s) => s.commitDiffLoading);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const loading = useAppStore((s) => s.loading);
  const [filter, setFilter] = useState('');
  const [prevRepoPath, setPrevRepoPath] = useState(activeRepoPath);
  const [pendingCherryPickSha, setPendingCherryPickSha] = useState<
    string | null
  >(null);
  const [pendingRevertSha, setPendingRevertSha] = useState<string | null>(null);
  const [pendingFixupSha, setPendingFixupSha] = useState<string | null>(null);
  const [reflogOpen, setReflogOpen] = useState(false);
  const [reflogLoading, setReflogLoading] = useState(false);
  const [reflogEntries, setReflogEntries] = useState<ReflogRow[]>([]);
  const [pendingUndo, setPendingUndo] = useState<ReflogRow | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [prevSelectedSha, setPrevSelectedSha] = useState(selectedCommitSha);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);

  if (activeRepoPath !== prevRepoPath) {
    setPrevRepoPath(activeRepoPath);
    setFilter('');
    setScrollTop(0);
    setReflogOpen(false);
    setReflogEntries([]);
    setPendingUndo(null);
  }

  const openReflog = useCallback(() => {
    if (!activeRepoPath) return;
    setReflogOpen(true);
    setReflogLoading(true);
    void dispatcher
      .listReflog(40)
      .then(setReflogEntries)
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error ? error.message : 'Failed to load reflog',
          );
      })
      .finally(() => setReflogLoading(false));
  }, [activeRepoPath]);

  useEffect(() => {
    if (activeRepoPath) {
      const store = useAppStore.getState();
      store.setCommitLogAllBranches(false);
      store.setCommitLogLimit(80);
      store.setCommitLogHasMore(false);
      void dispatcher.refreshCommitLog();
    }
  }, [activeRepoPath]);

  useEffect(() => {
    setScrollTop(0);
    const el = listRef.current;
    if (el) el.scrollTop = 0;
  }, [commitLogFile]);

  // A commit opened from elsewhere (blame, cross-repo search) must not stay
  // hidden behind a stale local text filter.
  if (selectedCommitSha !== prevSelectedSha) {
    setPrevSelectedSha(selectedCommitSha);
    if (selectedCommitSha) {
      setFilter('');
    }
  }

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 480);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeRepoPath, commitLog.length, filter]);

  const onListScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
  }, []);

  const visibleLog = useMemo(() => {
    const query = filter.trim().toLowerCase();
    const indexed = commitLog.map((entry, index) => ({ entry, index }));
    if (!query) return indexed;
    return indexed.filter(
      ({ entry }) =>
        entry.subject.toLowerCase().includes(query) ||
        entry.author.toLowerCase().includes(query) ||
        entry.date.toLowerCase().includes(query) ||
        entry.sha.toLowerCase().includes(query),
    );
  }, [commitLog, filter]);

  // Full-prefix layout keeps graph lanes correct even for off-screen/filtered rows.
  const graphLayouts = useMemo(() => layoutCommitGraph(commitLog), [commitLog]);
  const graphMaxChars = useMemo(() => maxGraphColumns(commitLog), [commitLog]);

  const windowed = useMemo(() => {
    const total = visibleLog.length;
    if (total === 0) {
      return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
    }
    const start = Math.max(
      0,
      Math.floor(scrollTop / HISTORY_ROW_HEIGHT) - HISTORY_OVERSCAN,
    );
    const visibleCount =
      Math.ceil(viewportHeight / HISTORY_ROW_HEIGHT) + HISTORY_OVERSCAN * 2;
    const end = Math.min(total, start + visibleCount);
    return {
      start,
      end,
      topPad: start * HISTORY_ROW_HEIGHT,
      bottomPad: Math.max(0, (total - end) * HISTORY_ROW_HEIGHT),
    };
  }, [visibleLog.length, scrollTop, viewportHeight]);

  if (!activeRepoPath) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted">
        <p className="text-sm">Open a repository to view history</p>
      </div>
    );
  }

  const selectedInLog = selectedCommitSha
    ? commitLog.some(
        (entry) => entry.sha.toLowerCase() === selectedCommitSha.toLowerCase(),
      )
    : false;

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="border-b border-border px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">History</h2>
            {commitLogFile ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className="text-xs text-muted">
                  Commits touching{' '}
                  <span className="font-mono text-foreground">
                    {commitLogFile}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => dispatcher.clearFileHistory()}
                  className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated"
                >
                  Clear file filter
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted">
                {commitLogAllBranches
                  ? 'Commits on local branches, remotes, and tags'
                  : 'Recent commits on this branch'}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">
            <button
              type="button"
              aria-pressed={commitLogAllBranches}
              disabled={!activeRepoPath || loading || commitLogLoading}
              onClick={() => {
                dispatcher.setCommitLogAllBranches(!commitLogAllBranches);
                setScrollTop(0);
                const el = listRef.current;
                if (el) el.scrollTop = 0;
              }}
              className={`rounded-md border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50 ${
                commitLogAllBranches
                  ? 'border-primary bg-primary/20 text-primary'
                  : 'border-border'
              }`}
            >
              All branches
            </button>
            <button
              type="button"
              onClick={() => {
                if (reflogOpen) {
                  setReflogOpen(false);
                  return;
                }
                openReflog();
              }}
              disabled={!activeRepoPath || loading || reflogLoading}
              className="rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              {reflogOpen
                ? 'Close undo'
                : reflogLoading
                  ? 'Loading reflog…'
                  : 'Undo via reflog…'}
            </button>
          </div>
        </div>
        {reflogOpen ? (
          <div className="mt-3 rounded-md border border-border bg-surface-elevated p-3">
            <p className="mb-2 text-[11px] text-muted">
              Hard-reset HEAD to a prior reflog entry. Discards uncommitted
              changes. The current tip ({'HEAD@{0}'}) cannot be undone.
            </p>
            {reflogLoading ? (
              <p className="text-[11px] text-muted">Loading…</p>
            ) : reflogEntries.length === 0 ? (
              <p className="text-[11px] text-muted">No reflog entries.</p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {reflogEntries.map((entry, index) => {
                  const isCurrent = index === 0;
                  return (
                    <li
                      key={`${entry.selector}-${entry.sha}`}
                      className="flex items-start gap-2 rounded-md border border-border/60 px-2 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-[10px] text-muted">
                          {entry.selector} · {entry.sha.slice(0, 7)} ·{' '}
                          {entry.relativeTime}
                        </p>
                        <p className="truncate text-xs">{entry.subject}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isCurrent || loading}
                        title={
                          isCurrent
                            ? 'Already at current HEAD'
                            : `Reset hard to ${entry.sha.slice(0, 7)}`
                        }
                        onClick={() => setPendingUndo(entry)}
                        className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-danger hover:bg-surface disabled:opacity-40"
                      >
                        Undo
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-80 shrink-0 flex-col border-r border-border">
          <div className="shrink-0 p-3 pb-0">
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setFilter('');
              }}
              placeholder="Filter by message, author, date…"
              className="mb-2 w-full rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary"
            />
          </div>
          <div
            ref={listRef}
            onScroll={onListScroll}
            className="min-h-0 flex-1 overflow-y-auto px-3 pb-3"
          >
            {commitLog.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted">No commits found</p>
            ) : visibleLog.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted">
                No commits match your filter.
              </p>
            ) : (
              <ul className="relative" style={{ paddingTop: windowed.topPad }}>
                {visibleLog
                  .slice(windowed.start, windowed.end)
                  .map(({ entry, index }) => {
                    return (
                      <li
                        key={entry.sha}
                        style={{ height: HISTORY_ROW_HEIGHT }}
                        className="box-border"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void dispatcher.loadCommitDiff(entry.sha)
                          }
                          className={`flex h-full w-full items-start gap-1.5 rounded-md px-2 py-2 text-left ${
                            selectedCommitSha === entry.sha
                              ? 'bg-primary/20 text-primary'
                              : 'hover:bg-surface-elevated'
                          }`}
                        >
                          <CommitGraphRow
                            layout={graphLayouts[index]}
                            maxChars={graphMaxChars}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-1 font-mono text-[10px] text-muted">
                              <span className="shrink-0">
                                {entry.sha.slice(0, 7)}
                              </span>
                              <RefChips refs={entry.refs} />
                            </span>
                            <span className="block truncate text-xs font-medium">
                              {entry.subject}
                            </span>
                            <span className="block truncate text-[10px] text-muted">
                              {entry.author} · {entry.date}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                {windowed.bottomPad > 0 ? (
                  <li
                    aria-hidden
                    style={{ height: windowed.bottomPad }}
                    className="pointer-events-none"
                  />
                ) : null}
              </ul>
            )}
            {commitLogHasMore ? (
              <button
                type="button"
                onClick={() => void dispatcher.loadOlderCommits()}
                disabled={commitLogLoading}
                className="mt-2 w-full rounded-md border border-border px-2 py-1.5 text-xs text-muted hover:bg-surface-elevated disabled:opacity-50"
              >
                {commitLogLoading ? 'Loading…' : 'Load older'}
              </button>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-2">
          {!selectedCommitSha ? (
            <div className="flex h-full items-center justify-center text-sm text-muted">
              Select a commit to view its diff
            </div>
          ) : (
            <>
              {!selectedInLog ? (
                <p className="mb-2 rounded-md border border-border bg-surface-elevated px-3 py-1.5 text-[11px] text-muted">
                  This commit is not in the loaded history (older than the
                  loaded prefix or on another ref) — showing its diff.
                </p>
              ) : null}
              <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated px-3 py-1.5">
                <span className="font-mono text-xs text-muted">
                  Commit {selectedCommitSha.slice(0, 7)}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const entry = commitLog.find(
                        (e) => e.sha === selectedCommitSha,
                      );
                      if (entry) {
                        void navigator.clipboard.writeText(entry.sha);
                        useAppStore.getState().showToast('Commit SHA copied');
                      }
                    }}
                    title="Copy full commit SHA"
                    className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface"
                  >
                    Copy SHA
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const entry = commitLog.find(
                        (e) => e.sha === selectedCommitSha,
                      );
                      if (entry) {
                        void navigator.clipboard.writeText(entry.subject);
                        useAppStore
                          .getState()
                          .showToast('Commit message copied');
                      }
                    }}
                    title="Copy commit message"
                    className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface"
                  >
                    Copy message
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingFixupSha(selectedCommitSha)}
                    title="Create a fixup! commit targeting this SHA from staged changes"
                    className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface"
                  >
                    Fixup
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingRevertSha(selectedCommitSha)}
                    disabled={commitDiffLoading || !commitDiff}
                    title="Create a commit that undoes this one"
                    className="rounded border border-border px-2 py-0.5 text-[10px] text-danger hover:bg-surface disabled:opacity-50"
                  >
                    Revert
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingCherryPickSha(selectedCommitSha)}
                    disabled={commitDiffLoading || !commitDiff}
                    title="Copy this commit onto the current branch"
                    className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface disabled:opacity-50"
                  >
                    Cherry-pick
                  </button>
                </div>
              </div>
              {commitDiffLoading ? (
                <div className="flex h-full items-center justify-center text-sm text-muted">
                  Loading commit diff…
                </div>
              ) : !commitDiff ? (
                <div className="flex h-full items-center justify-center text-sm text-muted">
                  No diff available
                </div>
              ) : commitDiff.isBinary ? (
                <p className="p-4 text-sm text-muted">
                  Binary changes in commit
                </p>
              ) : (
                <DiffView
                  data={{ hunks: [commitDiff.patch] }}
                  diffViewMode={DiffModeEnum.Split}
                  diffViewHighlight
                  diffViewTheme={resolvedTheme}
                />
              )}
            </>
          )}
        </div>
      </div>

      {pendingFixupSha ? (
        <ConfirmDialog
          title="Create fixup commit?"
          message={`Commit staged changes as fixup! ${pendingFixupSha.slice(0, 7)}. Stage the files first; use rebase --autosquash later to fold them in.`}
          confirmLabel="Create fixup"
          onCancel={() => setPendingFixupSha(null)}
          onConfirm={() => {
            void dispatcher.fixupCommit(pendingFixupSha);
            setPendingFixupSha(null);
          }}
        />
      ) : null}

      {pendingCherryPickSha ? (
        <ConfirmDialog
          title="Cherry-pick this commit?"
          message={`Apply ${pendingCherryPickSha.slice(0, 7)} onto ${useAppStore.getState().currentBranch || 'the current branch'}? Conflicts will need manual resolution.`}
          confirmLabel="Cherry-pick"
          onCancel={() => setPendingCherryPickSha(null)}
          onConfirm={() => {
            void dispatcher.cherryPick(pendingCherryPickSha);
            setPendingCherryPickSha(null);
          }}
        />
      ) : null}

      {pendingRevertSha ? (
        <ConfirmDialog
          title="Revert this commit?"
          message={`Create a new commit that undoes ${pendingRevertSha.slice(0, 7)}? This is safe for shared history, unlike rewriting it.`}
          confirmLabel="Revert"
          onCancel={() => setPendingRevertSha(null)}
          onConfirm={() => {
            void dispatcher.revertCommit(pendingRevertSha);
            setPendingRevertSha(null);
          }}
        />
      ) : null}

      {pendingUndo ? (
        <ConfirmDialog
          title="Undo via reflog?"
          message={`Hard-reset HEAD to ${pendingUndo.selector} (${pendingUndo.sha.slice(0, 7)})? Uncommitted changes will be discarded. This rewrites the local branch tip.`}
          confirmLabel="Reset hard"
          onCancel={() => setPendingUndo(null)}
          onConfirm={() => {
            const entry = pendingUndo;
            setPendingUndo(null);
            void dispatcher.undoViaReflog(entry.sha).then(() => {
              openReflog();
            });
          }}
        />
      ) : null}
    </div>
  );
}
