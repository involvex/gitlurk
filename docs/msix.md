# Microsoft Store — MSIX packaging (unsigned upload)

GitLurk Desktop is a **Tauri 2** app (Rust + React). Tauri bundles **MSI** and **NSIS** only; it does
not ship an MSIX target. This repo builds a **Store MSI** (updater disabled), extracts its payload,
and packs an **unsigned** `.msix` with the Windows SDK `makeappx.exe`. Partner Center / the Store
**re-signs** the package after upload—no local Authenticode or paid cert is required for that path.

For listing copy and privacy URLs, still see [`ms-store.md`](./ms-store.md).

## Prerequisites

- Windows 10/11 (or `windows-latest` in GitHub Actions)
- [Bun](https://bun.sh) ≥ 1.3, Rust stable (same as desktop dev)
- Windows 10 SDK (`makeappx.exe` under `Program Files (x86)\Windows Kits\10\bin\...\x64\`)

## Build locally

```powershell
# From repo root — builds Store MSI, then MSIX (unsigned)
pwsh -File scripts/build-msix.ps1
```

Output (default): `packages/msix/dist/*.msix`

The script does not pack the raw MSI streams. 7-Zip on a WiX `.msi` only shows the installer
database; `build-msix.ps1` expands `app.cab` and renames members with the MSI File and Directory
tables so `gitlurk-desktop.exe` is the package entry point.

To pack an existing Store MSI:

```powershell
pwsh -File scripts/build-msix.ps1 -MsiPath 'D:\path\GitLurk.Desktop_0.1.11_x64_en-US.msi'
```

### Partner Center identity (required before Store submission)

Do **not** guess these values. In [Partner Center](https://partner.microsoft.com/dashboard)
open your app → **Product identity** / package overview and copy exactly:

| Environment variable          | Manifest / field                                    |
| ----------------------------- | --------------------------------------------------- |
| `MSIX_IDENTITY_NAME`          | `<Identity Name="…">`                               |
| `MSIX_PUBLISHER`              | `<Identity Publisher="…">` (include `CN=` as shown) |
| `MSIX_PUBLISHER_DISPLAY_NAME` | `<Properties><PublisherDisplayName>`                |

Put the three keys in the repo-root `.env` (gitignored). `build-msix.ps1` reads only those
keys, and only when the process environment does not already set them. A `.env` file is not
loaded automatically by PowerShell; the script does that itself. `$env:MSIX_*` still wins if you
set it in the session.

```powershell
# .env
# MSIX_IDENTITY_NAME=Einzelunternehmen.GitLurk
# MSIX_PUBLISHER=CN=YOUR_PUBLISHER_ID_FROM_PARTNER_CENTER
# MSIX_PUBLISHER_DISPLAY_NAME=involvex
pwsh -File scripts/build-msix.ps1
```

If both are unset, the build uses dotted **schema-valid placeholders**
(`PartnerCenter.IdentityName.ReplaceMe`) so `makeappx` and CI can succeed. **Not** for
certification—real Partner Center values are required before upload. The script checks that a
non-placeholder publisher is `CN=` plus an 8-4-4-4-12 hex GUID before it builds the Store MSI.

**Version** is read from `packages/app/src-tauri/tauri.conf.json` and written as `x.y.z.0` in the
manifest (four-part MSIX version).

### Visual assets

`scripts/generate-msix-assets.ps1` copies existing Tauri Store logos from
`packages/app/src-tauri/icons/` and generates `Wide310x150Logo.png`. Assets land in
`packages/msix/Assets/` (gitignored; regenerated each build).

## CI

The **CI** workflow job `msix-package` (Windows) runs the same path after the Store MSI build and
uploads `windows-msix` as a workflow artifact. It uses placeholder identity values only to prove
packaging; replace them before Partner Center upload.

## Partner Center upload (manual)

1. Build with real `MSIX_*` values in repo `.env` or the process environment (see above).
2. Partner Center → your app → **Packages** → create or update submission.
3. Choose **MSIX** / packaged layout upload (not the external MSI URL flow).
4. Upload the `.msix` from `packages/msix/dist/`.
5. Complete Store listing, age ratings, and screenshots per [`ms-store.md`](./ms-store.md).

Do not publish from CI; this repo only produces the artifact.

## Manifest highlights

Template: `packages/msix/Package.appxmanifest.template.xml`

- **Desktop bridge:** `EntryPoint="Windows.FullTrustApplication"` + `runFullTrust` (full Win32
  Tauri payload including bundled Git).
- **Protocol:** `gitlurk://` declared for Store installs.
- **Architecture:** x64 only (matches MSI).

## Validate

`build-msix.ps1` runs `makeappx unpack` on the output package as a quick integrity check. For deeper
validation, use Windows App Certification Kit on a Windows machine after setting real identity
values.

## MSI channel unchanged

GitHub Releases and `install.ps1` still use **MSI/NSIS**. The MSIX path is for Microsoft Store
distribution only; `scripts/build-store.ps1` and **Release Windows** are unchanged.
