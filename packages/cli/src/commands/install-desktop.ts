import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const REPO = 'involvex/gitlurk';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const SAFE_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.(msi|exe)$/i;

interface GhAsset {
  name: string;
  browser_download_url: string;
}

interface GhRelease {
  tag_name: string;
  assets: GhAsset[];
}

function isAllowedDownloadHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'github.com' || host.endsWith('.githubusercontent.com');
}

function sanitizeAssetName(name: string): string | null {
  const base = basename(name.replace(/\\/g, '/'));
  if (!SAFE_ASSET_NAME.test(base)) return null;
  return base;
}

function isSafeAsset(asset: GhAsset): boolean {
  if (!sanitizeAssetName(asset.name)) return false;
  try {
    const url = new URL(asset.browser_download_url);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      isAllowedDownloadHost(url.hostname)
    );
  } catch {
    return false;
  }
}

function pickInstaller(assets: GhAsset[]): GhAsset | null {
  const safe = assets.filter(isSafeAsset);
  const msi = safe.find((a) => a.name.toLowerCase().endsWith('.msi'));
  if (msi) return msi;
  return (
    safe.find(
      (a) => /setup\.exe$/i.test(a.name) || /-setup\.exe$/i.test(a.name),
    ) ?? null
  );
}

async function downloadFile(url: string, dest: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Refusing non-HTTP download URL: ${parsed.protocol}`);
  }
  if (!isAllowedDownloadHost(parsed.hostname)) {
    throw new Error(`Refusing download host: ${parsed.hostname}`);
  }

  const res = await fetch(url, {
    headers: { 'User-Agent': 'gitlurk-desktop-cli' },
    redirect: 'follow',
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  }

  const finalUrl = new URL(res.url);
  if (!isAllowedDownloadHost(finalUrl.hostname)) {
    throw new Error(`Refusing redirect host: ${finalUrl.hostname}`);
  }

  // Node 20+ Readable.fromWeb
  await pipeline(
    Readable.fromWeb(
      res.body as unknown as import('node:stream/web').ReadableStream,
    ),
    createWriteStream(dest),
  );
}

function launchInstaller(path: string): void {
  console.log('Launching installer…');
  if (process.platform !== 'win32') {
    console.log(
      `Installer downloaded to:\n  ${path}\nOpen it manually on this platform.`,
    );
    return;
  }

  const lower = path.toLowerCase();
  const child = lower.endsWith('.msi')
    ? spawn('msiexec', ['/i', path], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      })
    : spawn(path, [], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
  child.unref();
}

export async function runInstallDesktop(): Promise<void> {
  console.log(`Fetching latest release from ${REPO}…`);
  const res = await fetch(API, {
    headers: {
      'User-Agent': 'gitlurk-desktop-cli',
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to fetch releases: ${res.status} ${res.statusText}`,
    );
  }

  const release = (await res.json()) as GhRelease;
  const asset = pickInstaller(release.assets);
  if (!asset) {
    throw new Error(
      `No MSI/setup.exe found in ${release.tag_name}. See https://github.com/${REPO}/releases`,
    );
  }

  const safeName = sanitizeAssetName(asset.name);
  if (!safeName) {
    throw new Error(`Unsafe installer asset name: ${asset.name}`);
  }

  const dir = join(homedir(), '.gitlurk', 'downloads');
  await mkdir(dir, { recursive: true });
  let dest = join(dir, safeName);

  console.log(`Downloading ${safeName} (${release.tag_name})…`);
  try {
    await downloadFile(asset.browser_download_url, dest);
  } catch {
    dest = join(tmpdir(), safeName);
    await downloadFile(asset.browser_download_url, dest);
  }

  console.log(`Saved to ${dest}`);
  launchInstaller(dest);
}
