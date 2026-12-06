# Microsoft Store — EXE/MSI submission prep

GitLurk Desktop was prepared as an **EXE or MSI app** when Authenticode on MSI was
the planned path. If you have **no code-signing budget**, use the **unsigned MSIX**
build in [`msix.md`](./msix.md) so Partner Center/Store re-signs the package (policy
10.2.9 on unsigned MSI URL submissions). MSI/NSIS remain the GitHub Release channel.

## Certification status (blocked)

Partner Center declined a submission under policy **10.2.9 Security - Package
Submissions**:

| Field             | Value                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Package URL       | `https://involvex.github.io/gitlurk/installers/latest.msi`                                                                           |
| Code signing type | **Unsigned**                                                                                                                         |
| Requirement       | Package and PE files must be signed SHA256+ with a cert that chains to the Microsoft Trusted Root Program (or Azure Trusted Signing) |

**Do not resubmit `latest.msi` (or any other package URL) until**
`signtool verify /pa` on that MSI shows a SHA256 Authenticode signature.

### Updater minisign vs Authenticode

These are different signatures. Do not treat one as the other.

| Signature                               | Where                                                                | What it is for                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Tauri updater **minisign** (`.msi.sig`) | GitHub Releases / `TAURI_SIGNING_PRIVATE_KEY` in **Release Windows** | In-app updater verification. The Store ignores it.                                                 |
| Windows **Authenticode**                | `signtool` during `tauri build`                                      | Partner Center 10.2.9 / SmartScreen. Requires a paid OV/EV code-signing cert (or Trusted Signing). |

GitHub Releases can host a signed MSI after Authenticode exists. GitHub does
not mint that certificate. Self-signed certs fail 10.2.9 the same way unsigned
does. This repo does **not** wire Azure Trusted Signing or buy a CA cert as
part of the current backlog.

### Later Authenticode hook (docs only)

When a Trusted Root `.pfx` is available (local machine or CI secret), Tauri can
sign during build via `bundle.windows` in `tauri.conf.json`, for example:

- `digestAlgorithm`: `sha256`
- `timestampUrl`: an RFC3161 timestamp server
- `signCommand`: invoke `signtool sign /fd sha256 /tr <timestamp> /td sha256 …`

Until then: leave `certificateThumbprint` / `signCommand` unset; keep shipping
unsigned MSIs to GitHub Releases for humans; keep Store resubmit paused.

## Artifacts

1. Cut a normal release (`bun run release` → `v*` tag → **Release Windows** workflow).
2. Download `*.msi` from the GitHub Release assets for that tag.
3. For Store certification, prefer a **Store build** MSI (updater disabled):

```powershell
pwsh -File scripts/build-store.ps1
# optional: reuse an existing cargo target dir
# $env:CARGO_TARGET_DIR = 'D:\repos\github-desktop-app\packages\app\src-tauri\target-store'
```

By default the script sets `CARGO_TARGET_DIR` to
`packages/app/src-tauri/target-store` (avoids file locks with `tauri:dev`).
The MSI is printed at the end; typically
`$env:CARGO_TARGET_DIR/release/bundle/msi/*.msi`.

### Package URL (Partner Center “no redirects”)

GitHub `releases/download/...` URLs **302-redirect** to
`objects.githubusercontent.com`. Partner Center rejects that.

**Use GitHub Pages** (preferred for Store listing). Release Windows and
**Deploy GitHub Pages** publish the MSI under
`https://involvex.github.io/gitlurk/installers/` (no `releases/download`
redirect). Humans can keep using GitHub Releases; Partner Center should use
Pages.

Stable URLs (after Pages is enabled: Settings → Pages → Source: **GitHub
Actions**, then run **Deploy GitHub Pages** for tag `v0.1.11` or cut a new
`v*` release):

| Asset                | URL                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------ |
| Package (latest MSI) | `https://involvex.github.io/gitlurk/installers/latest.msi`                           |
| Package (v0.1.11)    | `https://involvex.github.io/gitlurk/installers/GitLurk.Desktop_0.1.11_x64_en-US.msi` |
| License terms        | `https://involvex.github.io/gitlurk/LICENSE.txt`                                     |
| Privacy policy       | `https://involvex.github.io/gitlurk/privacy/`                                        |
| Store paste helper   | `https://involvex.github.io/gitlurk/store/`                                          |

Prefer a **Store-build** MSI when you have one hosted there; until then the
release MSI on Pages is fine for the package URL field. Optional alternate
hosts (`releases.gitlurk.dev`, Blob, R2) still work if they serve the file
with no Partner-Center-visible redirect chain.

---

## Partner Center — what to type (English listing)

Use these values; adjust only if your listing identity differs.

### Store listing

| Field                                       | Put this                                                                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Product name**                            | `Git Lurk` (reserved Store name; not “GitHub”)                                                                                                                         |
| **Description** (full)                      | See “Full description” below                                                                                                                                           |
| **What’s new in this version**              | User-facing bullets for **this** Store build — not raw `feat(app):` commits. See sample below                                                                          |
| **Product features**                        | One feature per line (see below)                                                                                                                                       |
| **Screenshots**                             | Desktop screenshots of GitLurk UI (History / Changes / PRs). Avoid secrets                                                                                             |
| **Store logos / 1:1 box art**               | App icon (green branch mark is fine if that is your brand mark)                                                                                                        |
| **Short description**                       | `Windows-focused Git client with PRs, CI, notifications, AI commits, and a terminal.` (keep under Store char limit; do not paste the long README sentence twice)       |
| **Additional search terms / Keywords**      | Prefer: `git`, `git client`, `gitlurk`, `pull request`, `github actions`, `windows git`. Avoid trademark-heavy terms like `github desktop` if certification flags them |
| **Copyright / Developed by**                | `© 2026 involvex` (or your legal publisher name)                                                                                                                       |
| **Applicable license terms** (**required**) | `https://involvex.github.io/gitlurk/LICENSE.txt` (MIT; do **not** use a github.com blob/HTML URL)                                                                      |
| **Privacy policy URL**                      | `https://involvex.github.io/gitlurk/privacy/` (source: `docs/privacy.md`)                                                                                              |
| **Support / contact**                       | `https://github.com/involvex/gitlurk/issues`                                                                                                                           |
| **Website** (if asked)                      | `https://involvex.github.io/gitlurk/` or `https://github.com/involvex/gitlurk`                                                                                         |

#### Full description (paste)

```text
GitLurk Desktop is a Windows-focused Git client for day-to-day work on local
repositories and GitHub projects.

• Stage, commit, pull, push, stash, and browse history with a branch graph
• Review pull requests in-app: diffs, line comments, suggest-change, merge
• Watch GitHub Actions runs, filter workflows, and open workflow YAML
• Desktop notifications for fetch status and newly failed CI (per-repo mute)
• Optional AI commit messages (bring your own provider key)
• Embedded terminal and command palette (including file search)

Built with Tauri 2, React, and TypeScript. Updates for the Microsoft Store
build are delivered through the Store (no separate self-updater).
```

#### Product features (one per line)

```text
Local Git status, stage, commit, pull, push, and stash
Commit history with branch graph and per-file history
Pull request review, comments, and merge in-app
GitHub Actions run monitoring and workflow YAML viewer
Desktop notifications with per-repository mute
Optional AI-assisted commit messages
Embedded terminal and command palette
```

#### What’s new (sample for current Store push)

```text
• Workflow YAML viewer and CI run filters
• Desktop notifications when a CI run newly fails
• Plugin-contributed commands in the palette
• Branch cleanup for merged and stale local branches
• Per-file history from Overview and Changes
• Microsoft Store build path with Store-managed updates
```

### Packages page

| Field                                 | Put this                                                                                                                                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **App type**                          | **MSI** (preferred over EXE / NSIS setup)                                                                                                                                                             |
| **Package URL**                       | `https://involvex.github.io/gitlurk/installers/latest.msi` (or the versioned `…/installers/GitLurk.Desktop_<ver>_x64_en-US.msi`). Do **not** use `github.com/.../releases/download/...`               |
| **Architecture**                      | **x64** (required — select it)                                                                                                                                                                        |
| **Installer runs in silent mode…**    | For MSI: leave unchecked unless you document silent install; Store MSI installs are typically handled via `msiexec`. If Partner Center insists on silent EXE semantics, switch package type carefully |
| **Languages**                         | English (`en-US`) matches the MSI `en-US` build                                                                                                                                                       |
| **Installer handling / return codes** | Optional for MSI. If required for EXE, map common NSIS/MSI codes (0 success, 1602 cancel, 1638 already installed, etc.) per Microsoft’s EXE guidance                                                  |

### Properties / age ratings / hardware

| Field                                  | Put this                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Category**                           | Developer tools                                                                           |
| **Age ratings**                        | Complete the IARC questionnaire (no violence / gambling / etc. for this app)              |
| **Minimum hardware**                   | PC; Windows 10 version 1809 or later; x64; ~200 MB free disk (adjust after measuring MSI) |
| **Recommended hardware**               | Same as minimum; display ≥ 1280×720                                                       |
| **System capabilities / declarations** | Internet client (GitHub / optional AI); uses local filesystem for repos you open          |

## Partner Center checklist

- [ ] Product type: packaged app. Upload the unsigned `.msix` from `scripts/build-msix.ps1` (Store re-signs it). GitHub Releases stay MSI/NSIS.
- [ ] Product name is **Git Lurk**
- [ ] Package identity matches Partner Center → Product identity (`MSIX_*` in `.env` or the process environment)
- [ ] Package URL does **not** redirect
- [ ] Architecture **x64** selected
- [ ] Applicable license terms URL = `https://involvex.github.io/gitlurk/LICENSE.txt`
- [ ] Privacy policy URL = `https://involvex.github.io/gitlurk/privacy/`
- [ ] Age rating questionnaire completed
- [ ] Store listing: short + full description + features + what’s new (user-facing)
- [ ] Screenshots (Windows desktop)
- [ ] Support / contact URL
- [ ] Confirm Store build does **not** call the self-updater (`store` Cargo feature / `build-store.ps1`)

## Store vs GitHub channel

| Channel              | Installer                            | Updates                                              |
| -------------------- | ------------------------------------ | ---------------------------------------------------- |
| GitHub / install.ps1 | MSI + NSIS from Releases             | `tauri-plugin-updater` → `releases.gitlurk.dev`      |
| Microsoft Store      | Unsigned MSIX (`build-msix.ps1`)     | Store re-signs and ships updates; updater omitted    |

## Screenshots (suggested)

Capture with in-app **Capture screenshot** or OS tools:

1. Overview / Changes with a sample repo
2. History graph
3. PR detail / Checks
4. Settings → General (optional)

Keep UI readable at Store thumbnail sizes; avoid secrets in the frame.

## After certification

- Keep Store package identity / version aligned with Partner Center.
- Bump version via the usual release script before each Store upload.
- Do not enable self-updater in Store-submitted builds.
