# Privacy Policy — GitLurk Desktop

**Last updated:** 2026-12-03  
**Product:** GitLurk Desktop (`dev.gitlurk.desktop`)  
**Publisher:** involvex / GitLurk

This policy describes what GitLurk Desktop does with data on your Windows PC
and when talking to third-party services. It is intended for Microsoft Store
listing and in-app / website linking.

## Summary

- GitLurk is a local Git / GitHub client. Repository contents stay on your machine unless you push them with Git or open them on GitHub.
- Optional GitHub sign-in uses OAuth device flow; tokens are stored in the Windows Credential Manager, not in the renderer.
- Optional cloud AI providers (when you paste an API key) send only the prompts you trigger (for example commit-message drafts).
- The Microsoft Store build does not use the GitLurk self-updater; Store updates apply through the Store.

## Data we process locally

| Data                             | Where                               | Purpose                             |
| -------------------------------- | ----------------------------------- | ----------------------------------- |
| Repository paths, pins, UI prefs | App data under your Windows profile | Remember open repos and settings    |
| Git working tree / history       | Your chosen folders                 | Status, diffs, commits you initiate |
| Terminal / PTY output            | In-memory / UI                      | Show command output you run         |
| Screenshots you capture          | Path you choose                     | Save PNG after you pick a folder    |
| Plugin installs                  | Local plugins directory             | Run opted-in plugins                |

We do not upload your repository files to GitLurk servers. There is no GitLurk cloud sync of source code.

## GitHub

When you sign in:

- Authentication uses GitHub’s OAuth device flow.
- Access tokens are stored via the OS keyring (Windows Credential Manager).
- The app calls GitHub APIs / `gh` for features you use (PRs, notifications, Actions runs, etc.).

GitHub’s own privacy policy applies to data you send to github.com.

## Optional AI providers

If you configure an OpenCode or Kilo API key:

- The key is stored in the OS keyring.
- Requests go only when you invoke AI actions (for example generate commit message).
- Diff/status snippets may be included in those requests as needed for the feature.

Disable AI features and remove keys if you do not want this traffic.

## Updates

- **GitHub / website builds:** may check `https://releases.gitlurk.dev/latest.json` for updates (signed).
- **Microsoft Store builds:** self-updater is disabled; install updates from the Store.

## Network endpoints (typical)

Depending on features you use: `github.com` / GitHub API, `releases.gitlurk.dev` (non-Store updates), AI provider endpoints you configure, and URLs you open via “Open in browser”.

## Children

GitLurk Desktop is not directed at children under 13.

## Contact

For privacy questions about this app, open an issue at
https://github.com/involvex/gitlurk or contact the publisher through Partner Center.

## Changes

We may update this policy when features change. The “Last updated” date above
will change when this document is revised in the repository.
