# GitLurk Desktop — Feature Suggestions

A collection of features that can be implemented to enhance GitLurk Desktop.

**Legend:** ✅ DONE · 🟡 PARTIAL · ❌ NOT STARTED

_Audited against codebase on 2026-11-28._

## Roadmap — verified shippable backlog

_Each item below was checked against the codebase on 2026-11-28. "Anchor" names existing code that makes it shippable. Effort: S = hours/days, M = ~1–2 weeks. This is a planning backlog, not a commitment to ship dates._

### v0.2.0 — Parity & polish (mostly frontend, low risk)

| #   | Item                                         | Effort | Anchor (proof it's doable)                                                                                                            | Caveat                                                     |
| --- | -------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 4   | History pagination ("Load older") — ✅ DONE  | S      | `dispatcher.loadOlderCommits()` grows `git log -n` prefix; `HistoryPanel` Load older button; Rust cap 2000                            | Graph layout receives full loaded prefix                   |
| 11  | PR "suggested changes" — ✅ DONE             | S      | `LineCommentComposer` **Suggest change** + range **Start line**; `extractPatchRange` + `github:submit-review` `startLine`/`startSide` | Range must stay inside one hunk                            |
| —   | Raw unified PR diff toggle — ✅ DONE         | S      | `PrDetailView` Per-file / Raw unified toggle; `dispatcher.loadPullRequestRawDiff` → `github:pr-diff`                                  | Lazy-loaded; cleared on PR refresh                         |
| —   | gh config read-back — ✅ DONE                | S      | DeveloperPanel **Get gh config** + set read-back via `dev:gh-config-get`                                                              | List/set already existed                                   |
| —   | Screenshot capture — ✅ DONE                 | S      | `dispatcher.captureScreenshot` → `dialog:save-directory` + `screenshot:capture`; Developer panel + palette                            | PNG named with timestamp in chosen folder                  |
| 13  | Palette file-search — ✅ DONE                | S      | `CommandPalette` indexes via `collectRepoFilePaths` + `listRepoDir`; opens with file tool or Explorer                                 | Caps walk at 2000 files; shows top 40 matches              |
| 16  | File-type icons in tree — ✅ DONE            | S      | `FileTypeIcon` + `resolveFileIcon` in Overview tree                                                                                   | Extension/name map; open-in-editor already existed         |
| 29  | GPG signing config toggles — ✅ DONE         | S–M    | Developer panel **Commit signing** loads/saves via `dev:git-config-get/set`                                                           | Key detection/verification still deferred                  |
| 33  | External diff/merge tool presets — ✅ DONE   | S      | Settings → Tools presets write git config via `dev:git-config-set`; may enable matching ExternalTool                                  | Keeps shell:run-tool `{path}` allowlist; git uses `$LOCAL` |
| 37  | Per-repo notification preferences — ✅ DONE  | S      | `RepoEntry.notificationsEnabled` + Settings list + sidebar mute; gates fetch `maybeNotify` and muted GitHub threads                   | Needs cached `githubFullName` for GH thread mute           |
| 42  | Fixup commits — ✅ DONE                      | S      | `git:commit-fixup` + History Fixup + Changes target picker                                                                            | Needs staged changes; autosquash is still manual           |
| 44  | Per-file history — ✅ DONE                   | S      | `git:log`/`git:show` take `file?`; History banner + Overview/Changes "View file history"                                              | Relative path only; graph lanes may be sparse              |
| 45  | Branch cleanup (merged/stale) — ✅ DONE      | S      | `git:branch-cleanup-candidates` + `git:branch-delete`; Branch panel cleanup UI                                                        | Protects current/main/master; stale uses `-D`              |
| 52  | Plugin-contributed commands — ✅ DONE        | S–M    | Host validates `contributes.commands`; list-installed returns them; Plugins panel + palette invoke by method id                       | Example plugin reads JSON stdin; Bun required on PATH      |
| 10  | Workflow YAML viewer + run filters — ✅ DONE | S–M    | CI dialog Workflow tab loads `.github/workflows`; filters on dialog / PR Checks / Developer runs                                      | Matches `name:` or filename stem                           |
| —   | CI-failure desktop notifications — ✅ DONE   | S      | Fetch poll `notify` compares previous `ciRuns` and OS-notifies newly failed/timed_out runs                                            | Respects per-repo `notificationsEnabled`                   |

### v0.2.1 — Git depth (small, well-understood Rust commands)

| #   | Item                                        | Effort | Anchor (proof it's doable)                                                             | Caveat                                                       |
| --- | ------------------------------------------- | ------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 3   | Basic merge / rebase + abort — ✅ DONE      | M      | Branch panel Merge/Rebase + `git:merge`/`rebase`/`abort`/`in-progress`                 | **Skip 3-way conflict viewer** for v0.2.x                    |
| 23  | Submodule status / init / update — ✅ DONE  | M      | `git:submodule-status`/`init`/`update` + Branch panel Init/Update                      | Parse `git submodule status`; no recursive tree browser      |
| 32  | Worktree list / add / remove — ✅ DONE      | M      | `git:worktree-*` + Branch panel; Open registers via `addRepo`/`selectRepo`             | Absolute paths only; no prune UI                             |
| 43  | Blame view — ✅ DONE                        | M      | `git:blame` porcelain + BlamePanel; Overview/Changes "View blame"; click SHA → History | Working-tree blame; no annotate-on-diff gutter yet           |
| 46  | Compare branches / refs — ✅ DONE           | S–M    | `git:compare` three-dot + ahead/behind; Branch Diff / Compare… → ComparePanel          | Local branches only (no remote refs picker yet)              |
| 1   | Line-level staging in a hunk — ✅ DONE      | M      | `buildPartialHunkPatch` + DiffPanel checkboxes → `dispatcher.stageHunk`/`unstageHunk`  | Rebuilds sub-patch with adjusted `@@` counts; no Rust change |
| 24  | Git LFS status / install / track — ✅ DONE  | M      | `git:lfs-*` + Branch panel LFS section                                                 | Depends on external `git-lfs` binary; no migrate UI          |
| 47  | Reflog undo after amend/revert — ✅ DONE    | M      | `git:reflog` + `git:reflog-undo` + History Undo via reflog panel                       | Hard reset; refuses current HEAD; confirm required           |
| —   | Branch rename + remote management — ✅ DONE | S–M    | `git:branch-rename`; `git:remote-list`/`remove`/`set-url`; Branch panel Remotes        | Does not invent a default remote when origin is missing      |
| 21  | AI Git help dialog — ✅ DONE                | S      | `ai:git-help` + command palette dialog                                                 | Explain only; never runs git                                 |
| 20  | AI PR description generation — ✅ DONE      | S–M    | `ai:generate-pr-description` + Create PR dialog button                                 | Truncated `base...head` diff; needs saved AI key             |

### v0.2.2 — GitHub & platform depth

| #   | Item                                       | Effort | Anchor (proof it's doable)                                                                                                                                           | Caveat                                                                                       |
| --- | ------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 9   | Issue list / create / close — ✅ DONE      | M      | `github:list-issues`/`create-issue`/`update-issue` + Issues panel / Create issue dialog                                                                              | Assignees/milestones still deferred; labels ship on create and full-set edit                 |
| 12  | List forks + create PR from fork — ✅ DONE | M      | `github:list-forks` + Developer panel List forks; Create PR targets `upstream`/parent with `owner:branch` head                                                       | Lists the signed-in user's forks (first 100); parent from `upstream` or GitHub repo metadata |
| 17  | Read-only visual branch graph — ✅ DONE    | M      | History **All branches** toggle + `git:log` `allBranches` (`--branches --tags --remotes HEAD`) + `%D` ref chips                                                      | Drag-and-drop merge/rebase still deferred                                                    |
| 19  | AI review of staged changes                | M      | `ai.rs` + `git:diff`/`git:show` + `build_diff_summary`                                                                                                               | Render findings beside `DiffPanel`; advisory only                                            |
| 35  | Cross-repo name/commit search — ✅ DONE    | M      | `git:search-repos` read-only per stored repo (HEAD `git log` scan + exact SHA via `rev-parse`); Dashboard panel + palette hits; missing/broken repos return warnings | **Full-text code search deferred**                                                           |
| 51  | Tray notification deep links               | M      | `dispatcher.openNotification` + `parseGitHubPullUrl` + tray-action handling exist                                                                                    | OS notification click needs Tauri v2 API verification                                        |
| 30  | Secret scanning (advisory) — ✅ DONE       | S–M    | `lib/secret-scan.ts` + commit/amend/fixup staged `git:diff` scan; App-root redacted ConfirmDialog                                                                    | Advisory only; hook integration deferred                                                     |
| 22  | Git hooks management                       | M      | `dev:git-config-set core.hooksPath` + `fs:read-file` exist                                                                                                           | **Do not relax `fs:write-file` blindly**; add scoped hook channel                            |
| 49  | Drag & drop folder open — ✅ DONE          | S      | Tauri `onDragDropEvent` + `dispatcher.openRepoPath` / `git:is-repo`                                                                                                  | First dropped path only; HTML5 `DataTransfer` is unused                                      |

### Deferred / blocked (not in v0.2.x)

| #   | Item                                     | Why deferred/blocked                                                                                            | Revisit when                                                                    |
| --- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 15  | Multi-repository workspace               | Requires refactoring many git flows off global `activeRepoPath`                                                 | After per-repo context refactor                                                 |
| 25  | Interactive rebase editor                | Todo-list generation/edit/resume + conflict state machine is large                                              | After basic merge/rebase/conflict UX matures                                    |
| 26  | Full offline support                     | Needs operation queue/sync semantics; architectural                                                             | After cache model designed; small cached-notifications slice possible sooner    |
| 54  | End-to-end updates                       | UI complete; no signed `latest.json` publication in release pipeline; no auto-relaunch (`tauri-plugin-process`) | When release workflow publishes manifest + signed artifacts to updater endpoint |
| 18  | Custom theme builder / per-repo override | Builder M, per-repo override L and schema/rerender complexity                                                   | After theme token model stabilized                                              |
| 31  | Custom webhooks                          | Low value and extra security/surface area                                                                       | After core GitHub/Git parity backlog                                            |
| 34  | SSH key management                       | Security-sensitive key generation/agent operations                                                              | After security review and scoped command design                                 |

---

## Git Operations

### 1. Interactive Staging / Unstaging — 🟡 PARTIAL

**Priority: High** | **Complexity: Medium**

Currently, files are listed as staged/unstaged/untracked but there's no way to stage individual hunks or lines. Add interactive staging support:

- Stage/unstage individual hunks from the diff view
- Stage specific lines (like `git add -p`)
- Discard changes per-file or per-hunk

> **Have:** hunk-level stage/unstage/discard (`DiffPanel.tsx`, `git:apply-cached` with stage/unstage/discard modes); file-level staging/unstaging complete.
> **Missing:** line-level staging within a hunk.

### 2. Git Stash Support — ✅ DONE

**Priority: High** | **Complexity: Low**

Add stash operations to the UI:

- `git stash` — stash working changes
- `git stash pop` — apply and remove latest stash
- `git stash list` — show stash entries in a panel
- `git stash drop` — remove a specific stash entry

> Implemented push/list/apply/pop/drop full CRUD in `StashPanel.tsx` (`git:stash-push/list/apply/pop/drop`).

### 3. Git Rebase / Merge UI — ❌ NOT STARTED

**Priority: High** | **Complexity: Medium**

Provide a visual rebase/merge workflow:

- Select branches to merge or rebase onto
- Show conflict resolution UI with 3-way merge view
- Abort rebase/merge on conflict

### 4. Git Log / History View — ✅ DONE

**Priority: High** | **Complexity: Medium**

Add a commit history viewer:

- Linear commit log with author, date, message
- Graph view showing branch topology
- Click a commit to view its diff
- Filter by author, date range, or message

> **Have:** linear log + click-to-diff (`HistoryPanel.tsx`, `git:log`/`git:show`) and real SVG topology rendering (`CommitGraphRow.tsx` + `lib/graph-layout`). Filter by message/author/date/SHA added. Pagination via **Load older** (grows `git log -n` prefix in steps of 80, cap 2000).
> **Missing:** nothing for the basic history viewer.

### 5. Discard Changes (git checkout / git restore) — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Allow users to discard unstaged changes:

- Per-file discard with confirmation dialog
- Discard all unstaged changes
- Remove untracked files

> Implemented via `git:restore`, `git:restore-all`, `git:clean` with ConfirmDialog guards.

### 6. Cherry-Pick Support — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Add ability to cherry-pick commits from the history view:

- Select commits from log view
- Cherry-pick with option to auto-commit or stage

> Implemented via `git:cherry-pick` context action in `HistoryPanel.tsx`.

### 7. Tag Management — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Add tag creation and listing:

- Create lightweight or annotated tags
- List existing tags
- Delete tags

> Implemented via `git:tag-list/create/delete` in `BranchPanel.tsx`.

---

## GitHub Integration

### 8. Create Pull Request from UI — ✅ DONE

**Priority: High** | **Complexity: Medium**

Currently PRs are only listed. Add a "Create PR" flow:

- Select source and target branches
- PR title and description editor
- Draft PR option
- Reviewers and labels assignment

> Implemented `CreatePrDialog.tsx` + `github:create-pr` with optional reviewers (`github:request-reviewers`) and labels (`github:set-pr-labels` / `github:list-labels`). Opens the new PR in the in-app detail view after create.

### 9. Issue Management — 🟡 PARTIAL

**Priority: High** | **Complexity: Medium**

Add issue tracking integration:

- List issues for the current repo
- Create new issues
- Assign labels, milestones, and assignees
- Close/reopen issues

> **Have:** `github:list-issues` (filters out PRs, includes labels), `github:create-issue`/`update-issue` with optional full label set; right-rail Issues panel with Open/Closed toggle, label chips, and Create issue dialog label picker.
> **Missing:** assignees and milestones.

### 10. GitHub Actions Workflow Viewer — ✅ DONE

**Priority: High** | **Complexity: Medium**

A dedicated CI/CD panel beyond the current "watch run" feature:

- List all workflows and their recent runs
- Show job/step breakdown with timing
- Re-run failed workflows
- View workflow file content

> Implemented: Workflow YAML tab in `GhRunWatchDialog` (match by `name:` / stem /
> picker via `fs:list-dir`/`fs:read-file`); workflow/status filters on the CI dialog,
> PR Checks, and Developer run list; `dev:gh-run-list` includes `conclusion`.

### 11. Code Review in App — 🟡 PARTIAL

**Priority: High** | **Complexity: High**

Full PR review experience:

- View PR diff
- Add inline comments on code
- Approve / request changes / comment
- View existing review comments
- Merge / close / reopen from the detail view

> **Have:** PR file diffs in `PrDetailView.tsx`; submit Comment / Approve / Request changes via `github:submit-review`; list existing reviews via `github:list-reviews`; list and post line comments via `github:list-review-comments` + review `comments` array (DiffView + widget composer); **Suggest change** inserts a GitHub ```suggestion fence seeded from the patch line (`lib/pr-suggestion.ts`); multi-line ranges send `startLine`/`startSide` and `extractPatchRange` rejects cross-hunk selections; merge (merge/squash/rebase), close, reopen, and ready-for-review via `github:merge-pr` / `github:update-pr` with mergeable gating.
> **Missing:** nothing for the listed review basics.

### 12. Fork Management — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Low**

Extend the existing fork feature:

- List user's forks of the current repo
- Sync fork with upstream
- Create PR from fork

> **Have:** `gh repo fork` + fork-and-clone flow that adds `upstream` remote; sync fork with upstream (`dev:gh-repo-sync` / `dispatcher.syncFork`); `github:list-forks` lists the signed-in user's forks in the Developer panel; Create PR detects `upstream` or GitHub parent metadata and opens the PR on the parent with `head` as `owner:branch`.
> **Missing:** nothing for listing forks or creating a PR from a fork.

---

## UI/UX Improvements

### 13. Keyboard Shortcuts — ✅ DONE

**Priority: High** | **Complexity: Medium**

Add customizable keyboard shortcuts:

- `Ctrl+Shift+P` — Command palette
- `Ctrl+B` — Toggle sidebar
- `Ctrl+Shift+C` — Quick commit
- `Ctrl+Shift+P` — Quick pull
- `F5` — Refresh status
- `Ctrl+K` — Quick file search

> **Have:** F5 refresh, Ctrl+B sidebar, Ctrl+Shift+C focus commit box, Ctrl+Shift+G pull, Ctrl+K/Ctrl+Shift+P palette (customizable) with **file-search entries** (`lib/repo-file-index.ts`), global Ctrl+Alt+G show-app, Ctrl+Enter quick commit in `ChangesView.tsx` (textarea keydown).
> **Missing:** nothing for the listed shortcuts / palette file search.

### 14. Command Palette — ✅ DONE

**Priority: High** | **Complexity: Medium**

A Spotlight-style command palette for quick access:

- Fuzzy search for commands, repos, branches
- Recently used repos
- Quick actions (commit, pull, push, checkout)

> Implemented in `CommandPalette.tsx` — commands + dynamic repo/branch/file entries (`lib/repo-file-index.ts`), token scoring, arrow-key nav.

### 15. Multi-Repository Workspace — ❌ NOT STARTED

**Priority: High** | **Complexity: Medium**

Support viewing multiple repos simultaneously:

- Tabbed or split-pane view for different repos
- Cross-repo search
- Aggregate status view across repos

### 16. File Tree / Explorer View — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Add a file explorer panel:

- Browse repository file tree
- Open files in system editor
- Quick file search by name
- Show file icons based on extension

> **Have:** lazy-loaded tree + README/text preview in `OverviewView.tsx` (`fs:list-dir`/`fs:read-file`); open-in-system-editor via external tools/context menu + `shell:run-tool`; **file-type icons** via `FileTypeIcon` / `lib/file-type-icon.ts`.
> **Missing:** nothing for the listed explorer basics.

### 17. Visual Branch Graph — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Medium**

Enhance branch panel with visual graph:

- Show branch relationships visually
- Color-coded branches
- Drag-and-drop merge/rebase

> **Have:** History **All branches** toggle (default off) graphs local branches, remotes, and tags via `git:log` `allBranches` (`--branches --tags --remotes HEAD`); ref chips from `%D`; existing color-coded `CommitGraphRow` lanes. Layout uses the full loaded prefix even when the text filter is active.
> **Missing:** drag-and-drop merge/rebase; Branch panel topology view.

### 18. Dark Mode Improvements — 🟡 PARTIAL

**Priority: Low** | **Complexity: Low**

Enhance the dark/light theme system:

- Custom theme builder
- High contrast mode for accessibility
- Per-repo theme override

> **Have:** light/dark/system + 4 presets including high-contrast.
> **Missing:** custom theme builder, per-repo override (arguably fine as-is).

---

## AI Features

### 19. AI-Powered Code Review — ❌ NOT STARTED

**Priority: High** | **Complexity: High**

Use AI to review staged changes before commit:

- Suggest improvements
- Detect potential bugs
- Check for security issues

### 20. AI Commit Message Enhancement — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Low**

Extend the existing AI commit feature:

- Support conventional commit format enforcement
- Generate PR descriptions from diff
- Summarize changes across multiple commits

> **Have:** working commit generation across opencode/kilo providers. Style param now passed from UI (`ChangesView.tsx` select). Create PR dialog **Generate description with AI** via `ai:generate-pr-description` (`base...head` diff, 10k cap).
> **Missing:** conventional-commit validation; no multi-commit summarization.

### 21. AI-Powered Git Help — ✅ DONE

**Priority: Low** | **Complexity: Low**

In-app AI assistant for git commands:

- Explain what a git command does
- Suggest commands based on intent
- Help resolve merge conflicts

> **Have:** command palette **AI Git help** dialog → `ai:git-help` (explain only; no repo diff / no git execution).
> **Missing:** merge-conflict assistant; running suggested commands.

---

## Developer Experience

### 22. Git Hooks Management — ❌ NOT STARTED

**Priority: High** | **Complexity: Medium**

Visual management of git hooks:

- List installed hooks (pre-commit, commit-msg, etc.)
- Enable/disable hooks
- Create/edit hook scripts
- Show hook execution logs

### 23. Submodule Management — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Submodule operations in the UI:

- Initialize and update submodules
- View submodule status
- Clone with submodules

> **Have:** clone-time `--recurse-submodules`; Branch panel status list + Init/Update (all or per path) via `git:submodule-status`/`init`/`update`.

### 24. Git LFS Support — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Medium**

Large File Storage integration:

- Show LFS tracked files
- Install/uninstall LFS
- Migrate files to/from LFS

> **Have:** Branch panel Git LFS section — status (`git lfs version` / `track` / `ls-files`), local install, track pattern via `git:lfs-status`/`install`/`track`.
> **Missing:** migrate, uninstall, smudge debugging.

### 25. Interactive Git Rebase Editor — ❌ NOT STARTED

**Priority: Medium** | **Complexity: High**

A visual rebase editor:

- Drag-and-drop to reorder commits
- Squash, edit, reword, drop commits
- Preview changes before applying

---

## Performance & Reliability

### 26. Offline Support — ❌ NOT STARTED

**Priority: Medium** | **Complexity: Medium**

Cache data for offline use:

- Cache GitHub notifications and feed
- Show cached data when offline
- Queue operations for when connection returns

### 27. Background Fetch — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Auto-fetch remote changes:

- Periodic background fetch
- Show notification when new commits available
- Configurable fetch interval

> Renderer-side interval + OS notification when ahead; interval persisted & clamped 5–120 min.

### 28. Repository Watcher — ✅ DONE

**Priority: Low** | **Complexity: Low**

Watch file system changes:

- Auto-refresh status on file changes
- Debounced updates
- Show file change indicators

> Rust-side `notify` watcher with 1500 ms debounce emitting `repo-changed`; frontend refresh debounce 1200 ms.

---

## Security & Privacy

### 29. GPG Signing Support — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Medium**

Sign commits and tags with GPG keys:

- Detect available GPG keys
- Sign commits automatically
- Verify signatures on incoming commits

> **Have:** Developer panel **Commit signing** toggles for `commit.gpgSign`, `gpg.format`, and `user.signingKey` via existing `dev:git-config-get/set` (scope shared with Git config); `dev:signing-keys` probes `gpg --list-secret-keys --with-colons` or `ssh-add -L` and fills a picker with free-text fallback.
> **Missing:** signature verification UI.

### 30. Secret Scanning — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Scan for accidentally committed secrets:

- Detect API keys, tokens, passwords
- Pre-commit hook integration
- Show warnings before commit

> **Have:** advisory regex scan of staged `git:diff` added lines (`lib/secret-scan.ts`); commit, amend, and fixup pause with a redacted confirm (`dispatcher.commit` / `amendCommit` / `fixupCommit` + App-root ConfirmDialog); fail-open on scan errors.
> **Missing:** git-hook / pre-commit integration.

---

## Integration & Extensibility

### 31. Custom Webhook Support — ❌ NOT STARTED

**Priority: Low** | **Complexity: Medium**

Configure webhooks for repo events:

- Send notifications to Slack, Discord, etc.
- Custom webhook URLs
- Event filtering

### 32. Git Worktree Support — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Manage git worktrees:

- Create worktrees from branches
- List active worktrees
- Remove worktrees

> **Have:** `git:worktree-list` / `git:worktree-add` / `git:worktree-remove`; Branch panel Worktrees list with Open/Remove; **Add worktree…** (path + branch / optional new branch); add registers the path as a repo.

### 33. External Diff Tool Integration — 🟡 PARTIAL

**Priority: Low** | **Complexity: Low**

Launch external diff tools:

- Configure custom diff tool (Beyond Compare, VS Code, etc.)
- Configure custom merge tool
- Open in external editor

> **Have:** Settings → Tools **Git diff / merge presets** (VS Code, Cursor, WinMerge, Beyond Compare, Meld) write global `diff.tool` / `merge.tool` (+ cmd) via `dev:git-config-set`; VS Code/Cursor also enable the matching ExternalTool. Placeholders stay git `$LOCAL`/`$REMOTE` (not shell:run-tool).
> **Missing:** in-app “Open in difftool” for a changed file; path pickers for WinMerge/BC installs.

### 34. SSH Key Management — ❌ NOT STARTED

**Priority: Low** | **Complexity: Medium**

Manage SSH keys within the app:

- Generate new SSH keys
- View existing keys
- Add keys to SSH agent
- Copy public key to clipboard

---

## Polish & Quality of Life

### 35. Search Across Repos — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Global search functionality:

- Search across all open repos
- Full-text code search
- File name search
- Commit message search

> **Have:** read-only `git:search-repos` over stored repos (`RepoEntry` paths/names): repo-name hits plus per-repo HEAD `git log` scan (subject/author/SHA), exact short/full SHA via `rev-parse --verify <hex>^{commit}`; combined limit (default 50, max 200), bounded parallelism (1–8 repos), cancellable via `git:cancel-search` (`searchId`). Missing/broken repos return `warnings` and never fail the search. Entry points: Repos Dashboard search panel and command palette commit hits; clicking a commit opens it in History. No `git grep` code search and no remote search (GitHub remote repo search stays in DiscoverView).

### 36. Recent Repositories — ✅ DONE

**Priority: Low** | **Complexity: Low**

Quick access to recently opened repos:

- Recently used list in sidebar
- Pinned/favorite repos
- Search recent repos

> Pins + recents sort + context menu + search input done in `Sidebar.tsx`.

### 37. Notification Improvements — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Low**

Enhance the notification system:

- System tray notifications for new PRs/reviews
- Custom notification sounds
- Notification preferences per repo

> **Have:** OS notifications on new unread notifications, tray menu; sound preference persisted in Rust `Settings` with WebAudio playback (`playNotificationSound`); **per-repo mute** via `notificationsEnabled` on `RepoEntry` (Settings → General list + sidebar context menu). Muted repos skip fetch ahead/behind OS notify; GitHub poll skips threads whose `owner/repo` matches a muted repo’s cached `githubFullName`.
> **Have:** CI-failure desktop notifications on fetch poll when a run newly becomes `failure`/`timed_out` (respects per-repo mute).
> **Missing:** finer-grained prefs (PRs vs CI only).

### 38. Export/Import Settings — ✅ DONE

**Priority: Low** | **Complexity: Low**

Backup and restore configuration:

- Export settings to JSON
- Import settings from file
- Sync settings across devices

> Implemented export/import via `app:export-settings` / `app:import-settings` with Settings dialog actions.

### 39. Changelog / What's New Panel — ✅ DONE

**Priority: Low** | **Complexity: Low**

Show release notes in-app:

- Display changelog on update
- Link to full release notes
- Mark items as read

> Implemented in `WhatsNewDialog.tsx` — version-gated auto-show via `lastSeenWhatsNewVersion`, palette command, mark-as-seen.

### 40. Onboarding Flow — ✅ DONE

**Priority: Medium** | **Complexity: Low**

First-run experience:

- Welcome screen with feature tour
- Initial setup wizard (sign in, select default shell)
- Quick start guide

> `OnboardingDialog.tsx`: welcome → optional GitHub sign-in → terminal shell picker → first-repo actions; gated by persisted `onboardingCompleted`.

---

## Recently Added

### 41. PR Detail View — ✅ DONE

**Priority: High** | **Complexity: Medium**

View a PR's metadata, description, and diff inside the app using `gh pr view --json` + `gh pr diff`. Prerequisite for #11 (Code Review).

> Implemented `PrDetailView.tsx` via GitHub REST (`github:get-pr`, `github:pr-files`, `github:pr-diff`) with checkout, checks matched to `head.sha`, review actions, and a Per-file / Raw unified diff toggle (lazy `github:pr-diff`). Opened from the PR list and after create.

### 42. Commit Amend & Fixup — ✅ DONE

**Priority: High** | **Complexity: Low**

Amend last commit (reuse or replace message), create fixup commits targeting recent SHAs.

> **Have:** amend last commit (keep or replace message) in `ChangesView.tsx` (`git:commit-amend`); fixup via `git:commit-fixup` from History (**Fixup**) or Changes (target picker + **Create fixup**).
> **Missing:** nothing for the listed amend/fixup basics (interactive rebase autosquash remains deferred).

### 43. Blame View — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

`git blame` gutter view per file, click a line's commit to open it in history.

> **Have:** `git:blame` (`--line-porcelain`); `dispatcher.openBlame` / `openBlameCommit` / `clearBlame`; Changes **BlamePanel** (SHA + author gutter); Overview/Changes context menu **View blame**.

### 44. Per-file History — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Log filtered to a single file, launched from explorer/changes view.

> **Have:** `git:log` / `git:show` optional `file` pathspec; `dispatcher.openFileHistory` / `clearFileHistory`; Overview + Changes context menu **View file history**; History banner with clear.

### 45. Branch Cleanup — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Detect branches merged into HEAD/upstream; delete stale local branches with confirmation.

> **Have:** `git:branch-cleanup-candidates` (merged into HEAD + upstream `[gone]`) and `git:branch-delete`; Branch panel **Clean up branches…** with confirm; protects current / main / master.

### 46. Compare Branches — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

Pick any two branches and see their diff before merging.

> **Have:** `git:compare` (`base...head` + ahead/behind); Branch panel per-branch **Diff** and **Compare branches…**; Changes **ComparePanel**.

### 47. Reflog Undo — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

"Undo" affordance after destructive ops (amend, reset) driven by reflog lookup.

> **Have:** `git:reflog` / `git:reflog-undo`; History **Undo via reflog…** lists `HEAD` entries and confirms a hard reset; refuses the current HEAD tip.

### 48. .gitignore Editor + Templates — ✅ DONE

**Priority: Low** | **Complexity: Low**

Edit `.gitignore` in-app with template gallery (Node, Python, VS, macOS…).

> Implemented via `GitignoreEditor.tsx` with embedded templates (32).

### 49. Drag & Drop Folder Open — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Drop a folder onto the window to open it as a repository.

> **Have:** Tauri webview `onDragDropEvent` in `App.tsx` opens the first dropped path via `dispatcher.openRepoPath` (`git:is-repo`, same persist/refresh as Open); extra paths ignored; non-repo folders/files show the existing error.

### 50. Repos Dashboard — ✅ DONE

**Priority: High** | **Complexity: Medium**

Aggregate ahead/behind/dirty status badges across all pinned repos in the sidebar footer.

> Implemented `ReposDashboardView` with expandable cards, ahead/behind, CI runs, branch status, and multi-repo background refresh.

### 51. Clickable Notifications Deep Links — 🟡 PARTIAL

**Priority: Medium** | **Complexity: Low**

Clicking an OS notification or tray item focuses the relevant run/PR/repo (extends `tray-action` event pattern).

> **Have:** In-app Discover notification clicks for PullRequest subjects focus the matching local repo and open `PrDetailView` (`dispatcher.openNotification` + `parseGitHubPullUrl`). Tray still opens the notifications tab.
> **Missing:** OS desktop notification click → deep link; tray item → specific PR/run.

### 52. Plugin-contributed Commands — ✅ DONE

**Priority: Low** | **Complexity: Medium**

Plugins register entries into the Command Palette via manifest declarations.

> Implemented: Rust `plugin_host` validates invoke methods against `contributes.commands`,
> `plugins:list-installed` returns command ids/titles, Plugins panel + command palette
> (`Plugins` group) call `plugins:invoke` with the selected method, and `example-hello`
> speaks the stdin JSON request / stdout JSON response protocol.

### 53. Commit Revert + Copy SHA — ✅ DONE

**Priority: High** | **Complexity: Medium**

Revert commits from the history view (`git revert --no-edit <sha>`), plus context-menu QoL:

- Revert single commit with confirmation
- Copy commit SHA / message to clipboard
- Refresh log + status after revert

> Implemented via `git:revert` (`git_revert` command) with Revert / Copy SHA / Copy message actions in `HistoryPanel.tsx`.

### 54. In-App Update Check UI — 🟡 PARTIAL

**Priority: High** | **Complexity: Medium**

`tauri-plugin-updater` is fully wired on the Rust side (Cargo.toml, capabilities, tauri.conf.json). Add:

- "Check for updates" action in Settings + What's New dialog
- Release notes display and download/install progress
- Restart-to-install affordance

> **Have:** minisign keypair generated; real pubkey embedded in `tauri.conf.json`; `UpdateDialog.tsx` with check/notes/progress/installed states via the plugin's JS API (`ipc/updater.ts`), wired into Settings + What's New.
> **Missing:** end-to-end updates are blocked on release pipeline work (`latest.json` publication, signed artifact hosting at the updater endpoint) and auto-relaunch support (`tauri-plugin-process`). UI is complete in-app.

### 55. Image/Binary Diff Preview — ✅ DONE

**Priority: Medium** | **Complexity: Medium**

DiffPanel currently dead-ends at "Binary file changed." Add:

- Before/after image comparison for png/jpg/gif/webp/bmp/svg
- Size-delta info panel for other binaries
- Graceful fallback for oversized blobs

> Implemented via `BinaryDiffView.tsx` + `git:blob-content` (`HEAD`/`:0`/worktree reads, 10 MB cap).

### 56. Whitespace/EOL Controls — ✅ DONE

**Priority: Medium** | **Complexity: Low**

Windows-first app deserves first-class EOL handling:

- Ignore-whitespace diff toggle (`git diff -w --ignore-cr-at-eol`)
- CRLF/LF autocrlf advisory banner (reuse `dev:git-config-get`)

> Toggle in DiffPanel header persists per session; ChangesView shows a dismissible banner when `core.autocrlf` is unset.

### 57. Diagnostics Export — ✅ DONE

**Priority: Low** | **Complexity: Low**

One-click bundle in DeveloperPanel for bug reports:

- App/git/gh versions, auth summary, sanitized settings JSON
- Saved via save dialog, path surfaced as toast

> `dev:export-diagnostics` writes a sanitized JSON bundle (no tokens/keyring material).

---

## Known Bugs

_No known bugs currently tracked._

> Previously tracked, both fixed: dead `notificationSoundEnabled` (now persisted in Rust `Settings` with WebAudio playback) and unreachable AI `style` param (now selectable in ChangesView and passed to `ai:generate-commit-message`).

---

## Statistics

| Category                    | Total  | Done   | Partial | Not started |
| --------------------------- | ------ | ------ | ------- | ----------- |
| Git Operations              | 7      | 5      | 1       | 1           |
| GitHub Integration          | 5      | 1      | 3       | 1           |
| UI/UX Improvements          | 6      | 3      | 1       | 2           |
| AI Features                 | 3      | 1      | 1       | 1           |
| Developer Experience        | 4      | 1      | 1       | 2           |
| Performance & Reliability   | 3      | 2      | 0       | 1           |
| Security & Privacy          | 2      | 1      | 1       | 0           |
| Integration & Extensibility | 4      | 0      | 1       | 3           |
| Polish & Quality of Life    | 6      | 4      | 1       | 1           |
| Recently Added              | 17     | 7      | 4       | 6           |
| **Total**                   | **57** | **25** | **14**  | **18**      |

---

_Last updated: 2026-11-28_
