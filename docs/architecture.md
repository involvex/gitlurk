# GitLurk Desktop Architecture

## Overview

GitLurk Desktop uses a Tauri 2 main process (Rust) for OS integration and a React renderer for UI and orchestration. Business logic flows through a typed IPC layer defined in `@gitlurk/shared`.

## Layers

1. **Renderer (React + Zustand)** — UI, dispatcher, domain stores
2. **IPC (`@gitlurk/shared`)** — Channel contracts and events
3. **Main (Rust)** — Git execution, auth, dialogs, tray, protocol handler
4. **Integrations** — Browser extension, Explorer context menu, MCP localhost API

## Data Flow

```
GitHub.com / Extension → gitlurk:// → Rust protocol parser → url-action event → Dispatcher → Git commands
```

## Security

- Protocol URLs allowlisted to `github.com`
- Repo paths validated before any git operation
- MCP HTTP bound to `127.0.0.1` with bearer token
- Plugins run in child processes with declared permissions

## Repository map

| Path                  | Contents                                                               |
| --------------------- | ---------------------------------------------------------------------- |
| `packages/app`        | Tauri shell: React frontend (`src/`) + Rust backend (`src-tauri/`)     |
| `packages/shared`     | Typed IPC contracts, `gitlurk://` protocol parser, path validators     |
| `packages/git`        | Hybrid git service types (system git + bundled fallback)               |
| `packages/gh`         | GitHub CLI (`gh`) wrapper used by the CLI companion                    |
| `packages/cli`        | `gitlurk` command (desktop launcher + `gh`/git-config passthrough)     |
| `packages/extension`  | Chrome/Edge WebExtension ("Open with GitLurk Desktop" in Code → Local) |
| `packages/plugin-sdk` | Plugin API type definitions                                            |
| `packages/plugins`    | Example/bundled plugin packages                                        |
| `scripts`             | Installers (`install.ps1`/`install.sh`), release, MSIX/Store builds    |
| `site`, `docs`        | Project site sources and documentation                                 |

Build order matters: `@gitlurk/shared` must be built before dependent
packages (`bun run --filter @gitlurk/shared build`).

## Renderer (React + Zustand)

- `packages/app/src/ipc/client.ts` is the **only** place that calls
  Tauri `invoke()`. UI code calls typed wrappers; channel names use
  colon notation (`git:status`, `github:list-issues`) and map to Rust
  commands by replacing `:` with `_` (`git_status`).
- Channel request/response contracts live in
  `packages/shared/src/ipc/channels.ts` and are shared verbatim with
  the Rust command signatures.
- State lives in Zustand slices (`repos`, `auth`, `git-ops`, `ui`) under
  `packages/app/src/stores/`. Components subscribe with selectors;
  non-component code uses `useAppStore.getState()`.
- `packages/app/src/dispatcher/index.ts` orchestrates actions: IPC
  call → store update → toast/error. Advisory secret scanning for
  commit/amend/fixup runs in the dispatcher layer over the staged
  `git:diff` patch (`packages/app/src/lib/secret-scan.ts`) before the
  git command is dispatched.
- Folder drag-and-drop is wired in `App.tsx` via Tauri's
  `onDragDropEvent`, opening the first dropped path after an
  `git:is-repo` check.

## Rust backend (`packages/app/src-tauri/src/`)

| Module                                      | Responsibility                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib.rs`, `main.rs`                         | App setup, command registration, tray, single-instance handling                                                                             |
| `commands/`                                 | Tauri command handlers (one thin layer over services)                                                                                       |
| `git_service.rs`                            | All git execution: status/log/diff/blame/compare, branches, worktrees, submodules, LFS, reflog, merge/rebase (system git, bundled fallback) |
| `gh_service.rs`                             | GitHub API operations behind the `github:*` channels                                                                                        |
| `protocol.rs`                               | `gitlurk://` URL parsing (github.com allowlist) and CLI-arg parsing                                                                         |
| `registry.rs`                               | Explorer context-menu registration (opt-in `.reg` import under HKCU)                                                                        |
| `pty_session.rs`, `terminal.rs`             | Embedded pseudo-terminal sessions                                                                                                           |
| `tray.rs`, `hotkeys.rs`                     | System tray menu and global hotkey capture (Ctrl+K stays fixed in-app)                                                                      |
| `mcp_server.rs`                             | Localhost MCP hook (`127.0.0.1`, bearer-token auth)                                                                                         |
| `plugin_host.rs`                            | Plugin child processes, JSON-RPC over stdin/stdout                                                                                          |
| `repo_watcher.rs`                           | Filesystem watching for repo state refresh                                                                                                  |
| `env_config.rs`                             | `.env` / bundled `oauth.env` loading for OAuth configuration                                                                                |
| `process_util.rs`, `gitignore_templates.rs` | Shared process helpers and .gitignore template data                                                                                         |

Git history pagination intentionally grows a continuous
`git log --graph -n <limit>` prefix (limit clamped Rust-side) instead
of using `--skip`, so the rendered graph always matches a real git
prefix. The `allBranches` flag switches the log to
`--branches --tags --remotes HEAD` with `%D` ref decoration.

## Integrations and data flow

```text
GitHub.com / Browser extension ──▶ gitlurk:// URL ──▶ Rust protocol.rs
Windows Explorer ──▶ --open-local "<path>" ──────────┤ (explorer-menu flag)
CLI (gitlurk open) ──▶ --open-local=<path> ──────────┤
Drag & drop ──▶ onDragDropEvent ─────────────────────┘
        │
        ▼
url-action / open event ──▶ Dispatcher ──▶ typed IPC ──▶ Rust services
```

- **Extension bridge:** the WebExtension opens
  `gitlurk://openRepo/…` URLs; the Rust parser validates the host and
  emits a typed url-action the dispatcher consumes (clone dialog etc.).
- **Explorer menu:** opt-in via a flag file in the app data dir;
  `registry.rs` writes and imports a `.reg` file with per-user (`HKCU`)
  `Directory\shell\GitLurkOpen` entries. Disabling imports the removal
  file. See the [user guide](./user-guide.md#explorer-integration).
- **MCP hook:** binds `127.0.0.1` on an ephemeral port and requires a
  bearer token stored under `%APPDATA%` (see [security.md](./security.md)).

## Plugins

Manifests (`gitlurk.plugin.json`) declare `contributes.commands`;
those commands are listed by `plugins:list-installed` and invoked only
when declared. The host speaks one JSON line per request over the
plugin child's stdin using `bun` + the plugin entry point. No
filesystem access exists without an explicit manifest permission.
Specification: [plugin-spec.md](./plugin-spec.md).

## Packaging and update channels

Three distribution channels share one codebase but differ in packaging
and updating (user-facing comparison in the
[README](../README.md#store-vs-msi-vs-nsis--which-should-you-pick)):

- **GitHub MSI/NSIS** — Tauri bundles (`msi`, `nsis` targets). The
  in-app updater polls a signed `latest.json` endpoint and verifies
  Tauri minisign signatures; `createUpdaterArtifacts` is enabled.
- **Microsoft Store (MSIX)** — `scripts/build-store.ps1` builds an MSI
  from `tauri.store.conf.json` with the updater stripped (empty
  endpoints, `createUpdaterArtifacts: false`), then
  `scripts/build-msix.ps1` packs the MSI payload as an unsigned MSIX
  for Partner Center, which re-signs it. Store updates are delivered by
  the Microsoft Store itself. See [msix.md](./msix.md) and
  [ms-store.md](./ms-store.md).
- **All-in-one scripts** — `scripts/install.ps1` / `install.sh` resolve
  the latest GitHub release and optionally add the CLI and browser
  extension; supports `-WhatIf` / `--dry-run` previews.
