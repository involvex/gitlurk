import { parseGitHubRemoteUrl, parseGitHubPullUrl } from '@gitlurk/shared';
import type { ExternalTool } from '@gitlurk/shared';
import { defaultExternalTools, findDiffMergePreset } from '@gitlurk/shared';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { ipcInvoke, onEvent, runningInTauri } from '../ipc/client';
import {
  checkForUpdate,
  downloadAndInstallUpdate,
  isStoreBuild,
} from '../ipc/updater';
import { matchesHotkey } from '../lib/hotkeys';
import { formatPullActionError } from '../lib/pr-actions';
import {
  resolveForkListRepo,
  resolvePullRequestTarget,
  type PullRequestTarget,
} from '../lib/fork-pr';
import { useAppStore } from '../stores';
import type { AiProvider } from '../stores/ui';
import type { CrossRepoSearchCommitHit, DiffKind } from '../stores/git-ops';
import {
  buildCrossRepoSearchPayload,
  CROSS_REPO_SEARCH_MIN_QUERY_LENGTH,
  nextCrossRepoSearchId,
  normalizeCrossRepoQuery,
  planCrossRepoCommitOpen,
} from '../lib/cross-repo-search';
import { bundledLatestChangelog } from '../lib/whats-new';
import {
  SECRET_SCAN_MAX_FILES,
  SECRET_SCAN_MAX_PATCH_CHARS,
  scanStagedPatch,
  type SecretFinding,
  type SecretScanAction,
} from '../lib/secret-scan';

function getStore() {
  return useAppStore.getState();
}

let githubSignInCancelled = false;
let notificationPollTimer: ReturnType<typeof setInterval> | null = null;
let fetchPollTimer: ReturnType<typeof setInterval> | null = null;
let panelPersistTimer: ReturnType<typeof setTimeout> | null = null;
let cloneDirPersistTimer: ReturnType<typeof setTimeout> | null = null;
let lastNotifiedUnread = 0;
let repoChangeDebounce: ReturnType<typeof setTimeout> | null = null;
let refreshInFlight = 0;
let pendingRefreshAfterInFlight = false;
let crossRepoSearchSeq = 0;
let activeCrossRepoSearchId: string | null = null;

async function scanStagedSecrets(path: string): Promise<{
  findings: SecretFinding[];
  skippedFiles: number;
} | null> {
  const staged = getStore().status?.staged ?? [];
  const findings: SecretFinding[] = [];
  let skippedFiles = 0;
  const files = staged.slice(0, SECRET_SCAN_MAX_FILES);
  skippedFiles += Math.max(0, staged.length - files.length);

  try {
    for (const file of files) {
      const diff = await ipcInvoke('git:diff', {
        path,
        file,
        kind: 'staged',
      });
      if (diff.isBinary || diff.patch.length > SECRET_SCAN_MAX_PATCH_CHARS) {
        skippedFiles += 1;
        continue;
      }
      findings.push(...scanStagedPatch(diff.patch, file));
    }
    return { findings, skippedFiles };
  } catch {
    // Advisory scan must not block commit when IPC fails.
    return null;
  }
}

async function pauseIfStagedSecrets(
  path: string,
  action: SecretScanAction,
): Promise<boolean> {
  const scan = await scanStagedSecrets(path);
  if (scan && scan.findings.length > 0) {
    getStore().setPendingSecretScan({ ...scan, action });
    return true;
  }
  return false;
}

async function persistRepos() {
  const repos = getStore().repos.map((r) => ({
    path: r.path,
    pinned: r.pinned,
    lastOpenedAt: r.lastOpenedAt,
    aheadCount: r.aheadCount,
    behindCount: r.behindCount,
    lastFetchedAt: r.lastFetchedAt,
    notificationsEnabled: r.notificationsEnabled,
    githubFullName: r.githubFullName,
    ciRuns: r.ciRuns,
  }));
  await ipcInvoke('app:save-repos', { repos });
}

/** GitHub `owner/repo` full names muted for OS notifications. */
function mutedGithubFullNames(): Set<string> {
  const muted = new Set<string>();
  for (const repo of getStore().repos) {
    if (repo.notificationsEnabled === false && repo.githubFullName) {
      muted.add(repo.githubFullName.toLowerCase());
    }
  }
  return muted;
}

async function maybeNotify(title: string, body: string) {
  if (!getStore().desktopNotifications) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === 'granted';
    }
    if (granted) {
      await sendNotification({ title, body });
    }
  } catch {
    // Notifications are optional.
  }
}

function playNotificationSound() {
  try {
    const Ctx =
      window.AudioContext ??
      (
        window as unknown as {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.7, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    osc.onended = () => void ctx.close().catch(() => undefined);
  } catch {
    // Sound is optional.
  }
}

async function syncRepoWatcher(path: string | null) {
  if (!getStore().autoRefreshOnChange) {
    await ipcInvoke('app:watch-repo', { path: null });
    return;
  }
  await ipcInvoke('app:watch-repo', { path });
}

function schedulePanelPersist() {
  if (panelPersistTimer) clearTimeout(panelPersistTimer);
  panelPersistTimer = setTimeout(() => {
    void dispatcher.persistPanelSettings();
  }, 250);
}

function persistDefaultCloneDir(dir: string) {
  const cut = Math.max(dir.lastIndexOf('\\'), dir.lastIndexOf('/'));
  const parent = cut > 0 ? dir.slice(0, cut) : dir;
  if (!parent) return;
  getStore().setDefaultCloneDir(parent);
  if (cloneDirPersistTimer) clearTimeout(cloneDirPersistTimer);
  cloneDirPersistTimer = setTimeout(() => {
    void ipcInvoke('app:set-settings', {
      defaultCloneDir: getStore().defaultCloneDir,
    }).catch(() => {
      // Remembering the clone directory is best-effort.
    });
  }, 250);
}

interface PersistedReposPayload {
  repos: Array<{
    path: string;
    pinned?: boolean;
    lastOpenedAt?: string | null;
    aheadCount?: number | null;
    behindCount?: number | null;
    lastFetchedAt?: string | null;
    notificationsEnabled?: boolean;
    githubFullName?: string | null;
    ciRuns?: Array<{
      id: string;
      status: string;
      conclusion?: string | null;
      workflow: string;
      title?: string;
      createdAt: string;
      url: string;
    }>;
  }>;
}

interface PersistedSettingsPayload {
  theme: 'light' | 'dark' | 'system';
  themePreset?: string;
  sidebarWidth: number;
  fileListWidth: number;
  rightRailWidth: number;
  terminalHeight: number;
  aiProvider: AiProvider;
  aiModel: string;
  kiloBaseUrl: string;
  minimizeToTray: boolean;
  terminalShell: 'pwsh' | 'powershell' | 'cmd' | 'custom';
  terminalShellPath: string;
  terminalPwshPath: string;
  backgroundFetchEnabled: boolean;
  backgroundFetchIntervalMin: number;
  desktopNotifications: boolean;
  notificationSoundEnabled?: boolean;
  autoRefreshOnChange: boolean;
  onboardingCompleted: boolean;
  hotkeyShowApp?: string;
  hotkeyCommandPalette?: string;
  defaultCloneDir?: string;
  lastSeenWhatsNewVersion?: string;
  externalTools?: ExternalTool[];
}

function applyPersistedState(
  repoEntries: PersistedReposPayload['repos'],
  settings: PersistedSettingsPayload,
  explorerMenuEnabled: boolean,
) {
  const store = getStore();
  store.setRepos(
    repoEntries.map((entry) => ({
      path: entry.path,
      name: entry.path.split(/[/\\]/).pop() ?? entry.path,
      pinned: entry.pinned ?? false,
      lastOpenedAt: entry.lastOpenedAt ?? null,
      aheadCount: entry.aheadCount ?? null,
      behindCount: entry.behindCount ?? null,
      lastFetchedAt: entry.lastFetchedAt ?? null,
      notificationsEnabled: entry.notificationsEnabled !== false,
      githubFullName: entry.githubFullName ?? null,
      ciRuns: entry.ciRuns ?? [],
      isFetching: false,
    })),
  );
  store.setTheme(settings.theme);
  store.applyPanelSettings({
    sidebarWidth: settings.sidebarWidth,
    fileListWidth: settings.fileListWidth,
    rightRailWidth: settings.rightRailWidth,
    terminalHeight: settings.terminalHeight,
    aiProvider: settings.aiProvider,
    aiModel: settings.aiModel,
    kiloBaseUrl: settings.kiloBaseUrl,
    minimizeToTray: settings.minimizeToTray,
    terminalShell: settings.terminalShell,
    terminalShellPath: settings.terminalShellPath,
    terminalPwshPath: settings.terminalPwshPath,
    backgroundFetchEnabled: settings.backgroundFetchEnabled,
    backgroundFetchIntervalMin: settings.backgroundFetchIntervalMin,
    desktopNotifications: settings.desktopNotifications,
    notificationSoundEnabled: settings.notificationSoundEnabled ?? true,
    autoRefreshOnChange: settings.autoRefreshOnChange,
    onboardingCompleted: settings.onboardingCompleted,
    themePreset:
      (settings.themePreset as
        'github-dark' | 'github-light' | 'dim' | 'high-contrast') ??
      'github-dark',
    hotkeyShowApp: settings.hotkeyShowApp ?? 'Ctrl+Alt+G',
    hotkeyCommandPalette: settings.hotkeyCommandPalette ?? 'Ctrl+Shift+P',
    defaultCloneDir: settings.defaultCloneDir ?? '',
    externalTools:
      Array.isArray(settings.externalTools) && settings.externalTools.length > 0
        ? settings.externalTools
        : defaultExternalTools(),
  });
  store.setExplorerMenuEnabled(explorerMenuEnabled);
}

export const dispatcher = {
  async initialize() {
    if (!runningInTauri()) {
      getStore().setError(
        'Running in browser only — start the desktop shell with: bun run tauri:dev',
      );
      return;
    }

    const [{ repos }, settings, auth, explorerMenu] = await Promise.all([
      ipcInvoke('app:get-repos', {}),
      ipcInvoke('app:get-settings', {}),
      ipcInvoke('auth:get-token', {}),
      ipcInvoke('app:get-explorer-menu', {}),
    ]);

    applyPersistedState(repos, settings, explorerMenu.enabled);
    getStore().setAuth(auth.username);
    await dispatcher.applyTheme(settings.theme);
    dispatcher.startNotificationPolling();
    dispatcher.startBackgroundFetch();

    if (!settings.onboardingCompleted && repos.length === 0) {
      getStore().setShowOnboarding(true);
    } else {
      const whatsNew = bundledLatestChangelog();
      if (
        whatsNew &&
        (settings.lastSeenWhatsNewVersion ?? '') !== whatsNew.version
      ) {
        getStore().setShowWhatsNew(true);
      }
    }

    await onEvent('repo-changed', () => {
      if (!getStore().autoRefreshOnChange) return;
      if (repoChangeDebounce) clearTimeout(repoChangeDebounce);
      repoChangeDebounce = setTimeout(() => {
        void dispatcher.refreshStatus();
      }, 1200);
    });

    await onEvent('url-action', (action) => {
      void dispatcher.handleUrlAction(action);
    });
    await onEvent('cli-action', (action) => {
      void dispatcher.handleUrlAction(action);
    });
    await onEvent('tray-action', (action) => {
      if (action === 'pull') {
        void dispatcher.pullActiveRepo();
      } else if (action === 'notifications') {
        dispatcher.openNotifications();
      } else if (action === 'discover') {
        dispatcher.openDiscover();
      } else if (action === 'settings') {
        getStore().setShowSettings(true);
      } else if (action === 'show') {
        // Window already focused by tray; nothing else required.
      }
    });

    // Cold-start --open-local is queued before the webview listens; drain it now.
    const pending = await ipcInvoke('app:take-pending-action', {});
    if (pending) {
      await dispatcher.handleUrlAction(pending);
    }
  },

  startNotificationPolling() {
    if (notificationPollTimer) {
      clearInterval(notificationPollTimer);
      notificationPollTimer = null;
    }
    const poll = async () => {
      if (!getStore().username) {
        getStore().setUnreadNotifications(0);
        lastNotifiedUnread = 0;
        return;
      }
      try {
        const result = await ipcInvoke('github:list-notifications', {
          all: false,
        });
        const prev = getStore().unreadNotifications;
        getStore().setUnreadNotifications(result.unreadCount);
        const muted = mutedGithubFullNames();
        const unmutedUnread = result.notifications.filter(
          (n) =>
            n.unread && (!n.repo || !muted.has(String(n.repo).toLowerCase())),
        ).length;
        if (
          unmutedUnread > 0 &&
          result.unreadCount > prev &&
          result.unreadCount > lastNotifiedUnread
        ) {
          lastNotifiedUnread = result.unreadCount;
          await maybeNotify(
            'GitLurk',
            `${unmutedUnread} unread GitHub notification${unmutedUnread === 1 ? '' : 's'}`,
          );
          if (getStore().notificationSoundEnabled) {
            playNotificationSound();
          }
        }
      } catch {
        // Ignore poll failures (missing scope until re-auth, offline, etc.)
      }
    };
    void poll();
    notificationPollTimer = setInterval(() => void poll(), 60_000);
  },

  startBackgroundFetch() {
    if (fetchPollTimer) {
      clearInterval(fetchPollTimer);
      fetchPollTimer = null;
    }
    const poll = async () => {
      if (!getStore().backgroundFetchEnabled) return;
      const repos = getStore().repos;
      if (repos.length === 0) return;
      try {
        await dispatcher.refreshAllRepos({ notify: true });
      } catch {
        // Ignore background fetch failures.
      }
    };
    const schedule = () => {
      const minutes = getStore().backgroundFetchIntervalMin || 15;
      fetchPollTimer = setInterval(() => void poll(), minutes * 60_000);
    };
    schedule();
  },

  async refreshRepo(
    path: string,
    options?: { notify?: boolean; skipPersist?: boolean },
  ) {
    const store = getStore();
    store.updateRepoMetrics(path, { isFetching: true });
    try {
      try {
        await ipcInvoke('git:fetch', { path });
      } catch {
        // Fetch may fail offline; still compute local ahead/behind.
      }

      const { ahead, behind } = await ipcInvoke('git:remote-ahead', { path });

      let currentBranch: string | null = null;
      let upstreamBranch: string | null = null;
      let dirty = false;
      try {
        const status = await ipcInvoke('git:status', { path });
        currentBranch = status.branch || null;
        dirty = Boolean(
          (status.staged?.length ?? 0) +
          (status.unstaged?.length ?? 0) +
          (status.untracked?.length ?? 0),
        );
      } catch {
        // Branch status is best-effort.
      }
      try {
        const branches = await ipcInvoke('git:branch-list', { path });
        if (branches.current) {
          currentBranch = branches.current;
        }
      } catch {
        // Branch list is best-effort.
      }
      if (ahead !== null || behind !== null) {
        try {
          // When tracking exists, show conventional upstream name.
          upstreamBranch = currentBranch ? `origin/${currentBranch}` : null;
        } catch {
          upstreamBranch = null;
        }
      }

      const previousCiRuns =
        store.repos.find((r) => r.path === path)?.ciRuns ?? [];
      let ciRuns: Array<{
        id: string;
        status: string;
        conclusion?: string | null;
        workflow: string;
        title?: string;
        createdAt: string;
        url: string;
      }> = previousCiRuns;

      let githubFullName: string | null =
        store.repos.find((r) => r.path === path)?.githubFullName ?? null;
      try {
        const { url } = await ipcInvoke('git:get-remote-origin', { path });
        const parsed = url ? parseGitHubRemoteUrl(url) : null;
        if (parsed) {
          githubFullName = `${parsed.owner}/${parsed.repo}`;
        }
        if (parsed && store.username) {
          const { runs } = await ipcInvoke('github:list-runs', {
            owner: parsed.owner,
            repo: parsed.repo,
            limit: 5,
          });
          ciRuns = runs.map((r) => ({
            id: r.id,
            status: r.status,
            conclusion: r.conclusion,
            workflow: r.workflow,
            title: r.title,
            createdAt: r.createdAt,
            url: r.url,
          }));
        }
      } catch {
        // CI listing requires auth / GitHub remote.
      }

      const lastFetchedAt = new Date().toISOString();
      store.updateRepoMetrics(path, {
        aheadCount: ahead,
        behindCount: behind,
        lastFetchedAt,
        ciRuns,
        isFetching: false,
        currentBranch,
        upstreamBranch,
        dirty,
        githubFullName,
      });
      if (!options?.skipPersist) {
        await persistRepos();
      }

      if (options?.notify) {
        const repo = getStore().repos.find((r) => r.path === path);
        if (repo?.notificationsEnabled !== false) {
          const parts: string[] = [];
          if (behind && behind > 0) {
            parts.push(`${behind} commit(s) behind`);
          }
          if (ahead && ahead > 0) {
            parts.push(`${ahead} unpushed commit(s)`);
          }
          const name = path.split(/[/\\]/).pop() ?? path;
          if (parts.length > 0) {
            const message = `${name}: ${parts.join(', ')}`;
            store.showToast(message);
            await maybeNotify('GitLurk', message);
          }

          const prevById = new Map(previousCiRuns.map((run) => [run.id, run]));
          for (const run of ciRuns) {
            if (
              run.conclusion !== 'failure' &&
              run.conclusion !== 'timed_out'
            ) {
              continue;
            }
            const before = prevById.get(run.id);
            if (before && before.conclusion === run.conclusion) continue;
            const title = run.title ? ` (${run.title})` : '';
            const url = run.url ? ` — ${run.url}` : '';
            await maybeNotify(
              'GitLurk CI',
              `${name}: ${run.workflow} failed${title}${url}`,
            );
          }
        }
      }
    } catch (error) {
      store.updateRepoMetrics(path, { isFetching: false });
      throw error;
    }
  },

  async refreshAllRepos(options?: { notify?: boolean }) {
    const repos = [...getStore().repos];
    const concurrency = 3;
    let nextIndex = 0;

    const workers = Array.from(
      { length: Math.min(concurrency, repos.length) },
      async () => {
        while (nextIndex < repos.length) {
          const index = nextIndex;
          nextIndex += 1;
          const repo = repos[index];
          if (!repo) continue;
          try {
            await dispatcher.refreshRepo(repo.path, {
              ...options,
              skipPersist: true,
            });
          } catch {
            // Continue refreshing remaining repos.
          }
        }
      },
    );

    await Promise.all(workers);
    await persistRepos();
  },

  async setBackgroundFetchEnabled(enabled: boolean) {
    getStore().setBackgroundFetchEnabled(enabled);
    await ipcInvoke('app:set-settings', { backgroundFetchEnabled: enabled });
    dispatcher.startBackgroundFetch();
  },

  async setBackgroundFetchIntervalMin(minutes: number) {
    getStore().setBackgroundFetchIntervalMin(minutes);
    await ipcInvoke('app:set-settings', {
      backgroundFetchIntervalMin: minutes,
    });
    dispatcher.startBackgroundFetch();
  },

  async setDesktopNotifications(enabled: boolean) {
    getStore().setDesktopNotifications(enabled);
    await ipcInvoke('app:set-settings', { desktopNotifications: enabled });
  },

  async setNotificationSoundEnabled(enabled: boolean) {
    getStore().setNotificationSoundEnabled(enabled);
    await ipcInvoke('app:set-settings', { notificationSoundEnabled: enabled });
  },

  async setAutoRefreshOnChange(enabled: boolean) {
    getStore().setAutoRefreshOnChange(enabled);
    await ipcInvoke('app:set-settings', { autoRefreshOnChange: enabled });
    await syncRepoWatcher(getStore().activeRepoPath);
  },

  async completeOnboarding() {
    getStore().setOnboardingCompleted(true);
    getStore().setShowOnboarding(false);
    await ipcInvoke('app:set-settings', { onboardingCompleted: true });
  },

  openWhatsNew() {
    getStore().setShowWhatsNew(true);
  },

  async markWhatsNewSeen(version: string) {
    getStore().setShowWhatsNew(false);
    await ipcInvoke('app:set-settings', { lastSeenWhatsNewVersion: version });
  },

  async checkForUpdates(openDialog = true) {
    const store = getStore();
    if (isStoreBuild) {
      store.showToast('Updates are managed by the Microsoft Store');
      return;
    }
    if (openDialog) store.setShowUpdateDialog(true);
    store.setUpdateCheck({ phase: 'checking', error: undefined });
    try {
      const info = await checkForUpdate();
      if (!info) {
        getStore().setUpdateCheck({ phase: 'up-to-date' });
        if (!openDialog) getStore().showToast("You're up to date");
        return;
      }
      getStore().setUpdateCheck({
        phase: 'available',
        version: info.version,
        currentVersion: info.currentVersion,
        notes: info.notes,
        received: 0,
        total: null,
        error: undefined,
      });
    } catch (error) {
      getStore().setUpdateCheck({
        phase: 'error',
        error: error instanceof Error ? error.message : 'Update check failed',
      });
    }
  },

  async installQueuedUpdate() {
    getStore().setUpdateCheck({ phase: 'downloading', received: 0 });
    try {
      await downloadAndInstallUpdate(({ received, total }) => {
        useAppStore.getState().setUpdateCheck({ received, total });
      });
      useAppStore
        .getState()
        .setUpdateCheck({ phase: 'installed', received: undefined });
      getStore().showToast('Update installed — restart GitLurk to apply');
    } catch (error) {
      getStore().setUpdateCheck({
        phase: 'error',
        error:
          error instanceof Error ? error.message : 'Update download failed',
      });
    }
  },

  async exportSettings() {
    try {
      const dir = await ipcInvoke('dialog:save-directory', {
        title: 'Choose folder for settings backup',
      });
      if (!dir) return;
      const { path } = await ipcInvoke('app:export-settings', { dir });
      getStore().showToast(`Settings exported to ${path}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Export failed',
      );
    }
  },

  async exportDiagnostics() {
    try {
      const dir = await ipcInvoke('dialog:save-directory', {
        title: 'Choose folder for diagnostics bundle',
      });
      if (!dir) return;
      const { path } = await ipcInvoke('dev:export-diagnostics', { dir });
      getStore().showToast(`Diagnostics exported to ${path}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Diagnostics export failed',
      );
    }
  },

  async captureScreenshot() {
    try {
      const dir = await ipcInvoke('dialog:save-directory', {
        title: 'Choose folder for screenshot',
      });
      if (!dir) return;
      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .replace('T', '_')
        .slice(0, 19);
      const sep = dir.includes('\\') ? '\\' : '/';
      const base = dir.replace(/[\\/]+$/, '');
      const savePath = `${base}${sep}gitlurk-screenshot-${stamp}.png`;
      await ipcInvoke('screenshot:capture', { savePath });
      getStore().showToast(`Screenshot saved to ${savePath}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Screenshot capture failed',
      );
    }
  },

  async importSettings() {
    try {
      const filePath = await ipcInvoke('dialog:open-file', {
        title: 'Import GitLurk settings backup',
        extensions: ['json'],
      });
      if (!filePath) return;
      await ipcInvoke('app:import-settings', { filePath });
      const [repos, settings, explorerMenu] = await Promise.all([
        ipcInvoke('app:get-repos', {}),
        ipcInvoke('app:get-settings', {}),
        ipcInvoke('app:get-explorer-menu', {}),
      ]);
      applyPersistedState(repos.repos, settings, explorerMenu.enabled);
      await dispatcher.applyTheme(settings.theme);
      const activePath = getStore().activeRepoPath;
      if (activePath && !getStore().repos.some((r) => r.path === activePath)) {
        getStore().setActiveRepo(null);
      }
      await syncRepoWatcher(getStore().activeRepoPath);
      await dispatcher.refreshStatus();
      getStore().showToast('Settings imported');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Import failed',
      );
    }
  },

  setPendingDiscard(pending: import('../stores/ui').UiSlice['pendingDiscard']) {
    getStore().setPendingDiscard(pending);
  },

  requestDiscard(file: string, kind: DiffKind) {
    getStore().setPendingDiscard({ type: 'discard-file', file, kind });
  },

  openDiscover(tab: import('../stores/ui').DiscoverTab = 'feed') {
    getStore().setDiscoverTab(tab);
    getStore().setAppMode('discover');
  },

  async markAllNotificationsRead() {
    const username = getStore().username;
    if (!username) return;
    try {
      const result = await ipcInvoke('github:list-notifications', {
        all: false,
      });
      const unread = result.notifications.filter(
        (n: { unread: boolean }) => n.unread,
      );
      for (const n of unread) {
        await ipcInvoke('github:mark-notification-read', { id: n.id });
      }
      getStore().setUnreadNotifications(0);
      useAppStore.getState().showToast('All notifications marked as read');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Mark all read failed',
      );
    }
  },

  openNotifications() {
    dispatcher.openDiscover('notifications');
  },

  async persistPanelSettings() {
    const s = getStore();
    await ipcInvoke('app:set-settings', {
      sidebarWidth: s.sidebarWidth,
      fileListWidth: s.fileListWidth,
      rightRailWidth: s.rightRailWidth,
      terminalHeight: s.terminalHeight,
    });
  },

  resizeSidebar(delta: number) {
    getStore().setSidebarWidth(getStore().sidebarWidth + delta);
    schedulePanelPersist();
  },

  resizeFileList(delta: number) {
    getStore().setFileListWidth(getStore().fileListWidth + delta);
    schedulePanelPersist();
  },

  resizeRightRail(delta: number) {
    getStore().setRightRailWidth(getStore().rightRailWidth + delta);
    schedulePanelPersist();
  },

  resizeTerminal(delta: number, fromHeight?: number) {
    const base = fromHeight ?? getStore().terminalHeight;
    getStore().setTerminalHeight(base + delta);
  },

  async saveAiSettings(opts: {
    aiProvider: AiProvider;
    aiModel: string;
    kiloBaseUrl: string;
  }) {
    getStore().setAiProvider(opts.aiProvider);
    getStore().setAiModel(opts.aiModel);
    getStore().setKiloBaseUrl(opts.kiloBaseUrl);
    await ipcInvoke('app:set-settings', {
      aiProvider: opts.aiProvider,
      aiModel: opts.aiModel,
      kiloBaseUrl: opts.kiloBaseUrl,
    });
  },

  async setMinimizeToTray(enabled: boolean) {
    getStore().setMinimizeToTray(enabled);
    await ipcInvoke('app:set-settings', { minimizeToTray: enabled });
  },

  async setTerminalShell(shell: 'pwsh' | 'powershell' | 'cmd' | 'custom') {
    getStore().setTerminalShell(shell);
    await ipcInvoke('app:set-settings', { terminalShell: shell });
  },

  async setTerminalShellPath(path: string) {
    getStore().setTerminalShellPath(path);
    await ipcInvoke('app:set-settings', { terminalShellPath: path });
  },

  async setTerminalPwshPath(path: string) {
    getStore().setTerminalPwshPath(path);
    await ipcInvoke('app:set-settings', { terminalPwshPath: path });
  },

  async listRepoDir(relativePath?: string) {
    const repoPath = getStore().activeRepoPath;
    if (!repoPath) return [];
    try {
      const { entries } = await ipcInvoke('fs:list-dir', {
        repoPath,
        relativePath,
      });
      return entries;
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to list directory',
      );
      return [];
    }
  },

  async readRepoFile(relativePath: string) {
    const repoPath = getStore().activeRepoPath;
    if (!repoPath) return null;
    try {
      return await ipcInvoke('fs:read-file', { repoPath, relativePath });
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to read file',
      );
      return null;
    }
  },

  async generateCommitMessage(style?: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    try {
      const { message } = await ipcInvoke('ai:generate-commit-message', {
        path,
        style,
      });
      getStore().setCommitMessage(message);
      getStore().showToast('Commit message generated');
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to generate commit message',
      );
    }
  },

  async askGitHelp(question: string) {
    const trimmed = question.trim();
    if (!trimmed) return null;
    try {
      const { answer } = await ipcInvoke('ai:git-help', { question: trimmed });
      return answer;
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to get git help',
      );
      return null;
    }
  },

  async generatePrDescription(base: string, head: string) {
    const path = getStore().activeRepoPath;
    const baseRef = base.trim();
    const headRef = head.trim();
    if (!path || !baseRef || !headRef || baseRef === headRef) return null;
    try {
      const { description } = await ipcInvoke('ai:generate-pr-description', {
        path,
        base: baseRef,
        head: headRef,
      });
      return description;
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to generate PR description',
      );
      return null;
    }
  },

  async applyTheme(theme: 'light' | 'dark' | 'system') {
    getStore().setTheme(theme);
    await dispatcher.applyAppearance();
    await ipcInvoke('app:set-theme', { theme });
  },

  async applyThemePreset(
    preset: 'github-dark' | 'github-light' | 'dim' | 'high-contrast',
  ) {
    const isLight = preset === 'github-light';
    getStore().setThemePreset(preset);
    getStore().setTheme(isLight ? 'light' : 'dark');
    await ipcInvoke('app:set-settings', {
      themePreset: preset,
      theme: isLight ? 'light' : 'dark',
    });
    await dispatcher.applyAppearance();
  },

  resolveActivePreset():
    'github-dark' | 'github-light' | 'dim' | 'high-contrast' {
    const { theme, themePreset } = getStore();
    const custom = themePreset === 'dim' || themePreset === 'high-contrast';
    if (theme === 'system' && !custom) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'github-dark'
        : 'github-light';
    }
    if (theme === 'light') return 'github-light';
    if (theme === 'dark') {
      if (themePreset === 'github-light') return 'github-dark';
      return themePreset;
    }
    return themePreset;
  },

  async applyAppearance() {
    const preset = dispatcher.resolveActivePreset();
    const resolved =
      preset === 'github-light' ? ('light' as const) : ('dark' as const);

    getStore().setResolvedTheme(resolved);
    document.documentElement.dataset.theme = preset;
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    document.documentElement.classList.toggle('light', resolved === 'light');
  },

  async toggleTheme() {
    const current = getStore().theme;
    const next =
      current === 'system' ? 'dark' : current === 'dark' ? 'light' : 'system';
    getStore().setTheme(next);
    await dispatcher.applyTheme(next);
  },

  async loadCommitTemplate() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    try {
      const result = await ipcInvoke('dev:git-config-get', {
        key: 'commit.template',
        path,
      });
      const templatePath = result.value;
      if (!templatePath) {
        getStore().setCommitTemplate(null);
        return;
      }
      let relativePath = templatePath;
      const repoPath = path.replace(/\\/g, '/');
      const normalizedTemplate = templatePath.replace(/\\/g, '/');
      if (normalizedTemplate.startsWith(repoPath)) {
        relativePath = normalizedTemplate
          .slice(repoPath.length)
          .replace(/^\//, '');
      }
      const file = await dispatcher.readRepoFile(relativePath);
      if (file?.content) {
        getStore().setCommitTemplate(file.content);
      } else {
        getStore().setCommitTemplate(null);
      }
    } catch {
      getStore().setCommitTemplate(null);
    }
  },

  async setHotkeys(hotkeys: {
    hotkeyShowApp?: string;
    hotkeyCommandPalette?: string;
  }) {
    if (hotkeys.hotkeyShowApp) {
      getStore().setHotkeyShowApp(hotkeys.hotkeyShowApp);
    }
    if (hotkeys.hotkeyCommandPalette) {
      getStore().setHotkeyCommandPalette(hotkeys.hotkeyCommandPalette);
    }
    await ipcInvoke('app:set-settings', {
      hotkeyShowApp: hotkeys.hotkeyShowApp,
      hotkeyCommandPalette: hotkeys.hotkeyCommandPalette,
    });
  },

  async openRepoPath(path: string) {
    const target = path.trim();
    if (!target) return;
    try {
      const { isRepo } = await ipcInvoke('git:is-repo', { path: target });
      if (!isRepo) {
        getStore().setError('Selected folder is not a Git repository');
        return;
      }

      getStore().addRepo(target);
      await persistRepos();
      await syncRepoWatcher(target);
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
      await dispatcher.refreshPullRequests();
      await dispatcher.refreshIssues();
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Could not open the selected path',
      );
    }
  },

  async openLocalRepo() {
    const path = await ipcInvoke('dialog:open-directory', {
      title: 'Open Git Repository',
    });
    if (!path) return;
    await dispatcher.openRepoPath(path);
  },

  async cloneRepo(
    url: string,
    dir: string,
    options?: { recurseSubmodules?: boolean; depth?: number },
  ) {
    await dispatcher.doClone(url, dir, options);
  },

  rememberCloneDir(targetPath: string) {
    const cut = Math.max(
      targetPath.lastIndexOf('\\'),
      targetPath.lastIndexOf('/'),
    );
    if (cut <= 0) return;
    persistDefaultCloneDir(targetPath.slice(0, cut));
  },

  async forkAndClone(
    url: string,
    dir: string,
    options?: { recurseSubmodules?: boolean; depth?: number },
  ) {
    const parsed = parseGitHubRemoteUrl(url.trim());
    if (!parsed) {
      getStore().setError('Could not parse a GitHub repository URL');
      return;
    }

    const username = getStore().username;
    if (!username) {
      getStore().setError('Sign in to GitHub before forking');
      return;
    }

    // Forking your own repository is not possible on GitHub — skip the
    // fork call and just clone the repo as-is.
    if (parsed.owner.toLowerCase() !== username.toLowerCase()) {
      getStore().setGitOpLoading(true);
      getStore().setError(null);
      try {
        await ipcInvoke('dev:gh-repo-fork', {
          repo: `${parsed.owner}/${parsed.repo}`,
          clone: false,
        });
      } catch (error) {
        getStore().setGitOpLoading(false);
        getStore().setError(
          error instanceof Error ? error.message : 'Fork failed',
        );
        return;
      }
      getStore().setGitOpLoading(false);
    }

    let forkUrl: string;
    if (url.trim().startsWith('git@')) {
      forkUrl = `git@github.com:${username}/${parsed.repo}.git`;
    } else {
      forkUrl = `https://github.com/${username}/${parsed.repo}.git`;
    }

    await dispatcher.doClone(forkUrl, dir, options, url.trim());
  },

  async doClone(
    url: string,
    dir: string,
    options?: { recurseSubmodules?: boolean; depth?: number },
    upstreamUrl?: string,
  ) {
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const { path } = await ipcInvoke('git:clone', {
        url,
        dir,
        recurseSubmodules: options?.recurseSubmodules,
        depth: options?.depth,
      });
      persistDefaultCloneDir(path);
      if (upstreamUrl) {
        try {
          await ipcInvoke('git:remote-add', {
            path,
            name: 'upstream',
            url: upstreamUrl,
          });
        } catch {
          // Upstream remote is a convenience — never fail the clone over it.
        }
      }
      getStore().addRepo(path);
      await persistRepos();
      getStore().setShowCloneDialog(false);
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
      await dispatcher.refreshPullRequests();
      await dispatcher.refreshIssues();
      getStore().showToast('Repository cloned successfully');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Clone failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async selectRepo(path: string) {
    getStore().setActiveRepo(path);
    getStore().touchRepo(path);
    getStore().clearBlame();
    getStore().clearCompare();
    getStore().setCommitLogFile(null);
    getStore().setCommitLogAllBranches(false);
    getStore().setSelectedCommitSha(null);
    getStore().setCommitDiff(null);
    getStore().setIssues([]);
    getStore().setIssueListState('open');
    await persistRepos();
    await syncRepoWatcher(path);
    await dispatcher.refreshStatus();
    await dispatcher.refreshBranches();
    await dispatcher.refreshPullRequests();
    await dispatcher.refreshIssues();
    await dispatcher.refreshStashes();
    await dispatcher.refreshTags();
    await dispatcher.refreshCommitLog();
  },

  async refreshStatus() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    if (refreshInFlight > 0) {
      pendingRefreshAfterInFlight = true;
      return;
    }

    refreshInFlight += 1;
    getStore().setGitOpLoading(true);
    try {
      const status = await ipcInvoke('git:status', { path });
      getStore().setStatus(status);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to get status',
      );
    } finally {
      refreshInFlight -= 1;
      getStore().setGitOpLoading(false);
      if (pendingRefreshAfterInFlight && refreshInFlight === 0) {
        pendingRefreshAfterInFlight = false;
        void dispatcher.refreshStatus();
      }
    }
  },

  async refreshBranches() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    const { branches, current } = await ipcInvoke('git:branch-list', { path });
    getStore().setBranches(branches, current);
  },

  async commit(options?: { skipSecretScan?: boolean }) {
    const path = getStore().activeRepoPath;
    const message = getStore().commitMessage.trim();
    if (!path || !message) return;

    getStore().setGitOpLoading(true);
    try {
      if (!options?.skipSecretScan) {
        if (await pauseIfStagedSecrets(path, { type: 'commit' })) {
          return;
        }
      }
      getStore().clearPendingSecretScan();
      await ipcInvoke('git:commit', { path, message });
      getStore().setCommitMessage('');
      await dispatcher.refreshStatus();
      getStore().showToast('Commit created');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Commit failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async pull() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:pull', { path });
      await dispatcher.refreshStatus();
      getStore().showToast('Pull completed');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Pull failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async push() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:push', { path });
      getStore().showToast('Push completed');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Push failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async pullActiveRepo() {
    await dispatcher.pull();
  },

  async createBranch(name: string) {
    const path = getStore().activeRepoPath;
    if (!path || !name.trim()) return;

    await ipcInvoke('git:branch-create', { path, name: name.trim() });
    await dispatcher.refreshBranches();
    getStore().showToast(`Branch ${name} created`);
  },

  async renameBranch(oldName: string, newName: string) {
    const path = getStore().activeRepoPath;
    const from = oldName.trim();
    const to = newName.trim();
    if (!path || !from || !to) return;
    getStore().setGitOpLoading(true);
    try {
      const result = await ipcInvoke('git:branch-rename', {
        path,
        oldName: from,
        newName: to,
      });
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
      getStore().showToast(`Renamed ${from} → ${result.name}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Rename branch failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async listRemotes() {
    const path = getStore().activeRepoPath;
    if (!path) {
      return [] as Array<{
        name: string;
        fetchUrl: string;
        pushUrl: string;
      }>;
    }
    const result = await ipcInvoke('git:remote-list', { path });
    return result.remotes;
  },

  async addRemote(name: string, url: string) {
    const path = getStore().activeRepoPath;
    const remoteName = name.trim();
    const remoteUrl = url.trim();
    if (!path || !remoteName || !remoteUrl) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:remote-add', {
        path,
        name: remoteName,
        url: remoteUrl,
      });
      getStore().showToast(`Added remote ${remoteName}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Add remote failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async removeRemote(name: string) {
    const path = getStore().activeRepoPath;
    const remoteName = name.trim();
    if (!path || !remoteName) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:remote-remove', { path, name: remoteName });
      getStore().showToast(`Removed remote ${remoteName}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Remove remote failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async setRemoteUrl(name: string, url: string) {
    const path = getStore().activeRepoPath;
    const remoteName = name.trim();
    const remoteUrl = url.trim();
    if (!path || !remoteName || !remoteUrl) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:remote-set-url', {
        path,
        name: remoteName,
        url: remoteUrl,
      });
      getStore().showToast(`Updated URL for ${remoteName}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Set remote URL failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async checkoutBranch(name: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;

    await ipcInvoke('git:branch-checkout', { path, name });
    await dispatcher.refreshStatus();
    await dispatcher.refreshBranches();
    getStore().showToast(`Switched to ${name}`);
  },

  async loadBranchCleanupCandidates() {
    const path = getStore().activeRepoPath;
    if (!path) {
      return { current: '', merged: [] as string[], stale: [] as string[] };
    }
    return ipcInvoke('git:branch-cleanup-candidates', { path });
  },

  async deleteBranch(name: string, options?: { force?: boolean }) {
    const path = getStore().activeRepoPath;
    if (!path || !name.trim()) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:branch-delete', {
        path,
        name: name.trim(),
        force: options?.force,
      });
      await dispatcher.refreshBranches();
      getStore().showToast(`Deleted branch ${name.trim()}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Delete branch failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async deleteBranches(names: string[], options?: { force?: boolean }) {
    const path = getStore().activeRepoPath;
    if (!path || names.length === 0) return;
    getStore().setGitOpLoading(true);
    const deleted: string[] = [];
    try {
      for (const name of names) {
        const trimmed = name.trim();
        if (!trimmed) continue;
        await ipcInvoke('git:branch-delete', {
          path,
          name: trimmed,
          force: options?.force,
        });
        deleted.push(trimmed);
      }
      await dispatcher.refreshBranches();
      getStore().showToast(
        deleted.length === 1
          ? `Deleted branch ${deleted[0]}`
          : `Deleted ${deleted.length} branches`,
      );
    } catch (error) {
      await dispatcher.refreshBranches();
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Delete branches failed (some may have been removed)',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async refreshPullRequests() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    try {
      const { url: originResult } = await ipcInvoke('git:get-remote-origin', {
        path,
      });
      if (!originResult) {
        getStore().setPulls([]);
        return;
      }

      const parsed = parseGitHubRemoteUrl(originResult);
      if (!parsed) {
        getStore().setPulls([]);
        return;
      }

      const { pulls } = await ipcInvoke('github:list-prs', parsed);
      getStore().setPulls(pulls);
    } catch {
      getStore().setPulls([]);
    }
  },

  async refreshIssues() {
    const path = getStore().activeRepoPath;
    if (!path) return;

    try {
      const { url: originResult } = await ipcInvoke('git:get-remote-origin', {
        path,
      });
      if (!originResult) {
        getStore().setIssues([]);
        return;
      }

      const parsed = parseGitHubRemoteUrl(originResult);
      if (!parsed) {
        getStore().setIssues([]);
        return;
      }

      const state = getStore().issueListState;
      const { issues } = await ipcInvoke('github:list-issues', {
        ...parsed,
        state,
      });
      getStore().setIssues(issues);
    } catch {
      getStore().setIssues([]);
    }
  },

  async setIssueListState(state: 'open' | 'closed') {
    getStore().setIssueListState(state);
    await dispatcher.refreshIssues();
  },

  async listRepoLabels(): Promise<
    Array<{ name: string; color: string; description: string }>
  > {
    const path = getStore().activeRepoPath;
    if (!path) return [];
    try {
      const { url } = await ipcInvoke('git:get-remote-origin', { path });
      if (!url) return [];
      const parsed = parseGitHubRemoteUrl(url);
      if (!parsed) return [];
      const result = await ipcInvoke('github:list-labels', parsed);
      return result.labels;
    } catch {
      return [];
    }
  },

  async createIssue(input: {
    title: string;
    body?: string;
    labels?: string[];
  }) {
    const path = getStore().activeRepoPath;
    if (!path) {
      getStore().setError('No active repository');
      return null;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const { url } = await ipcInvoke('git:get-remote-origin', { path });
      if (!url) {
        throw new Error('No GitHub remote configured');
      }
      const parsed = parseGitHubRemoteUrl(url);
      if (!parsed) {
        throw new Error('Remote is not a GitHub repository');
      }
      const issue = await ipcInvoke('github:create-issue', {
        owner: parsed.owner,
        repo: parsed.repo,
        title: input.title,
        body: input.body,
        labels: input.labels,
      });
      getStore().setShowCreateIssueDialog(false);
      getStore().showToast(`Created issue #${issue.number}`);
      if (getStore().issueListState !== 'open') {
        getStore().setIssueListState('open');
      }
      await dispatcher.refreshIssues();
      return issue;
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to create issue',
      );
      return null;
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async updateIssue(input: {
    number: number;
    state?: 'open' | 'closed';
    labels?: string[];
  }) {
    const path = getStore().activeRepoPath;
    if (!path) {
      getStore().setError('No active repository');
      return;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const { url } = await ipcInvoke('git:get-remote-origin', { path });
      if (!url) {
        throw new Error('No GitHub remote configured');
      }
      const parsed = parseGitHubRemoteUrl(url);
      if (!parsed) {
        throw new Error('Remote is not a GitHub repository');
      }
      const result = await ipcInvoke('github:update-issue', {
        owner: parsed.owner,
        repo: parsed.repo,
        number: input.number,
        state: input.state,
        labels: input.labels,
      });
      const toast = input.labels
        ? `Updated labels on issue #${result.number}`
        : input.state === 'closed'
          ? `Closed issue #${result.number}`
          : `Reopened issue #${result.number}`;
      getStore().showToast(toast);
      await dispatcher.refreshIssues();
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to update issue',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async loadActiveForkContext(): Promise<{
    origin: { owner: string; repo: string } | null;
    remotes: Array<{ name: string; fetchUrl: string; pushUrl: string }>;
    repoInfo: {
      fork: boolean;
      parentOwner: string | null;
      parentRepo: string | null;
    } | null;
    repoInfoError: boolean;
  }> {
    const path = getStore().activeRepoPath;
    if (!path) {
      return {
        origin: null,
        remotes: [],
        repoInfo: null,
        repoInfoError: false,
      };
    }
    const [{ url }, { remotes }] = await Promise.all([
      ipcInvoke('git:get-remote-origin', { path }),
      ipcInvoke('git:remote-list', { path }),
    ]);
    const origin = url ? parseGitHubRemoteUrl(url) : null;
    const mapped = remotes.map((remote) => ({
      name: remote.name,
      fetchUrl: remote.fetchUrl,
      pushUrl: remote.pushUrl,
    }));
    if (!origin) {
      return {
        origin: null,
        remotes: mapped,
        repoInfo: null,
        repoInfoError: false,
      };
    }
    try {
      const info = await ipcInvoke('github:get-repo', origin);
      return {
        origin,
        remotes: mapped,
        repoInfo: {
          fork: info.fork,
          parentOwner: info.parentOwner,
          parentRepo: info.parentRepo,
        },
        repoInfoError: false,
      };
    } catch {
      return {
        origin,
        remotes: mapped,
        repoInfo: null,
        repoInfoError: true,
      };
    }
  },

  async resolveActivePullRequestTarget(
    branch: string,
  ): Promise<PullRequestTarget> {
    const ctx = await dispatcher.loadActiveForkContext();
    return resolvePullRequestTarget({
      origin: ctx.origin,
      remotes: ctx.remotes,
      branch,
      repoInfo: ctx.repoInfo,
    });
  },

  async listForks(): Promise<{
    owner: string;
    repo: string;
    forks: Array<{
      fullName: string;
      owner: string;
      name: string;
      url: string;
      cloneUrl: string;
      defaultBranch: string;
      private: boolean;
      updatedAt: string;
    }>;
  } | null> {
    if (!getStore().username) {
      getStore().setError('Sign in to GitHub to list forks');
      return null;
    }
    try {
      const ctx = await dispatcher.loadActiveForkContext();
      const parent = resolveForkListRepo({
        origin: ctx.origin,
        remotes: ctx.remotes,
        repoInfo: ctx.repoInfo,
      });
      if (!parent) {
        throw new Error('No GitHub remote configured');
      }
      const { forks } = await ipcInvoke('github:list-forks', {
        owner: parent.owner,
        repo: parent.repo,
        limit: 100,
      });
      const username = getStore().username?.toLowerCase() ?? '';
      const origin = ctx.origin;
      const listed = [...forks];
      if (
        origin &&
        username &&
        origin.owner.toLowerCase() === username &&
        (origin.owner.toLowerCase() !== parent.owner.toLowerCase() ||
          origin.repo.toLowerCase() !== parent.repo.toLowerCase()) &&
        !listed.some(
          (fork) =>
            fork.owner.toLowerCase() === origin.owner.toLowerCase() &&
            fork.name.toLowerCase() === origin.repo.toLowerCase(),
        )
      ) {
        listed.unshift({
          fullName: `${origin.owner}/${origin.repo}`,
          owner: origin.owner,
          name: origin.repo,
          url: `https://github.com/${origin.owner}/${origin.repo}`,
          cloneUrl: `https://github.com/${origin.owner}/${origin.repo}.git`,
          defaultBranch: 'main',
          private: false,
          updatedAt: '',
        });
      }
      return { owner: parent.owner, repo: parent.repo, forks: listed };
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to list forks',
      );
      return null;
    }
  },

  async createPullRequest(input: {
    title: string;
    body?: string;
    head: string;
    base: string;
    draft?: boolean;
    reviewers?: string[];
    labels?: string[];
  }) {
    const path = getStore().activeRepoPath;
    if (!path) {
      getStore().setError('No active repository');
      return null;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const target = await dispatcher.resolveActivePullRequestTarget(
        input.head,
      );
      const pr = await ipcInvoke('github:create-pr', {
        owner: target.owner,
        repo: target.repo,
        title: input.title,
        body: input.body,
        head: target.head,
        base: input.base,
        draft: input.draft,
      });
      const reviewers = (input.reviewers ?? [])
        .map((r) => r.trim())
        .filter(Boolean);
      const labels = (input.labels ?? []).map((l) => l.trim()).filter(Boolean);
      if (reviewers.length > 0) {
        await ipcInvoke('github:request-reviewers', {
          owner: target.owner,
          repo: target.repo,
          number: pr.number,
          reviewers,
        });
      }
      if (labels.length > 0) {
        await ipcInvoke('github:set-pr-labels', {
          owner: target.owner,
          repo: target.repo,
          number: pr.number,
          labels,
        });
      }
      getStore().setShowCreatePrDialog(false);
      getStore().showToast(
        target.fromFork
          ? `Created PR #${pr.number} on ${target.owner}/${target.repo}`
          : `Created PR #${pr.number}`,
      );
      await dispatcher.refreshPullRequests();
      await dispatcher.openPullRequest(pr.number, target.owner, target.repo);
      return pr;
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to create pull request',
      );
      return null;
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async resolveActiveGitHubRepo(): Promise<{
    owner: string;
    repo: string;
  } | null> {
    const path = getStore().activeRepoPath;
    if (!path) return null;
    try {
      const { url } = await ipcInvoke('git:get-remote-origin', { path });
      if (!url) return null;
      return parseGitHubRemoteUrl(url);
    } catch {
      return null;
    }
  },

  async findLocalRepoForGitHub(
    owner: string,
    repo: string,
  ): Promise<string | null> {
    const target = `${owner}/${repo}`.toLowerCase();
    const repos = getStore().repos;
    for (const r of repos) {
      try {
        const { url } = await ipcInvoke('git:get-remote-origin', {
          path: r.path,
        });
        const parsed = url ? parseGitHubRemoteUrl(url) : null;
        if (
          parsed &&
          `${parsed.owner}/${parsed.repo}`.toLowerCase() === target
        ) {
          return r.path;
        }
      } catch {
        // skip repos without a readable origin
      }
    }
    return null;
  },

  async openPullRequest(number: number, owner?: string, repo?: string) {
    let resolvedOwner = owner;
    let resolvedRepo = repo;
    if (!resolvedOwner || !resolvedRepo) {
      const parsed = await dispatcher.resolveActiveGitHubRepo();
      if (!parsed) {
        getStore().setError('No GitHub remote configured for this repository');
        return;
      }
      resolvedOwner = parsed.owner;
      resolvedRepo = parsed.repo;
    }

    getStore().setActivePull(number, resolvedOwner, resolvedRepo);
    getStore().setAppMode('workspace');
    getStore().setWorkspaceTab('pull-request');
    await dispatcher.refreshPullRequestDetail();
  },

  closePullRequestDetail() {
    getStore().clearPullDetail();
    if (getStore().workspaceTab === 'pull-request') {
      getStore().setWorkspaceTab('changes');
    }
  },

  async refreshPullRequestDetail() {
    const store = getStore();
    const number = store.activePullNumber;
    const owner = store.activePullOwner;
    const repo = store.activePullRepo;
    if (number == null || !owner || !repo) return;

    store.setPullDetailLoading(true);
    store.setError(null);
    try {
      const [detail, filesResult, reviewsResult, commentsResult, runsResult] =
        await Promise.all([
          ipcInvoke('github:get-pr', { owner, repo, number }),
          ipcInvoke('github:pr-files', { owner, repo, number }),
          ipcInvoke('github:list-reviews', { owner, repo, number }),
          ipcInvoke('github:list-review-comments', { owner, repo, number }),
          ipcInvoke('github:list-runs', { owner, repo, limit: 30 }),
        ]);
      const headSha = detail.head.sha.toLowerCase();
      const matchingRuns = runsResult.runs.filter(
        (r) =>
          r.headSha &&
          (r.headSha.toLowerCase() === headSha ||
            r.headSha.toLowerCase().startsWith(headSha.slice(0, 7))),
      );
      store.setPullDetail(detail);
      store.setPullFiles(filesResult.files);
      store.setPullReviews(reviewsResult.reviews);
      store.setPullReviewComments(commentsResult.comments);
      store.setPullChecks(
        matchingRuns.length > 0 ? matchingRuns : runsResult.runs.slice(0, 5),
      );
      store.setPullRawDiff(null);
      const selected = store.pullSelectedFile;
      if (selected && !filesResult.files.some((f) => f.filename === selected)) {
        store.setPullSelectedFile(filesResult.files[0]?.filename ?? null);
      } else if (!selected && filesResult.files[0]) {
        store.setPullSelectedFile(filesResult.files[0].filename);
      }
      if (store.pullShowRawDiff) {
        await dispatcher.loadPullRequestRawDiff(true);
      }
    } catch (error) {
      store.setError(
        error instanceof Error ? error.message : 'Failed to load pull request',
      );
    } finally {
      store.setPullDetailLoading(false);
    }
  },

  async loadPullRequestRawDiff(force = false) {
    const store = getStore();
    const number = store.activePullNumber;
    const owner = store.activePullOwner;
    const repo = store.activePullRepo;
    if (number == null || !owner || !repo) {
      store.setError('Open a pull request first');
      return;
    }
    if (!force && store.pullRawDiff != null) return;
    store.setPullRawDiffLoading(true);
    store.setError(null);
    try {
      const { diff } = await ipcInvoke('github:pr-diff', {
        owner,
        repo,
        number,
      });
      store.setPullRawDiff(diff);
    } catch (error) {
      store.setError(
        error instanceof Error
          ? error.message
          : 'Failed to load unified PR diff',
      );
    } finally {
      store.setPullRawDiffLoading(false);
    }
  },

  async setPullShowRawDiff(show: boolean) {
    getStore().setPullShowRawDiff(show);
    if (show) {
      await dispatcher.loadPullRequestRawDiff();
    }
  },

  async checkoutPullRequestBranch() {
    const path = getStore().activeRepoPath;
    const detail = getStore().pullDetail;
    const owner = getStore().activePullOwner;
    const repo = getStore().activePullRepo;
    if (!path || !detail || !owner || !repo) {
      getStore().setError('Open a pull request first');
      return;
    }

    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const { url: originUrl } = await ipcInvoke('git:get-remote-origin', {
        path,
      });
      const origin = originUrl ? parseGitHubRemoteUrl(originUrl) : null;
      if (
        !origin ||
        origin.owner.toLowerCase() !== owner.toLowerCase() ||
        origin.repo.toLowerCase() !== repo.toLowerCase()
      ) {
        throw new Error(
          `Active folder is not ${owner}/${repo}. Open that repository first.`,
        );
      }

      const headRef = detail.head.ref;
      if (!detail.head.isFork) {
        await ipcInvoke('git:fetch', {
          path,
          remote: 'origin',
          refspec: headRef,
        });
        await ipcInvoke('git:branch-checkout', {
          path,
          name: headRef,
          startPoint: `origin/${headRef}`,
        });
      } else {
        const remoteName = detail.head.owner
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, '-');
        try {
          await ipcInvoke('git:remote-add', {
            path,
            name: remoteName,
            url: detail.head.cloneUrl,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          if (!/already exists/i.test(message)) {
            throw error;
          }
        }
        await ipcInvoke('git:fetch', {
          path,
          remote: remoteName,
          refspec: headRef,
        });
        await ipcInvoke('git:branch-checkout', {
          path,
          name: headRef,
          startPoint: `${remoteName}/${headRef}`,
        });
      }
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
      getStore().showToast(`Checked out ${headRef}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to check out pull request branch',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async submitPullRequestReview(input: {
    event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
    body?: string;
    comments?: Array<{
      path: string;
      body: string;
      line: number;
      side: 'LEFT' | 'RIGHT';
      subjectType?: 'line' | 'file';
      startLine?: number;
      startSide?: 'LEFT' | 'RIGHT';
    }>;
  }) {
    const number = getStore().activePullNumber;
    const owner = getStore().activePullOwner;
    const repo = getStore().activePullRepo;
    const commitId = getStore().pullDetail?.head.sha;
    if (number == null || !owner || !repo) {
      getStore().setError('Open a pull request first');
      return;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      await ipcInvoke('github:submit-review', {
        owner,
        repo,
        number,
        body: input.body,
        event: input.event,
        commitId,
        comments: input.comments,
      });
      const label =
        input.event === 'APPROVE'
          ? 'Approved'
          : input.event === 'REQUEST_CHANGES'
            ? 'Requested changes'
            : input.comments && input.comments.length > 0
              ? 'Posted line comment'
              : 'Commented';
      getStore().showToast(`${label} on PR #${number}`);
      await dispatcher.refreshPullRequestDetail();
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to submit review',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async mergePullRequest(input: {
    mergeMethod: 'merge' | 'squash' | 'rebase';
    commitTitle?: string;
    commitMessage?: string;
  }) {
    const number = getStore().activePullNumber;
    const owner = getStore().activePullOwner;
    const repo = getStore().activePullRepo;
    const detail = getStore().pullDetail;
    if (number == null || !owner || !repo || !detail) {
      getStore().setError('Open a pull request first');
      return;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const result = await ipcInvoke('github:merge-pr', {
        owner,
        repo,
        number,
        mergeMethod: input.mergeMethod,
        commitTitle: input.commitTitle,
        commitMessage: input.commitMessage,
        sha: detail.head.sha,
      });
      getStore().showToast(
        result.message || `Merged PR #${number} (${result.sha.slice(0, 7)})`,
      );
      await dispatcher.refreshPullRequestDetail();
      await dispatcher.refreshPullRequests();
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
    } catch (error) {
      getStore().setError(
        formatPullActionError(error, 'Failed to merge pull request'),
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async updatePullRequest(input: {
    state?: 'open' | 'closed';
    draft?: boolean;
  }) {
    const number = getStore().activePullNumber;
    const owner = getStore().activePullOwner;
    const repo = getStore().activePullRepo;
    if (number == null || !owner || !repo) {
      getStore().setError('Open a pull request first');
      return;
    }
    if (input.state == null && input.draft == null) {
      getStore().setError('Nothing to update on the pull request');
      return;
    }
    getStore().setGitOpLoading(true);
    getStore().setError(null);
    try {
      const result = await ipcInvoke('github:update-pr', {
        owner,
        repo,
        number,
        state: input.state,
        draft: input.draft,
      });
      let toast = `Updated PR #${result.number}`;
      if (input.state === 'closed') toast = `Closed PR #${result.number}`;
      else if (input.state === 'open') toast = `Reopened PR #${result.number}`;
      else if (input.draft === false)
        toast = `Marked PR #${result.number} ready for review`;
      getStore().showToast(toast);
      await dispatcher.refreshPullRequestDetail();
      await dispatcher.refreshPullRequests();
    } catch (error) {
      getStore().setError(
        formatPullActionError(error, 'Failed to update pull request'),
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async openNotification(notification: {
    id: string;
    url: string;
    subjectType: string;
    unread: boolean;
    repo: string;
  }) {
    const isPull =
      notification.subjectType.toLowerCase() === 'pullrequest' ||
      /\/pull\/\d+/i.test(notification.url);
    if (!isPull) {
      await ipcInvoke('shell:open-external', { url: notification.url });
      if (notification.unread) {
        try {
          await ipcInvoke('github:mark-notification-read', {
            id: notification.id,
          });
        } catch {
          // ignore mark-read failures when opening externally
        }
      }
      return;
    }

    const parsed =
      parseGitHubPullUrl(notification.url) ??
      (() => {
        const remote = parseGitHubRemoteUrl(notification.repo);
        const match = notification.url.match(/\/pull\/(\d+)/i);
        if (!remote || !match) return null;
        return {
          owner: remote.owner,
          repo: remote.repo,
          number: Number(match[1]),
        };
      })();

    if (!parsed) {
      await ipcInvoke('shell:open-external', { url: notification.url });
      return;
    }

    const localPath = await dispatcher.findLocalRepoForGitHub(
      parsed.owner,
      parsed.repo,
    );
    if (localPath) {
      if (getStore().activeRepoPath !== localPath) {
        await dispatcher.selectRepo(localPath);
      }
      await dispatcher.openPullRequest(
        parsed.number,
        parsed.owner,
        parsed.repo,
      );
    } else {
      getStore().showToast(
        `No local clone of ${parsed.owner}/${parsed.repo}; opening on GitHub`,
      );
      await ipcInvoke('shell:open-external', { url: notification.url });
    }

    if (notification.unread) {
      try {
        await ipcInvoke('github:mark-notification-read', {
          id: notification.id,
        });
        const unread = Math.max(0, getStore().unreadNotifications - 1);
        getStore().setUnreadNotifications(unread);
      } catch {
        // ignore
      }
    }
  },

  async signInGitHub() {
    githubSignInCancelled = false;
    getStore().setAuthenticating(true);
    getStore().setError(null);
    try {
      const device = await ipcInvoke('auth:github-device-start', {});
      getStore().setAuthDialog({
        userCode: device.userCode,
        verificationUri: device.verificationUri,
        status: 'Waiting for authorization…',
      });
      await ipcInvoke('shell:open-external', {
        url: device.verificationUri,
      });

      const deadline = Date.now() + device.expiresIn * 1000;
      let intervalMs = device.interval * 1000;
      while (Date.now() < deadline) {
        if (githubSignInCancelled) {
          getStore().setAuthDialogStatus('Cancelled');
          return;
        }
        await new Promise((r) => setTimeout(r, intervalMs));
        if (githubSignInCancelled) {
          return;
        }
        const result = await ipcInvoke('auth:github-device-poll', {
          deviceCode: device.deviceCode,
        });
        if (result.success) {
          const auth = await ipcInvoke('auth:get-token', {});
          getStore().setAuth(auth.username);
          getStore().setAuthDialog(null);
          getStore().showToast(`Signed in as ${auth.username ?? 'user'}`);
          dispatcher.startNotificationPolling();
          await dispatcher.refreshPullRequests();
          return;
        }
        if (result.slowDown) {
          intervalMs += 5000;
          getStore().setAuthDialogStatus(
            'GitHub asked to slow down — retrying…',
          );
        } else {
          getStore().setAuthDialogStatus('Waiting for authorization…');
        }
        if (result.error) {
          throw new Error(result.error);
        }
      }
      throw new Error('Device authorization timed out');
    } catch (error) {
      getStore().setAuthDialog(null);
      getStore().setError(
        error instanceof Error ? error.message : 'Sign in failed',
      );
    } finally {
      getStore().setAuthenticating(false);
      if (githubSignInCancelled) {
        getStore().setAuthDialog(null);
      }
    }
  },

  cancelGitHubSignIn() {
    githubSignInCancelled = true;
    getStore().setAuthDialog(null);
    getStore().setAuthenticating(false);
  },

  async openExternal(url: string) {
    await ipcInvoke('shell:open-external', { url });
  },

  async signOut() {
    await ipcInvoke('auth:logout', {});
    getStore().setAuth(null);
    getStore().setUnreadNotifications(0);
  },

  async setExplorerMenu(enabled: boolean) {
    try {
      await ipcInvoke('app:set-explorer-menu', { enabled });
      getStore().setExplorerMenuEnabled(enabled);
      getStore().showToast(
        enabled
          ? 'Explorer context menu enabled'
          : 'Explorer context menu disabled',
      );
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to update Explorer menu (admin rights may be required)',
      );
    }
  },

  async loadFileDiff(file: string, kind: import('../stores/git-ops').DiffKind) {
    const path = getStore().activeRepoPath;
    if (!path) return;

    getStore().clearBlame();
    getStore().clearCompare();
    getStore().setSelectedFile(file, kind);
    getStore().setDiffLoading(true);
    getStore().setFileDiff(null);
    try {
      const diff = await ipcInvoke('git:diff', {
        path,
        file,
        kind,
        ignoreWhitespace: getStore().diffIgnoreWhitespace,
      });
      getStore().setFileDiff(diff);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to load diff',
      );
    } finally {
      getStore().setDiffLoading(false);
    }
  },

  async setDiffIgnoreWhitespace(ignore: boolean) {
    const { selectedFile, diffKind } = getStore();
    getStore().setDiffIgnoreWhitespace(ignore);
    if (selectedFile && diffKind) {
      await dispatcher.loadFileDiff(selectedFile, diffKind);
    }
  },

  async installPlugin(id: string) {
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('plugins:install', { id });
      getStore().showToast(`Installed plugin ${id}`);
      getStore().setShowPlugins(true);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Plugin install failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async invokePlugin(id: string, method: string) {
    try {
      const repoPath = getStore().activeRepoPath ?? '';
      const { result } = await ipcInvoke('plugins:invoke', {
        id,
        method,
        params: { repoPath },
      });
      getStore().showToast(result || 'Plugin invoked');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Plugin invoke failed',
      );
    }
  },

  async openTerminal() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    await dispatcher.openTerminalAt(path);
  },

  async openTerminalAt(path: string) {
    await ipcInvoke('shell:open-terminal', { path });
  },

  async copyPathToClipboard(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      getStore().showToast('Path copied');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to copy path',
      );
    }
  },

  async revealInExplorer(path: string) {
    try {
      await ipcInvoke('shell:reveal-in-explorer', { path });
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to open Explorer',
      );
    }
  },

  async runExternalTool(tool: ExternalTool, path: string) {
    try {
      await ipcInvoke('shell:run-tool', {
        path,
        command: tool.command,
        args: tool.args,
        kind: tool.kind,
      });
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : `Failed to run ${tool.label}`,
      );
    }
  },

  async runExternalToolById(toolId: string, path: string) {
    const tool = getStore().externalTools.find((t) => t.id === toolId);
    if (!tool) {
      getStore().setError('Unknown external tool');
      return;
    }
    await dispatcher.runExternalTool(tool, path);
  },

  async setExternalTools(tools: ExternalTool[]) {
    getStore().setExternalTools(tools);
    await ipcInvoke('app:set-settings', { externalTools: tools });
  },

  /** Apply a git difftool/mergetool preset (global scope) and enable matching ExternalTool. */
  async applyDiffMergePreset(presetId: string) {
    const preset = findDiffMergePreset(presetId);
    if (!preset) {
      getStore().setError('Unknown diff/merge preset');
      return;
    }
    try {
      getStore().setGitOpLoading(true);
      for (const entry of preset.gitConfig) {
        await ipcInvoke('dev:git-config-set', {
          key: entry.key,
          value: entry.value,
          scope: 'global',
        });
      }
      if (preset.externalToolId) {
        const tools = getStore().externalTools.map((t) =>
          t.id === preset.externalToolId ? { ...t, enabled: true } : t,
        );
        await dispatcher.setExternalTools(tools);
      }
      getStore().showToast(`Applied ${preset.label} as git diff/merge tool`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : `Failed to apply ${preset.label} preset`,
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async openRepoOnGitHub(path: string) {
    try {
      const { url: origin } = await ipcInvoke('git:get-remote-origin', {
        path,
      });
      if (!origin) {
        getStore().showToast('No remote origin configured');
        return;
      }
      const parsed = parseGitHubRemoteUrl(origin);
      if (!parsed) {
        getStore().showToast('Remote is not a GitHub repository');
        return;
      }
      await ipcInvoke('shell:open-external', {
        url: `https://github.com/${parsed.owner}/${parsed.repo}`,
      });
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to open GitHub',
      );
    }
  },

  async watchCiRun(path: string, runId?: string) {
    const store = getStore();
    store.setGhRunWatchPath(path);
    store.clearGhRunWatchLog();
    store.setGhRunWatchRunning(true);
    store.setShowGhRunWatch(true);
    void dispatcher.loadCiRunView(path, runId);
    try {
      const version = await ipcInvoke('dev:gh-version', {});
      if (!version.installed) {
        store.setGhRunWatchRunning(false);
        store.appendGhRunWatchLog(
          'GitHub CLI (gh) not found. Install from https://cli.github.com\n',
        );
        return;
      }
      await ipcInvoke('dev:gh-run-watch', {
        path,
        runId: runId || undefined,
      });
    } catch (error) {
      store.setGhRunWatchRunning(false);
      store.appendGhRunWatchLog(
        `${error instanceof Error ? error.message : 'Failed to watch CI run'}\n`,
      );
    }
  },

  async loadCiRunView(path?: string | null, runId?: string) {
    const store = getStore();
    store.setGhRunViewLoading(true);
    try {
      const view = await ipcInvoke('dev:gh-run-view', {
        path: path ?? undefined,
        runId: runId || undefined,
      });
      getStore().setGhRunView(view);
    } catch (error) {
      getStore().setGhRunView(null);
      if (getStore().showGhRunWatch) {
        getStore().appendGhRunWatchLog(
          `\n[jobs] ${error instanceof Error ? error.message : 'Failed to load run details'}\n`,
        );
      }
    } finally {
      getStore().setGhRunViewLoading(false);
    }
  },

  async rerunCiRunFailed(path?: string | null) {
    const store = getStore();
    const runId = store.ghRunView?.id;
    if (!runId) return;
    try {
      await ipcInvoke('dev:gh-run-rerun', { runId, path: path ?? undefined });
      store.showToast('Re-running failed jobs');
      await dispatcher.loadCiRunView(path ?? store.ghRunWatchPath);
    } catch (error) {
      store.setError(error instanceof Error ? error.message : 'Re-run failed');
    }
  },

  async syncFork(path?: string) {
    const activePath = path ?? getStore().activeRepoPath;
    if (!activePath) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('dev:gh-repo-sync', { path: activePath });
      await dispatcher.refreshStatus();
      getStore().showToast('Fork synced with upstream');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Fork sync failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stopWatchCiRun() {
    try {
      await ipcInvoke('dev:gh-run-watch-stop', {});
    } catch {
      // ignore
    }
    getStore().setGhRunWatchRunning(false);
  },

  async closeWatchCiRun() {
    await dispatcher.stopWatchCiRun();
    getStore().setShowGhRunWatch(false);
  },

  async removeRepo(path: string) {
    getStore().removeRepo(path);
    await persistRepos();
    getStore().showToast('Repository removed from list');
  },

  async toggleRepoPin(path: string) {
    getStore().toggleRepoPin(path);
    await persistRepos();
  },

  async setRepoNotificationsEnabled(path: string, enabled: boolean) {
    getStore().setRepoNotificationsEnabled(path, enabled);
    await persistRepos();
    getStore().showToast(
      enabled
        ? 'Notifications enabled for this repository'
        : 'Notifications muted for this repository',
    );
  },

  async stageFiles(files: string[]) {
    const path = getStore().activeRepoPath;
    if (!path || files.length === 0) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:add', { path, files });
      await dispatcher.refreshStatus();
      getStore().showToast('Staged');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stage failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stageAll() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:add', { path });
      await dispatcher.refreshStatus();
      getStore().showToast('All changes staged');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stage all failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async unstageFiles(files: string[]) {
    const path = getStore().activeRepoPath;
    if (!path || files.length === 0) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:reset', { path, files });
      await dispatcher.refreshStatus();
      getStore().showToast('Unstaged');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Unstage failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async unstageAll() {
    const path = getStore().activeRepoPath;
    const staged = getStore().status?.staged ?? [];
    if (!path || staged.length === 0) return;
    await dispatcher.unstageFiles(staged);
  },

  async discardFile(file: string, kind: DiffKind) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      if (kind === 'untracked') {
        await ipcInvoke('git:clean', { path, files: [file] });
      } else if (kind === 'staged') {
        await ipcInvoke('git:restore', { path, files: [file], staged: true });
        await ipcInvoke('git:restore', { path, files: [file] });
      } else {
        await ipcInvoke('git:restore', { path, files: [file] });
      }
      await dispatcher.refreshStatus();
      getStore().setSelectedFile(null, null);
      getStore().setFileDiff(null);
      getStore().showToast('Changes discarded');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Discard failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async discardAllUnstaged() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:restore-all', { path });
      await dispatcher.refreshStatus();
      getStore().showToast('Unstaged changes discarded');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Discard failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async discardAllUntracked() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:clean', { path });
      await dispatcher.refreshStatus();
      getStore().showToast('Untracked files removed');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Clean failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stashPush(message?: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:stash-push', { path, message });
      await dispatcher.refreshStatus();
      await dispatcher.refreshStashes();
      getStore().showToast('Changes stashed');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stash failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async refreshStashes() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    try {
      const { entries } = await ipcInvoke('git:stash-list', { path });
      getStore().setStashes(entries);
    } catch {
      getStore().setStashes([]);
    }
  },

  async refreshTags() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    try {
      const { entries } = await ipcInvoke('git:tag-list', { path });
      getStore().setTags(entries);
    } catch {
      getStore().setTags([]);
    }
  },

  async createTag(name: string, message?: string) {
    const path = getStore().activeRepoPath;
    if (!path || !name.trim()) return;
    try {
      await ipcInvoke('git:tag-create', { path, name: name.trim(), message });
      await dispatcher.refreshTags();
      getStore().showToast(`Tag ${name} created`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Tag creation failed',
      );
    }
  },

  async deleteTag(name: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:tag-delete', { path, name });
      await dispatcher.refreshTags();
      getStore().showToast(`Tag ${name} deleted`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Tag deletion failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stashPop(index?: number) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:stash-pop', { path, index });
      await dispatcher.refreshStatus();
      await dispatcher.refreshStashes();
      getStore().showToast('Stash applied');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stash pop failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stashApply(index?: number) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:stash-apply', { path, index });
      await dispatcher.refreshStatus();
      getStore().showToast(`Stash applied (kept in list)`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stash apply failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stashDrop(index: number) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:stash-drop', { path, index });
      await dispatcher.refreshStashes();
      getStore().showToast('Stash dropped');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Stash drop failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async refreshCommitLog() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    const store = getStore();
    const limit = store.commitLogLimit;
    const file = store.commitLogFile ?? undefined;
    const allBranches = store.commitLogAllBranches && !file;
    store.setCommitLogLoading(true);
    try {
      const { entries } = await ipcInvoke('git:log', {
        path,
        limit,
        file,
        ...(allBranches ? { allBranches: true } : {}),
      });
      store.setCommitLog(entries);
      store.setCommitLogHasMore(entries.length >= limit && limit < 2000);
    } catch {
      if (limit <= 80) {
        store.setCommitLog([]);
        store.setCommitLogHasMore(false);
      } else {
        store.setError('Failed to refresh commit history');
      }
    } finally {
      store.setCommitLogLoading(false);
    }
  },

  async loadOlderCommits() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    const store = getStore();
    if (store.commitLogLoading || !store.commitLogHasMore) return;
    const nextLimit = Math.min(store.commitLogLimit + 80, 2000);
    const file = store.commitLogFile ?? undefined;
    const allBranches = store.commitLogAllBranches && !file;
    store.setCommitLogLoading(true);
    try {
      const { entries } = await ipcInvoke('git:log', {
        path,
        limit: nextLimit,
        file,
        ...(allBranches ? { allBranches: true } : {}),
      });
      store.setCommitLog(entries);
      store.setCommitLogLimit(nextLimit);
      store.setCommitLogHasMore(
        entries.length >= nextLimit && nextLimit < 2000,
      );
    } catch (error) {
      store.setError(
        error instanceof Error ? error.message : 'Failed to load older commits',
      );
    } finally {
      store.setCommitLogLoading(false);
    }
  },

  openFileHistory(file: string) {
    const relative = file.trim().replace(/\\/g, '/');
    if (!relative || relative.includes('..')) {
      getStore().setError('Invalid file path for history');
      return;
    }
    const store = getStore();
    store.clearBlame();
    store.setCommitLogFile(relative);
    store.setCommitLogAllBranches(false);
    store.setCommitLogLimit(80);
    store.setCommitLogHasMore(false);
    store.setSelectedCommitSha(null);
    store.setCommitDiff(null);
    store.setWorkspaceTab('history');
    store.setAppMode('workspace');
    void dispatcher.refreshCommitLog();
  },

  setCommitLogAllBranches(enabled: boolean) {
    const store = getStore();
    store.setCommitLogAllBranches(enabled);
    if (enabled) {
      store.setCommitLogFile(null);
    }
    store.setCommitLogLimit(80);
    store.setCommitLogHasMore(false);
    store.setSelectedCommitSha(null);
    store.setCommitDiff(null);
    void dispatcher.refreshCommitLog();
  },

  clearFileHistory() {
    const store = getStore();
    if (!store.commitLogFile) return;
    store.setCommitLogFile(null);
    store.setCommitLogLimit(80);
    store.setCommitLogHasMore(false);
    store.setSelectedCommitSha(null);
    store.setCommitDiff(null);
    void dispatcher.refreshCommitLog();
  },

  openBlame(file: string) {
    const relative = file.trim().replace(/\\/g, '/');
    if (!relative || relative.includes('..')) {
      getStore().setError('Invalid file path for blame');
      return;
    }
    const store = getStore();
    store.clearCompare();
    store.setBlameFile(relative);
    store.setBlameLines([]);
    store.setSelectedFile(null, null);
    store.setFileDiff(null);
    store.setWorkspaceTab('changes');
    store.setAppMode('workspace');
    void dispatcher.loadBlame(relative);
  },

  clearBlame() {
    getStore().clearBlame();
  },

  async loadBlame(file?: string) {
    const store = getStore();
    const path = store.activeRepoPath;
    const target = (file ?? store.blameFile)?.trim().replace(/\\/g, '/');
    if (!path || !target) return;

    store.setBlameLoading(true);
    try {
      const result = await ipcInvoke('git:blame', { path, file: target });
      if (store.blameFile !== target) return;
      store.setBlameLines(result.lines);
    } catch (error) {
      store.setError(
        error instanceof Error ? error.message : 'Failed to load blame',
      );
      store.clearBlame();
    } finally {
      store.setBlameLoading(false);
    }
  },

  openBlameCommit(sha: string) {
    const store = getStore();
    const file = store.blameFile;
    if (!sha || !file) return;
    store.setCommitLogFile(file);
    store.setCommitLogAllBranches(false);
    store.setCommitLogLimit(80);
    store.setCommitLogHasMore(false);
    store.setSelectedCommitSha(sha);
    store.setCommitDiff(null);
    store.setWorkspaceTab('history');
    store.setAppMode('workspace');
    void dispatcher.refreshCommitLog();
    void dispatcher.loadCommitDiff(sha);
  },

  openCompare(base: string, head: string) {
    const baseName = base.trim();
    const headName = head.trim();
    if (!baseName || !headName) {
      getStore().setError('Pick two branches to compare');
      return;
    }
    if (baseName === headName) {
      getStore().setError('Choose two different branches to compare');
      return;
    }
    const store = getStore();
    store.clearBlame();
    store.setCompareBase(baseName);
    store.setCompareHead(headName);
    store.setCompareDiff(null);
    store.setCompareAhead(0);
    store.setCompareBehind(0);
    store.setSelectedFile(null, null);
    store.setFileDiff(null);
    store.setWorkspaceTab('changes');
    store.setAppMode('workspace');
    void dispatcher.loadCompare();
  },

  clearCompare() {
    getStore().clearCompare();
  },

  async loadCompare() {
    const store = getStore();
    const path = store.activeRepoPath;
    const base = store.compareBase;
    const head = store.compareHead;
    if (!path || !base || !head) return;

    store.setCompareLoading(true);
    try {
      const result = await ipcInvoke('git:compare', { path, base, head });
      if (store.compareBase !== base || store.compareHead !== head) return;
      store.setCompareDiff({
        patch: result.patch,
        isBinary: result.isBinary,
      });
      store.setCompareAhead(result.ahead);
      store.setCompareBehind(result.behind);
    } catch (error) {
      store.setError(
        error instanceof Error ? error.message : 'Failed to compare branches',
      );
      store.clearCompare();
    } finally {
      store.setCompareLoading(false);
    }
  },

  async loadCommitDiff(sha: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    const file = getStore().commitLogFile ?? undefined;
    getStore().setSelectedCommitSha(sha);
    getStore().setCommitDiffLoading(true);
    getStore().setCommitDiff(null);
    try {
      const diff = await ipcInvoke('git:show', { path, sha, file });
      getStore().setCommitDiff(diff);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to load commit',
      );
    } finally {
      getStore().setCommitDiffLoading(false);
    }
  },

  async searchCrossRepo(rawQuery: string) {
    const query = normalizeCrossRepoQuery(rawQuery);
    const store = getStore();
    crossRepoSearchSeq += 1;
    const seq = crossRepoSearchSeq;
    if (activeCrossRepoSearchId) {
      const previousId = activeCrossRepoSearchId;
      activeCrossRepoSearchId = null;
      void ipcInvoke('git:cancel-search', { searchId: previousId }).catch(
        () => undefined,
      );
    }
    if (query.length < CROSS_REPO_SEARCH_MIN_QUERY_LENGTH) {
      store.clearCrossRepoSearch();
      store.setCrossRepoSearchQuery(query);
      return;
    }
    const searchId = nextCrossRepoSearchId();
    activeCrossRepoSearchId = searchId;
    store.setCrossRepoSearchQuery(query);
    store.setCrossRepoSearchLoading(true);
    store.setCrossRepoSearchCancelled(false);
    try {
      const payload = buildCrossRepoSearchPayload(store.repos, query);
      const result = await ipcInvoke('git:search-repos', {
        ...payload,
        searchId,
      });
      if (seq !== crossRepoSearchSeq) return;
      store.setCrossRepoSearchResult(result);
    } catch (error) {
      if (seq !== crossRepoSearchSeq) return;
      store.clearCrossRepoSearch();
      store.setCrossRepoSearchQuery(query);
      store.setError(
        error instanceof Error ? error.message : 'Cross-repo search failed',
      );
    } finally {
      if (seq === crossRepoSearchSeq) {
        store.setCrossRepoSearchLoading(false);
        if (activeCrossRepoSearchId === searchId) {
          activeCrossRepoSearchId = null;
        }
      }
    }
  },

  cancelCrossRepoSearch() {
    crossRepoSearchSeq += 1;
    const searchId = activeCrossRepoSearchId;
    activeCrossRepoSearchId = null;
    const store = getStore();
    store.setCrossRepoSearchLoading(false);
    store.setCrossRepoSearchCancelled(true);
    if (searchId) {
      void ipcInvoke('git:cancel-search', { searchId }).catch(() => undefined);
    }
  },

  async openCrossRepoCommit(hit: CrossRepoSearchCommitHit) {
    const plan = planCrossRepoCommitOpen(getStore().activeRepoPath, hit);
    if (!plan) return;
    if (plan.needsSelectRepo) {
      await dispatcher.selectRepo(plan.repoPath);
    }
    const store = getStore();
    store.setCommitLogFile(null);
    store.setCommitLogAllBranches(false);
    store.setWorkspaceTab('history');
    store.setAppMode('workspace');
    await dispatcher.refreshCommitLog();
    await dispatcher.loadCommitDiff(plan.sha);
  },

  async openCrossRepoRepo(path: string) {
    const target = path.trim();
    if (!target) return;
    if (getStore().activeRepoPath !== target) {
      await dispatcher.selectRepo(target);
    }
    getStore().setAppMode('workspace');
  },

  async applyPatch(
    patch: string,
    mode: 'stage' | 'unstage' | 'discard',
  ): Promise<boolean> {
    const path = getStore().activeRepoPath;
    if (!path) return false;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:apply-cached', { path, patch, mode });
      await dispatcher.refreshStatus();
      const selectedFile = getStore().selectedFile;
      const diffKind = getStore().diffKind;
      if (selectedFile && diffKind) {
        await dispatcher.loadFileDiff(selectedFile, diffKind);
      }
      return true;
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : `Hunk ${mode} failed`,
      );
      return false;
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async stageHunk(patch: string) {
    if (await dispatcher.applyPatch(patch, 'stage')) {
      getStore().showToast('Hunk staged');
    }
  },

  async unstageHunk(patch: string) {
    if (await dispatcher.applyPatch(patch, 'unstage')) {
      getStore().showToast('Hunk unstaged');
    }
  },

  async discardHunk(patch: string) {
    if (await dispatcher.applyPatch(patch, 'discard')) {
      getStore().showToast('Hunk discarded');
    }
  },

  async amendCommit(message?: string, options?: { skipSecretScan?: boolean }) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      if (!options?.skipSecretScan) {
        if (await pauseIfStagedSecrets(path, { type: 'amend', message })) {
          return;
        }
      }
      getStore().clearPendingSecretScan();
      await ipcInvoke('git:commit-amend', { path, message });
      getStore().setCommitMessage('');
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast('Last commit amended');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Amend failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async fixupCommit(sha: string, options?: { skipSecretScan?: boolean }) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      if (!options?.skipSecretScan) {
        if (await pauseIfStagedSecrets(path, { type: 'fixup', sha })) {
          return;
        }
      }
      getStore().clearPendingSecretScan();
      await ipcInvoke('git:commit-fixup', { path, sha });
      getStore().setCommitMessage('');
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Fixup created for ${sha.slice(0, 7)}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Fixup commit failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async confirmPendingSecretScan() {
    const pending = getStore().pendingSecretScan;
    if (!pending) return;
    const { action } = pending;
    getStore().clearPendingSecretScan();
    switch (action.type) {
      case 'commit':
        await dispatcher.commit({ skipSecretScan: true });
        return;
      case 'amend':
        await dispatcher.amendCommit(action.message, {
          skipSecretScan: true,
        });
        return;
      case 'fixup':
        await dispatcher.fixupCommit(action.sha, { skipSecretScan: true });
        return;
      default: {
        const exhaustive: never = action;
        return exhaustive;
      }
    }
  },

  async cherryPick(sha: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:cherry-pick', { path, sha });
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Cherry-picked ${sha.slice(0, 7)}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Cherry-pick failed (conflicts may need manual resolution)',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async getGitInProgress(): Promise<'merge' | 'rebase' | null> {
    const path = getStore().activeRepoPath;
    if (!path) return null;
    const result = await ipcInvoke('git:in-progress', { path });
    return result.kind;
  },

  async mergeBranch(branch: string) {
    const path = getStore().activeRepoPath;
    const name = branch.trim();
    if (!path || !name) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:merge', { path, branch: name });
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Merged ${name} into current branch`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Merge failed (resolve conflicts or Abort)',
      );
      await dispatcher.refreshStatus();
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async rebaseOnto(branch: string) {
    const path = getStore().activeRepoPath;
    const name = branch.trim();
    if (!path || !name) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:rebase', { path, branch: name });
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Rebased onto ${name}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Rebase failed (resolve conflicts or Abort)',
      );
      await dispatcher.refreshStatus();
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async abortGitOperation() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:abort', { path });
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast('Aborted in-progress git operation');
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Abort failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async openWorktree(worktreePath: string) {
    const target = worktreePath.trim();
    if (!target) return;
    const { isRepo } = await ipcInvoke('git:is-repo', { path: target });
    if (!isRepo) {
      getStore().setError('Worktree path is not a Git repository');
      return;
    }
    getStore().addRepo(target);
    await persistRepos();
    await dispatcher.selectRepo(target);
  },

  async listWorktrees() {
    const path = getStore().activeRepoPath;
    if (!path) {
      return [] as Array<{
        path: string;
        head: string;
        branch: string | null;
        bare: boolean;
        detached: boolean;
        locked: boolean;
        prunable: boolean;
      }>;
    }
    const result = await ipcInvoke('git:worktree-list', { path });
    return result.worktrees;
  },

  async addWorktree(options: {
    worktreePath: string;
    branch: string;
    newBranch?: string;
  }) {
    const path = getStore().activeRepoPath;
    const worktreePath = options.worktreePath.trim();
    const branch = options.branch.trim();
    const newBranch = options.newBranch?.trim() || undefined;
    if (!path || !worktreePath || !branch) return;
    getStore().setGitOpLoading(true);
    try {
      const result = await ipcInvoke('git:worktree-add', {
        path,
        worktreePath,
        branch,
        newBranch,
      });
      getStore().addRepo(result.path);
      await persistRepos();
      await dispatcher.selectRepo(result.path);
      getStore().showToast(`Worktree added at ${result.path}`);
      return result.path;
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to add worktree',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async removeWorktree(worktreePath: string, options?: { force?: boolean }) {
    const path = getStore().activeRepoPath;
    const target = worktreePath.trim();
    if (!path || !target) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:worktree-remove', {
        path,
        worktreePath: target,
        force: options?.force,
      });
      const store = getStore();
      if (store.repos.some((r) => r.path === target)) {
        store.removeRepo(target);
        await persistRepos();
      }
      getStore().showToast(`Removed worktree ${target}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to remove worktree',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async listSubmodules() {
    const path = getStore().activeRepoPath;
    if (!path) {
      return [] as Array<{
        path: string;
        sha: string;
        state: 'ok' | 'uninitialized' | 'modified' | 'conflict';
        describe: string | null;
      }>;
    }
    const result = await ipcInvoke('git:submodule-status', { path });
    return result.submodules;
  },

  async initSubmodules(submodulePath?: string) {
    const path = getStore().activeRepoPath;
    const target = submodulePath?.trim() || undefined;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:submodule-init', {
        path,
        submodulePath: target,
      });
      getStore().showToast(
        target ? `Initialized submodule ${target}` : 'Initialized submodules',
      );
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to init submodules',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async updateSubmodules(submodulePath?: string) {
    const path = getStore().activeRepoPath;
    const target = submodulePath?.trim() || undefined;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:submodule-update', {
        path,
        submodulePath: target,
      });
      getStore().showToast(
        target ? `Updated submodule ${target}` : 'Updated submodules',
      );
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to update submodules',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async getLfsStatus() {
    const path = getStore().activeRepoPath;
    if (!path) {
      return {
        installed: false,
        version: null as string | null,
        patterns: [] as string[],
        files: [] as Array<{ path: string }>,
      };
    }
    return ipcInvoke('git:lfs-status', { path });
  },

  async installLfs() {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:lfs-install', { path });
      getStore().showToast('Git LFS installed for this repository');
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Failed to install Git LFS (is git-lfs on PATH?)',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async trackLfsPattern(pattern: string) {
    const path = getStore().activeRepoPath;
    const trimmed = pattern.trim();
    if (!path || !trimmed) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:lfs-track', { path, pattern: trimmed });
      getStore().showToast(`Tracking ${trimmed} with Git LFS`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Failed to track LFS pattern',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async revertCommit(sha: string) {
    const path = getStore().activeRepoPath;
    if (!path) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:revert', { path, sha });
      await dispatcher.refreshStatus();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Reverted ${sha.slice(0, 7)}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error
          ? error.message
          : 'Revert failed (conflicts may need manual resolution)',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  async listReflog(limit?: number) {
    const path = getStore().activeRepoPath;
    if (!path) {
      return [] as Array<{
        sha: string;
        selector: string;
        subject: string;
        relativeTime: string;
      }>;
    }
    const result = await ipcInvoke('git:reflog', {
      path,
      limit: limit ?? 40,
    });
    return result.entries;
  },

  async undoViaReflog(sha: string) {
    const path = getStore().activeRepoPath;
    const target = sha.trim();
    if (!path || !target) return;
    getStore().setGitOpLoading(true);
    try {
      await ipcInvoke('git:reflog-undo', { path, sha: target });
      await dispatcher.refreshStatus();
      await dispatcher.refreshBranches();
      await dispatcher.refreshCommitLog();
      getStore().showToast(`Reset to ${target.slice(0, 7)}`);
    } catch (error) {
      getStore().setError(
        error instanceof Error ? error.message : 'Reflog undo failed',
      );
    } finally {
      getStore().setGitOpLoading(false);
    }
  },

  handleKeyboardShortcut(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const editing =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      target?.isContentEditable;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      getStore().setShowCommandPalette(true);
      return;
    }

    const paletteHotkey = getStore().hotkeyCommandPalette || 'Ctrl+Shift+P';
    if (matchesHotkey(event, paletteHotkey)) {
      event.preventDefault();
      getStore().setShowCommandPalette(true);
      return;
    }

    if (editing) return;

    if (event.key === 'F5') {
      event.preventDefault();
      void dispatcher.refreshStatus();
      return;
    }

    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c') {
      event.preventDefault();
      document.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      return;
    }

    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'g') {
      event.preventDefault();
      void dispatcher.pull();
      return;
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'b') {
      event.preventDefault();
      getStore().setSidebarCollapsed(!getStore().sidebarCollapsed);
    }
  },

  async handleUrlAction(
    action: import('@gitlurk/shared').UrlAction,
  ): Promise<void> {
    switch (action.type) {
      case 'openRepo':
      case 'clone': {
        getStore().setShowCloneDialog(true, action.url);
        break;
      }
      case 'openLocalRepo': {
        const { isRepo } = await ipcInvoke('git:is-repo', {
          path: action.path,
        });
        if (isRepo) {
          getStore().addRepo(action.path);
          await persistRepos();
          if (action.branch) {
            await ipcInvoke('git:branch-checkout', {
              path: action.path,
              name: action.branch,
            });
          }
          getStore().setAppMode('workspace');
          await dispatcher.selectRepo(action.path);
          getStore().showToast(`Opened ${action.path}`);
        } else {
          getStore().setError(`Not a Git repository: ${action.path}`);
        }
        break;
      }
      case 'oauth':
        getStore().showToast('OAuth callback received');
        break;
      default:
        break;
    }
  },
};
