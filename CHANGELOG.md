# Changelog

All notable changes to GitLurk Desktop.

## [Unreleased]

- feat(app): add multi-line PR suggestion ranges
- feat(app): detect signing keys for commit signing
- feat(app): add issue labels on create and edit
- docs: complete user documentation for v0.1.13 ([b584911](https://github.com/involvex/gitlurk/commit/b584911))
- docs: record amend/fixup secret scan and folder drop ([7877831](https://github.com/involvex/gitlurk/commit/7877831))
- feat(app): scan amend/fixup secrets and open dropped folders ([9d4a04c](https://github.com/involvex/gitlurk/commit/9d4a04c))

## [v0.1.13](https://github.com/involvex/gitlurk/releases/tag/v0.1.13) - 2026-12-30

- v0.1.13 ([d3d7c3d](https://github.com/involvex/gitlurk/commit/d3d7c3d))
- test(app): assemble secret-scan fixtures at runtime ([9746018](https://github.com/involvex/gitlurk/commit/9746018))
- feat(app): advisory secret scan of staged changes before commit ([7e5063c](https://github.com/involvex/gitlurk/commit/7e5063c))
- docs(roadmap): mark visual branch graph done ([4568a4a](https://github.com/involvex/gitlurk/commit/4568a4a))
- feat(history): add all-branches read-only graph toggle ([5b9bfd8](https://github.com/involvex/gitlurk/commit/5b9bfd8))
- feat(app): list forks and create PRs from a fork ([995afb7](https://github.com/involvex/gitlurk/commit/995afb7))
- fix(protocol): decode percent-encoded payloads in gitlurk deep links ([9e133c9](https://github.com/involvex/gitlurk/commit/9e133c9))
- test(shared): replace cursor with grok-build in external tools test ([8588e67](https://github.com/involvex/gitlurk/commit/8588e67))
- style(vscode): fix indentation in settings ([73471d8](https://github.com/involvex/gitlurk/commit/73471d8))
- chore(deps): bump dependencies and package versions to 0.1.12 ([feb10b0](https://github.com/involvex/gitlurk/commit/feb10b0))
- refactor(external-tools): replace Cursor with Grok Build ([a7742f3](https://github.com/involvex/gitlurk/commit/a7742f3))
- style(docs): format suggestions.md for Prettier CI ([ad512ac](https://github.com/involvex/gitlurk/commit/ad512ac))
- feat(app): add GitHub issue list, create, and close ([ea46134](https://github.com/involvex/gitlurk/commit/ea46134))
- feat(app): add Git LFS panel and AI git help / PR descriptions ([f67ad69](https://github.com/involvex/gitlurk/commit/f67ad69))
- feat(git): reflog undo and branch remote management ([7d16ebf](https://github.com/involvex/gitlurk/commit/7d16ebf))
- fixed formatting ([ce85645](https://github.com/involvex/gitlurk/commit/ce85645))
- feat(git): list, init, and update submodules from Branch panel ([36f1e54](https://github.com/involvex/gitlurk/commit/36f1e54))
- docs(ms-store): align store vs github channel table columns ([b6402ce](https://github.com/involvex/gitlurk/commit/b6402ce))
- fix(msix): map WiX cabinet for Store identity and payload ([b3d6ba9](https://github.com/involvex/gitlurk/commit/b3d6ba9))
- fix(msix): use schema-valid Partner Center placeholders for makeappx ([2460c95](https://github.com/involvex/gitlurk/commit/2460c95))
- fix(msix): preserve MSI path with spaces for CI env and 7z extract ([3556bc6](https://github.com/involvex/gitlurk/commit/3556bc6))
- fix(msix): extract MSI with 7-Zip to avoid msiexec hang on CI ([e9189e1](https://github.com/involvex/gitlurk/commit/e9189e1))
- fix(ci): split msix job steps, explicit MSI paths, 45m timeout ([e9e350e](https://github.com/involvex/gitlurk/commit/e9e350e))
- ci(msix): rust cache and lighter release profile for packaging job ([5aabdbb](https://github.com/involvex/gitlurk/commit/5aabdbb))
- style(docs): format msix.md with Prettier ([3f95f4d](https://github.com/involvex/gitlurk/commit/3f95f4d))
- feat(ci): add unsigned MSIX packaging for Microsoft Store upload ([f109130](https://github.com/involvex/gitlurk/commit/f109130))

## [v0.1.12](https://github.com/involvex/gitlurk/releases/tag/v0.1.12) - 2026-12-05

- v0.1.12 ([746c51f](https://github.com/involvex/gitlurk/commit/746c51f))
- feat(git): list, add, and remove worktrees from Branch panel ([0f8db40](https://github.com/involvex/gitlurk/commit/0f8db40))
- feat(git): compare two branches with three-dot diff ([43dbcc1](https://github.com/involvex/gitlurk/commit/43dbcc1))
- feat(git): add blame view with porcelain IPC and History jump ([86dbf37](https://github.com/involvex/gitlurk/commit/86dbf37))
- feat(git): basic merge, rebase, and abort from Branch panel ([c594a47](https://github.com/involvex/gitlurk/commit/c594a47))
- style: prettier Store docs and partial-hunk ([8f8b90b](https://github.com/involvex/gitlurk/commit/8f8b90b))
- feat(app): stage or unstage selected diff lines in a hunk ([f04f4fa](https://github.com/involvex/gitlurk/commit/f04f4fa))
- docs(store): pause Store resubmit; roadmap line-level staging ([5803649](https://github.com/involvex/gitlurk/commit/5803649))
- fix(security): close CodeQL and Dependabot alerts ([67c15fe](https://github.com/involvex/gitlurk/commit/67c15fe))
- style(store): prettier Pages and ms-store files ([5d6d9dc](https://github.com/involvex/gitlurk/commit/5d6d9dc))
- feat(store): host MSI and listing pages on GitHub Pages ([40e6354](https://github.com/involvex/gitlurk/commit/40e6354))
- fix(store): use CARGO_TARGET_DIR and ignore MinGit download noise ([e630581](https://github.com/involvex/gitlurk/commit/e630581))
- fix(store): guard downloadAndInstallUpdate on Store builds ([3c9b80b](https://github.com/involvex/gitlurk/commit/3c9b80b))
- style(store): prettier ms-store docs and updater ([5108d54](https://github.com/involvex/gitlurk/commit/5108d54))
- feat(store): prepare Microsoft Store MSI path with updater disabled ([8d9a753](https://github.com/involvex/gitlurk/commit/8d9a753))

## [v0.1.11](https://github.com/involvex/gitlurk/releases/tag/v0.1.11) - 2026-12-03

- v0.1.11 ([e43e3ae](https://github.com/involvex/gitlurk/commit/e43e3ae))
- fix(app): address workflow viewer review and prettier ([595b7cd](https://github.com/involvex/gitlurk/commit/595b7cd))
- feat(app): add workflow YAML viewer, run filters, and CI failure notifies ([9a058d6](https://github.com/involvex/gitlurk/commit/9a058d6))
- fix(plugins): remove duplicate AGENTS note and fix Prettier ([e4b1e85](https://github.com/involvex/gitlurk/commit/e4b1e85))
- feat(plugins): wire contributed commands into host, palette, and panel ([e1cc943](https://github.com/involvex/gitlurk/commit/e1cc943))
- feat(app): add merged and stale branch cleanup in Branch panel ([91a2a3a](https://github.com/involvex/gitlurk/commit/91a2a3a))
- feat(app): add per-file commit history from Overview and Changes ([cc17aa7](https://github.com/involvex/gitlurk/commit/cc17aa7))
- feat(app): add fixup commits from History and Changes ([d716c1c](https://github.com/involvex/gitlurk/commit/d716c1c))

## [v0.1.10](https://github.com/involvex/gitlurk/releases/tag/v0.1.10) - 2026-12-03

- v0.1.10 ([f37da81](https://github.com/involvex/gitlurk/commit/f37da81))
- feat(app): add all-in-one installers, extension settings link, and perf pass ([1634791](https://github.com/involvex/gitlurk/commit/1634791))
- feat(app): add per-repository notification mute preferences ([f4129c8](https://github.com/involvex/gitlurk/commit/f4129c8))
- feat(app): add git diff/merge tool presets in Settings ([a77b46c](https://github.com/involvex/gitlurk/commit/a77b46c))
- feat(app): add GPG signing config toggles in Developer panel ([06351ea](https://github.com/involvex/gitlurk/commit/06351ea))
- feat(app): add file-type icons to the overview tree ([f44e275](https://github.com/involvex/gitlurk/commit/f44e275))
- feat(app): add file search to the command palette ([daf6bbb](https://github.com/involvex/gitlurk/commit/daf6bbb))
- feat(app): wire screenshot capture to save dialog ([6ac55ae](https://github.com/involvex/gitlurk/commit/6ac55ae))
- feat(app): add gh config get in Developer panel ([f4e8203](https://github.com/involvex/gitlurk/commit/f4e8203))
- feat(app): add raw unified PR diff toggle ([e522137](https://github.com/involvex/gitlurk/commit/e522137))
- style: prettier-format suggestions.md ([de852a0](https://github.com/involvex/gitlurk/commit/de852a0))
- feat(app): add PR suggested-change comments ([aa253b0](https://github.com/involvex/gitlurk/commit/aa253b0))
- style(app): prettier-format dispatcher loadOlderCommits ([fca0419](https://github.com/involvex/gitlurk/commit/fca0419))
- feat(app): load older commits in history ([a712d0f](https://github.com/involvex/gitlurk/commit/a712d0f))
- docs(roadmap): refresh verified backlog and correct suggestion statuses ([8be72f9](https://github.com/involvex/gitlurk/commit/8be72f9))

## [v0.1.9](https://github.com/involvex/gitlurk/releases/tag/v0.1.9) - 2026-11-28

- v0.1.9 ([d4de2c4](https://github.com/involvex/gitlurk/commit/d4de2c4))
- fix(shared): clear unused-var lint in channel shape test ([6f5d85b](https://github.com/involvex/gitlurk/commit/6f5d85b))
- feat(app): merge, close, and reopen PRs from the detail view ([176176f](https://github.com/involvex/gitlurk/commit/176176f))

## [v0.1.8](https://github.com/involvex/gitlurk/releases/tag/v0.1.8) - 2026-11-26

- v0.1.8 ([2ac3d35](https://github.com/involvex/gitlurk/commit/2ac3d35))
- feat(app): add inline pull request review comments ([ccf0270](https://github.com/involvex/gitlurk/commit/ccf0270))
- v0.1.7 ([f8cc9eb](https://github.com/involvex/gitlurk/commit/f8cc9eb))
- formatting ([5eeedc0](https://github.com/involvex/gitlurk/commit/5eeedc0))
- feat(app): close the in-app pull request loop ([95a7dc7](https://github.com/involvex/gitlurk/commit/95a7dc7))
- chore(deps): bump Tauri/JS packages and switch typecheck to bun check ([4c8004a](https://github.com/involvex/gitlurk/commit/4c8004a))

## [v0.1.6](https://github.com/involvex/gitlurk/releases/tag/v0.1.6) - 2026-11-15

- v0.1.6 ([9d0d98b](https://github.com/involvex/gitlurk/commit/9d0d98b))
- feat(app): add repos dashboard and create-PR flow ([b234877](https://github.com/involvex/gitlurk/commit/b234877))
- chore(lint): upgrade to eslint 10 and react-hooks 7 ([11f3e89](https://github.com/involvex/gitlurk/commit/11f3e89))
- chore(terminal): upgrade xterm to 6.0.0 ([9c8149b](https://github.com/involvex/gitlurk/commit/9c8149b))
- chore(tauri): align JS and Rust to 2.12.1 ([b53c6dd](https://github.com/involvex/gitlurk/commit/b53c6dd))
- chore(deps): bump react, zustand, tailwind, prettier, @types/bun ([098bb98](https://github.com/involvex/gitlurk/commit/098bb98))
- build(deps): bump Bun types ([054b424](https://github.com/involvex/gitlurk/commit/054b424))
- fix(client): harden external tools ([902ccd5](https://github.com/involvex/gitlurk/commit/902ccd5))
- feat(app): add configurable external open tools for context menus ([4960319](https://github.com/involvex/gitlurk/commit/4960319))
- chore(extension): add CRX pack via @involvex/ext-cli ([2026bd8](https://github.com/involvex/gitlurk/commit/2026bd8))
- feat(cli): add PowerShell completions and publish 0.1.6 ([3d71b09](https://github.com/involvex/gitlurk/commit/3d71b09))

## [v0.1.5](https://github.com/involvex/gitlurk/releases/tag/v0.1.5) - 2026-09-24

- v0.1.5 ([12f77a9](https://github.com/involvex/gitlurk/commit/12f77a9))
- feat(extension): open in-app clone UI from browser bridge ([2398ad3](https://github.com/involvex/gitlurk/commit/2398ad3))
- fix(app): keep ConPTY alive on view swap and add Copy Path menus ([ba0a0f5](https://github.com/involvex/gitlurk/commit/ba0a0f5))
- feat(gitignore): add 9 more templates (total 32) ([3ecb384](https://github.com/involvex/gitlurk/commit/3ecb384))
- feat(gitignore): implement .gitignore editor with embedded templates ([605b081](https://github.com/involvex/gitlurk/commit/605b081))
- fix(app): persist parent directory as default clone dir ([41beb3b](https://github.com/involvex/gitlurk/commit/41beb3b))
- feat(app): in-app update check and install UI ([1e3c1b9](https://github.com/involvex/gitlurk/commit/1e3c1b9))
- chore(release): embed updater public key and document signing env ([e211036](https://github.com/involvex/gitlurk/commit/e211036))
- docs: mark delivered suggestions and refresh stats ([87fd922](https://github.com/involvex/gitlurk/commit/87fd922))
- feat(dev): diagnostics export bundle ([b1e92cd](https://github.com/involvex/gitlurk/commit/b1e92cd))
- feat(app): image and binary diff previews ([aa920c4](https://github.com/involvex/gitlurk/commit/aa920c4))
- feat(app): ignore-whitespace diff toggle and autocrlf hint ([019d4f0](https://github.com/involvex/gitlurk/commit/019d4f0))
- feat(app): commit revert and copy-SHA actions in history ([bffb5e6](https://github.com/involvex/gitlurk/commit/bffb5e6))
- docs: re-audit feature suggestions and add five new items ([6ce56d2](https://github.com/involvex/gitlurk/commit/6ce56d2))
- feat(app): structured CI job viewer and SVG history graph ([08fd050](https://github.com/involvex/gitlurk/commit/08fd050))
- feat(app): add hunk staging ops, cherry-pick, amend, and settings backup ([e438fba](https://github.com/involvex/gitlurk/commit/e438fba))

## [v0.1.4](https://github.com/involvex/gitlurk/releases/tag/v0.1.4) - 2026-08-25

- v0.1.4 ([689cc9c](https://github.com/involvex/gitlurk/commit/689cc9c))
- feat(app): add fork & clone to Clone Dialog with remembered destination ([d14e362](https://github.com/involvex/gitlurk/commit/d14e362))
- feat(app): add tag management, commit templates, and notification enhancements ([a6645cd](https://github.com/involvex/gitlurk/commit/a6645cd))
- chore: update demo-repo submodule reference ([19a2a16](https://github.com/involvex/gitlurk/commit/19a2a16))
- feat(app): add screenshot capture ([330b338](https://github.com/involvex/gitlurk/commit/330b338))

## [v0.1.3](https://github.com/involvex/gitlurk/releases/tag/v0.1.3) - 2026-07-27

- v0.1.3 ([9c3c3c6](https://github.com/involvex/gitlurk/commit/9c3c3c6))
- feat(app): add Overview file tree, multi-terminal, and shell path fix ([b881148](https://github.com/involvex/gitlurk/commit/b881148))
- feat(app): themes, hotkeys, and Discover polish ([03118a7](https://github.com/involvex/gitlurk/commit/03118a7))

## [v0.1.2](https://github.com/involvex/gitlurk/releases/tag/v0.1.2) - 2026-07-16

- v0.1.2 ([c8b2f1f](https://github.com/involvex/gitlurk/commit/c8b2f1f))
- docs: add feature suggestions overview ([f56e020](https://github.com/involvex/gitlurk/commit/f56e020))
- feat: implement stash, discard, staging, history, and command palette ([c0cd21c](https://github.com/involvex/gitlurk/commit/c0cd21c))
- # AGENTS.md — GitLurk Desktop ([4671111](https://github.com/involvex/gitlurk/commit/4671111))
- fix: harden built-in terminal shell resolution on Windows ([976c074](https://github.com/involvex/gitlurk/commit/976c074))
- feat: clone flags, terminal shell setting, and faster settings ([1e81e63](https://github.com/involvex/gitlurk/commit/1e81e63))
- chore: bump safe patch and minor dependencies ([3e6b5b6](https://github.com/involvex/gitlurk/commit/3e6b5b6))
- fix: unblock CI typecheck and Prettier for shared/git ([d4fcce3](https://github.com/involvex/gitlurk/commit/d4fcce3))
- feat: add minimize-to-tray setting ([2c954d7](https://github.com/involvex/gitlurk/commit/2c954d7))
- fix: unfreeze Developer panel and add bell + tray actions ([90aa096](https://github.com/involvex/gitlurk/commit/90aa096))
- feat: in-app CI watch, sidebar action, and npm CLI package ([62c172e](https://github.com/involvex/gitlurk/commit/62c172e))
- feat: add gh pairing CLI, git config, and Developer panel ([e5b9714](https://github.com/involvex/gitlurk/commit/e5b9714))
- Harden CI portable Git install and app typecheck paths. ([f27da97](https://github.com/involvex/gitlurk/commit/f27da97))

## [v0.1.1](https://github.com/involvex/gitlurk/releases/tag/v0.1.1) - 2026-07-16

- Fix portable Git script repo-root path for CI. ([3d30d6b](https://github.com/involvex/gitlurk/commit/3d30d6b))
- Fix CI format EOL and release shared types build. ([5785f44](https://github.com/involvex/gitlurk/commit/5785f44))
- Normalize LF line endings for Prettier on CI. ([652b18d](https://github.com/involvex/gitlurk/commit/652b18d))
- v0.1.1 ([6c6794e](https://github.com/involvex/gitlurk/commit/6c6794e))
- Add GitHub funding config. ([02131c2](https://github.com/involvex/gitlurk/commit/02131c2))
- Add bun version bumper used by the release script. ([1a38356](https://github.com/involvex/gitlurk/commit/1a38356))
- Fix CI prettier check and add Tauri release script. ([8ac14d9](https://github.com/involvex/gitlurk/commit/8ac14d9))
- Add Discover hub, AI commits, resizable panels, and fix CLI open. ([fcc7efb](https://github.com/involvex/gitlurk/commit/fcc7efb))
- ✨ feat: load GitHub OAuth config from root .env ([53e790d](https://github.com/involvex/gitlurk/commit/53e790d))
- ✨ feat: add Phase 2 features and fix IPC command routing ([af7a334](https://github.com/involvex/gitlurk/commit/af7a334))
- fixes ([e6190f8](https://github.com/involvex/gitlurk/commit/e6190f8))
- fixes ([f9c43b8](https://github.com/involvex/gitlurk/commit/f9c43b8))
- created the desktop app ([9eca563](https://github.com/involvex/gitlurk/commit/9eca563))
