export type UrlAction =
  | { type: 'openRepo'; url: string; branch?: string }
  | { type: 'openLocalRepo'; path: string; branch?: string }
  | { type: 'oauth'; code: string; state: string }
  | { type: 'clone'; url: string }
  | { type: 'unknown'; raw: string };

const ALLOWED_HOSTS = new Set(['github.com', 'www.github.com']);

/**
 * Undo the percent-encoding `buildOpenRepoUrl` applies, plus one extra layer
 * a browser may add. `URL.pathname` keeps escapes intact, so a single
 * `decodeURIComponent` is not enough for a double-encoded link.
 */
function decodePayload(rawPath: string): string {
  let current = rawPath.replace(/^\//, '');
  for (let i = 0; i < 3; i += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      break;
    }
    if (decoded === current) break;
    current = decoded;
  }
  return current;
}

export function parseAppUrl(raw: string): UrlAction {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'gitlurk:') {
      return { type: 'unknown', raw };
    }

    if (u.host === 'oauth') {
      return {
        type: 'oauth',
        code: u.searchParams.get('code') ?? '',
        state: u.searchParams.get('state') ?? '',
      };
    }

    if (u.host === 'openRepo') {
      const repoPath = decodePayload(u.pathname);
      const branch = u.searchParams.get('branch') ?? undefined;
      const parsedRepoUrl = repoPath.split('?')[0] ?? repoPath;

      try {
        const host = new URL(parsedRepoUrl).hostname;
        if (!ALLOWED_HOSTS.has(host)) {
          return { type: 'unknown', raw };
        }
      } catch {
        return { type: 'unknown', raw };
      }

      return { type: 'openRepo', url: parsedRepoUrl, branch };
    }

    if (u.host === 'openLocalRepo') {
      const path = decodePayload(u.pathname);
      const branch = u.searchParams.get('branch') ?? undefined;
      return { type: 'openLocalRepo', path, branch };
    }

    if (u.host === 'cloneRepo') {
      const url = decodePayload(u.pathname);
      try {
        const host = new URL(url).hostname;
        if (!ALLOWED_HOSTS.has(host)) {
          return { type: 'unknown', raw };
        }
      } catch {
        return { type: 'unknown', raw };
      }
      return { type: 'clone', url };
    }

    return { type: 'unknown', raw };
  } catch {
    return { type: 'unknown', raw };
  }
}

export function buildOpenRepoUrl(repoUrl: string, branch?: string): string {
  const base = `gitlurk://openRepo/${encodeURIComponent(repoUrl)}`;
  return branch ? `${base}?branch=${encodeURIComponent(branch)}` : base;
}

export function parseGitHubRemoteUrl(
  remoteUrl: string,
): { owner: string; repo: string } | null {
  const patterns = [
    /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/,
    /^([\w.-]+)\/([\w.-]+)$/,
  ];

  for (const pattern of patterns) {
    const match = remoteUrl.match(pattern);
    if (match) {
      return {
        owner: match[1] ?? '',
        repo: (match[2] ?? '').replace(/\.git$/, ''),
      };
    }
  }

  return null;
}

/** Parse a github.com pull request URL into owner/repo/number. */
export function parseGitHubPullUrl(
  url: string,
): { owner: string; repo: string; number: number } | null {
  try {
    const u = new URL(url);
    if (!ALLOWED_HOSTS.has(u.hostname)) {
      return null;
    }
    const match = u.pathname.match(
      /^\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:\/|$)/i,
    );
    if (!match) return null;
    const number = Number(match[3]);
    if (!Number.isFinite(number) || number <= 0) return null;
    return {
      owner: match[1] ?? '',
      repo: match[2] ?? '',
      number,
    };
  } catch {
    return null;
  }
}
