# GitLurk Desktop

**Windows-focused Git client** — Pull Requests, CI monitoring, notifications, AI commit messages, and an embedded terminal. Built with Tauri 2, React, and TypeScript.

<p align="center">
  <img src="assets/screenshot-main.png" alt="GitLurk Desktop main workspace" width="800">
</p>

[![Version](https://img.shields.io/badge/version-0.1.13-blue)](https://github.com/involvex/gitlurk/releases) <!-- pragma: allowlist secret -->
[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Git%20Lurk-0078D6)](https://apps.microsoft.com/detail/9NF5Z1126SL6) <!-- pragma: allowlist secret -->
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6)](https://github.com/involvex/gitlurk) <!-- pragma: allowlist secret -->

---

## Features

### Git Operations

Stage, unstage, and discard files — per-file, per-hunk, or per-line. Commit, pull, push, and fetch from a unified workspace. Screenshots below were captured from v0.1.13 against a disposable test repository.

<p align="center">
  <img src="assets/screenshot-changes-diff.png" alt="Changes view with per-hunk and per-line staging" width="800">
</p>

<p align="center">
  <img src="assets/screenshot-history.png" alt="History view with commit graph and reflog undo" width="800">
</p>

- **Changes view** with staged, unstaged, and untracked file lists
- **Diff viewer** with syntax highlighting (unified and side-by-side)
- **Commit history** with branch topology graph and per-commit diffs
- **Branch management** — create, checkout, and visual branch graph
- **Stash panel** — push, pop, and drop stashes
- **Line-level staging** — select individual lines inside a hunk, stage one hunk, discard a hunk
- **History extras** — per-file history, **All branches** graph, Load older, cherry-pick, revert, amend, and fixup commits
- **Reflog undo** — History → **Undo via reflog…** lists recent HEAD moves and hard-resets to a chosen entry (it refuses the current HEAD)
- **Blame & compare** — per-line blame in Changes (click a SHA to jump to History) and branch-vs-branch compare with ahead/behind
- **Branches, remotes & tags** — create, rename, delete (with merged/upstream-gone cleanup candidates), remotes list/add/remove/set-url, tags, merge/rebase with abort
- **Worktrees** — list, add, and remove linked worktrees from the Branch panel
- **Submodules** — status, Init, and Update (all or per path) in the Branch panel
- **Git LFS** — status, install, and track patterns (e.g. `*.psd`) in the Branch panel; a missing `git-lfs` shows as not installed instead of an error
- **Advisory secret scan** — before commit/amend/fixup, staged additions are scanned for likely secrets; findings pause the action behind a redacted confirmation (scan errors fail open, see [User guide](docs/user-guide.md#stage-review-and-commit))
- **File tree browser** — explore the repo from within the app

![Branch panel sections: remotes, worktrees, submodules, and Git LFS](assets/screenshot-branches.png)

### GitHub Integration

Connect your GitHub account to manage pull requests, notifications, and explore repositories without leaving the app.

- **Pull Requests** — list, create (including from a fork into the parent repo), review diffs, leave line comments (including GitHub suggested-change fences, with optional multi-line ranges), approve or request changes, toggle a raw unified diff, and merge/close/reopen in-app
- **Issues** — right-rail Issues panel with Open/Closed tabs, label chips, and an in-app Create issue dialog with labels
- **Notifications** — desktop toasts and in-app notification panel with mark-as-read
- **Discover Hub** — activity feed, repository search, trending repos, and your repos
- **Device Flow auth** — secure OAuth sign-in via GitHub.com, tokens stored in Windows Credential Manager

### CI/CD — GitHub Actions

Watch CI runs live from the app. Stream logs in real time, fork repos, and create releases — all powered by GitHub CLI.

- **Run list** — view recent workflow runs with status and workflow name
- **Live log streaming** — watch a run in real time with output streamed to a dialog
- **Fork & release** — fork repos, list your forks, sync with upstream, and create GitHub releases from the developer panel

### AI Commit Messages

Generate conventional commit messages from your staged diffs using AI. Supports multiple providers.

- **OpenCode** (free, included) — uses `deepseek-v4-flash-free` model
- **Kilo** — bring your own API key and custom base URL
- **Test connection** — verify your AI provider before committing

### Embedded Terminal

Full pseudo-terminal (PTY) embedded in a resizable pane at the bottom of the workspace. Multi-session support with configurable shells.

- **Multi-session** — spawn multiple terminal sessions, switch between tabs
- **Configurable shell** — PowerShell 7, Windows PowerShell 5, CMD, or custom shell path
- **Auto-cwd** — opens at the active repository root

### UI & UX

A polished, responsive interface built for daily use.

- **Resizable panels** — sidebar, file list, right rail, and terminal height all adjustable
- **Four themes** — GitHub Dark, GitHub Light, Dim, and High Contrast with light/dark/system mode
- **Command palette** — fuzzy-search for commands, repos, and branches (Ctrl+Shift+P)
- **Keyboard shortcuts** — pull (Ctrl+Shift+G), commit focus (Ctrl+Shift+C), sidebar toggle (Ctrl+B), refresh (F5)
- **System tray** — minimize to tray with right-click actions (pull, notifications, discover, settings)
- **Windows Explorer integration** — "Open with GitLurk Desktop" context menu for folders
- **Browser extension** — "Open with GitLurk Desktop" in GitHub’s Code → Local menu ([`packages/extension`](packages/extension))

<p align="center">
  <img src="assets/cloneui.png" alt="Open with GitLurk Desktop in GitHub Code Local menu" width="480">
</p>

### CLI Companion

The `gitlurk` CLI wraps common GitHub and Git workflows:

```bash
gitlurk                 # open current directory in GitLurk Desktop
gitlurk open <path>     # open a local repository
gitlurk clone <url>     # clone via the desktop app

# GitHub CLI shortcuts
gitlurk gh run list
gitlurk runs
gitlurk watch [run-id]
gitlurk fork [repo]
gitlurk release create <tag>

# Git config management
gitlurk git config list --global
gitlurk git config set user.email "you@example.com" --global
```

[Full CLI reference →](docs/cli.md)

### Plugins

Extend GitLurk with plugins from the marketplace. Plugins run in sandboxed child processes with declared permissions.

- **Marketplace browser** — discover and install plugins from the in-app catalog
- **Permissions model** — `git.read`, `ui.toast`, `http.fetch`
- **JSON-RPC protocol** — host communicates with plugins over stdin/stdout

[Plugin specification →](docs/plugin-spec.md)

### Security

- **Path validation** — all Git operations validate paths against `..` traversal and system directories
- **IPC isolation** — all Tauri `invoke` calls go through a single typed wrapper
- **Protocol allowlist** — `gitlurk://` protocol only accepts `github.com` hosts
- **Token storage** — credentials stored in Windows Credential Manager, never exposed to the renderer
- **Plugin sandboxing** — child processes with declared permissions, no filesystem access by default
- **Secret scanning (advisory)** — regex scan of staged additions on commit/amend/fixup with redacted findings; it can miss secrets and flag harmless text, so treat a clean scan as a hint, not a guarantee

[Security model →](docs/security.md)

---

## Getting Started

### Prerequisites

- **Windows 10 or 11**
- **Git** — bundled portable Git is included as a fallback
- **GitHub CLI** (optional) — for CI features and developer panel

### Install

**Fastest path — Microsoft Store:** get **Git Lurk** from the <!-- pragma: allowlist secret -->
[Microsoft Store](https://apps.microsoft.com/detail/9NF5Z1126SL6). The Store <!-- pragma: allowlist secret -->
package is the packaged (MSIX) build, automatically updated through the
Microsoft Store app — no in-app updater runs in that build (see the
comparison below).

Or download the latest installer from GitHub Releases:

| Installer                     | Format         |
| ----------------------------- | -------------- |
| **GitLurk.Desktop.msi**       | Windows MSI    |
| **GitLurk.Desktop-setup.exe** | NSIS installer |

#### Store vs. MSI vs. NSIS — which should you pick?

|                | Microsoft Store         | GitHub Releases MSI       | GitHub Releases NSIS (setup.exe) |
| -------------- | ----------------------- | ------------------------- | -------------------------------- |
| Package        | Packaged MSIX app       | Windows Installer (MSI)   | NSIS setup EXE                   |
| Source         | Microsoft Store         | GitHub Releases           | GitHub Releases                  |
| Signing        | Re-signed by the Store  | Unsigned MSI              | Unsigned EXE                     |
| Updates        | Automatic via the Store | In-app updater (signed)   | In-app updater (signed)          |
| In-app updater | Disabled by design      | Enabled                   | Enabled                          |
| Best for       | Most users, zero upkeep | Scripted / fleet installs | Interactive installs             |

Notes:

- In-app updates for MSI/NSIS verify a Tauri updater signature (minisign)
  against `latest.json`; that is **not** a Windows Authenticode signature.
  SmartScreen may still warn on first launch of MSI/NSIS downloads.
- The Store build ships with the self-updater disabled
  (`tauri.store.conf.json`); updates arrive only through the Microsoft
  Store, so never mix channels on one machine expecting a single updater.
- All channels include the same app features; the difference is packaging,
  signing, and how updates arrive — not functionality.

**All-in-one scripts** (desktop app; optional CLI + browser extension):

```powershell
# PowerShell — desktop only
pwsh -File scripts/install.ps1

# Desktop + CLI + extension
pwsh -File scripts/install.ps1 -All

# Preview without downloading
pwsh -File scripts/install.ps1 -All -WhatIf
```

```bash
# Bash (Git Bash / WSL / macOS/Linux — desktop install is Windows-only)
bash scripts/install.sh
bash scripts/install.sh --all
bash scripts/install.sh --cli --extension --dry-run
```

Or install the CLI companion alone:

```bash
npm i -g @involvex/gitlurk-desktop
gitlurk install-desktop
```

The browser extension zip is published as `gitlurk-extension.zip` on each release. Load unpacked in Edge/Chrome after `install.ps1 -Extension` / `install.sh --extension`, or from Settings → General in the app.

### Quick Start

1. **Open a repo** — click "Open repository" or drag a folder onto the window
2. **Stage changes** — select files in the Changes view and click stage
3. **Review diffs** — click any file to see the diff
4. **Commit** — write a message or generate one with AI
5. **Push** — push to the remote

### GitHub Sign-In

1. Click **Sign In** in the sidebar
2. Enter the code at `https://github.com/login/device` <!-- pragma: allowlist secret -->
3. Pull requests, notifications, and discover features unlock automatically

---

## Development

```bash
# Prerequisites: Bun >=1.3.0, Rust toolchain
bun install
bun run --filter @gitlurk/shared build

# Frontend-only dev server
bun run dev

# Full desktop app (required for IPC)
bun run tauri:dev
```

### Project Structure

```
packages/
├── app/                  # Tauri desktop application (React + Rust)
│   ├── src/              # React frontend
│   └── src-tauri/        # Rust backend
├── shared/               # Typed IPC contracts and protocol parser
├── git/                  # Hybrid Git service (system + bundled fallback)
├── gh/                   # GitHub CLI wrapper
├── cli/                  # CLI companion (gitlurk command)
├── plugin-sdk/           # Plugin API type definitions
├── extension/            # Chrome/Edge WebExtension bridge (see packages/extension/README.md)
└── plugins/              # Plugin packages
```

### Code Quality

```bash
bun run lint              # ESLint
bun run format:check      # Prettier check
bun run typecheck         # TypeScript type checking (bun check)
bun test                  # Run all tests
```

[Architecture docs →](docs/architecture.md)

[User guide →](docs/user-guide.md) · [Troubleshooting →](docs/troubleshooting.md) · [Contributing →](CONTRIBUTING.md)

---

## License

MIT © [GitLurk](https://github.com/involvex/gitlurk) <!-- pragma: allowlist secret -->
