#Requires -Version 5.1
<#
.SYNOPSIS
  Builds an unsigned .msix for Microsoft Store upload (Store re-signs the package).

.PARAMETER MsiPath
  Store MSI from scripts/build-store.ps1 or release bundle. If omitted, runs build-store.ps1.

.PARAMETER OutputDir
  Directory for the generated .msix (default: packages/msix/dist).

  Partner Center placeholders — set before running (see docs/msix.md):
    MSIX_IDENTITY_NAME
    MSIX_PUBLISHER              (include CN= prefix exactly as Partner Center shows)
    MSIX_PUBLISHER_DISPLAY_NAME
#>
param(
  [string]$MsiPath,
  [string]$OutputDir,
  [string]$CargoTargetDir = $env:CARGO_TARGET_DIR
)

$ErrorActionPreference = 'Stop'

function Ensure-Dir([string]$Path) {
  if (-not (Test-Path $Path)) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
  }
}

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$MsixRoot = Join-Path $Root 'packages/msix'
$ManifestTemplate = Join-Path $MsixRoot 'Package.appxmanifest.template.xml'
$TauriConf = Join-Path $Root 'packages/app/src-tauri/tauri.conf.json'

if (-not $OutputDir) {
  $OutputDir = Join-Path $MsixRoot 'dist'
}
Ensure-Dir $OutputDir

function Find-MakeAppx {
  $binRoot = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  if (-not (Test-Path $binRoot)) {
    throw 'Windows SDK not found (expected under Program Files (x86)\Windows Kits\10). Use windows-latest in CI.'
  }
  $verDir = Get-ChildItem -Path $binRoot -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
    Sort-Object Name -Descending |
    Select-Object -First 1
  if (-not $verDir) {
    throw "No Windows SDK version folder under $binRoot"
  }
  $candidate = Join-Path $verDir.FullName 'x64\makeappx.exe'
  if (-not (Test-Path $candidate)) {
    throw "makeappx.exe not found at $candidate"
  }
  return $candidate
}

function Get-AppVersionQuad {
  $config = Get-Content $TauriConf -Raw | ConvertFrom-Json
  $parts = $config.version -split '\.'
  if ($parts.Count -lt 3) {
    throw "tauri.conf.json version must be semver (x.y.z): $($config.version)"
  }
  return "$($parts[0]).$($parts[1]).$($parts[2]).0"
}

function Find-Msi([string[]]$Dirs) {
  foreach ($dir in $Dirs) {
    if (-not (Test-Path $dir)) { continue }
    $msi = Get-ChildItem -Path $dir -Filter '*.msi' -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notmatch '\.sig$' } |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($msi) { return $msi.FullName }
  }
  return $null
}

function Get-SevenZipPath {
  $candidates = @(
    "${env:ProgramFiles}\7-Zip\7z.exe",
    "${env:ProgramFiles(x86)}\7-Zip\7z.exe",
    (Get-Command 7z.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
  )
  foreach ($path in $candidates) {
    if ($path -and (Test-Path $path)) { return $path }
  }
  return $null
}

function Invoke-MsiPayloadExtract([string]$Msi, [string]$ExtractRoot) {
  if (Test-Path $ExtractRoot) {
    Remove-Item -Recurse -Force $ExtractRoot
  }
  New-Item -ItemType Directory -Path $ExtractRoot -Force | Out-Null

  $msiLocal = Join-Path $env:TEMP 'gitlurk-store-payload.msi'
  if (Test-Path $msiLocal) {
    Remove-Item -Force $msiLocal
  }
  Copy-Item -LiteralPath $Msi -Destination $msiLocal -Force
  Write-Host "[build-msix] $(Get-Date -Format o) MSI copy for extract: $msiLocal"

  $sevenZip = Get-SevenZipPath
  if (-not $sevenZip) {
    if ($env:CI -eq 'true') {
      throw '7-Zip is required on CI (msiexec /a is not used; it can hang on windows-latest).'
    }
    Write-Host "[build-msix] 7-Zip not found; using msiexec /a (local only)"
    Write-Host "[build-msix] $(Get-Date -Format o) msiexec /a TARGETDIR=$ExtractRoot"
    $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList @(
      '/a',
      $msiLocal,
      '/qn',
      "TARGETDIR=$ExtractRoot"
    ) -Wait -PassThru
    if ($proc.ExitCode -ne 0) {
      throw "msiexec administrative install failed with exit code $($proc.ExitCode)"
    }
    return
  }

  Write-Host "[build-msix] $(Get-Date -Format o) 7z extract (preferred on CI; avoids hung msiexec /a)"
  & $sevenZip x $msiLocal "-o$ExtractRoot" -y | Write-Host
  if ($LASTEXITCODE -in 0, 1) {
    return
  }
  if ($env:CI -eq 'true') {
    throw "7z extract failed with exit code $LASTEXITCODE on CI; not falling back to msiexec /a."
  }
  Write-Warning "7z exited $LASTEXITCODE; falling back to msiexec /a"
  $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList @(
    '/a',
    $msiLocal,
    '/qn',
    "TARGETDIR=$ExtractRoot"
  ) -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    throw "msiexec administrative install failed with exit code $($proc.ExitCode)"
  }
}

function Find-InstallPayloadRoot([string]$ExtractRoot) {
  $exes = Get-ChildItem -Path $ExtractRoot -Recurse -Filter '*.exe' -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Name -notmatch '^(unins|msiexec|git|gh)\.exe$' -and
      $_.DirectoryName -notmatch '\\git\\|\\gh\\'
    }
  $main = $exes | Where-Object { $_.Name -match 'GitLurk|gitlurk-desktop' } | Select-Object -First 1
  if (-not $main) {
    $main = $exes | Select-Object -First 1
  }
  if (-not $main) {
    throw "No application exe found under administrative extract: $ExtractRoot"
  }
  return @{
    Root = $main.Directory.FullName
    Executable = $main.Name
  }
}

# Identity Name must match [-.A-Za-z0-9]+ (no underscores). CI uses dotted placeholders;
# replace with Partner Center values before Store submission (see docs/msix.md).
$identityName = $env:MSIX_IDENTITY_NAME
if (-not $identityName) { $identityName = 'PartnerCenter.IdentityName.ReplaceMe' }

$publisher = $env:MSIX_PUBLISHER
if (-not $publisher) { $publisher = 'CN=PartnerCenter.Publisher.ReplaceMe' }

$publisherDisplay = $env:MSIX_PUBLISHER_DISPLAY_NAME
if (-not $publisherDisplay) { $publisherDisplay = 'Partner Center publisher (replace)' }

$versionQuad = Get-AppVersionQuad

Write-Host "[build-msix] $(Get-Date -Format o) generate-msix-assets"
& (Join-Path $PSScriptRoot 'generate-msix-assets.ps1')

if (-not $MsiPath) {
  Write-Host 'No -MsiPath; building Store MSI via build-store.ps1…'
  & (Join-Path $PSScriptRoot 'build-store.ps1')
  if ($CargoTargetDir) {
    $msiDirs = @(
      (Join-Path $CargoTargetDir 'release/bundle/msi'),
      (Join-Path $Root 'packages/app/src-tauri/target-store/release/bundle/msi'),
      (Join-Path $Root 'packages/app/src-tauri/target/release/bundle/msi')
    )
  } else {
    $msiDirs = @(
      (Join-Path $Root 'packages/app/src-tauri/target-store/release/bundle/msi'),
      (Join-Path $Root 'packages/app/src-tauri/target/release/bundle/msi')
    )
  }
  $MsiPath = Find-Msi $msiDirs
}
if (-not $MsiPath -or -not (Test-Path $MsiPath)) {
  throw "MSI not found. Pass -MsiPath or build Store MSI first."
}
Write-Host "[build-msix] $(Get-Date -Format o) Using MSI: $MsiPath"

$extractRoot = Join-Path $env:TEMP "gitlurk-msix-extract-$(New-Guid)"
try {
  Write-Host "[build-msix] $(Get-Date -Format o) extract MSI payload -> $extractRoot"
  Invoke-MsiPayloadExtract -Msi $MsiPath -ExtractRoot $extractRoot
  $payload = Find-InstallPayloadRoot -ExtractRoot $extractRoot
  Write-Host "Payload root: $($payload.Root)"
  Write-Host "Executable: $($payload.Executable)"

  $stageDir = Join-Path $env:TEMP "gitlurk-msix-stage-$(New-Guid)"
  if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
  New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

  Copy-Item -Path (Join-Path $payload.Root '*') -Destination $stageDir -Recurse -Force
  $assetsSrc = Join-Path $MsixRoot 'Assets'
  Copy-Item -Path $assetsSrc -Destination (Join-Path $stageDir 'Assets') -Recurse -Force

  $manifestText = Get-Content $ManifestTemplate -Raw
  $manifestText = $manifestText.Replace('__MSIX_IDENTITY_NAME__', $identityName)
  $manifestText = $manifestText.Replace('__MSIX_PUBLISHER__', $publisher)
  $manifestText = $manifestText.Replace('__MSIX_PUBLISHER_DISPLAY_NAME__', $publisherDisplay)
  $manifestText = $manifestText.Replace('__MSIX_VERSION__', $versionQuad)
  $manifestText = $manifestText.Replace('__MSIX_EXECUTABLE__', $payload.Executable)

  $manifestOut = Join-Path $stageDir 'AppxManifest.xml'
  [System.IO.File]::WriteAllText($manifestOut, $manifestText)

  $msiBase = [System.IO.Path]::GetFileNameWithoutExtension($MsiPath)
  $msixName = if ($msiBase -match 'GitLurk') { "$msiBase.msix" } else { "GitLurk.Desktop_$versionQuad`_x64_en-US.msix" }
  $msixPath = Join-Path $OutputDir $msixName

  $makeappx = Find-MakeAppx
  Write-Host "[build-msix] $(Get-Date -Format o) makeappx pack -> $msixPath"
  Write-Host "makeappx: $makeappx"
  & $makeappx pack /o /v /d $stageDir /p $msixPath
  if ($LASTEXITCODE -ne 0) {
    throw "makeappx pack failed with exit code $LASTEXITCODE"
  }

  $validateDir = Join-Path $env:TEMP "gitlurk-msix-validate-$(New-Guid)"
  New-Item -ItemType Directory -Path $validateDir -Force | Out-Null
  Write-Host "[build-msix] $(Get-Date -Format o) makeappx unpack validation"
  & $makeappx unpack /p $msixPath /d $validateDir /o
  if ($LASTEXITCODE -ne 0) {
    throw "makeappx unpack validation failed"
  }
  Remove-Item -Recurse -Force $validateDir

  Write-Host "Store MSIX (unsigned): $msixPath"
  Write-Host "Partner Center placeholders still set unless MSIX_* environment variables were provided."
} finally {
  if (Test-Path $extractRoot) { Remove-Item -Recurse -Force $extractRoot -ErrorAction SilentlyContinue }
}