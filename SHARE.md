# Share draft

## Audience

Windows Git users and GitHub Desktop alternatives who review PRs in-app.

## Announcement

Before a commit, GitLurk Desktop scans staged diffs for possible secrets (API keys, tokens, private keys, and quoted credential assignments). Matches pause the commit with a redacted list; **Commit anyway** is available if you know the values are safe. The check is advisory and can miss matches or flag harmless text.

The same advisory scan now also runs before **Amend last commit** and **Create fixup** (Changes or History). Matches pause with **Amend anyway** / **Create fixup anyway**; Cancel leaves the staged changes untouched.

Drop a local folder onto the GitLurk Desktop window to open it as a repository (same `git:is-repo` check as **Open**). Dropping a file or a non-repo folder shows an error instead of adding it.

Search across all your stored repositories from the Repos Dashboard (or the command palette): type a repo name, commit-message words, an author, or a full/short commit SHA. Results open the repo or the exact commit in History; missing or broken repos are listed as warnings instead of failing the search. It is a local commit search over your stored repos — code (full-text) search is not included.

GitLurk Desktop now lists GitHub **Issues** for the active repo in the right rail (Open / Closed). Create an issue from the panel or command palette, pick labels, close or reopen in-app, edit labels on an existing issue, and open the GitHub page from the title.

GitLurk Desktop History can load older commits beyond the first page. Use **Load older** at the bottom of the History list to grow the branch graph in place (same topology prefix, up to 2000 commits).

History also has an **All branches** toggle (off by default). Turn it on to graph local branches, remotes, and tags together, with branch/tag/HEAD chips on each commit. Drag-and-drop merge/rebase is still deferred.

On pull request diffs, line comments now support **Suggest change**: it inserts a GitHub ```suggestion fence seeded from the patch line so reviewers can propose an edit without leaving the app. Lower **Start line** in the composer to cover a contiguous range inside one hunk; GitLurk sends `startLine`/`startSide` with the review comment.

PR detail also has a **Raw unified** toggle that loads the full GitHub unified diff via `github:pr-diff` when you want the whole patch at once.

In Settings → Developer, **Get gh config** reads a single key back through `gh config get` (and Set verifies via the same path).

**Capture screenshot** (Developer panel or command palette) saves a PNG of the primary monitor after you pick a folder.

The command palette also searches repo files as you type and opens a match in your file editor (or Explorer).

The repository Overview tree now shows file-type icons by extension and common names (TS, Markdown, lockfiles, folders, and more).

Settings → Developer → **Commit signing** can load and save `commit.gpgSign`, `gpg.format`, and `user.signingKey` without editing git config by hand. Detected GPG secret keys or SSH agent public keys fill a picker; free-text entry still works if the probe finds none.

Settings → Tools → **Git diff / merge presets** one-click configures global `git difftool` / `git mergetool` for VS Code, Cursor, WinMerge, Beyond Compare, or Meld.

Mute noisy repositories under Settings → General **Per-repository notifications**, or from the sidebar context menu — fetch alerts and matching GitHub notification threads stay quiet.

Stage a tweak and create a **fixup!** commit from History (**Fixup**) or Changes (pick a target SHA → **Create fixup**), then fold with `rebase --autosquash` when you are ready.

Right-click a file in Overview or Changes → **View file history** to open History filtered to commits that touched that path (clear the filter from the History banner).

**View blame** (same menus, or the Diff panel button) opens a line-level blame gutter; click a SHA to jump to that commit in History.

Branch panel **Diff** / **Compare branches…** shows a three-dot diff between two locals (ahead/behind counts) before you merge.

Branch panel **Worktrees** lists linked checkouts: **Open** adds them to the sidebar, **Add worktree…** creates one from a branch (or a new branch), **Remove** drops a linked checkout.

Branch panel **Clean up branches…** lists locals merged into HEAD or whose upstream is gone (current / main / master stay protected) and deletes the ones you select.

Installed plugins contribute commands from their manifest: run them from the Plugins panel or the command palette **Plugins** group (example: **Say Hello**).

CI run dialog has a **Workflow** tab that opens the matching `.github/workflows` YAML, plus workflow/status filters on Checks and Developer runs. Failed CI runs can also raise a desktop notification when fetch poll sees a new failure.

All-in-one install: `pwsh -File scripts/install.ps1 -All` (or `bash scripts/install.sh --all`) installs the desktop app plus optional CLI and browser extension; Settings → General also links the extension zip. Try it in the latest build: https://github.com/involvex/gitlurk

## Free channels (pick one)

- GitHub README / Discussions / release notes

## Do not

- Paid ads, boosts, or new SaaS accounts
- Cold-message strangers at scale
