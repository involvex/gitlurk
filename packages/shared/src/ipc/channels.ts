import type { ExternalTool } from '../external-tools.js';
import type { UrlAction } from '../protocol/parse-app-url.js';

export type { ExternalTool };

export interface IpcChannels {
  'git:status': { path: string };
  'git:clone': {
    url: string;
    dir: string;
    depth?: number;
    recurseSubmodules?: boolean;
  };
  'git:commit': { path: string; message: string; files?: string[] };
  'git:pull': { path: string };
  'git:push': { path: string };
  'git:branch-list': { path: string };
  'git:branch-create': { path: string; name: string };
  'git:branch-checkout': { path: string; name: string; startPoint?: string };
  'git:branch-cleanup-candidates': { path: string };
  'git:branch-delete': { path: string; name: string; force?: boolean };
  /** Rename a local branch (`git branch -m`). */
  'git:branch-rename': { path: string; oldName: string; newName: string };
  'git:is-repo': { path: string };
  'git:get-remote-origin': { path: string };
  'git:remote-add': { path: string; name: string; url: string };
  /** List remotes with fetch/push URLs (`git remote -v`). */
  'git:remote-list': { path: string };
  /** Remove a remote (`git remote remove`). */
  'git:remote-remove': { path: string; name: string };
  /** Change a remote URL (`git remote set-url`). */
  'git:remote-set-url': { path: string; name: string; url: string };
  'dialog:open-directory': { title?: string };
  'dialog:save-directory': { title?: string; defaultPath?: string };
  'dialog:open-file': { title?: string; extensions?: string[] };
  'shell:open-external': { url: string };
  'shell:open-terminal': { path: string };
  'shell:reveal-in-explorer': { path: string };
  'shell:run-tool': {
    path: string;
    command: string;
    args: string[];
    kind: 'native' | 'wsl';
  };
  'fs:list-dir': { repoPath: string; relativePath?: string };
  'fs:read-file': { repoPath: string; relativePath: string };
  'fs:write-file': { repoPath: string; relativePath: string; content: string };
  'app:get-repos': Record<string, never>;
  'app:save-repos': {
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
  };
  'app:take-pending-action': Record<string, never>;
  'app:get-theme': Record<string, never>;
  'app:set-theme': { theme: 'light' | 'dark' | 'system' };
  'app:get-settings': Record<string, never>;
  'app:set-settings': {
    theme?: 'light' | 'dark' | 'system';
    themePreset?: string;
    sidebarWidth?: number;
    fileListWidth?: number;
    rightRailWidth?: number;
    terminalHeight?: number;
    aiProvider?: 'opencode' | 'kilo';
    aiModel?: string;
    kiloBaseUrl?: string;
    minimizeToTray?: boolean;
    terminalShell?: 'pwsh' | 'powershell' | 'cmd' | 'custom';
    terminalShellPath?: string;
    terminalPwshPath?: string;
    backgroundFetchEnabled?: boolean;
    backgroundFetchIntervalMin?: number;
    desktopNotifications?: boolean;
    notificationSoundEnabled?: boolean;
    autoRefreshOnChange?: boolean;
    onboardingCompleted?: boolean;
    hotkeyShowApp?: string;
    hotkeyCommandPalette?: string;
    defaultCloneDir?: string;
    lastSeenWhatsNewVersion?: string;
    externalTools?: ExternalTool[];
  };
  'app:watch-repo': { path?: string | null };
  'app:get-explorer-menu': Record<string, never>;
  'app:set-explorer-menu': { enabled: boolean };
  'app:export-settings': { dir: string };
  'app:import-settings': { filePath: string };
  'git:diff': {
    path: string;
    file: string;
    kind: 'staged' | 'unstaged' | 'untracked';
    ignoreWhitespace?: boolean;
  };
  'git:restore': { path: string; files: string[]; staged?: boolean };
  'git:restore-all': { path: string; staged?: boolean };
  'git:clean': { path: string; files?: string[] };
  'git:stash-push': { path: string; message?: string };
  'git:stash-list': { path: string };
  'git:stash-pop': { path: string; index?: number };
  'git:stash-drop': { path: string; index: number };
  'git:stash-apply': { path: string; index?: number };
  'git:fetch': { path: string; remote?: string; refspec?: string };
  'git:remote-ahead': { path: string };
  'git:add': { path: string; files?: string[] };
  'git:reset': { path: string; files: string[] };
  'git:log': {
    path: string;
    limit?: number;
    range?: string;
    file?: string;
    /** When true (and range/file are omitted), graph local branches, tags, remotes, and HEAD. */
    allBranches?: boolean;
  };
  /** Read-only search across stored repos by name and commit (`git log`). */
  'git:search-repos': {
    query: string;
    repos: Array<{ path: string; name?: string }>;
    /** Combined hit cap (repos + commits). Defaults to 50, clamped 1–200. */
    limit?: number;
    /** Repositories scanned in parallel. Defaults to 4, clamped 1–8. */
    concurrency?: number;
    /** Caller-generated id so `git:cancel-search` can stop this search. */
    searchId?: string;
  };
  /** Cancel an in-flight `git:search-repos` run by its `searchId`. */
  'git:cancel-search': { searchId: string };
  'git:show': { path: string; sha: string; file?: string };
  /** Line-level blame for a repo-relative file (`git blame --line-porcelain`). */
  'git:blame': { path: string; file: string; rev?: string };
  /** Three-dot diff `base...head` plus ahead/behind counts. */
  'git:compare': { path: string; base: string; head: string };
  /** List linked worktrees (`git worktree list --porcelain`). */
  'git:worktree-list': { path: string };
  /** Add a worktree at an absolute path. */
  'git:worktree-add': {
    path: string;
    worktreePath: string;
    /** Existing branch to check out, or start-point when `newBranch` is set. */
    branch: string;
    /** Create this branch at `branch` and check it out in the new worktree. */
    newBranch?: string;
  };
  /** Remove a linked worktree (not the active repo path). */
  'git:worktree-remove': {
    path: string;
    worktreePath: string;
    force?: boolean;
  };
  /** List submodule status (`git submodule status`). */
  'git:submodule-status': { path: string };
  /** Initialize submodules (`git submodule update --init`). */
  'git:submodule-init': { path: string; submodulePath?: string };
  /** Update checked-out submodules (`git submodule update`). */
  'git:submodule-update': { path: string; submodulePath?: string };
  /** Git LFS version, tracked patterns, and ls-files (missing binary → installed false). */
  'git:lfs-status': { path: string };
  /** Repo-local `git lfs install`. */
  'git:lfs-install': { path: string };
  /** Track a path pattern with Git LFS (`git lfs track`). */
  'git:lfs-track': { path: string; pattern: string };
  'git:tag-list': { path: string };
  'git:tag-create': { path: string; name: string; message?: string };
  'git:tag-delete': { path: string; name: string };
  'git:apply-cached': {
    path: string;
    patch: string;
    mode?: 'stage' | 'unstage' | 'discard';
  };
  'git:commit-amend': { path: string; message?: string };
  'git:commit-fixup': { path: string; sha: string };
  'git:cherry-pick': { path: string; sha: string };
  'git:revert': { path: string; sha: string };
  /** Recent HEAD reflog entries for undo. */
  'git:reflog': { path: string; limit?: number };
  /** Hard-reset HEAD to a prior reflog SHA (refuses current HEAD). */
  'git:reflog-undo': { path: string; sha: string };
  /** Merge `branch` into HEAD (no conflict UI yet). */
  'git:merge': { path: string; branch: string };
  /** Rebase HEAD onto `branch` (no conflict UI yet). */
  'git:rebase': { path: string; branch: string };
  /** Abort an in-progress merge or rebase. */
  'git:abort': { path: string };
  /** Which integration op is in progress, if any. */
  'git:in-progress': { path: string };
  'git:blob-content': {
    path: string;
    /** 'HEAD' or ':0' read from git objects; 'worktree' reads from disk. */
    rev: 'HEAD' | ':0' | 'worktree';
    file: string;
  };
  'git:gitignore-templates': Record<string, never>;
  'terminal:spawn': {
    cwd: string;
    cols: number;
    rows: number;
    shell?: 'pwsh' | 'powershell' | 'cmd' | 'custom';
    shellPath?: string;
  };
  'terminal:write': { sessionId: string; data: string };
  'terminal:resize': { sessionId: string; cols: number; rows: number };
  'terminal:kill': { sessionId: string };
  'plugins:list-marketplace': Record<string, never>;
  'plugins:list-installed': Record<string, never>;
  'plugins:install': { id: string };
  'plugins:invoke': {
    id: string;
    method: string;
    params: Record<string, unknown>;
  };
  'auth:github-device-start': Record<string, never>;
  'auth:github-device-poll': { deviceCode: string };
  'auth:get-token': Record<string, never>;
  'auth:logout': Record<string, never>;
  'github:list-prs': { owner: string; repo: string };
  'github:list-issues': {
    owner: string;
    repo: string;
    /** Defaults to open. Closed/all supported for close/reopen flows. */
    state?: 'open' | 'closed' | 'all';
  };
  'github:create-issue': {
    owner: string;
    repo: string;
    title: string;
    body?: string;
    labels?: string[];
  };
  'github:update-issue': {
    owner: string;
    repo: string;
    number: number;
    state?: 'open' | 'closed';
    /** Full desired label set. GitHub replaces existing labels. */
    labels?: string[];
  };
  'github:list-notifications': { all?: boolean };
  'github:mark-notification-read': { id: string };
  'github:list-feed': Record<string, never>;
  'github:search-repos': { query: string };
  'github:trending': { language?: string };
  'github:list-my-repos': Record<string, never>;
  'github:list-runs': { owner: string; repo: string; limit?: number };
  /** List forks of a GitHub repository. Filter to the signed-in user on the host. */
  'github:list-forks': {
    owner: string;
    repo: string;
    /** Defaults to 100 (GitHub max per page). Clamped 1–100. */
    limit?: number;
  };
  /** Repo metadata used to resolve a fork's parent when `upstream` is missing. */
  'github:get-repo': { owner: string; repo: string };
  'github:create-pr': {
    owner: string;
    repo: string;
    title: string;
    body?: string;
    head: string;
    base: string;
    draft?: boolean;
  };
  'github:get-pr': { owner: string; repo: string; number: number };
  'github:pr-files': { owner: string; repo: string; number: number };
  'github:pr-diff': { owner: string; repo: string; number: number };
  'github:request-reviewers': {
    owner: string;
    repo: string;
    number: number;
    reviewers: string[];
  };
  'github:set-pr-labels': {
    owner: string;
    repo: string;
    number: number;
    labels: string[];
  };
  'github:list-reviews': { owner: string; repo: string; number: number };
  'github:list-review-comments': {
    owner: string;
    repo: string;
    number: number;
  };
  'github:submit-review': {
    owner: string;
    repo: string;
    number: number;
    body?: string;
    event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
    commitId?: string;
    comments?: Array<{
      path: string;
      body: string;
      line: number;
      side: 'LEFT' | 'RIGHT';
      subjectType?: 'line' | 'file';
      /** First line of a multi-line range; omit for a single-line comment. */
      startLine?: number;
      startSide?: 'LEFT' | 'RIGHT';
    }>;
  };
  'github:merge-pr': {
    owner: string;
    repo: string;
    number: number;
    mergeMethod: 'merge' | 'squash' | 'rebase';
    commitTitle?: string;
    commitMessage?: string;
    sha?: string;
  };
  'github:update-pr': {
    owner: string;
    repo: string;
    number: number;
    state?: 'open' | 'closed';
    draft?: boolean;
  };
  'github:list-labels': { owner: string; repo: string };
  'ai:set-api-key': { provider: 'opencode' | 'kilo'; key: string };
  'ai:has-api-key': { provider: 'opencode' | 'kilo' };
  'ai:list-models': Record<string, never>;
  'ai:generate-commit-message': { path: string; style?: string };
  /** Explain a git question or command (no execution, no repo diff). */
  'ai:git-help': { question: string };
  /** Generate a PR description from `git diff base...head`. */
  'ai:generate-pr-description': {
    path: string;
    base: string;
    head: string;
  };
  'ai:test-connection': Record<string, never>;
  'dev:gh-version': Record<string, never>;
  'dev:gh-auth-status': Record<string, never>;
  'dev:gh-run-list': { repo?: string; limit?: number; path?: string };
  'dev:gh-run-watch': { runId?: string; repo?: string; path?: string };
  'dev:gh-run-watch-stop': Record<string, never>;
  'dev:gh-run-view': { runId?: string; repo?: string; path?: string };
  'dev:gh-run-rerun': { runId: string; repo?: string; path?: string };
  'dev:gh-repo-fork': { repo?: string; clone?: boolean; path?: string };
  'dev:gh-repo-sync': { repo?: string; path?: string };
  'dev:gh-release-create': {
    tag: string;
    title?: string;
    notes?: string;
    draft?: boolean;
    path?: string;
  };
  'dev:gh-config-list': Record<string, never>;
  'dev:gh-config-get': { key: string };
  'dev:gh-config-set': { key: string; value: string };
  'dev:gh-alias-list': Record<string, never>;
  'dev:git-config-list': {
    scope?: 'global' | 'local' | 'system';
    path?: string;
  };
  'dev:git-config-get': {
    key: string;
    scope?: 'global' | 'local' | 'system';
    path?: string;
  };
  'dev:git-config-set': {
    key: string;
    value: string;
    scope?: 'global' | 'local' | 'system';
    path?: string;
  };
  'dev:git-config-edit': {
    scope?: 'global' | 'local' | 'system';
    path?: string;
  };
  /** Probe local signing keys for the Commit signing picker. */
  'dev:signing-keys': {
    format?: 'openpgp' | 'ssh' | '';
  };
  'dev:export-diagnostics': { dir: string };
  'screenshot:capture': { savePath: string };
}

export interface IpcResponses {
  'git:status': {
    staged: string[];
    unstaged: string[];
    untracked: string[];
    branch: string;
  };
  'git:clone': { path: string };
  'git:commit': { hash: string };
  'git:pull': { summary: string };
  'git:push': { summary: string };
  'git:branch-list': { branches: string[]; current: string };
  'git:branch-create': { name: string };
  'git:branch-checkout': { name: string };
  'git:branch-cleanup-candidates': {
    current: string;
    merged: string[];
    stale: string[];
  };
  'git:branch-delete': void;
  'git:branch-rename': { name: string };
  'git:is-repo': { isRepo: boolean };
  'git:get-remote-origin': { url: string | null };
  'git:remote-add': void;
  'git:remote-list': {
    remotes: Array<{
      name: string;
      fetchUrl: string;
      pushUrl: string;
    }>;
  };
  'git:remote-remove': void;
  'git:remote-set-url': void;
  'dialog:open-directory': string | null;
  'dialog:save-directory': string | null;
  'dialog:open-file': string | null;
  'shell:open-external': void;
  'shell:open-terminal': void;
  'shell:reveal-in-explorer': void;
  'shell:run-tool': void;
  'fs:list-dir': {
    entries: Array<{
      name: string;
      path: string;
      kind: 'file' | 'dir';
    }>;
  };
  'fs:read-file': {
    content: string;
    truncated: boolean;
    binary: boolean;
  };
  'fs:write-file': void;
  'app:get-repos': {
    repos: Array<{
      path: string;
      pinned: boolean;
      lastOpenedAt: string | null;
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
  };
  'app:save-repos': void;
  'app:take-pending-action':
    import('../protocol/parse-app-url.js').UrlAction | null;
  'app:get-theme': { theme: 'light' | 'dark' | 'system' };
  'app:set-theme': void;
  'app:get-settings': {
    theme: 'light' | 'dark' | 'system';
    themePreset: string;
    sidebarWidth: number;
    fileListWidth: number;
    rightRailWidth: number;
    terminalHeight: number;
    aiProvider: 'opencode' | 'kilo';
    aiModel: string;
    kiloBaseUrl: string;
    minimizeToTray: boolean;
    terminalShell: 'pwsh' | 'powershell' | 'cmd' | 'custom';
    terminalShellPath: string;
    terminalPwshPath: string;
    backgroundFetchEnabled: boolean;
    backgroundFetchIntervalMin: number;
    desktopNotifications: boolean;
    notificationSoundEnabled: boolean;
    autoRefreshOnChange: boolean;
    onboardingCompleted: boolean;
    hotkeyShowApp: string;
    hotkeyCommandPalette: string;
    defaultCloneDir: string;
    lastSeenWhatsNewVersion: string;
    externalTools: ExternalTool[];
  };
  'app:set-settings': void;
  'app:watch-repo': void;
  'app:get-explorer-menu': { enabled: boolean };
  'app:set-explorer-menu': void;
  'app:export-settings': { path: string };
  'app:import-settings': void;
  'git:diff': { patch: string; isBinary: boolean };
  'git:restore': void;
  'git:restore-all': void;
  'git:clean': void;
  'git:stash-push': void;
  'git:stash-list': {
    entries: Array<{ index: number; message: string }>;
  };
  'git:stash-pop': void;
  'git:stash-drop': void;
  'git:stash-apply': void;
  'git:fetch': void;
  'git:remote-ahead': { ahead: number | null; behind: number | null };
  'git:add': void;
  'git:reset': void;
  'git:log': {
    entries: Array<{
      sha: string;
      subject: string;
      author: string;
      date: string;
      graph: string;
      graphExtra?: string[];
      refs?: Array<{
        name: string;
        kind: 'head' | 'branch' | 'remote' | 'tag' | 'other';
      }>;
    }>;
  };
  'git:search-repos': {
    repos: Array<{ path: string; name: string; score: number }>;
    commits: Array<{
      repoPath: string;
      repoName: string;
      sha: string;
      subject: string;
      author: string;
      date: string;
      /** `sha` | `subject` | `author` */
      matchKind: string;
      score: number;
    }>;
    /** Missing/broken repos that were skipped without failing the search. */
    warnings: Array<{ path: string; name: string; message: string }>;
    truncated: boolean;
    cancelled: boolean;
  };
  'git:cancel-search': { cancelled: boolean };
  'git:show': { patch: string; isBinary: boolean };
  'git:blame': {
    lines: Array<{
      sha: string;
      author: string;
      authorTime: number;
      summary: string;
      content: string;
      lineNumber: number;
    }>;
  };
  'git:compare': {
    patch: string;
    isBinary: boolean;
    /** Commits reachable from head but not base. */
    ahead: number;
    /** Commits reachable from base but not head. */
    behind: number;
  };
  'git:worktree-list': {
    worktrees: Array<{
      path: string;
      head: string;
      branch: string | null;
      bare: boolean;
      detached: boolean;
      locked: boolean;
      prunable: boolean;
    }>;
  };
  'git:worktree-add': { path: string };
  'git:worktree-remove': void;
  'git:submodule-status': {
    submodules: Array<{
      path: string;
      sha: string;
      /** Status prefix from `git submodule status`. */
      state: 'ok' | 'uninitialized' | 'modified' | 'conflict';
      describe: string | null;
    }>;
  };
  'git:submodule-init': void;
  'git:submodule-update': void;
  'git:lfs-status': {
    installed: boolean;
    version: string | null;
    patterns: string[];
    files: Array<{ path: string }>;
  };
  'git:lfs-install': void;
  'git:lfs-track': void;
  'git:tag-list': {
    entries: Array<{ name: string; message?: string }>;
  };
  'git:tag-create': { name: string };
  'git:tag-delete': void;
  'git:apply-cached': void;
  'git:commit-amend': { hash: string };
  'git:commit-fixup': { hash: string };
  'git:cherry-pick': void;
  'git:revert': void;
  'git:reflog': {
    entries: Array<{
      sha: string;
      selector: string;
      subject: string;
      relativeTime: string;
    }>;
  };
  'git:reflog-undo': void;
  'git:merge': void;
  'git:rebase': void;
  'git:abort': void;
  'git:in-progress': { kind: 'merge' | 'rebase' | null };
  'git:blob-content': { base64: string | null; sizeBytes: number | null };
  'git:gitignore-templates': {
    templates: Array<{ id: string; name: string; content: string }>;
  };
  'terminal:spawn': { sessionId: string };
  'terminal:write': void;
  'terminal:resize': void;
  'terminal:kill': void;
  'plugins:list-marketplace': {
    plugins: Array<{
      id: string;
      name: string;
      version: string;
      downloadUrl: string;
      sha256: string;
      permissions: string[];
    }>;
  };
  'plugins:list-installed': {
    plugins: Array<{
      id: string;
      name: string;
      version: string;
      commands: Array<{ id: string; title: string }>;
    }>;
  };
  'plugins:install': { id: string; path: string };
  'plugins:invoke': { result: string };
  'auth:github-device-start': {
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresIn: number;
    interval: number;
  };
  'auth:github-device-poll': {
    success?: boolean;
    error?: string;
    pending?: boolean;
    slowDown?: boolean;
  };
  'auth:get-token': { username: string | null };
  'auth:logout': void;
  'github:list-prs': {
    pulls: Array<{
      number: number;
      title: string;
      url: string;
      state: string;
      user: string;
    }>;
  };
  'github:list-issues': {
    issues: Array<{
      number: number;
      title: string;
      url: string;
      state: string;
      user: string;
      labels: Array<{ name: string; color: string }>;
    }>;
  };
  'github:create-issue': {
    number: number;
    title: string;
    url: string;
  };
  'github:update-issue': {
    number: number;
    state: string;
    title: string;
    url: string;
    labels: Array<{ name: string; color: string }>;
  };
  'github:list-notifications': {
    notifications: Array<{
      id: string;
      title: string;
      reason: string;
      unread: boolean;
      updatedAt: string;
      repo: string;
      url: string;
      subjectType: string;
      avatarUrl: string;
    }>;
    unreadCount: number;
  };
  'github:mark-notification-read': void;
  'github:list-feed': {
    events: Array<{
      id: string;
      type: string;
      actor: string;
      repo: string;
      createdAt: string;
      summary: string;
      url: string;
      avatarUrl: string;
    }>;
  };
  'github:search-repos': {
    repos: Array<{
      fullName: string;
      url: string;
      description: string;
      stars: number;
      forks: number;
      language: string;
      avatarUrl: string;
      cloneUrl: string;
      private: boolean;
      updatedAt: string;
    }>;
  };
  'github:trending': {
    repos: Array<{
      fullName: string;
      url: string;
      description: string;
      stars: number;
      forks: number;
      language: string;
      avatarUrl: string;
      cloneUrl: string;
      private: boolean;
      updatedAt: string;
    }>;
  };
  'github:list-runs': {
    runs: Array<{
      id: string;
      status: string;
      conclusion: string | null;
      workflow: string;
      title: string;
      createdAt: string;
      url: string;
      headSha: string;
      headBranch: string;
    }>;
  };
  'github:create-pr': {
    number: number;
    title: string;
    url: string;
  };
  'github:get-pr': {
    number: number;
    title: string;
    body: string;
    url: string;
    state: string;
    draft: boolean;
    user: string;
    base: { ref: string; sha: string; label: string };
    head: {
      ref: string;
      sha: string;
      label: string;
      owner: string;
      repo: string;
      cloneUrl: string;
      isFork: boolean;
    };
    createdAt: string;
    updatedAt: string;
    mergeable: boolean | null;
    labels: Array<{ name: string; color: string }>;
    requestedReviewers: string[];
  };
  'github:pr-files': {
    files: Array<{
      filename: string;
      status: string;
      additions: number;
      deletions: number;
      changes: number;
      patch?: string;
      previousFilename?: string;
    }>;
  };
  'github:pr-diff': { diff: string };
  'github:request-reviewers': void;
  'github:set-pr-labels': void;
  'github:list-reviews': {
    reviews: Array<{
      id: number;
      user: string;
      state: string;
      body: string;
      submittedAt: string | null;
    }>;
  };
  'github:list-review-comments': {
    comments: Array<{
      id: number;
      user: string;
      body: string;
      path: string;
      line: number | null;
      originalLine: number | null;
      side: 'LEFT' | 'RIGHT' | null;
      startLine: number | null;
      startSide: 'LEFT' | 'RIGHT' | null;
      createdAt: string;
      htmlUrl: string;
      inReplyToId: number | null;
    }>;
  };
  'github:submit-review': {
    id: number;
    state: string;
    body: string;
  };
  'github:merge-pr': {
    sha: string;
    merged: boolean;
    message: string;
  };
  'github:update-pr': {
    number: number;
    state: string;
    draft: boolean;
    title: string;
    url: string;
  };
  'github:list-labels': {
    labels: Array<{ name: string; color: string; description: string }>;
  };
  'github:list-forks': {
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
  };
  'github:get-repo': {
    owner: string;
    repo: string;
    fullName: string;
    fork: boolean;
    parentOwner: string | null;
    parentRepo: string | null;
    defaultBranch: string;
  };
  'github:list-my-repos': {
    repos: Array<{
      fullName: string;
      url: string;
      description: string;
      stars: number;
      forks: number;
      language: string;
      avatarUrl: string;
      cloneUrl: string;
      private: boolean;
      updatedAt: string;
    }>;
  };
  'ai:set-api-key': void;
  'ai:has-api-key': { hasKey: boolean };
  'ai:list-models': { models: string[]; provider: string };
  'ai:generate-commit-message': { message: string };
  'ai:git-help': { answer: string };
  'ai:generate-pr-description': { description: string };
  'ai:test-connection': { ok: boolean; provider: string };
  'dev:gh-version': { installed: boolean; version: string | null };
  'dev:gh-auth-status': { loggedIn: boolean; summary: string };
  'dev:gh-run-list': {
    runs: Array<{
      id: string;
      status: string;
      conclusion: string | null;
      workflow: string;
      createdAt: string;
      url: string;
    }>;
  };
  'dev:gh-run-watch': { started: boolean };
  'dev:gh-run-watch-stop': void;
  'dev:gh-run-view': {
    id: string | null;
    status: string | null;
    conclusion: string | null;
    workflow: string | null;
    displayTitle: string | null;
    url: string | null;
    jobs: Array<{
      name: string;
      status: string;
      conclusion: string | null;
      startedAt: string | null;
      completedAt: string | null;
      url: string | null;
      steps: Array<{
        name: string;
        number: number;
        status: string;
        conclusion: string | null;
        startedAt: string | null;
        completedAt: string | null;
      }>;
    }>;
  };
  'dev:gh-run-rerun': void;
  'dev:gh-repo-fork': { summary: string };
  'dev:gh-repo-sync': { summary: string };
  'dev:gh-release-create': { url: string };
  'dev:gh-config-list': { entries: Array<{ key: string; value: string }> };
  'dev:gh-config-get': { value: string | null };
  'dev:gh-config-set': void;
  'dev:gh-alias-list': {
    aliases: Array<{ name: string; expansion: string }>;
  };
  'dev:git-config-list': {
    entries: Array<{ key: string; value: string; origin?: string }>;
  };
  'dev:git-config-get': { value: string | null };
  'dev:git-config-set': void;
  'dev:git-config-edit': void;
  'dev:signing-keys': {
    format: 'openpgp' | 'ssh';
    available: boolean;
    keys: Array<{ id: string; label: string }>;
  };
  'dev:export-diagnostics': { path: string };
  'screenshot:capture': void;
}

export type IpcEvents = {
  'url-action': UrlAction;
  'git:progress': { op: string; percent: number; message: string };
  'tray-action': 'pull' | 'show' | 'notifications' | 'discover' | 'settings';
  'cli-action': UrlAction;
  'terminal-output': { sessionId: string; data: string };
  'dev:gh-run-output': { data: string };
  'dev:gh-run-done': { exitCode: number };
  'repo-changed': Record<string, never>;
};

export type IpcChannel = keyof IpcChannels;
export type IpcEvent = keyof IpcEvents;
