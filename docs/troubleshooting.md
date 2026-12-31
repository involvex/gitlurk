# GitLurk Desktop — Troubleshooting

Diagnoses for the most common Windows issues. If your problem is not
listed, collect the app version (sidebar footer / `gitlurk --version`),
the exact error text, and the steps you took, then open an issue at
<https://github.com/involvex/gitlurk/issues>. <!-- pragma: allowlist secret -->

## "Must run inside the desktop app" / IPC errors in the browser

Running only the Vite dev server (`bun run dev`) cannot exercise Tauri
IPC, so git/GitHub calls fail. For full functionality run the desktop
shell:

```bash
bun run tauri:dev
```

Bun-only development also fails if `@gitlurk/shared` was never built —
that package must build first:

```bash
bun install
bun run --filter @gitlurk/shared build
```

This project requires **Bun ≥ 1.3.0**; do not use npm/yarn/pnpm for
workspace development (they will not resolve the workspace correctly).

## The `gitlurk` CLI does not open the app

`gitlurk open <path>` resolves the executable in this order
(see [cli.md](./cli.md)):

1. `GITLURK_DESKTOP_EXE` environment variable,
2. `CARGO_TARGET_DIR` (release, then debug),
3. `.cargo/config.toml` target dir from the monorepo root,
4. `packages/app/src-tauri/target/{release,debug}` in a dev checkout,
5. fallback: `bun run --filter @gitlurk/app tauri dev …` (needs Bun and
   the Rust toolchain).

Fixes, in order:

- Install the desktop app (Microsoft Store, MSI/NSIS, or
  `gitlurk install-desktop`), or set `GITLURK_DESKTOP_EXE` to an existing
  `gitlurk-desktop.exe`.
- Make sure the CLI on your `PATH` is the current one (install the
  published package as documented in [cli.md](./cli.md), or run
  `bun link` from the repo root for development).
- In a dev checkout without cargo installed, step 5 fails silently
  because the child runs detached — install Rust or point the env var
  at a built/installed exe.

## Installer download returns 404

Hand-typed release URLs are brittle (owner names, casing, and asset
names all matter). Instead:

- Use the [Microsoft Store listing](https://apps.microsoft.com/detail/9NF5Z1126SL6), <!-- pragma: allowlist secret -->
  or the Releases page linked from the README.
- Or run the all-in-one script, which resolves the latest release
  itself:

  ```powershell
  pwsh -File scripts/install.ps1 -All -WhatIf   # preview first
  pwsh -File scripts/install.ps1 -All
  ```

  `-WhatIf` prints exactly what would be downloaded/installed without
  changing anything. (Windows PowerShell 5.1 also runs the script;
  PowerShell 7 is recommended.)

## Store, MSI, and NSIS confusion / duplicate installs

The Store build (packaged MSIX) and the GitHub MSI/NSIS builds are
**different install channels**:

- Store builds have the in-app updater disabled; updates come from the
  Microsoft Store only.
- MSI/NSIS builds update through the signed in-app updater.

Keep only one channel installed for predictable updates. If you switch
channels, uninstall the old one first (Settings → Apps), then install
the new one. SmartScreen warnings on MSI/NSIS downloads are expected
for now: releases carry a Tauri updater (minisign) signature, which is
not a Windows Authenticode signature — see
[ms-store.md](./ms-store.md).

## GitHub features are missing or empty

PRs, Issues, notifications, CI, and Discover need:

1. A signed-in GitHub account (sidebar → **Sign In** → device code at
   <https://github.com/login/device>). Tokens live in the Windows <!-- pragma: allowlist secret -->
   Credential Manager; if you revoked the app on GitHub, sign in again.
2. A `github.com` remote configured on the open repository (Branch
   panel → Remotes). Local-only repos still work fully offline.
3. Optionally, [GitHub CLI](https://cli.github.com) (`gh`) for the
   Developer panel and `gitlurk gh …` passthrough — missing `gh`
   degrades those extras, not the core git UI.

Pull-request rows are deliberately filtered out of the Issues panel;
use the Pull Requests section for PRs.

## Git LFS section says "not installed"

That is a status, not a crash: GitLurk shells out to the external
`git-lfs` binary and reports `installed: false` when it is absent.
Install Git LFS from <https://git-lfs.github.com>, reopen the
repository, then use **Track** for patterns (for example `*.psd`) and
**Re-run install (local)** for `git lfs install` in that repo.

## Submodule operations fail with "transport 'file' not allowed"

Git blocks the `file` transport for submodule clones made from local
paths (a security default since CVE-2022-39253). Normal https/ssh
submodule URLs are unaffected. For a **local test submodule** only,
allow it explicitly for that one command:

```bash
git -c protocol.file.allow=always submodule add <local-path> vendor/sub
```

Do not set `protocol.file.allow=always` globally — that re-opens the
hole for every repository you touch.

## Secret-scan dialog blocks my commit

That dialog is the advisory scan doing its job (see
[User guide: Advisory secret scan](./user-guide.md#advisory-secret-scan)):

- Findings are **redacted** in the dialog; GitLurk never echoes the
  matched secret back.
- **Commit anyway** continues with the paused action; cancelling leaves
  the index untouched.
- Placeholder-looking values (`example`, `your-key`, `***`) are skipped,
  but realistic false positives are still possible — that is expected
  for a regex-based advisory scan. When in doubt, unstage the file,
  replace the value with an environment reference, and re-stage.
- Very large staged patches are partially skipped (50-file / 512 KiB
  caps) and the dialog says so. Scan-internal errors fail open (the
  commit proceeds), so a clean pass is a hint, never a guarantee.

## Reflog undo refuses or warns

- Refusing the **current HEAD** entry is by design — there is nothing to
  undo to. Pick an older entry.
- The undo is a **hard reset**: uncommitted changes in tracked files are
  discarded. Commit or stash (`Branches` → Stash) first, then undo.
- Reflog entries expire (`git reflog expire` / gc). If the entry you
  need is gone, the commit may still be recoverable via `git fsck`
  in a terminal — outside the app.

## Branch deletion / cleanup surprises

Cleanup candidates are limited to branches merged into the default
branch or whose upstream branch is gone, and GitLurk will not offer to
delete the current branch, `main`, or `master`. If a branch you expect
is missing from the list, it is either unmerged or protected by those
rules — merge it first, or delete it explicitly from a terminal.

## Worktree remove is unavailable

You cannot remove the worktree that matches the currently open
repository path. Switch to another open repository first, then remove
the worktree from its Branch panel. `git worktree` also refuses to
remove locked or dirty worktrees — resolve those in a terminal.

## Explorer context-menu entries are missing

The menu is **opt-in** (top-bar **Explorer context menu** checkbox, or
Settings → General). Enabling it imports per-user keys:

```text
HKCU\Software\Classes\Directory\shell\GitLurkOpen
HKCU\Software\Classes\Directory\Background\shell\GitLurkOpen
```

(plus the **Open in Windows Terminal** companions). No admin rights are
needed for `HKCU`. If enabling reports a registry-import failure, your
registry may be policy-locked; the app surfaces that error instead of
partially applying. Disabling the checkbox removes the keys again.

## History looks incomplete

- **All branches** is off by default: History shows the current branch
  only. Turn it on to include local branches, tags, and remotes.
- **Load older** grows the window in steps of 80 (max 2,000). A
  one-commit story cannot grow further.
- A **per-file history** filter (from the Overview/Changes context
  menu) restricts the log to commits touching that file — clear it to
  see the full branch again.
- With a text filter active, layout still runs over the full loaded
  prefix, so very large histories filter more slowly than they render.

## Terminal opens with the wrong shell

The default is chosen during onboarding (Windows PowerShell 5.1 on
stock Windows) and changeable in Settings. Supported choices:
PowerShell 7, Windows PowerShell 5, CMD, or a custom shell executable
path. Confirm the custom path exists; sessions always start at the
active repository root.

## Dragged folder does nothing

Only the **first** dropped path is opened, and only if `git:is-repo`
confirms it is a repository. Dropping a plain folder, a file, or
several folders where the first is not a repo will not open anything —
use **Open** and pick the repository explicitly. Drag-and-drop needs
the Tauri shell; it is unavailable in Vite-only dev mode.

## Still stuck?

1. Re-run the failing flow and copy the exact error/toast text.
2. Note your install channel (Store vs. MSI vs. NSIS) and version
   (`gitlurk --version` or the sidebar).
3. Check whether the same repo works from a terminal
   (`git status`, `git log --oneline -5`) — that separates app bugs
   from repository state.
4. Open an issue with those details. For development setup problems,
   see [CONTRIBUTING.md](../CONTRIBUTING.md).
