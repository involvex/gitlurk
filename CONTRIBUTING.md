# Contributing to GitLurk Desktop

Thanks for helping improve GitLurk Desktop. This project is a
Windows-focused Tauri 2 + React/TypeScript git client; please read the
[README](./README.md) feature overview and the
[architecture notes](./docs/architecture.md) before your first change.

## Prerequisites

- **Windows 10 or 11** (primary target; CI runs on Windows)
- **Bun ≥ 1.3.0** — package manager, runtime, and bundler for this repo.
  Do not use npm/yarn/pnpm for workspace development.
- **Rust toolchain** (stable) — required for `tauri:dev` and builds.
- **Git** — a system git is used when present; harmless for development.
- **GitHub CLI (`gh`)** — optional; needed for CI/Developer-panel work.

## Setup

```bash
bun install
bun run --filter @gitlurk/shared build   # REQUIRED first
```

`@gitlurk/shared` holds the typed IPC contracts every other package
depends on. If imports fail, rebuild it before debugging anything else.

## Development

```bash
bun run tauri:dev   # full desktop app with IPC (required for real use)
bun run dev         # Vite frontend only — IPC features will error
```

Full-app behavior (git commands, dialogs, tray, protocol links) only
works inside the Tauri shell. Vite-only mode is for previewing layout.

## Before you commit

Run the formatter **before every commit**, including Markdown/docs:

```bash
bun run format
bun run format:check
bun run lint
bun run typecheck
bun test
```

CI runs format check, lint, tests, typecheck, and a frontend build on
Windows; all must pass. Prettier settings: semicolons, single quotes,
trailing commas, 80-column width, LF endings.

## Testing guidance

- Unit tests live in `__tests__/` directories next to the code they
  cover and run with Bun's test runner (`bun test`); global setup is in
  `test/setup.ts`.
- For manual git-flow testing, use a **throwaway repository outside the
  tree** (for example under `%TEMP%`):

  ```powershell
  $demo = Join-Path $env:TEMP 'gitlurk-demo'
  git init -b main $demo
  ```

  Exercise stage/commit, submodules (local test submodules need
  `git -c protocol.file.allow=always submodule add …`), and reflog
  flows there, then delete it. **Never** create real pull requests,
  forks, tags, or releases on GitHub while testing.

- UI changes: include fresh screenshots (or a short screen recording)
  in the PR description so reviewers can see the result in `tauri:dev`.

## Code conventions

- **Typed IPC only:** all renderer→Rust calls go through
  `packages/app/src/ipc/client.ts`; never call Tauri `invoke()` from UI
  code. Channel names are colon-separated (`git:status`) and defined in
  `packages/shared/src/ipc/channels.ts`.
- **State:** Zustand slices in `packages/app/src/stores/`; components
  select slices (`useAppStore((s) => s.repos)`) instead of subscribing
  to the whole store. Actions go through the dispatcher
  (`packages/app/src/dispatcher/index.ts`), which wraps IPC in
  try/catch and surfaces errors/toasts.
- **Security:** validate every filesystem path before git operations
  (see `packages/shared` path validators); `gitlurk://` URLs accept
  `github.com` hosts only; never commit `.env` files — OAuth client
  secrets stay in the Rust backend.
- **TypeScript:** strict mode, ES2022 target, ESM everywhere, no `any`
  where a shared type exists. Functional React components only.
- **Rust:** edition 2021, Serde for IPC types, explicit Tauri
  capabilities.

## Commits and pull requests

- Conventional commits: `type(scope): description`
  (for example `feat(app): add reflog undo`, `docs: update user guide`).
  Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`,
  `ci`. Keep commits atomic — one logical change per commit.
- Update docs when behavior changes: README features, the
  [user guide](./docs/user-guide.md), [cli.md](./docs/cli.md), and
  CHANGELOG-worthy notes in the PR description.
- PR descriptions should state **what** changed and **why**, list the
  Windows checks you ran (commands + disposable-repo scenarios), and
  call out anything left open. Link related issues.
- Do not create tags or GitHub releases from contributor PRs; releases
  are cut by maintainers (`bun run release`).

## Reporting bugs

Include: install channel (Microsoft Store / MSI / NSIS) and version,
the exact error text, steps to reproduce, and whether the same
repository behaves correctly from a terminal (`git status`,
`git log --oneline -5`). See
[troubleshooting](./docs/troubleshooting.md) first — several known
gotchas (Vite-only mode, unbuilt `@gitlurk/shared`, file-transport
submodules) are documented there.

## License

By contributing you agree your changes are licensed under the MIT
license (see [LICENSE](./LICENSE)).
