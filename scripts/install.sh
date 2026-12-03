#!/usr/bin/env bash
# scripts/install.sh
# Install GitLurk Desktop from GitHub Releases, with optional CLI and browser extension.
#
# Usage:
#   bash scripts/install.sh
#   bash scripts/install.sh --all
#   bash scripts/install.sh --cli --extension
#   bash scripts/install.sh --silent
#   bash scripts/install.sh --dry-run

set -euo pipefail

REPO="involvex/gitlurk"
API="https://api.github.com/repos/${REPO}/releases/latest"
NPM_PACKAGE="@involvex/gitlurk-desktop"
EXTENSION_ASSET="gitlurk-extension.zip"
EXTENSION_URL="https://github.com/${REPO}/releases/latest/download/${EXTENSION_ASSET}"

INSTALL_CLI=0
INSTALL_EXTENSION=0
SILENT=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: bash scripts/install.sh [options]

  (default)          Install the Windows desktop app (MSI preferred)
  --cli              Also install the npm CLI (@involvex/gitlurk-desktop)
  --extension        Download and unpack the browser extension zip
  --all              Desktop + CLI + extension
  --silent           msiexec /i … /qn /norestart (Windows MSI only)
  --dry-run          Print actions without downloading or installing
  -h, --help         Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --cli) INSTALL_CLI=1 ;;
    --extension) INSTALL_EXTENSION=1 ;;
    --all)
      INSTALL_CLI=1
      INSTALL_EXTENSION=1
      ;;
    --silent) SILENT=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

is_windows() {
  case "$(uname -s 2>/dev/null || echo unknown)" in
    MINGW*|MSYS*|CYGWIN*|Windows_NT) return 0 ;;
  esac
  [[ -n "${WINDIR:-}" || -n "${SystemRoot:-}" ]] && return 0
  return 1
}

# Prints three lines: name, url, tag. Prefers .msi, then *setup.exe.
pick_installer_from_json() {
  local json="$1"
  if command -v python3 >/dev/null 2>&1; then
    PYTHONPATH= python3 -c '
import json, sys
data = json.loads(sys.stdin.read())
assets = data.get("assets") or []
msi = next((a for a in assets if str(a.get("name", "")).lower().endswith(".msi")), None)
asset = msi or next(
    (a for a in assets if str(a.get("name", "")).lower().endswith("setup.exe")),
    None,
)
if not asset:
    sys.exit(1)
print(asset["name"])
print(asset["browser_download_url"])
print(data.get("tag_name", ""))
' <<<"$json"
    return
  fi
  if command -v jq >/dev/null 2>&1; then
    local name url tag
    name=$(jq -r '.assets[] | select(.name | test("\\.msi$";"i")) | .name' <<<"$json" | head -n1)
    url=$(jq -r '.assets[] | select(.name | test("\\.msi$";"i")) | .browser_download_url' <<<"$json" | head -n1)
    if [[ -z "$name" || "$name" == "null" ]]; then
      name=$(jq -r '.assets[] | select(.name | test("setup\\.exe$";"i")) | .name' <<<"$json" | head -n1)
      url=$(jq -r '.assets[] | select(.name | test("setup\\.exe$";"i")) | .browser_download_url' <<<"$json" | head -n1)
    fi
    tag=$(jq -r '.tag_name' <<<"$json")
    if [[ -z "$name" || "$name" == "null" || -z "$url" || "$url" == "null" ]]; then
      return 1
    fi
    printf '%s\n%s\n%s\n' "$name" "$url" "$tag"
    return
  fi
  echo "Need python3 or jq to parse the GitHub release JSON." >&2
  return 1
}

install_desktop() {
  if ! is_windows; then
    echo "Desktop app is Windows-only; skipping MSI/NSIS install on this OS."
    echo "Install the CLI with --cli, or download from https://github.com/${REPO}/releases"
    return 0
  fi

  echo "Fetching latest release from ${REPO}…"
  local json picked name url tag dir dest
  json=$(curl -fsSL \
    -H "User-Agent: gitlurk-install" \
    -H "Accept: application/vnd.github+json" \
    "$API")

  if ! picked=$(pick_installer_from_json "$json"); then
    echo "No MSI/setup.exe found. See https://github.com/${REPO}/releases" >&2
    exit 1
  fi

  name=$(printf '%s\n' "$picked" | sed -n '1p')
  url=$(printf '%s\n' "$picked" | sed -n '2p')
  tag=$(printf '%s\n' "$picked" | sed -n '3p')

  dir="${HOME}/.gitlurk/downloads"
  dest="${dir}/${name}"
  mkdir -p "$dir"

  echo "Downloading ${name} (${tag})…"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Would download ${url} -> ${dest}"
  else
    curl -fsSL -o "$dest" -H "User-Agent: gitlurk-install" "$url"
    echo "Saved to ${dest}"
  fi

  if [[ "$SILENT" -eq 1 && "$name" == *.msi ]]; then
    echo "Installing MSI silently…"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] Would run: msiexec //i \"${dest}\" //qn //norestart"
    else
      msiexec //i "$dest" //qn //norestart
    fi
  else
    echo "Launching installer…"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] Would launch ${dest}"
    else
      if command -v cmd.exe >/dev/null 2>&1; then
        cmd.exe /c start "" "$dest"
      else
        echo "Open the installer manually: ${dest}"
      fi
    fi
  fi
}

install_cli() {
  if ! command -v npm >/dev/null 2>&1; then
    echo "npm not found on PATH; skipping CLI install. Install Node.js then: npm i -g ${NPM_PACKAGE}" >&2
    return 0
  fi
  echo "Installing CLI (${NPM_PACKAGE})…"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Would run: npm install -g ${NPM_PACKAGE}"
  else
    npm install -g "$NPM_PACKAGE"
  fi
}

install_extension() {
  local dest_root zip_path
  if is_windows && [[ -n "${LOCALAPPDATA:-}" ]]; then
    dest_root="${LOCALAPPDATA}/GitLurk/extension"
  else
    dest_root="${HOME}/.gitlurk/extension"
  fi
  zip_path="${TMPDIR:-/tmp}/${EXTENSION_ASSET}"

  echo "Downloading browser extension…"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Would download ${EXTENSION_URL}"
    echo "[dry-run] Would unpack to ${dest_root}"
  else
    curl -fsSL -o "$zip_path" -H "User-Agent: gitlurk-install" "$EXTENSION_URL"
    rm -rf "$dest_root"
    mkdir -p "$dest_root"
    if command -v unzip >/dev/null 2>&1; then
      unzip -qo "$zip_path" -d "$dest_root"
    elif command -v powershell.exe >/dev/null 2>&1; then
      powershell.exe -NoProfile -Command "Expand-Archive -Path '$zip_path' -DestinationPath '$dest_root' -Force"
    else
      echo "Need unzip or powershell.exe to extract the extension zip." >&2
      exit 1
    fi
    rm -f "$zip_path"
    echo "Unpacked to ${dest_root}"
    if is_windows && command -v explorer.exe >/dev/null 2>&1; then
      explorer.exe "$(cygpath -w "$dest_root" 2>/dev/null || echo "$dest_root")" || true
    elif command -v open >/dev/null 2>&1; then
      open "$dest_root" || true
    elif command -v xdg-open >/dev/null 2>&1; then
      xdg-open "$dest_root" || true
    fi
  fi

  echo ""
  echo "Load the extension in Edge or Chrome:"
  echo "  1. Open edge://extensions or chrome://extensions"
  echo "  2. Enable Developer mode"
  echo "  3. Click Load unpacked and select: ${dest_root}"
}

echo "GitLurk install"
if is_windows; then
  echo "  Desktop: yes"
else
  echo "  Desktop: skip (Windows-only)"
fi
if [[ "$INSTALL_CLI" -eq 1 ]]; then
  echo "  CLI: yes"
else
  echo "  CLI: no"
fi
if [[ "$INSTALL_EXTENSION" -eq 1 ]]; then
  echo "  Extension: yes"
else
  echo "  Extension: no"
fi
if [[ "$SILENT" -eq 1 ]]; then
  echo "  Silent MSI: yes"
else
  echo "  Silent MSI: no"
fi
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "  Dry-run: yes"
else
  echo "  Dry-run: no"
fi
echo ""

install_desktop

if [[ "$INSTALL_CLI" -eq 1 ]]; then
  install_cli
fi

if [[ "$INSTALL_EXTENSION" -eq 1 ]]; then
  install_extension
fi

echo ""
echo "Done."
