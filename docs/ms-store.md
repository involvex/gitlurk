# Microsoft Store — EXE/MSI submission prep

GitLurk Desktop is listed as an **EXE or MSI app** (not MSIX). Submit the
**MSI** from GitHub Releases. MSIX fights Explorer `reg import` shell verbs and
the self-updater used by non-Store builds.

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

## Partner Center checklist

- [ ] Product type: **EXE or MSI app**
- [ ] Package: Store-build MSI (or release MSI if certification accepts updater-off note)
- [ ] Privacy policy URL: publish `docs/privacy.md` (or a rendered copy) on the website / GitHub Pages and paste the HTTPS URL
- [ ] Age rating questionnaire completed
- [ ] Store listing: short description, full description, search terms
- [ ] Screenshots (Windows desktop): at least one 1366×768 or Store-required size showing the main window
- [ ] Support / contact URL (repo Issues or site)
- [ ] Declare network capabilities used (GitHub, optional updater host for non-Store, optional AI)
- [ ] Confirm Store build does **not** call the self-updater (`GITLURK_STORE_BUILD` / `store` Cargo feature)

## Store vs GitHub channel

| Channel              | Installer                | Updates                                         |
| -------------------- | ------------------------ | ----------------------------------------------- |
| GitHub / install.ps1 | MSI + NSIS from Releases | `tauri-plugin-updater` → `releases.gitlurk.dev` |
| Microsoft Store      | MSI (Store build)        | Store only; updater plugin omitted              |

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
