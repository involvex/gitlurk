# scripts/build-store.ps1
# Builds a Microsoft Store–oriented MSI with the self-updater disabled.
# Requires: bun, Rust toolchain, Windows.
# Uses CARGO_TARGET_DIR (defaults to packages/app/src-tauri/target-store) so the
# build does not contend with tauri:dev / other cargo on the default target/.

$ErrorActionPreference = 'Stop'

Write-Host 'GitLurk Store MSI build (updater disabled)...'

Push-Location (Split-Path -Parent $PSScriptRoot)
$ownedTargetDir = $false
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

  if (-not $env:CARGO_TARGET_DIR) {
    $env:CARGO_TARGET_DIR = Join-Path (Get-Location) 'packages/app/src-tauri/target-store'
    $ownedTargetDir = $true
  }
  $cargoTargetDir = $env:CARGO_TARGET_DIR
  Write-Host "CARGO_TARGET_DIR=$cargoTargetDir"

  # prepare-tauri-resources.ps1 rewrites tauri.conf.json resource globs for the build.
  $tauriConf = Join-Path (Get-Location) 'packages/app/src-tauri/tauri.conf.json'

  Push-Location packages/app
  try {
    $env:GITLURK_STORE_BUILD = '1'
    $env:VITE_GITLURK_STORE = '1'
    bunx tauri build --features store --config src-tauri/tauri.store.conf.json
  } finally {
    Pop-Location
    Remove-Item Env:GITLURK_STORE_BUILD -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_GITLURK_STORE -ErrorAction SilentlyContinue
    git -C (Get-Location) restore -- $tauriConf 2>$null
  }

  $msiDirs = @(
    (Join-Path $cargoTargetDir 'release/bundle/msi'),
    'packages/app/src-tauri/target/release/bundle/msi'
  ) | Select-Object -Unique

  $msi = $null
  foreach ($dir in $msiDirs) {
    if (-not (Test-Path $dir)) { continue }
    $msi = Get-ChildItem -Path $dir -Filter '*.msi' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($msi) { break }
  }
  if (-not $msi) {
    throw "Store MSI not found under: $($msiDirs -join '; ')"
  }
  Write-Host "Store MSI: $($msi.FullName)"
} finally {
  if ($ownedTargetDir) {
    Remove-Item Env:CARGO_TARGET_DIR -ErrorAction SilentlyContinue
  }
  Pop-Location
}
