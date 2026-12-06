#Requires -Version 5.1
<#
.SYNOPSIS
  Builds an unsigned .msix for Microsoft Store upload (Store re-signs the package).

.PARAMETER MsiPath
  Store MSI from scripts/build-store.ps1 or release bundle. If omitted, runs build-store.ps1.

.PARAMETER OutputDir
  Directory for the generated .msix (default: packages/msix/dist).

  Partner Center identity — process environment wins. If a variable is unset,
  the matching key is read from the repo-root .env (see docs/msix.md):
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

$script:MsiPropFlags = [System.Reflection.BindingFlags]::GetProperty -bor `
  [System.Reflection.BindingFlags]::Public -bor `
  [System.Reflection.BindingFlags]::Instance

function Get-MsiString($Record, [int]$Index) {
  return [string]$Record.GetType().InvokeMember(
    'StringData', $script:MsiPropFlags, $null, $Record, @($Index))
}

function Invoke-MsiRows([object]$Database, [string]$Sql, [string[]]$Names) {
  $view = $Database.OpenView($Sql)
  $view.Execute()
  $rows = New-Object System.Collections.Generic.List[object]
  while ($rec = $view.Fetch()) {
    $props = [ordered]@{}
    for ($i = 0; $i -lt $Names.Count; $i++) {
      $props[$Names[$i]] = Get-MsiString $rec ($i + 1)
    }
    [void]$rows.Add([pscustomobject]$props)
  }
  $view.Close()
  # Keep the array off the pipeline. Returning it makes PowerShell enumerate the
  # rows, and the caller then binds the wrong object.
  $script:LastMsiRows = $rows.ToArray()
}

function Get-WixLongName([string]$Stored) {
  if ([string]::IsNullOrEmpty($Stored) -or $Stored -eq '.' -or $Stored -eq 'SourceDir') {
    return $null
  }
  $parts = $Stored.Split('|')
  return $parts[$parts.Length - 1]
}

# Relative path under INSTALLDIR. $null means the directory is outside the app folder
# (shortcuts, WiX _up_ escapes).
function Get-PathRelativeToInstallDir([string]$DirId, [hashtable]$Directories) {
  $segments = New-Object System.Collections.Generic.List[string]
  $guard = 0
  while ($DirId -and $DirId -ne 'INSTALLDIR' -and $DirId -ne 'TARGETDIR' -and $guard -lt 64) {
    if (-not $Directories.ContainsKey($DirId)) { return $null }
    $row = $Directories[$DirId]
    $name = Get-WixLongName $row.DefaultDir
    if ($name) { $segments.Insert(0, $name) }
    $DirId = $row.Parent
    $guard++
  }
  if ($DirId -ne 'INSTALLDIR') { return $null }
  $stack = New-Object System.Collections.Generic.List[string]
  foreach ($seg in $segments) {
    if ($seg -eq '_up_' -or $seg -eq '..') {
      if ($stack.Count -eq 0) { return $null }
      $stack.RemoveAt($stack.Count - 1)
    } else {
      $stack.Add($seg)
    }
  }
  return ($stack -join [IO.Path]::DirectorySeparatorChar)
}

function Expand-WixAppCabinet([string]$MsiPath, [string]$SevenZip, [string]$DestRoot) {
  $cabStage = Join-Path $env:TEMP "gitlurk-msix-cab-$(New-Guid)"
  New-Item -ItemType Directory -Path $cabStage -Force | Out-Null
  try {
    Write-Host "[build-msix] $(Get-Date -Format o) expand WiX cabinet via File table"
    & $SevenZip e $MsiPath "-o$cabStage" '*.cab' -y | Out-Null
    if ($LASTEXITCODE -notin 0, 1) {
      throw "7z could not extract cabinets from the MSI (exit $LASTEXITCODE)"
    }
    $cabs = @(Get-ChildItem -Path $cabStage -Filter '*.cab' -File)
    if ($cabs.Count -lt 1) {
      throw 'MSI has no cabinet, so the app payload cannot be recovered.'
    }
    $fileStage = Join-Path $cabStage 'files'
    New-Item -ItemType Directory -Path $fileStage -Force | Out-Null
    foreach ($cab in $cabs) {
      & $SevenZip x $cab.FullName "-o$fileStage" -y | Out-Null
      if ($LASTEXITCODE -notin 0, 1) {
        throw "7z cabinet extract failed for $($cab.Name) (exit $LASTEXITCODE)"
      }
    }

    $installer = New-Object -ComObject WindowsInstaller.Installer
    $database = $installer.OpenDatabase($MsiPath, 0)
    $directories = @{}
    Invoke-MsiRows $database 'SELECT `Directory`, `Directory_Parent`, `DefaultDir` FROM `Directory`' @('Id', 'Parent', 'DefaultDir')
    $dirRows = $script:LastMsiRows
    foreach ($row in $dirRows) {
      $directories[$row.Id] = @{ Parent = $row.Parent; DefaultDir = $row.DefaultDir }
    }
    $componentDir = @{}
    Invoke-MsiRows $database 'SELECT `Component`, `Directory_` FROM `Component`' @('Id', 'Directory')
    $componentRows = $script:LastMsiRows
    foreach ($row in $componentRows) {
      $componentDir[$row.Id] = $row.Directory
    }

    $copied = 0
    Invoke-MsiRows $database 'SELECT `File`, `FileName`, `Component_` FROM `File`' @('Id', 'FileName', 'Component')
    $fileRows = $script:LastMsiRows
    foreach ($row in $fileRows) {
      $fileKey = $row.Id
      $fileName = Get-WixLongName $row.FileName
      $dirId = $componentDir[$row.Component]
      if (-not $fileName -or -not $dirId) { continue }
      $relDir = Get-PathRelativeToInstallDir $dirId $directories
      if ($null -eq $relDir) { continue }
      $source = Join-Path $fileStage $fileKey
      if (-not (Test-Path -LiteralPath $source)) {
        throw "Cabinet is missing MSI file key '$fileKey' ($fileName)"
      }
      $destDir = if ($relDir) { Join-Path $DestRoot $relDir } else { $DestRoot }
      New-Item -ItemType Directory -Path $destDir -Force | Out-Null
      Copy-Item -LiteralPath $source -Destination (Join-Path $destDir $fileName) -Force
      $copied++
    }
    if ($copied -lt 1) {
      throw 'Cabinet expanded, but no files mapped under INSTALLDIR.'
    }
    Write-Host "[build-msix] mapped $copied INSTALLDIR files from the MSI cabinet"
  } finally {
    if (Test-Path $cabStage) {
      Remove-Item -Recurse -Force $cabStage -ErrorAction SilentlyContinue
    }
  }
}

function Invoke-MsiAdminInstall([string]$Msi, [string]$ExtractRoot) {
  Write-Host "[build-msix] $(Get-Date -Format o) msiexec /a TARGETDIR=$ExtractRoot"
  $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList @(
    '/a',
    $Msi,
    '/qn',
    "TARGETDIR=$ExtractRoot"
  ) -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    throw "msiexec administrative install failed with exit code $($proc.ExitCode)"
  }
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

  # 7-Zip on the .msi itself only exposes the installer database (WiX tables, app.cab).
  # Map cabinet members through the File table so the MSIX contains gitlurk-desktop.exe.
  $sevenZip = Get-SevenZipPath
  if ($sevenZip) {
    Expand-WixAppCabinet -MsiPath $msiLocal -SevenZip $sevenZip -DestRoot $ExtractRoot
    return
  }
  if ($env:CI -eq 'true') {
    throw '7-Zip is required on CI to expand the Store MSI cabinet.'
  }
  Write-Host '[build-msix] 7-Zip not found; using msiexec /a (local only)'
  Invoke-MsiAdminInstall -Msi $msiLocal -ExtractRoot $ExtractRoot
}

function Find-InstallPayloadRoot([string]$ExtractRoot) {
  $main = Get-ChildItem -Path $ExtractRoot -Recurse -Filter 'gitlurk-desktop.exe' -ErrorAction SilentlyContinue |
    Where-Object { $_.DirectoryName -notmatch '\\git\\|\\gh\\' } |
    Select-Object -First 1
  if (-not $main) {
    throw "gitlurk-desktop.exe not found under MSI payload extract: $ExtractRoot"
  }
  return @{
    Root = $main.Directory.FullName
    Executable = $main.Name
  }
}

function Import-MsixIdentityFromDotEnv([string]$DotEnvPath) {
  if (-not (Test-Path -LiteralPath $DotEnvPath)) { return }
  $allowed = @(
    'MSIX_IDENTITY_NAME',
    'MSIX_PUBLISHER',
    'MSIX_PUBLISHER_DISPLAY_NAME'
  )
  foreach ($raw in Get-Content -LiteralPath $DotEnvPath) {
    $line = $raw.Trim()
    if ($line.Length -eq 0 -or $line.StartsWith('#')) { continue }
    $eq = $line.IndexOf('=')
    if ($eq -lt 1) { continue }
    $key = $line.Substring(0, $eq).Trim()
    if ($allowed -notcontains $key) { continue }
    $existing = [Environment]::GetEnvironmentVariable($key)
    if (-not [string]::IsNullOrWhiteSpace($existing)) { continue }
    $val = $line.Substring($eq + 1).Trim()
    if ($val.Length -ge 2) {
      $q = $val[0]
      if (($q -eq '"' -or $q -eq "'") -and $val.EndsWith([string]$q)) {
        $val = $val.Substring(1, $val.Length - 2)
      }
    }
    if ([string]::IsNullOrWhiteSpace($val)) { continue }
    Set-Item -Path "Env:$key" -Value $val
    Write-Host "[build-msix] $key from repo .env (process env was unset)"
  }
}

# Identity Name must match [-.A-Za-z0-9]+ (no underscores). CI uses dotted placeholders.
# Process env wins; otherwise the three MSIX_* keys are taken from repo-root .env.
Import-MsixIdentityFromDotEnv (Join-Path $Root '.env')

$identityName = $env:MSIX_IDENTITY_NAME
if (-not $identityName) { $identityName = 'PartnerCenter.IdentityName.ReplaceMe' }

$publisher = $env:MSIX_PUBLISHER
if (-not $publisher) { $publisher = 'CN=PartnerCenter.Publisher.ReplaceMe' }

$publisherDisplay = $env:MSIX_PUBLISHER_DISPLAY_NAME
if (-not $publisherDisplay) { $publisherDisplay = 'Partner Center publisher (replace)' }

$placeholderName = 'PartnerCenter.IdentityName.ReplaceMe'
$placeholderPublisher = 'CN=PartnerCenter.Publisher.ReplaceMe'
if ($identityName -eq $placeholderName -or $publisher -eq $placeholderPublisher) {
  Write-Warning '[build-msix] Partner Center identity is still a placeholder. Set MSIX_* in the environment or repo .env before uploading.'
} else {
  if ($identityName -notmatch '^[-.A-Za-z0-9]+$') {
    throw "MSIX_IDENTITY_NAME must match [-.A-Za-z0-9]+ (no underscores): $identityName"
  }
  if ($publisher -notmatch '^CN=[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$') {
    throw 'MSIX_PUBLISHER must be CN= plus the Partner Center publisher GUID (8-4-4-4-12 hex).'
  }
  if ([string]::IsNullOrWhiteSpace($publisherDisplay)) {
    throw 'MSIX_PUBLISHER_DISPLAY_NAME is empty.'
  }
  Write-Host "[build-msix] Identity Name: $identityName"
  Write-Host "[build-msix] Publisher: $publisher"
  Write-Host "[build-msix] PublisherDisplayName: $publisherDisplay"
}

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
  if ($identityName -eq $placeholderName -or $publisher -eq $placeholderPublisher) {
    Write-Warning 'This package still has placeholder identity. Do not upload it.'
  }
} finally {
  if (Test-Path $extractRoot) { Remove-Item -Recurse -Force $extractRoot -ErrorAction SilentlyContinue }
}