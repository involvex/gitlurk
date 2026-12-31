# GitLurk Desktop — User Guide

This guide covers everyday use of GitLurk Desktop **v0.1.13** on Windows:
opening repositories, staging and committing (including per-hunk and
per-line staging), history, branches, submodules, Git LFS, GitHub pull
requests and issues, CI monitoring, the embedded terminal, and settings.

For installation options (Microsoft Store vs. MSI vs. NSIS) see the
comparison table in the [README](../README.md#store-vs-msi-vs-nsis--which-should-you-pick).
For the CLI companion see [cli.md](./cli.md). For problems see
[troubleshooting.md](./troubleshooting.md).

![Main workspace](../assets/screenshot-main.png)

## First launch

On first start an onboarding flow walks you through setup:

1. **Welcome** — click **Get started**.
2. **Sign in to GitHub (optional)** — connect your account for pull
   requests, notifications, and Discover, or click **Skip** and sign in
   later from the sidebar. Local git work never requires sign-in.
3. **Default terminal shell** — pick the shell for the built-in terminal
   pane (for example Windows PowerShell 5.1 or PowerShell 7), then
   **Continue**.
4. **Add your first repository** — open a local repo or clone from GitHub,
   then **Finish**.

## Open a repository

There are five ways to open a folder:

- **Open button** in the sidebar (or the Repos Dashboard).
- **Drag and drop** a folder onto the app window — the first dropped path
  that is a git repository opens.
- **CLI:** `gitlurk`, `gitlurk open <path>`, or `gitlurk <path>` (see
  [cli.md](./cli.md)).
- **Explorer context menu:** enable **Explorer context menu** in the top
  bar, then right-click any folder in Explorer → **Open with GitLurk
  Desktop** (see [Explorer integration](#explorer-integration)).
- **`gitlurk://` links** from the browser extension or other apps, for
  example the GitHub **Code → Local** menu entry.

Non-repository folders are rejected with an error instead of opening an
empty workspace.

## Workspace tour

The main window has three areas:

- **Left sidebar** — Open/Clone actions, Discover and Workspace views,
  the **Repositories** list with search, and GitHub sign-in state.
- **Center** — tabbed views: **Overview** (file tree and README preview),
  **Changes**, **History**, and **Dashboard**.
- **Right rail** — the Branch panel: Branches, Remotes, Worktrees,
  Submodules, Git LFS, Tags, Stash, Pull Requests, and Issues.

All panel widths and the terminal height are adjustable by dragging the
dividers. The terminal pane toggles from the **Terminal** button in the
Changes view.

![Branches, worktrees, submodules, and Git LFS in the right rail](../assets/screenshot-branches.png)

## Stage, review, and commit

### Review changes

Open the **Changes** tab. Files are grouped into **Staged changes**,
**Unstaged changes**, and **Untracked files**. Click any file to see its
diff (unified or side-by-side) with syntax highlighting. **View blame**
opens per-line authorship for the file; clicking a blame SHA jumps to
that commit in History.

![Changes view with staged and unstaged files](../assets/screenshot-changes.png)

### Stage, unstage, and discard

- **Stage all / Unstage all** act on a whole group.
- Clicking a file's stage/unstage button acts on that single file.
- **Discard unstaged** throws away unstaged edits; **Discard untracked**
  deletes untracked files. Both ask for confirmation.
- **Restore** on a staged file unstages and discards its staged content.

### Per-hunk and per-line staging

Clicking a changed file shows its hunks. Each hunk offers **Stage hunk**
and **Discard hunk**. For finer control, tick individual added/deleted
lines (the **Select all lines** shortcut ticks the whole hunk) and use
**Stage selected** — GitLurk builds a partial patch and applies it to the
index, so the rest of the hunk stays unstaged in your working tree.

![Per-hunk and per-line staging in the diff view](../assets/screenshot-changes-diff.png)

### Commit

Type a message in **Commit summary** and click **Commit to <branch>**
(or press `Ctrl+Enter`). Options:

- **Generate with AI** — drafts a conventional commit message from the
  staged diff using the configured provider (see
  [AI features](#ai-features)). The style selector next to it controls
  the output format.
- **Amend last commit** — rewrites HEAD with the currently staged
  changes (and an optionally edited message).
- **Fixup commits** — pick a target commit in **Fixup target…** and
  click **Create fixup** to create a `fixup!` commit for automated
  autosquash workflows. Fixups require staged changes.

The same advisory secret scan described below runs before commit, amend,
and fixup.

### Advisory secret scan

Before a commit (including amend and fixup), GitLurk scans the **staged
diff's added lines** with regex rules for likely secrets (API keys,
tokens, passwords, private-key markers, and similar patterns):

- Obvious placeholders (for example `your-api-key`, `***`, `example`)
  are ignored.
- If likely secrets are found, the action pauses and a confirmation
  dialog lists **redacted** findings (file and line, secret masked) with
  **Commit anyway** / cancel choices. Cancelling leaves your index
  untouched so you can unstage and clean up first.
- The scan is **advisory**: it can miss secrets and can flag harmless
  text. A clean result is not a guarantee — keep real credentials out of
  git (use environment variables or a secret manager).
- Scanning is capped (50 files / 512 KiB of patch text); oversized
  patches are reported as skipped in the dialog. If the scan itself
  errors, GitLurk proceeds without findings (fail-open) rather than
  blocking your commit.

## History

The **History** tab shows recent commits on the current branch with a
branch-topology graph. Click a commit to view its diff.

- **Filter** by message, author, or date text.
- **All branches** (opt-in, off by default) widens the log to local
  branches, tags, and remotes — graph and ref chips included. Range and
  single-file views ignore this toggle.
- **Load older** grows the loaded prefix in steps (80 at a time, up to
  2,000 commits). Pagination intentionally re-requests a longer
  continuous `git log --graph` prefix instead of `--skip`, which keeps
  the graph correct.
- **Per-file history:** from the Overview file tree or a Changes file,
  open the context menu to filter History to commits touching that file.
- Per-commit actions include cherry-pick, revert, amend, and fixup.

![Commit history with the All branches toggle and reflog undo](../assets/screenshot-history.png)

### Undo with reflog

Mistakes happen — for example an over-eager reset. Click
**Undo via reflog…** in History to list recent HEAD movements
(`git reflog`, newest first). Choosing an entry **hard-resets** HEAD to
that commit after a confirmation dialog. Two safeguards:

- The dialog refuses the **current HEAD** itself (there is nothing to
  undo to).
- A hard reset discards uncommitted changes in tracked files, so commit
  or stash work in progress first.

### Blame

In the Changes diff, **View blame** loads `git blame` line annotations
for the file. Clicking a commit SHA in the blame panel switches to
History at that commit.

## Branches, remotes, tags, and stash

The right rail Branch panel manages most day-to-day ref work:

- **Branches** — create (`new-branch` box + **Add**), switch, and
  **Rename** the current branch. **Compare branches…** opens the compare
  view ([Compare branches](#compare-branches)).
- **Clean up branches…** — lists cleanup candidates: branches already
  merged into the default branch or whose upstream is gone. Deleting
  from this list never targets the current branch, `main`, or `master`.
- **Merge / Rebase** — merge or rebase the checked-out branch from the
  panel; **Abort** appears while a merge/rebase is in progress so you
  can back out cleanly. GitLurk does not ship a three-way conflict
  editor — resolve conflicts in your editor/terminal, then continue.
- **Remotes** — shown when configured; add a remote, remove one, or fix
  its URL without leaving the app.
- **Tags** — create a tag with an optional message, or delete one.
- **Stash** — push with an optional message, pop, apply, or drop
  stashes. The panel shows “No stashed changes” when empty.

### Compare branches

**Compare…** (Branch panel → **Diff / Compare…**) diffs `base...head`
(three-dot, symmetric difference) and shows ahead/behind counts, so you
can review what a branch contains relative to its merge base before
merging or opening a PR. Results appear in the Changes compare panel.

### Worktrees

The **Worktrees** section lists linked worktrees (`git worktree list`):
the main worktree is marked active. **Add worktree…** creates one for a
new or existing branch and registers it as an openable repository;
**Open** jumps to it, and **Remove** deletes the entry. You cannot
remove the worktree whose path is the currently open repository.

### Submodules

The **Submodules** section lists each submodule with its status prefix
(`git submodule status`: initialized, out-of-date, uninitialized, …):

- **Init all / Init** — `git submodule update --init` (all submodules or
  a single path).
- **Update all / Update** — `git submodule update` to the recorded SHA.

Local-path submodules used only for testing may need git's file-transport
allowance (`git -c protocol.file.allow=always submodule add …`); normal
https/ssh submodule URLs need nothing special. See
[troubleshooting.md](./troubleshooting.md#submodule-operations-fail-with-transport-file-not-allowed).

### Git LFS

The **Git LFS** section shows whether `git-lfs` is installed (with its
version), which patterns are tracked, and the LFS-tracked files:

- **Track** — add a pattern such as `*.psd`; GitLurk runs
  `git lfs track` for you.
- **Re-run install (local)** — runs `git lfs install` for this repo.
- If `git-lfs` is missing, the section reports “not installed” instead
  of erroring, and the rest of the app keeps working. Install Git LFS
  from <https://git-lfs.github.com> if you need it.

There is intentionally no LFS `migrate` UI; use the command line for
history rewrites.

## GitHub

Sign in from the sidebar with the OAuth **device flow**: GitLurk shows a
code, you enter it at <https://github.com/login/device>, and tokens are
stored in the Windows Credential Manager (the UI only ever sees your
username). Local-only features work without signing in; everything in
this section needs a signed-in account and a `github.com` remote.

### Pull requests

The right rail **Pull Requests** section and the PR views let you:

- List open pull requests for the current repository.
- **Create PR** — from the current branch, or from your fork into the
  parent repository (`owner:branch` head notation is handled for you).
  The dialog can draft the body with AI from the `base...head` diff
  (see [AI features](#ai-features)).
- Open a PR to review its files: per-file diffs, line comments,
  **Suggest change** (inserts a GitHub `suggestion` fence; lower the
  start line to cover a contiguous range inside one hunk), and a
  **Raw unified** toggle when you want the plain patch instead of the
  rendered diff.
- Submit reviews: approve, request changes, or comment; request
  reviewers and set labels from the detail view.
- Merge, close, and reopen pull requests in-app.
- **List forks** (Developer panel) shows your forks (up to 100) for
  quick forking/cloning workflows.

### Issues

The right rail **Issues** panel lists issues with **Open** / **Closed**
tabs (pull-request rows are filtered out). **New issue** opens the
Create issue dialog (title, body, and labels). Closing/reopening and
label edits go through the same panel actions. Assignees and milestones
are not included yet.

### Notifications

The bell opens the notifications panel (desktop toasts for new items,
mark-as-read supported). **Per-repository mute:** Settings (and the
sidebar) can disable notifications for a specific repo; muting gates
both fetch-triggered OS notifications and GitHub threads matched to
that repository's cached `owner/name`. CI failure notifications follow
the same switch ([CI monitoring](#ci-monitoring)).

### Discover

**Discover** aggregates your activity feed, repository search, trending
repositories, and your own repositories — handy for finding a repo to
clone without a browser.

## CI monitoring

With a GitHub remote, the CI views list recent workflow runs
(`github:list-runs`) with status and workflow name. Opening a run can:

- Stream its logs live (**Watch run**).
- Show the run's **Workflow YAML** tab (resolved from
  `.github/workflows`, matched by the workflow `name:` or file stem).
- Filter runs by status.

Failed runs detected by the periodic fetch poll raise an OS
notification (subject to the per-repo notification switch above).
Forking repositories, syncing a fork with upstream, and creating GitHub
releases live in the **Developer panel** (Settings → Developer), which
also reads back `gh` config/aliases and the git config scopes.

## Compare branches

Covered under [Branches](#branches-remotes-tags-and-stash): three-dot
diff plus ahead/behind counts in the Changes compare panel.

## Embedded terminal

The bottom pane is a real pseudo-terminal (PTY), not a log viewer:

- **Multi-session:** spawn several terminal tabs and switch between
  them.
- **Shell choice:** PowerShell 7, Windows PowerShell 5, CMD, or a custom
  shell path (chosen during onboarding and changeable in Settings).
- **Auto-cwd:** new sessions start in the active repository root.

Close a session with its tab control; the pane itself resizes by
dragging its top edge.

## Command palette and keyboard shortcuts

Press `Ctrl+K` (always available) or `Ctrl+Shift+P` (default, remappable
in Settings) to open the command palette: fuzzy-search commands,
repositories, branches, and — by typing — files in the current repo.
Built-in shortcuts:

| Shortcut       | Action                                    |
| -------------- | ----------------------------------------- |
| `Ctrl+K`       | Command palette (fixed)                   |
| `Ctrl+Shift+P` | Command palette (default; remappable)     |
| `Ctrl+Enter`   | Commit (while composing in Changes)       |
| `Ctrl+Shift+C` | Focus the commit box (fixed)              |
| `Ctrl+Shift+G` | Pull (fixed)                              |
| `Ctrl+B`       | Toggle sidebar (fixed)                    |
| `F5`           | Refresh (fixed)                           |
| `Ctrl+Alt+G`   | Show/focus app from tray (default hotkey) |

Settings → General lets you **Capture** new assignments for the palette
and tray hotkeys; press the desired combination while capturing.

## Appearance, tray, and daily-driver settings

- **Themes:** GitHub Dark, GitHub Light, Dim, and High Contrast, each
  with light/dark/system mode.
- **System tray:** minimize to tray and use the tray menu for pull,
  notifications, Discover, and settings. The tray hotkey above works
  while minimized.
- **Resizable panels:** sidebar, file list, right rail, and terminal
  height all drag-adjust.
- **Developer panel:** `gh` install/auth status, `gh` config and
  aliases, git config viewer (global/local/system), commit-signing
  (GPG) toggles that write git config and a detected-key picker,
  external diff/merge tool presets,
  and quick actions (watch run, fork, release).

## Explorer integration

The top-bar **Explorer context menu** checkbox (also in Settings)
registers per-user Explorer entries via an imported `.reg` file — no
administrator rights needed:

- Folder right-click → **Open with GitLurk Desktop**
  (`HKCU\Software\Classes\Directory\shell\GitLurkOpen`, runs
  `--open-local "%1"`).
- Folder background right-click → same entry (`%V` variant).
- Companion **Open in Windows Terminal** entries (`wt.exe -d …`).

Disabling the checkbox removes those keys again. If your registry is
policy-locked, GitLurk reports the import failure instead of half-applying
it — see [troubleshooting.md](./troubleshooting.md#explorer-context-menu-entries-are-missing).

## Browser extension

The optional Chrome/Edge extension adds **Open with GitLurk Desktop** to
GitHub's **Code → Local** menu, next to GitHub Desktop and Download ZIP.
Clicking it opens the in-app Clone dialog via `gitlurk://`. Install it
with `install.ps1 -Extension` / `install.sh --extension` (unpacked path
under `%LOCALAPPDATA%\GitLurk\extension`), load it unpacked from
`edge://extensions` or `chrome://extensions`, or use the Settings →
General link. Details: [`packages/extension`](../packages/extension/README.md).

## CLI companion

The `gitlurk` command opens repositories in the desktop app and wraps
`gh` and git-config workflows (`gitlurk gh run list`, `gitlurk git
config set …`). See [cli.md](./cli.md) for the full reference.

## Plugins

Plugins extend the app from the in-app marketplace browser. Each plugin
declares permissions (for example `git.read`, `ui.toast`, `http.fetch`)
in its manifest and runs in a sandboxed child process speaking JSON-RPC
over stdin/stdout — no filesystem access without explicit permission.
Plugins may contribute commands (`contributes.commands`), which then
appear in the Plugins panel and the command palette. Specification:
[plugin-spec.md](./plugin-spec.md).

## AI features

AI helpers are optional and explain/generate only — they never run git
commands for you:

- **Commit messages:** _Generate with AI_ in Changes.
  - **OpenCode** (free model included) or
    **Kilo** (your own API key + base URL). Use **Test connection**
    before relying on a provider.
- **Git help:** command palette → AI Git help explains a git question
  (explain-only dialog).
- **PR descriptions:** the Create PR dialog can draft a description from
  the truncated `base...head` diff.

Keys stay in the Rust backend / OS credential storage; the renderer
asks through typed IPC only.

## Updates

How you receive updates depends on the channel you installed from:

- **Microsoft Store:** automatic through the Store app. The in-app
  updater is disabled in this build on purpose.
- **GitHub MSI/NSIS:** the in-app updater checks a signed `latest.json`
  (Tauri minisign) and offers the new release; restart to finish.
  Minisign verification is separate from Windows Authenticode — see
  [ms-store.md](./ms-store.md).

## See also

- [README](../README.md) — features overview and install channels
- [CLI reference](./cli.md)
- [Troubleshooting](./troubleshooting.md)
- [Security model](./security.md)
- [Architecture](./architecture.md)
