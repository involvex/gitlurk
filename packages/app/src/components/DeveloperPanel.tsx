import { useCallback, useEffect, useMemo, useState } from 'react';
import { ipcInvoke } from '../ipc/client';
import { dispatcher } from '../dispatcher';
import {
  isGitTruthy,
  normalizeGpgFormat,
  type GpgFormat,
  type SigningKeyOption,
} from '../lib/gpg-config';
import { filterCiRuns } from '../lib/workflow-files';
import { useAppStore } from '../stores';

type ConfigScope = 'global' | 'local' | 'system';

interface GhRun {
  id: string;
  status: string;
  conclusion?: string | null;
  workflow: string;
  createdAt: string;
  url: string;
}

export function DeveloperPanel() {
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const showToast = useAppStore((s) => s.showToast);

  const [ghInstalled, setGhInstalled] = useState(false);
  const [ghVersion, setGhVersion] = useState<string | null>(null);
  const [ghAuth, setGhAuth] = useState<string | null>(null);
  const [ghLoggedIn, setGhLoggedIn] = useState(false);
  const [ghConfig, setGhConfig] = useState<
    Array<{ key: string; value: string }>
  >([]);
  const [ghAliases, setGhAliases] = useState<
    Array<{ name: string; expansion: string }>
  >([]);
  const [runs, setRuns] = useState<GhRun[]>([]);
  const [runWorkflowFilter, setRunWorkflowFilter] = useState('');
  const [runStatusFilter, setRunStatusFilter] = useState('');
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const filteredRuns = useMemo(
    () =>
      filterCiRuns(runs, {
        workflow: runWorkflowFilter,
        status: runStatusFilter,
      }),
    [runs, runWorkflowFilter, runStatusFilter],
  );

  const [gitScope, setGitScope] = useState<ConfigScope>('global');
  const [gitConfig, setGitConfig] = useState<
    Array<{ key: string; value: string; origin?: string }>
  >([]);
  const [gitLoaded, setGitLoaded] = useState(false);
  const [gitFilter, setGitFilter] = useState('');
  const [newGitKey, setNewGitKey] = useState('');
  const [newGitValue, setNewGitValue] = useState('');
  const [newGhKey, setNewGhKey] = useState('');
  const [newGhValue, setNewGhValue] = useState('');
  const [gpgLoaded, setGpgLoaded] = useState(false);
  const [gpgSign, setGpgSign] = useState(false);
  const [gpgFormat, setGpgFormat] = useState<GpgFormat>('');
  const [signingKey, setSigningKey] = useState('');
  const [signingKeys, setSigningKeys] = useState<SigningKeyOption[]>([]);
  const [signingKeysAvailable, setSigningKeysAvailable] = useState(false);
  const [releaseTag, setReleaseTag] = useState('');
  const [releaseTitle, setReleaseTitle] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [forkParent, setForkParent] = useState<string | null>(null);
  const [forks, setForks] = useState<
    Array<{ fullName: string; url: string; defaultBranch: string }>
  >([]);
  const [forksLoaded, setForksLoaded] = useState(false);
  const username = useAppStore((s) => s.username);

  const repoPath =
    gitScope === 'local' && activeRepoPath ? activeRepoPath : undefined;

  // Fast path only — never block the UI with auth/config/run list on open.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const versionInfo = await ipcInvoke('dev:gh-version', {});
        if (cancelled) return;
        setGhInstalled(versionInfo.installed);
        setGhVersion(versionInfo.version);
      } catch (err) {
        if (!cancelled) {
          setStatus(err instanceof Error ? err.message : 'Failed to detect gh');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadDetails = useCallback(async () => {
    if (!ghInstalled) return;
    setLoading(true);
    setStatus(null);
    try {
      const [auth, config, aliases] = await Promise.all([
        ipcInvoke('dev:gh-auth-status', {}),
        ipcInvoke('dev:gh-config-list', {}),
        ipcInvoke('dev:gh-alias-list', {}),
      ]);
      setGhLoggedIn(auth.loggedIn);
      setGhAuth(auth.summary);
      setGhConfig(config.entries);
      setGhAliases(aliases.aliases);
      setDetailsLoaded(true);

      if (activeRepoPath) {
        try {
          const result = await ipcInvoke('dev:gh-run-list', {
            path: activeRepoPath,
            limit: 5,
          });
          setRuns(result.runs);
        } catch {
          setRuns([]);
        }
      }
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Failed to load gh details',
      );
    } finally {
      setLoading(false);
    }
  }, [ghInstalled, activeRepoPath]);

  const loadGitConfig = useCallback(async () => {
    if (gitScope === 'local' && !activeRepoPath) {
      setStatus('Select a repository for local config.');
      return;
    }
    setLoading(true);
    setStatus(null);
    try {
      const result = await ipcInvoke('dev:git-config-list', {
        scope: gitScope,
        path: repoPath,
      });
      setGitConfig(result.entries);
      setGitLoaded(true);
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Failed to load git config',
      );
      setGitConfig([]);
    } finally {
      setLoading(false);
    }
  }, [gitScope, repoPath, activeRepoPath]);

  const loadGpgConfig = useCallback(async () => {
    if (gitScope === 'local' && !activeRepoPath) {
      setStatus('Select a repository for local signing config.');
      return;
    }
    setLoading(true);
    setStatus(null);
    try {
      const scope = gitScope;
      const path = repoPath;
      const [sign, format, key] = await Promise.all([
        ipcInvoke('dev:git-config-get', {
          key: 'commit.gpgSign',
          scope,
          path,
        }),
        ipcInvoke('dev:git-config-get', {
          key: 'gpg.format',
          scope,
          path,
        }),
        ipcInvoke('dev:git-config-get', {
          key: 'user.signingKey',
          scope,
          path,
        }),
      ]);
      setGpgSign(isGitTruthy(sign.value));
      const nextFormat = normalizeGpgFormat(format.value);
      setGpgFormat(nextFormat);
      setSigningKey(key.value ?? '');
      try {
        const probed = await ipcInvoke('dev:signing-keys', {
          format: nextFormat,
        });
        setSigningKeys(probed.keys);
        setSigningKeysAvailable(probed.available);
      } catch {
        setSigningKeys([]);
        setSigningKeysAvailable(false);
      }
      setGpgLoaded(true);
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Failed to load signing config',
      );
    } finally {
      setLoading(false);
    }
  }, [gitScope, repoPath, activeRepoPath]);

  const runAction = async (label: string, action: () => Promise<void>) => {
    setBusy(true);
    setStatus(null);
    try {
      await action();
      setStatus(label);
      showToast(label);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Action failed';
      setStatus(message);
    } finally {
      setBusy(false);
    }
  };

  const filteredGitConfig = gitConfig.filter((entry) => {
    const q = gitFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.key.toLowerCase().includes(q) ||
      entry.value.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <section className="rounded-md border border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Diagnostics</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void dispatcher.captureScreenshot()}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              Capture screenshot
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void dispatcher.exportDiagnostics()}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              Export diagnostics
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">
          Screenshot saves a PNG of the primary monitor via the existing save
          folder dialog. Diagnostics export app/git/gh versions, an auth
          summary, and sanitized settings as JSON — safe for bug reports.
        </p>
      </section>

      <section className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">GitHub CLI</h3>
          {ghInstalled ? (
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadDetails()}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              {detailsLoaded ? 'Refresh' : 'Load details'}
            </button>
          ) : null}
        </div>
        {!ghInstalled ? (
          <p className="text-xs text-muted">
            gh is not installed.{' '}
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() =>
                void ipcInvoke('shell:open-external', {
                  url: 'https://cli.github.com',
                })
              }
            >
              Install GitHub CLI
            </button>
          </p>
        ) : (
          <div className="space-y-2 text-xs text-muted">
            <p>{ghVersion ?? 'gh installed'}</p>
            {detailsLoaded ? (
              <p className={ghLoggedIn ? 'text-green-500' : 'text-amber-500'}>
                {ghLoggedIn ? 'Authenticated' : 'Not authenticated'}
              </p>
            ) : (
              <p>Click “Load details” for auth, config, aliases, and runs.</p>
            )}
            {ghAuth ? (
              <pre className="max-h-24 overflow-auto rounded bg-surface-elevated p-2 text-[10px] whitespace-pre-wrap">
                {ghAuth}
              </pre>
            ) : null}
          </div>
        )}

        {!ghInstalled && activeRepoPath ? (
          <div className="mt-3">
            <button
              type="button"
              disabled={busy || !username}
              onClick={() =>
                void runAction('Forks listed', async () => {
                  const result = await dispatcher.listForks();
                  if (!result) {
                    throw new Error('Could not list forks');
                  }
                  setForkParent(`${result.owner}/${result.repo}`);
                  setForks(
                    result.forks.map((fork) => ({
                      fullName: fork.fullName,
                      url: fork.url,
                      defaultBranch: fork.defaultBranch,
                    })),
                  );
                  setForksLoaded(true);
                })
              }
              title={
                username
                  ? 'List your forks of the parent repository'
                  : 'Sign in to GitHub to list forks'
              }
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              List forks
            </button>
          </div>
        ) : null}

        {ghInstalled ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !activeRepoPath}
              onClick={() => {
                if (!activeRepoPath) return;
                useAppStore.getState().setShowSettings(false);
                void dispatcher.watchCiRun(activeRepoPath);
              }}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              Watch latest run
            </button>
            <button
              type="button"
              disabled={busy || !activeRepoPath}
              onClick={() =>
                void runAction('Repository forked', async () => {
                  await ipcInvoke('dev:gh-repo-fork', {
                    path: activeRepoPath ?? undefined,
                    clone: false,
                  });
                })
              }
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              Fork repo
            </button>
            <button
              type="button"
              disabled={busy || !activeRepoPath}
              onClick={() =>
                void dispatcher.syncFork(activeRepoPath ?? undefined)
              }
              title="Fetch upstream and fast-forward this fork's branch"
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              Sync fork
            </button>
            <button
              type="button"
              disabled={busy || !activeRepoPath || !username}
              onClick={() =>
                void runAction('Forks listed', async () => {
                  const result = await dispatcher.listForks();
                  if (!result) {
                    throw new Error('Could not list forks');
                  }
                  setForkParent(`${result.owner}/${result.repo}`);
                  setForks(
                    result.forks.map((fork) => ({
                      fullName: fork.fullName,
                      url: fork.url,
                      defaultBranch: fork.defaultBranch,
                    })),
                  );
                  setForksLoaded(true);
                })
              }
              title={
                username
                  ? 'List your forks of the parent repository'
                  : 'Sign in to GitHub to list forks'
              }
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              List forks
            </button>
          </div>
        ) : null}

        {forksLoaded ? (
          <div className="mt-2 space-y-1 text-xs">
            <p className="text-muted">
              Your forks of {forkParent ?? 'this repository'}
            </p>
            {forks.length === 0 ? (
              <p className="text-muted">No forks found for your account.</p>
            ) : (
              <ul className="space-y-1">
                {forks.map((fork) => (
                  <li key={fork.fullName}>
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      onClick={() =>
                        void dispatcher.openExternal(fork.url).catch(() => {
                          useAppStore
                            .getState()
                            .setError('Could not open fork URL');
                        })
                      }
                    >
                      {fork.fullName}
                    </button>
                    <span className="text-muted"> · {fork.defaultBranch}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {runs.length > 0 ? (
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap gap-2">
              <input
                value={runWorkflowFilter}
                onChange={(e) => setRunWorkflowFilter(e.target.value)}
                placeholder="Filter workflow"
                className="min-w-[8rem] flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              />
              <select
                value={runStatusFilter}
                onChange={(e) => setRunStatusFilter(e.target.value)}
                className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              >
                <option value="">All statuses</option>
                <option value="in_progress">In progress</option>
                <option value="success">Success</option>
                <option value="failure">Failure</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <ul className="space-y-1 text-xs">
              {filteredRuns.length === 0 ? (
                <li className="text-muted">No runs match filters</li>
              ) : (
                filteredRuns.map((run) => (
                  <li
                    key={run.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      className="truncate text-left hover:underline"
                      title="Watch this run"
                      onClick={() => {
                        if (!activeRepoPath) return;
                        useAppStore.getState().setShowSettings(false);
                        void dispatcher.watchCiRun(activeRepoPath, run.id);
                      }}
                    >
                      {run.workflow} · {run.status}
                    </button>
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      onClick={() =>
                        void ipcInvoke('shell:open-external', { url: run.url })
                      }
                    >
                      Open
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        ) : null}

        {detailsLoaded && ghInstalled ? (
          <>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <input
                value={newGhKey}
                onChange={(e) => setNewGhKey(e.target.value)}
                placeholder="gh config key"
                className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              />
              <input
                value={newGhValue}
                onChange={(e) => setNewGhValue(e.target.value)}
                placeholder="value"
                className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={busy || !newGhKey.trim()}
                title="Read this key back via gh config get"
                onClick={() => {
                  void (async () => {
                    const key = newGhKey.trim();
                    if (!key) return;
                    setBusy(true);
                    setStatus(null);
                    try {
                      const { value } = await ipcInvoke('dev:gh-config-get', {
                        key,
                      });
                      if (value == null) {
                        setNewGhValue('');
                        setStatus(`gh config: ${key} is unset`);
                        showToast(`${key} is unset`);
                        return;
                      }
                      setNewGhValue(value);
                      setStatus(`gh config: ${key} = ${value}`);
                      showToast(`Read ${key}`);
                    } catch (err) {
                      setStatus(
                        err instanceof Error
                          ? err.message
                          : 'Failed to get gh config',
                      );
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
                className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
              >
                Get gh config
              </button>
              <button
                type="button"
                disabled={busy || !newGhKey || !newGhValue}
                onClick={() =>
                  void runAction('gh config updated', async () => {
                    await ipcInvoke('dev:gh-config-set', {
                      key: newGhKey,
                      value: newGhValue,
                    });
                    const { value } = await ipcInvoke('dev:gh-config-get', {
                      key: newGhKey.trim(),
                    });
                    if (value != null) {
                      setNewGhValue(value);
                    }
                    await loadDetails();
                  })
                }
                className="rounded bg-accent px-2 py-1 text-xs text-white disabled:opacity-50"
              >
                Set gh config
              </button>
            </div>

            {ghAliases.length > 0 ? (
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium">Aliases</p>
                <ul className="max-h-24 space-y-1 overflow-auto text-[11px] text-muted">
                  {ghAliases.map((alias) => (
                    <li key={alias.name}>
                      <span className="font-mono text-foreground">
                        {alias.name}
                      </span>
                      {' → '}
                      {alias.expansion}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {ghConfig.length > 0 ? (
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium">gh config</p>
                <ul className="max-h-28 space-y-1 overflow-auto text-[11px] text-muted">
                  {ghConfig.slice(0, 20).map((entry) => (
                    <li key={entry.key}>
                      <button
                        type="button"
                        title="Load key into the form for Get / Set"
                        onClick={() => {
                          setNewGhKey(entry.key);
                          setNewGhValue(entry.value);
                        }}
                        className="w-full rounded px-0.5 text-left hover:bg-surface-elevated"
                      >
                        <span className="font-mono text-foreground">
                          {entry.key}
                        </span>
                        {' = '}
                        {entry.value}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Git config</h3>
          <div className="flex items-center gap-2">
            <select
              value={gitScope}
              onChange={(e) => {
                setGitScope(e.target.value as ConfigScope);
                setGitLoaded(false);
                setGitConfig([]);
                setGpgLoaded(false);
              }}
              className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
            >
              <option value="global">Global</option>
              <option value="local">Local (active repo)</option>
              <option value="system">System</option>
            </select>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadGitConfig()}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
            >
              {gitLoaded ? 'Refresh' : 'Load'}
            </button>
          </div>
        </div>

        {!gitLoaded ? (
          <p className="text-xs text-muted">
            Click Load to list git config (avoids freezing on open).
          </p>
        ) : (
          <>
            <input
              value={gitFilter}
              onChange={(e) => setGitFilter(e.target.value)}
              placeholder="Filter keys or values"
              className="mb-2 w-full rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
            />
            <ul className="mb-3 max-h-36 space-y-1 overflow-auto text-[11px] text-muted">
              {filteredGitConfig.map((entry) => (
                <li key={`${entry.origin ?? ''}:${entry.key}`}>
                  <span className="font-mono text-foreground">{entry.key}</span>
                  {' = '}
                  {entry.value}
                </li>
              ))}
            </ul>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={newGitKey}
                onChange={(e) => setNewGitKey(e.target.value)}
                placeholder="git config key"
                className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              />
              <input
                value={newGitValue}
                onChange={(e) => setNewGitValue(e.target.value)}
                placeholder="value"
                className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={busy || !newGitKey}
                onClick={() =>
                  void runAction('git config updated', async () => {
                    await ipcInvoke('dev:git-config-set', {
                      key: newGitKey,
                      value: newGitValue,
                      scope: gitScope,
                      path: repoPath,
                    });
                    setNewGitKey('');
                    setNewGitValue('');
                    await loadGitConfig();
                  })
                }
                className="rounded bg-accent px-2 py-1 text-xs text-white disabled:opacity-50"
              >
                Set git config
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction('Opened git config editor', async () => {
                    await ipcInvoke('dev:git-config-edit', {
                      scope: gitScope,
                      path: repoPath,
                    });
                  })
                }
                className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
              >
                Edit config file
              </button>
            </div>
          </>
        )}
      </section>

      <section className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Commit signing</h3>
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadGpgConfig()}
            className="rounded border border-border px-2 py-1 text-xs hover:bg-surface-elevated disabled:opacity-50"
          >
            {gpgLoaded ? 'Refresh' : 'Load'}
          </button>
        </div>
        <p className="mb-2 text-xs text-muted">
          Reads and writes <span className="font-mono">commit.gpgSign</span>,{' '}
          <span className="font-mono">gpg.format</span>, and{' '}
          <span className="font-mono">user.signingKey</span> for the Git config
          scope selected above. Detected keys fill the picker; you can still
          type a key id or SSH public key if the probe finds none.
        </p>
        {!gpgLoaded ? (
          <p className="text-xs text-muted">
            Click Load to read the current signing settings.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={gpgSign}
                onChange={(e) => setGpgSign(e.target.checked)}
                className="rounded border-border"
              />
              <span>
                Sign commits (<span className="font-mono">commit.gpgSign</span>)
              </span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">
                Format (<span className="font-mono">gpg.format</span>)
              </span>
              <select
                value={gpgFormat}
                onChange={(e) => {
                  const next = e.target.value as GpgFormat;
                  setGpgFormat(next);
                  void ipcInvoke('dev:signing-keys', { format: next })
                    .then((probed) => {
                      setSigningKeys(probed.keys);
                      setSigningKeysAvailable(probed.available);
                    })
                    .catch(() => {
                      setSigningKeys([]);
                      setSigningKeysAvailable(false);
                    });
                }}
                className="rounded border border-border bg-surface-elevated px-2 py-1"
              >
                <option value="">Default (openpgp)</option>
                <option value="openpgp">openpgp</option>
                <option value="ssh">ssh</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">
                Signing key (<span className="font-mono">user.signingKey</span>)
              </span>
              {signingKeys.length > 0 ? (
                <select
                  value={
                    signingKeys.some((k) => k.id === signingKey)
                      ? signingKey
                      : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) setSigningKey(e.target.value);
                  }}
                  className="rounded border border-border bg-surface-elevated px-2 py-1 font-mono"
                  aria-label="Detected signing keys"
                >
                  <option value="">Select a detected key…</option>
                  {signingKeys.map((key) => (
                    <option key={key.id} value={key.id}>
                      {key.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-muted">
                  {signingKeysAvailable
                    ? 'No signing keys detected for this format.'
                    : 'Key probe unavailable (gpg or ssh-add missing).'}
                </p>
              )}
              <input
                value={signingKey}
                onChange={(e) => setSigningKey(e.target.value)}
                placeholder="GPG key id or SSH key path"
                className="rounded border border-border bg-surface-elevated px-2 py-1 font-mono"
              />
            </label>
            <button
              type="button"
              disabled={busy || (gitScope === 'local' && !activeRepoPath)}
              onClick={() =>
                void runAction('Signing config saved', async () => {
                  const scope = gitScope;
                  const path = repoPath;
                  await ipcInvoke('dev:git-config-set', {
                    key: 'commit.gpgSign',
                    value: gpgSign ? 'true' : 'false',
                    scope,
                    path,
                  });
                  if (gpgFormat) {
                    await ipcInvoke('dev:git-config-set', {
                      key: 'gpg.format',
                      value: gpgFormat,
                      scope,
                      path,
                    });
                  }
                  await ipcInvoke('dev:git-config-set', {
                    key: 'user.signingKey',
                    value: signingKey.trim(),
                    scope,
                    path,
                  });
                  await loadGpgConfig();
                })
              }
              className="rounded bg-accent px-2 py-1 text-xs text-white disabled:opacity-50"
            >
              Save signing config
            </button>
          </div>
        )}
      </section>

      {ghInstalled ? (
        <section className="rounded-md border border-border p-3">
          <h3 className="mb-2 text-sm font-semibold">Create release</h3>
          <div className="grid gap-2">
            <input
              value={releaseTag}
              onChange={(e) => setReleaseTag(e.target.value)}
              placeholder="Tag (e.g. v0.1.2)"
              className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
            />
            <input
              value={releaseTitle}
              onChange={(e) => setReleaseTitle(e.target.value)}
              placeholder="Title (optional)"
              className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
            />
            <textarea
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="Release notes (optional)"
              rows={3}
              className="rounded border border-border bg-surface-elevated px-2 py-1 text-xs"
            />
            <button
              type="button"
              disabled={busy || !releaseTag || !activeRepoPath}
              onClick={() =>
                void runAction('Release created', async () => {
                  const result = await ipcInvoke('dev:gh-release-create', {
                    tag: releaseTag,
                    title: releaseTitle || undefined,
                    notes: releaseNotes || undefined,
                    path: activeRepoPath ?? undefined,
                  });
                  setStatus(result.url || 'Release created');
                })
              }
              className="rounded bg-accent px-2 py-1 text-xs text-white disabled:opacity-50"
            >
              gh release create
            </button>
          </div>
        </section>
      ) : null}

      {loading ? <p className="text-xs text-muted">Loading…</p> : null}
      {status ? <p className="text-xs text-muted">{status}</p> : null}
    </div>
  );
}
