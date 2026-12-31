# Roadmap

Shippable backlog for GitLurk Desktop. Detailed feature notes live in `suggestions.md`.

## Now

## Later

- [ ] Share advisory secret scanning: free announcement draft in SHARE.md
- [ ] Share amend/fixup secret scan: free announcement draft in SHARE.md
- [ ] Share drag-and-drop folder open: free announcement draft in SHARE.md
- [ ] Share read-only all-branches graph: free announcement draft in SHARE.md
- [ ] Partner Center Store resubmit — **blocked** until Authenticode (SHA256 Trusted Root) exists; do not resubmit unsigned `latest.msi`; do not convert to MSIX (see `docs/ms-store.md`)
- [ ] Share issue list / create / close: free announcement draft in SHARE.md
- [ ] Share Git LFS status / install / track: free announcement draft in SHARE.md
- [ ] Share AI Git help dialog: free announcement draft in SHARE.md
- [ ] Share AI PR description generation: free announcement draft in SHARE.md
- [ ] Share reflog undo: free announcement draft in SHARE.md
- [ ] Share branch rename + remote management: free announcement draft in SHARE.md
- [ ] Share submodules: free announcement draft in SHARE.md
- [ ] Share worktrees: free announcement draft in SHARE.md
- [ ] Share compare branches: free announcement draft in SHARE.md
- [ ] Share blame view: free announcement draft in SHARE.md
- [ ] Share workflow YAML viewer + CI-failure notifications: free announcement draft in SHARE.md
- [ ] Share plugin-contributed commands: free announcement draft in SHARE.md
- [ ] Share branch cleanup: free announcement draft in SHARE.md
- [ ] Share per-file history: free announcement draft in SHARE.md
- [ ] Share History Load older: free announcement draft in SHARE.md
- [ ] Share PR suggested changes: free announcement draft in SHARE.md
- [ ] Share raw unified PR diff toggle: free announcement draft in SHARE.md
- [ ] Share gh config read-back: free announcement draft in SHARE.md
- [ ] Share screenshot capture: free announcement draft in SHARE.md
- [ ] Share palette file-search: free announcement draft in SHARE.md
- [ ] Share file-type icons: free announcement draft in SHARE.md
- [ ] Share GPG signing config toggles: free announcement draft in SHARE.md
- [ ] Share external diff/merge presets: free announcement draft in SHARE.md
- [ ] Share per-repo notification preferences: free announcement draft in SHARE.md
- [ ] Share fixup commits: free announcement draft in SHARE.md
- [ ] Share all-in-one installers + extension Settings link: free announcement draft in SHARE.md

## Done

- [x] #35 Cross-repo search — `git:search-repos` read-only over stored repos (repo names + HEAD `git log`; exact short/full SHA via `rev-parse`); limit, bounded parallelism, `git:cancel-search`; missing/broken repos warn without failing; Dashboard panel + palette hits open History
- [x] Multi-line PR suggestion ranges — composer **Start line** + `github:submit-review` `startLine`/`startSide`; `extractPatchRange` rejects cross-hunk selections
- [x] GPG/SSH signing key detection — `dev:signing-keys` probes `gpg --list-secret-keys --with-colons` or `ssh-add -L`; Commit signing picker with free-text fallback
- [x] Issue labels on create and edit — `github:create-issue`/`update-issue` full label set; Issues panel chips + Labels editor; assignees/milestones still deferred
- [x] Advisory secret scan on amend and fixup — `amendCommit` / `fixupCommit` reuse staged `git:diff` scan; App-root redacted confirm resumes the paused action
- [x] #49 Drag & drop folder open — Tauri `onDragDropEvent` paths → `openRepoPath` (`git:is-repo`); extra dropped paths ignored
- [x] #30 Secret scanning (advisory) — regex scan of staged `git:diff` added lines; redacted confirm before commit; fail-open on scan errors
- [x] #17 Read-only visual branch graph — History **All branches** toggle (default off); `git:log` `allBranches` uses `--branches --tags --remotes HEAD` + `%D` ref chips; drag-and-drop merge/rebase deferred
- [x] #12 List forks + create PR from fork — `github:list-forks` + Developer panel List forks; Create PR targets parent with `owner:branch` head
- [x] #9 Issue list / create / close — `github:list-issues`/`create-issue`/`update-issue`; right-rail Issues panel + Create issue dialog
- [x] #24 Git LFS status / install / track — `git:lfs-status`/`install`/`track`; Branch panel LFS section
- [x] #21 AI Git help dialog — `ai:git-help` + command palette dialog (explain only)
- [x] #20 AI PR description generation — `ai:generate-pr-description` from `base...head`; Create PR dialog button
- [x] #47 Reflog undo — `git:reflog`/`git:reflog-undo`; History **Undo via reflog…** + confirm hard-reset (refuses current HEAD)
- [x] Branch rename + remote management — `git:branch-rename`; `git:remote-list`/`remove`/`set-url` (+ existing add); Branch panel Rename + Remotes section
- [x] #23 Submodule status / init / update — `git:submodule-status`/`init`/`update`; Branch panel list + Init/Update (all or per path)
- [x] #32 Worktrees — `git:worktree-list`/`add`/`remove`; Branch panel list + Open/Remove + Add worktree (registers via addRepo)
- [x] #46 Compare branches — `git:compare` three-dot diff + ahead/behind; Branch panel Diff / Compare… → Changes ComparePanel
- [x] #43 Blame view — `git:blame` porcelain + Changes blame panel; Overview/Changes **View blame**; click SHA → History
- [x] #3 Basic merge / rebase + abort — Branch panel Merge/Rebase + `git:merge`/`git:rebase`/`git:abort`/`git:in-progress` (no 3-way conflict UI)
- [x] #1 Line-level staging inside a hunk — selectable add/del lines + `buildPartialHunkPatch` → `git:apply-cached`
- [x] Microsoft Store EXE/MSI prep — privacy policy, Partner Center checklist, `scripts/build-store.ps1` (updater off); Store resubmit blocked until Authenticode
- [x] #10 Workflow YAML viewer + CI-failure notifications — CI dialog Workflow tab + run filters; fetch poll OS notify on newly failed runs
- [x] #52 Plugin-contributed commands — manifest `contributes.commands` listed/invoked via host; Plugins panel + palette
- [x] #45 Branch cleanup (merged/stale) — Branch panel cleanup candidates + delete; protects current/main/master
- [x] #44 Per-file history — `git:log`/`git:show` `file` pathspec; Overview/Changes context menu → History filter
- [x] #42 Fixup commits — `git:commit-fixup` + History Fixup + Changes fixup target picker
- [x] All-in-one install scripts + extension Settings link + release zip upload + history/status/refresh perf
- [x] #37 Per-repo notification preferences — mute per repo in Settings + sidebar; gates fetch OS notify and matching GitHub threads
- [x] #33 External diff/merge tool presets — Settings → Tools applies git difftool/mergetool via `dev:git-config-set`
- [x] #29 GPG signing config toggles — Developer panel Commit signing via `dev:git-config-get/set`
- [x] #16 File-type icons in tree — Overview explorer shows icons by extension/name
- [x] #13 Palette file-search entries — type in the command palette to jump to repo files
- [x] Screenshot capture action — call `screenshot:capture` with save-path dialog
- [x] gh config read-back in Developer panel — call `dev:gh-config-get` from UI
- [x] Raw unified PR diff toggle — wire `github:pr-diff` into PR detail UI (Per-file / Raw unified)
- [x] #11 PR "suggested changes" — Suggest change inserts a GitHub suggestion fence in `LineCommentComposer`
- [x] #4 History pagination ("Load older") — grow `git log -n` prefix from History panel
