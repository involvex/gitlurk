#Requires -Version 5.1
<#
.SYNOPSIS
  Copy / generate Store visual assets for MSIX packaging under packages/msix/Assets.
#>
param(
  [string]$SourceIconsDir = (Join-Path $PSScriptRoot '..\packages\app\src-tauri\icons'),
  [string]$OutputAssetsDir = (Join-Path $PSScriptRoot '..\packages\msix\Assets')
)

$ErrorActionPreference = 'Stop'

function Ensure-Dir([string]$Path) {
  if (-not (Test-Path $Path)) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
  }
}

Ensure-Dir $OutputAssetsDir

$map = @{
  'Square44x44Logo.png'   = 'Square44x44Logo.png'
  'Square71x71Logo.png'   = 'Square71x71Logo.png'
  'Square150x150Logo.png' = 'Square150x150Logo.png'
  'Square310x310Logo.png' = 'Square310x310Logo.png'
  'StoreLogo.png'         = 'StoreLogo.png'
}

foreach ($entry in $map.GetEnumerator()) {
  $src = Join-Path $SourceIconsDir $entry.Value
  $dest = Join-Path $OutputAssetsDir $entry.Key
  if (-not (Test-Path $src)) {
    throw "Missing source icon: $src"
  }
  Copy-Item -Path $src -Destination $dest -Force
}

Add-Type -AssemblyName System.Drawing

$iconPath = Join-Path $SourceIconsDir 'Square310x310Logo.png'
if (-not (Test-Path $iconPath)) {
  $iconPath = Join-Path $SourceIconsDir 'icon.png'
}
if (-not (Test-Path $iconPath)) {
  throw "Need Square310x310Logo.png or icon.png under $SourceIconsDir"
}

$widePath = Join-Path $OutputAssetsDir 'Wide310x150Logo.png'
$canvasW = 310
$canvasH = 150
$bitmap = New-Object System.Drawing.Bitmap $canvasW, $canvasH
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$bg = [System.Drawing.Color]::FromArgb(255, 11, 17, 32)
$graphics.Clear($bg)

$source = [System.Drawing.Image]::FromFile((Resolve-Path $iconPath))
try {
  $pad = 12
  $innerH = $canvasH - (2 * $pad)
  $innerW = [Math]::Min($canvasW - (2 * $pad), $innerH)
  $x = [int](($canvasW - $innerW) / 2)
  $graphics.DrawImage($source, $x, $pad, $innerW, $innerH)
} finally {
  $source.Dispose()
}

$bitmap.Save($widePath, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()

Write-Host "MSIX Assets: $OutputAssetsDir"