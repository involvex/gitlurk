# scripts/build-store.ps1
# Builds a Microsoft Store–oriented MSI with the self-updater disabled.
# Requires: bun, Rust toolchain, Windows.

$ErrorActionPreference = 'Stop'

Write-Host 'GitLurk Store MSI build (updater disabled)...'

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  bun install
  bun run --filter @gitlurk/shared build
  bun run --filter @gitlurk/git build
  bun run --filter @gitlurk/gh build
  bun run --filter @gitlurk/plugin-sdk build

  if (Test-Path ./scripts/download-portable-git.ps1) {
    ./scripts/download-portable-git.ps1
  }
  if (Test-Path ./scripts/prepare-tauri-resources.ps1) {
    ./scripts/prepare-tauri-resources.ps1
  }

  Push-Location packages/app
  try {
    $env:GITLURK_STORE_BUILD = '1'
    $env:VITE_GITLURK_STORE = '1'
    bunx tauri build --features store --config src-tauri/tauri.store.conf.json
  } finally {
    Pop-Location
    Remove-Item Env:GITLURK_STORE_BUILD -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_GITLURK_STORE -ErrorAction SilentlyContinue
  }

  $msi = Get-ChildItem -Path packages/app/src-tauri/target/release/bundle/msi -Filter '*.msi' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if (-not $msi) {
    throw 'Store MSI not found under packages/app/src-tauri/target/release/bundle/msi'
  }
  Write-Host "Store MSI: $($msi.FullName)"
} finally {
  Pop-Location
}
