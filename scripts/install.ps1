# scripts/install.ps1
# Install GitLurk Desktop from GitHub Releases, with optional CLI and browser extension.
#
# Usage:
#   pwsh -File scripts/install.ps1
#   pwsh -File scripts/install.ps1 -All
#   pwsh -File scripts/install.ps1 -Cli -Extension
#   pwsh -File scripts/install.ps1 -Silent
#   pwsh -File scripts/install.ps1 -WhatIf

[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [switch]$Cli,
  [switch]$Extension,
  [switch]$All,
  [switch]$Silent
)

$ErrorActionPreference = 'Stop'

$Repo = 'involvex/gitlurk'
$Api = "https://api.github.com/repos/$Repo/releases/latest"
$NpmPackage = '@involvex/gitlurk-desktop'
$ExtensionAsset = 'gitlurk-extension.zip'
$ExtensionUrl = "https://github.com/$Repo/releases/latest/download/$ExtensionAsset"

if ($All) {
  $Cli = $true
  $Extension = $true
}

function Write-Step([string]$Message) {
  Write-Host $Message
}

function Get-LatestRelease {
  Write-Step "Fetching latest release from $Repo…"
  $headers = @{
    'User-Agent' = 'gitlurk-install'
    'Accept'     = 'application/vnd.github+json'
  }
  return Invoke-RestMethod -Uri $Api -Headers $headers
}

function Find-InstallerAsset($release) {
  $msi = $release.assets | Where-Object { $_.name -match '\.msi$' } | Select-Object -First 1
  if ($msi) { return $msi }
  return $release.assets |
    Where-Object { $_.name -match '(?i)setup\.exe$' -or $_.name -match '(?i)-setup\.exe$' } |
    Select-Object -First 1
}

function Install-DesktopApp {
  $release = Get-LatestRelease
  $asset = Find-InstallerAsset $release
  if (-not $asset) {
    throw "No MSI/setup.exe found in $($release.tag_name). See https://github.com/$Repo/releases"
  }

  $dir = Join-Path $env:USERPROFILE '.gitlurk\downloads'
  if (-not (Test-Path $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  $dest = Join-Path $dir $asset.name

  Write-Step "Downloading $($asset.name) ($($release.tag_name))…"
  if ($PSCmdlet.ShouldProcess($asset.browser_download_url, 'Download installer')) {
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dest -UseBasicParsing
    Write-Step "Saved to $dest"
  } else {
    Write-Step "[WhatIf] Would download $($asset.browser_download_url) -> $dest"
  }

  if ($Silent -and $dest.ToLower().EndsWith('.msi')) {
    Write-Step 'Installing MSI silently…'
    if ($PSCmdlet.ShouldProcess($dest, 'msiexec /qn')) {
      $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', $dest, '/qn', '/norestart') -Wait -PassThru
      if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
        throw "msiexec failed with exit code $($proc.ExitCode)"
      }
    } else {
      Write-Step "[WhatIf] Would run: msiexec /i `"$dest`" /qn /norestart"
    }
  } else {
    Write-Step 'Launching installer…'
    if ($PSCmdlet.ShouldProcess($dest, 'Launch installer')) {
      Start-Process -FilePath $dest
    } else {
      Write-Step "[WhatIf] Would launch $dest"
    }
  }
}

function Install-Cli {
  $npm = Get-Command npm -ErrorAction SilentlyContinue
  if (-not $npm) {
    Write-Warning "npm not found on PATH; skipping CLI install. Install Node.js then: npm i -g $NpmPackage"
    return
  }
  Write-Step "Installing CLI ($NpmPackage)…"
  if ($PSCmdlet.ShouldProcess($NpmPackage, 'npm install -g')) {
    & npm install -g $NpmPackage
  } else {
    Write-Step "[WhatIf] Would run: npm install -g $NpmPackage"
  }
}

function Install-Extension {
  $base = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $env:USERPROFILE 'AppData\Local' }
  $destRoot = Join-Path $base 'GitLurk\extension'
  $zipPath = Join-Path ([System.IO.Path]::GetTempPath()) $ExtensionAsset

  Write-Step "Downloading browser extension…"
  if ($PSCmdlet.ShouldProcess($ExtensionUrl, 'Download extension zip')) {
    Invoke-WebRequest -Uri $ExtensionUrl -OutFile $zipPath -UseBasicParsing
    if (Test-Path $destRoot) {
      Remove-Item -Recurse -Force $destRoot
    }
    New-Item -ItemType Directory -Path $destRoot -Force | Out-Null
    Expand-Archive -Path $zipPath -DestinationPath $destRoot -Force
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
    Write-Step "Unpacked to $destRoot"
    try {
      Start-Process -FilePath 'explorer.exe' -ArgumentList $destRoot
    } catch {
      # Folder open is best-effort.
    }
  } else {
    Write-Step "[WhatIf] Would download $ExtensionUrl"
    Write-Step "[WhatIf] Would unpack to $destRoot"
  }

  Write-Host ''
  Write-Host 'Load the extension in Edge or Chrome:'
  Write-Host '  1. Open edge://extensions or chrome://extensions'
  Write-Host '  2. Enable Developer mode'
  Write-Host "  3. Click Load unpacked and select: $destRoot"
}

Write-Step 'GitLurk install'
Write-Step "  Desktop: yes"
Write-Step "  CLI: $(if ($Cli) { 'yes' } else { 'no' })"
Write-Step "  Extension: $(if ($Extension) { 'yes' } else { 'no' })"
Write-Step "  Silent MSI: $(if ($Silent) { 'yes' } else { 'no' })"
Write-Host ''

Install-DesktopApp

if ($Cli) {
  Install-Cli
}

if ($Extension) {
  Install-Extension
}

Write-Host ''
Write-Step 'Done.'
