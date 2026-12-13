import { useCallback, useEffect, useMemo, useState } from 'react';
import { ipcInvoke } from '../ipc/client';
import { useAppStore } from '../stores';
import { dispatcher } from '../dispatcher';
import { ConfirmDialog } from './ConfirmDialog';

type PendingOp =
  { type: 'merge'; branch: string } | { type: 'rebase'; branch: string } | null;

type WorktreeRow = {
  path: string;
  head: string;
  branch: string | null;
  bare: boolean;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
};

type SubmoduleRow = {
  path: string;
  sha: string;
  state: 'ok' | 'uninitialized' | 'modified' | 'conflict';
  describe: string | null;
};

type LfsStatus = {
  installed: boolean;
  version: string | null;
  patterns: string[];
  files: Array<{ path: string }>;
};

type RemoteRow = {
  name: string;
  fetchUrl: string;
  pushUrl: string;
};

export function BranchPanel() {
  const branches = useAppStore((s) => s.branches);
  const currentBranch = useAppStore((s) => s.currentBranch);
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const tags = useAppStore((s) => s.tags);
  const loading = useAppStore((s) => s.loading);
  const [newBranch, setNewBranch] = useState('');
  const [newTag, setNewTag] = useState('');
  const [tagMessage, setTagMessage] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [mergedCandidates, setMergedCandidates] = useState<string[]>([]);
  const [staleCandidates, setStaleCandidates] = useState<string[]>([]);
  const [selectedCleanup, setSelectedCleanup] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingCleanupDelete, setPendingCleanupDelete] = useState(false);
  const [pendingOp, setPendingOp] = useState<PendingOp>(null);
  const [inProgress, setInProgress] = useState<'merge' | 'rebase' | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareBasePick, setCompareBasePick] = useState('');
  const [compareHeadPick, setCompareHeadPick] = useState('');
  const [renameBranch, setRenameBranch] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [remotes, setRemotes] = useState<RemoteRow[]>([]);
  const [remotesLoading, setRemotesLoading] = useState(false);
  const [remoteAddOpen, setRemoteAddOpen] = useState(false);
  const [remoteName, setRemoteName] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [editRemote, setEditRemote] = useState<string | null>(null);
  const [editRemoteUrl, setEditRemoteUrl] = useState('');
  const [pendingRemoveRemote, setPendingRemoveRemote] = useState<string | null>(
    null,
  );
  const [worktrees, setWorktrees] = useState<WorktreeRow[]>([]);
  const [worktreesLoading, setWorktreesLoading] = useState(false);
  const [worktreeAddOpen, setWorktreeAddOpen] = useState(false);
  const [worktreePath, setWorktreePath] = useState('');
  const [worktreeBranch, setWorktreeBranch] = useState('');
  const [worktreeNewBranch, setWorktreeNewBranch] = useState('');
  const [pendingRemoveWorktree, setPendingRemoveWorktree] = useState<
    string | null
  >(null);
  const [submodules, setSubmodules] = useState<SubmoduleRow[]>([]);
  const [submodulesLoading, setSubmodulesLoading] = useState(false);
  const [lfsStatus, setLfsStatus] = useState<LfsStatus | null>(null);
  const [lfsLoading, setLfsLoading] = useState(false);
  const [lfsPattern, setLfsPattern] = useState('');

  const refreshInProgress = useCallback(() => {
    if (!activeRepoPath) {
      setInProgress(null);
      return;
    }
    void dispatcher
      .getGitInProgress()
      .then(setInProgress)
      .catch(() => setInProgress(null));
  }, [activeRepoPath]);

  const refreshRemotes = useCallback(() => {
    if (!activeRepoPath) {
      setRemotes([]);
      return;
    }
    setRemotesLoading(true);
    void dispatcher
      .listRemotes()
      .then(setRemotes)
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error ? error.message : 'Failed to list remotes',
          );
      })
      .finally(() => setRemotesLoading(false));
  }, [activeRepoPath]);

  const refreshWorktrees = useCallback(() => {
    if (!activeRepoPath) {
      setWorktrees([]);
      return;
    }
    setWorktreesLoading(true);
    void dispatcher
      .listWorktrees()
      .then(setWorktrees)
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error ? error.message : 'Failed to list worktrees',
          );
      })
      .finally(() => setWorktreesLoading(false));
  }, [activeRepoPath]);

  const refreshSubmodules = useCallback(() => {
    if (!activeRepoPath) {
      setSubmodules([]);
      return;
    }
    setSubmodulesLoading(true);
    void dispatcher
      .listSubmodules()
      .then(setSubmodules)
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error
              ? error.message
              : 'Failed to list submodules',
          );
      })
      .finally(() => setSubmodulesLoading(false));
  }, [activeRepoPath]);

  const refreshLfs = useCallback(() => {
    if (!activeRepoPath) {
      setLfsStatus(null);
      return;
    }
    setLfsLoading(true);
    void dispatcher
      .getLfsStatus()
      .then(setLfsStatus)
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error
              ? error.message
              : 'Failed to load Git LFS status',
          );
      })
      .finally(() => setLfsLoading(false));
  }, [activeRepoPath]);

  useEffect(() => {
    refreshInProgress();
  }, [refreshInProgress, loading]);

  useEffect(() => {
    refreshRemotes();
  }, [refreshRemotes, loading]);

  useEffect(() => {
    refreshWorktrees();
  }, [refreshWorktrees, loading]);

  useEffect(() => {
    refreshSubmodules();
  }, [refreshSubmodules, loading]);

  useEffect(() => {
    refreshLfs();
  }, [refreshLfs, loading]);

  const cleanupList = useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{ name: string; reason: 'merged' | 'stale' }> = [];
    for (const name of mergedCandidates) {
      if (seen.has(name)) continue;
      seen.add(name);
      rows.push({ name, reason: 'merged' });
    }
    for (const name of staleCandidates) {
      if (seen.has(name)) continue;
      seen.add(name);
      rows.push({ name, reason: 'stale' });
    }
    return rows;
  }, [mergedCandidates, staleCandidates]);

  if (!activeRepoPath) return null;

  const openCleanup = () => {
    setCleanupOpen(true);
    setCleanupLoading(true);
    setSelectedCleanup(new Set());
    void dispatcher
      .loadBranchCleanupCandidates()
      .then((result) => {
        setMergedCandidates(result.merged);
        setStaleCandidates(result.stale);
        const next = new Set<string>();
        for (const name of result.merged) next.add(name);
        for (const name of result.stale) next.add(name);
        setSelectedCleanup(next);
      })
      .catch((error) => {
        useAppStore
          .getState()
          .setError(
            error instanceof Error
              ? error.message
              : 'Failed to load cleanup candidates',
          );
        setCleanupOpen(false);
      })
      .finally(() => setCleanupLoading(false));
  };

  const toggleSelected = (name: string) => {
    setSelectedCleanup((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <aside className="shrink-0 border-l border-border bg-surface-elevated p-4">
      <h3 className="mb-3 text-sm font-semibold">Branches</h3>

      {inProgress ? (
        <div className="mb-3 rounded-md border border-danger/40 bg-danger/10 px-2 py-2">
          <p className="mb-2 text-[11px] text-danger">
            {inProgress === 'merge'
              ? 'Merge in progress (conflicts or unfinished).'
              : 'Rebase in progress (conflicts or unfinished).'}{' '}
            No conflict editor yet — abort or finish in a terminal.
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              void dispatcher.abortGitOperation().then(refreshInProgress);
            }}
            className="w-full rounded-md border border-danger/40 px-2 py-1 text-[11px] text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            Abort {inProgress}
          </button>
        </div>
      ) : null}

      <ul className="mb-4 max-h-56 space-y-1 overflow-y-auto">
        {branches.map((branch) => (
          <li key={branch} className="rounded-md hover:bg-surface">
            {renameBranch === branch ? (
              <div className="flex items-center gap-1 px-1 py-1">
                <input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setRenameBranch(null);
                      setRenameValue('');
                    }
                    if (e.key === 'Enter' && renameValue.trim()) {
                      const next = renameValue.trim();
                      setRenameBranch(null);
                      setRenameValue('');
                      void dispatcher.renameBranch(branch, next);
                    }
                  }}
                  autoFocus
                  className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary"
                />
                <button
                  type="button"
                  disabled={loading || !renameValue.trim()}
                  onClick={() => {
                    const next = renameValue.trim();
                    if (!next) return;
                    setRenameBranch(null);
                    setRenameValue('');
                    void dispatcher.renameBranch(branch, next);
                  }}
                  className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenameBranch(null);
                    setRenameValue('');
                  }}
                  className="rounded border border-border px-1 py-0.5 text-[9px] text-muted hover:bg-surface-elevated"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void dispatcher.checkoutBranch(branch)}
                  className={`min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-xs ${
                    branch === currentBranch ? 'bg-primary/20 text-primary' : ''
                  }`}
                >
                  {branch}
                </button>
                <div className="flex shrink-0 gap-0.5 pr-1">
                  <button
                    type="button"
                    title={`Rename ${branch}`}
                    disabled={loading}
                    onClick={() => {
                      setRenameBranch(branch);
                      setRenameValue(branch);
                    }}
                    className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                  >
                    Rename
                  </button>
                  {branch !== currentBranch ? (
                    <>
                      <button
                        type="button"
                        title={`Merge ${branch} into ${currentBranch || 'current'}`}
                        disabled={!!inProgress || loading}
                        onClick={() => setPendingOp({ type: 'merge', branch })}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        title={`Rebase ${currentBranch || 'current'} onto ${branch}`}
                        disabled={!!inProgress || loading}
                        onClick={() => setPendingOp({ type: 'rebase', branch })}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Rebase
                      </button>
                      <button
                        type="button"
                        title={`Compare ${currentBranch || 'current'}...${branch}`}
                        disabled={loading || !currentBranch}
                        onClick={() => {
                          if (!currentBranch) return;
                          dispatcher.openCompare(currentBranch, branch);
                        }}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Diff
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mb-3 flex gap-2">
        <input
          value={newBranch}
          onChange={(e) => setNewBranch(e.target.value)}
          placeholder="new-branch"
          className="flex-1 rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={() => {
            void dispatcher.createBranch(newBranch);
            setNewBranch('');
          }}
          className="rounded-md bg-accent px-2 py-1 text-xs text-white"
        >
          Add
        </button>
      </div>
      <button
        type="button"
        onClick={() => {
          setCompareOpen(true);
          setCompareBasePick(currentBranch || branches[0] || '');
          const other =
            branches.find((b) => b !== (currentBranch || branches[0])) ?? '';
          setCompareHeadPick(other);
        }}
        disabled={loading || branches.length < 2}
        className="mb-2 w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
      >
        Compare branches…
      </button>
      {compareOpen ? (
        <div className="mb-4 rounded-md border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium">Compare</p>
            <button
              type="button"
              onClick={() => setCompareOpen(false)}
              className="text-[10px] text-muted hover:underline"
            >
              Close
            </button>
          </div>
          <p className="mb-2 text-[10px] text-muted">
            Three-dot diff of head since it diverged from base.
          </p>
          <label className="mb-1 block text-[10px] text-muted">Base</label>
          <select
            value={compareBasePick}
            onChange={(e) => setCompareBasePick(e.target.value)}
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs outline-none focus:border-primary"
          >
            {branches.map((branch) => (
              <option key={`base-${branch}`} value={branch}>
                {branch}
              </option>
            ))}
          </select>
          <label className="mb-1 block text-[10px] text-muted">Head</label>
          <select
            value={compareHeadPick}
            onChange={(e) => setCompareHeadPick(e.target.value)}
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs outline-none focus:border-primary"
          >
            {branches.map((branch) => (
              <option key={`head-${branch}`} value={branch}>
                {branch}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={
              loading ||
              !compareBasePick ||
              !compareHeadPick ||
              compareBasePick === compareHeadPick
            }
            onClick={() => {
              dispatcher.openCompare(compareBasePick, compareHeadPick);
              setCompareOpen(false);
            }}
            className="w-full rounded-md bg-accent px-2 py-1.5 text-xs text-white disabled:opacity-50"
          >
            Show diff
          </button>
        </div>
      ) : null}
      <button
        type="button"
        onClick={openCleanup}
        disabled={loading || cleanupLoading}
        className="mb-4 w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
      >
        {cleanupLoading ? 'Loading cleanup…' : 'Clean up branches…'}
      </button>

      <h3 className="mb-3 text-sm font-semibold">Remotes</h3>
      {remotesLoading ? (
        <p className="mb-2 text-[10px] text-muted">Loading remotes…</p>
      ) : (
        <ul className="mb-3 max-h-40 space-y-1 overflow-y-auto">
          {remotes.length === 0 ? (
            <li className="text-[10px] text-muted">No remotes configured.</li>
          ) : (
            remotes.map((remote) => (
              <li
                key={remote.name}
                className="rounded-md border border-border/60 px-2 py-1.5"
              >
                {editRemote === remote.name ? (
                  <div className="space-y-1">
                    <p className="text-[10px] font-medium">{remote.name}</p>
                    <input
                      value={editRemoteUrl}
                      onChange={(e) => setEditRemoteUrl(e.target.value)}
                      placeholder="https://github.com/org/repo.git"
                      className="w-full rounded-md border border-border bg-surface px-2 py-1 font-mono text-[10px] outline-none focus:border-primary"
                    />
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={loading || !editRemoteUrl.trim()}
                        onClick={() => {
                          const url = editRemoteUrl.trim();
                          if (!url) return;
                          setEditRemote(null);
                          void dispatcher
                            .setRemoteUrl(remote.name, url)
                            .then(refreshRemotes);
                        }}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Save URL
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditRemote(null)}
                        className="rounded border border-border px-1 py-0.5 text-[9px] text-muted hover:bg-surface-elevated"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] font-medium">{remote.name}</p>
                    <p
                      className="truncate font-mono text-[10px] text-muted"
                      title={remote.fetchUrl}
                    >
                      {remote.fetchUrl}
                    </p>
                    <div className="mt-1 flex gap-1">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          setEditRemote(remote.name);
                          setEditRemoteUrl(remote.fetchUrl);
                          setRemoteAddOpen(false);
                        }}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Set URL
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => setPendingRemoveRemote(remote.name)}
                        className="rounded border border-border px-1 py-0.5 text-[9px] text-danger hover:bg-surface disabled:opacity-40"
                      >
                        Remove
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))
          )}
        </ul>
      )}
      <button
        type="button"
        onClick={() => {
          setRemoteAddOpen((open) => !open);
          setRemoteName('');
          setRemoteUrl('');
          setEditRemote(null);
        }}
        disabled={loading}
        className="mb-2 w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
      >
        {remoteAddOpen ? 'Cancel add remote' : 'Add remote…'}
      </button>
      {remoteAddOpen ? (
        <div className="mb-4 rounded-md border border-border bg-surface p-3">
          <label className="mb-1 block text-[10px] text-muted">Name</label>
          <input
            value={remoteName}
            onChange={(e) => setRemoteName(e.target.value)}
            placeholder="origin"
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs outline-none focus:border-primary"
          />
          <label className="mb-1 block text-[10px] text-muted">URL</label>
          <input
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            placeholder="https://github.com/org/repo.git"
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 font-mono text-[10px] outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={loading || !remoteName.trim() || !remoteUrl.trim()}
            onClick={() => {
              const name = remoteName.trim();
              const url = remoteUrl.trim();
              if (!name || !url) return;
              setRemoteAddOpen(false);
              void dispatcher.addRemote(name, url).then(refreshRemotes);
            }}
            className="w-full rounded-md bg-accent px-2 py-1.5 text-xs text-white disabled:opacity-50"
          >
            Add remote
          </button>
        </div>
      ) : null}

      <h3 className="mb-3 text-sm font-semibold">Worktrees</h3>
      {worktreesLoading ? (
        <p className="mb-2 text-[10px] text-muted">Loading worktrees…</p>
      ) : (
        <ul className="mb-3 max-h-40 space-y-1 overflow-y-auto">
          {worktrees.length === 0 ? (
            <li className="text-[10px] text-muted">No worktrees listed.</li>
          ) : (
            worktrees.map((wt) => {
              const norm = (p: string) =>
                p.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '');
              const isActive = norm(wt.path) === norm(activeRepoPath);
              const label =
                wt.branch ??
                (wt.detached ? 'detached' : wt.bare ? 'bare' : '—');
              return (
                <li
                  key={wt.path}
                  className="rounded-md border border-border/60 px-2 py-1.5"
                >
                  <p className="truncate font-mono text-[10px]" title={wt.path}>
                    {wt.path}
                  </p>
                  <div className="mt-1 flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate text-[10px] text-muted">
                      {label}
                      {wt.locked ? ' · locked' : ''}
                      {isActive ? ' · active' : ''}
                    </span>
                    {!isActive && !wt.bare ? (
                      <>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void dispatcher.openWorktree(wt.path)}
                          className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => setPendingRemoveWorktree(wt.path)}
                          className="rounded border border-border px-1 py-0.5 text-[9px] text-danger hover:bg-surface disabled:opacity-40"
                        >
                          Remove
                        </button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })
          )}
        </ul>
      )}
      <button
        type="button"
        onClick={() => {
          setWorktreeAddOpen((open) => !open);
          setWorktreeBranch(currentBranch || branches[0] || '');
          setWorktreeNewBranch('');
          setWorktreePath('');
        }}
        disabled={loading || branches.length === 0}
        className="mb-2 w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
      >
        {worktreeAddOpen ? 'Cancel add worktree' : 'Add worktree…'}
      </button>
      {worktreeAddOpen ? (
        <div className="mb-4 rounded-md border border-border bg-surface p-3">
          <p className="mb-2 text-[10px] text-muted">
            Create a linked checkout at an absolute path (existing branch, or
            new branch from a start point).
          </p>
          <label className="mb-1 block text-[10px] text-muted">
            Worktree path
          </label>
          <div className="mb-2 flex gap-1">
            <input
              value={worktreePath}
              onChange={(e) => setWorktreePath(e.target.value)}
              placeholder="D:/repos/my-feature"
              className="min-w-0 flex-1 rounded-md border border-border bg-surface-elevated px-2 py-1 font-mono text-[10px] outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const dir = await ipcInvoke('dialog:save-directory', {
                    title: 'Worktree folder',
                    defaultPath: activeRepoPath ?? undefined,
                  });
                  if (dir) setWorktreePath(dir);
                })();
              }}
              className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] hover:bg-surface-elevated"
            >
              Browse
            </button>
          </div>
          <label className="mb-1 block text-[10px] text-muted">
            Branch / start point
          </label>
          <select
            value={worktreeBranch}
            onChange={(e) => setWorktreeBranch(e.target.value)}
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs outline-none focus:border-primary"
          >
            {branches.map((branch) => (
              <option key={`wt-${branch}`} value={branch}>
                {branch}
              </option>
            ))}
          </select>
          <label className="mb-1 block text-[10px] text-muted">
            New branch name (optional)
          </label>
          <input
            value={worktreeNewBranch}
            onChange={(e) => setWorktreeNewBranch(e.target.value)}
            placeholder="Leave empty to check out existing branch"
            className="mb-2 w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={loading || !worktreePath.trim() || !worktreeBranch}
            onClick={() => {
              void dispatcher
                .addWorktree({
                  worktreePath,
                  branch: worktreeBranch,
                  newBranch: worktreeNewBranch || undefined,
                })
                .then(() => {
                  setWorktreeAddOpen(false);
                  setWorktreePath('');
                  setWorktreeNewBranch('');
                  refreshWorktrees();
                });
            }}
            className="w-full rounded-md bg-accent px-2 py-1.5 text-xs text-white disabled:opacity-50"
          >
            Create worktree
          </button>
        </div>
      ) : (
        <div className="mb-4" />
      )}

      <h3 className="mb-3 text-sm font-semibold">Submodules</h3>
      {submodulesLoading ? (
        <p className="mb-2 text-[10px] text-muted">Loading submodules…</p>
      ) : (
        <ul className="mb-3 max-h-40 space-y-1 overflow-y-auto">
          {submodules.length === 0 ? (
            <li className="text-[10px] text-muted">No submodules listed.</li>
          ) : (
            submodules.map((sm) => {
              const stateLabel =
                sm.state === 'ok'
                  ? 'ok'
                  : sm.state === 'uninitialized'
                    ? 'not initialized'
                    : sm.state === 'modified'
                      ? 'modified'
                      : 'conflict';
              return (
                <li
                  key={sm.path}
                  className="rounded-md border border-border/60 px-2 py-1.5"
                >
                  <p className="truncate font-mono text-[10px]" title={sm.path}>
                    {sm.path}
                  </p>
                  <div className="mt-1 flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate text-[10px] text-muted">
                      {stateLabel}
                      {' · '}
                      {sm.sha.slice(0, 7)}
                      {sm.describe ? ` · ${sm.describe}` : ''}
                    </span>
                    {sm.state === 'uninitialized' ? (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          void dispatcher
                            .initSubmodules(sm.path)
                            .then(() => refreshSubmodules());
                        }}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Init
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={loading || sm.state === 'conflict'}
                        onClick={() => {
                          void dispatcher
                            .updateSubmodules(sm.path)
                            .then(() => refreshSubmodules());
                        }}
                        className="rounded border border-border px-1 py-0.5 text-[9px] hover:bg-surface-elevated disabled:opacity-40"
                      >
                        Update
                      </button>
                    )}
                  </div>
                </li>
              );
            })
          )}
        </ul>
      )}
      {submodules.length > 0 ? (
        <div className="mb-4 flex gap-2">
          <button
            type="button"
            disabled={loading || submodulesLoading}
            onClick={() => {
              void dispatcher.initSubmodules().then(() => refreshSubmodules());
            }}
            className="flex-1 rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
          >
            Init all
          </button>
          <button
            type="button"
            disabled={loading || submodulesLoading}
            onClick={() => {
              void dispatcher
                .updateSubmodules()
                .then(() => refreshSubmodules());
            }}
            className="flex-1 rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
          >
            Update all
          </button>
        </div>
      ) : (
        <div className="mb-4" />
      )}

      <h3 className="mb-3 text-sm font-semibold">Git LFS</h3>
      {lfsLoading ? (
        <p className="mb-2 text-[10px] text-muted">Loading LFS status…</p>
      ) : !lfsStatus?.installed ? (
        <div className="mb-4">
          <p className="mb-2 text-[10px] text-muted">
            Git LFS is not available. Install the git-lfs binary, then enable it
            for this repository.
          </p>
          <button
            type="button"
            disabled={loading || lfsLoading}
            onClick={() => {
              void dispatcher.installLfs().then(() => refreshLfs());
            }}
            className="w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
          >
            Install LFS (local)
          </button>
        </div>
      ) : (
        <div className="mb-4">
          <p
            className="mb-2 truncate text-[10px] text-muted"
            title={lfsStatus.version ?? ''}
          >
            {lfsStatus.version ?? 'Git LFS installed'}
            {lfsStatus.files.length > 0
              ? ` · ${lfsStatus.files.length} file${lfsStatus.files.length === 1 ? '' : 's'}`
              : ''}
          </p>
          <ul className="mb-2 max-h-28 space-y-1 overflow-y-auto">
            {lfsStatus.patterns.length === 0 ? (
              <li className="text-[10px] text-muted">
                No tracked patterns yet.
              </li>
            ) : (
              lfsStatus.patterns.map((pattern) => (
                <li
                  key={pattern}
                  className="truncate rounded-md border border-border/60 px-2 py-1 font-mono text-[10px]"
                  title={pattern}
                >
                  {pattern}
                </li>
              ))
            )}
          </ul>
          {lfsStatus.files.length > 0 ? (
            <ul className="mb-2 max-h-24 space-y-0.5 overflow-y-auto">
              {lfsStatus.files.slice(0, 20).map((file) => (
                <li
                  key={file.path}
                  className="truncate font-mono text-[10px] text-muted"
                  title={file.path}
                >
                  {file.path}
                </li>
              ))}
              {lfsStatus.files.length > 20 ? (
                <li className="text-[10px] text-muted">
                  +{lfsStatus.files.length - 20} more
                </li>
              ) : null}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <input
              value={lfsPattern}
              onChange={(e) => setLfsPattern(e.target.value)}
              placeholder="*.psd"
              className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              disabled={loading || lfsLoading || !lfsPattern.trim()}
              onClick={() => {
                const pattern = lfsPattern.trim();
                void dispatcher.trackLfsPattern(pattern).then(() => {
                  setLfsPattern('');
                  refreshLfs();
                });
              }}
              className="rounded-md bg-accent px-2 py-1.5 text-xs text-white disabled:opacity-50"
            >
              Track
            </button>
          </div>
          <button
            type="button"
            disabled={loading || lfsLoading}
            onClick={() => {
              void dispatcher.installLfs().then(() => refreshLfs());
            }}
            className="mt-2 w-full rounded-md border border-border px-2 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
          >
            Re-run install (local)
          </button>
        </div>
      )}

      {cleanupOpen ? (
        <div className="mb-6 rounded-md border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium">Cleanup candidates</p>
            <button
              type="button"
              onClick={() => setCleanupOpen(false)}
              className="text-[10px] text-muted hover:underline"
            >
              Close
            </button>
          </div>
          <p className="mb-2 text-[10px] text-muted">
            Merged into HEAD, or tracking a deleted remote branch. Current,{' '}
            <code className="text-[10px]">main</code>, and{' '}
            <code className="text-[10px]">master</code> are protected.
          </p>
          {cleanupLoading ? (
            <p className="text-[10px] text-muted">Scanning…</p>
          ) : cleanupList.length === 0 ? (
            <p className="text-[10px] text-muted">No cleanup candidates.</p>
          ) : (
            <ul className="mb-2 max-h-40 space-y-1 overflow-y-auto">
              {cleanupList.map((row) => (
                <li key={row.name}>
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedCleanup.has(row.name)}
                      onChange={() => toggleSelected(row.name)}
                    />
                    <span className="min-w-0 flex-1 truncate font-mono">
                      {row.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted">
                      {row.reason}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            disabled={selectedCleanup.size === 0 || loading}
            onClick={() => setPendingCleanupDelete(true)}
            className="w-full rounded-md border border-danger/40 px-2 py-1.5 text-xs text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            Delete selected ({selectedCleanup.size})
          </button>
        </div>
      ) : null}

      <h3 className="mb-3 text-sm font-semibold">Tags</h3>
      <ul className="mb-4 max-h-48 space-y-1 overflow-y-auto">
        {tags.map((tag) => (
          <li
            key={tag.name}
            className="flex items-center justify-between gap-1"
          >
            <span className="min-w-0 flex-1 truncate text-xs">
              {tag.name}
              {tag.message ? (
                <span className="ml-1 text-muted">
                  — {tag.message.split('\n')[0]}
                </span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={() => setPendingDelete(tag.name)}
              className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-danger hover:bg-surface"
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <input
          value={newTag}
          onChange={(e) => setNewTag(e.target.value)}
          placeholder="tag-name"
          className="rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary"
        />
        <input
          value={tagMessage}
          onChange={(e) => setTagMessage(e.target.value)}
          placeholder="message (optional)"
          className="rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={() => {
            void dispatcher.createTag(newTag, tagMessage);
            setNewTag('');
            setTagMessage('');
          }}
          className="rounded-md bg-accent px-2 py-1 text-xs text-white"
        >
          Create tag
        </button>
      </div>

      {pendingDelete ? (
        <ConfirmDialog
          title="Delete tag?"
          message={`Permanently delete tag ${pendingDelete}?`}
          confirmLabel="Delete"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            void dispatcher.deleteTag(pendingDelete);
            setPendingDelete(null);
          }}
        />
      ) : null}

      {pendingCleanupDelete ? (
        <ConfirmDialog
          title="Delete selected branches?"
          message={`Delete ${selectedCleanup.size} local branch(es): ${[...selectedCleanup].join(', ')}? Merged branches use safe delete (-d); stale may need a force delete if git refuses.`}
          confirmLabel="Delete"
          onCancel={() => setPendingCleanupDelete(false)}
          onConfirm={() => {
            const names = [...selectedCleanup];
            const forceNames = new Set(staleCandidates);
            setPendingCleanupDelete(false);
            void (async () => {
              const soft = names.filter((n) => !forceNames.has(n));
              const hard = names.filter((n) => forceNames.has(n));
              if (soft.length > 0) {
                await dispatcher.deleteBranches(soft, { force: false });
              }
              if (hard.length > 0) {
                await dispatcher.deleteBranches(hard, { force: true });
              }
              setCleanupOpen(false);
              setSelectedCleanup(new Set());
            })();
          }}
        />
      ) : null}

      {pendingOp?.type === 'merge' ? (
        <ConfirmDialog
          title="Merge branch?"
          message={`Merge ${pendingOp.branch} into ${currentBranch || 'the current branch'}? Conflicts must be resolved outside GitLurk for now (or Abort).`}
          confirmLabel="Merge"
          onCancel={() => setPendingOp(null)}
          onConfirm={() => {
            const branch = pendingOp.branch;
            setPendingOp(null);
            void dispatcher.mergeBranch(branch).then(refreshInProgress);
          }}
        />
      ) : null}

      {pendingOp?.type === 'rebase' ? (
        <ConfirmDialog
          title="Rebase onto branch?"
          message={`Rebase ${currentBranch || 'the current branch'} onto ${pendingOp.branch}? Conflicts must be resolved outside GitLurk for now (or Abort).`}
          confirmLabel="Rebase"
          onCancel={() => setPendingOp(null)}
          onConfirm={() => {
            const branch = pendingOp.branch;
            setPendingOp(null);
            void dispatcher.rebaseOnto(branch).then(refreshInProgress);
          }}
        />
      ) : null}

      {pendingRemoveWorktree ? (
        <ConfirmDialog
          title="Remove worktree?"
          message={`Remove linked worktree ${pendingRemoveWorktree}? The branch tip is kept; only the checkout folder is removed.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemoveWorktree(null)}
          onConfirm={() => {
            const target = pendingRemoveWorktree;
            setPendingRemoveWorktree(null);
            void dispatcher.removeWorktree(target).then(refreshWorktrees);
          }}
        />
      ) : null}

      {pendingRemoveRemote ? (
        <ConfirmDialog
          title="Remove remote?"
          message={`Remove remote ${pendingRemoveRemote}? Local branches are kept; the next push/pull needs a remote again.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemoveRemote(null)}
          onConfirm={() => {
            const name = pendingRemoveRemote;
            setPendingRemoveRemote(null);
            void dispatcher.removeRemote(name).then(refreshRemotes);
          }}
        />
      ) : null}
    </aside>
  );
}
