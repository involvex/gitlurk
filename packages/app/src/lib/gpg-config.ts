export type GpgFormat = 'openpgp' | 'ssh' | '';

/** Parse common git config boolean spellings. */
export function isGitTruthy(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'on';
}

/** Normalize `gpg.format` from git config. */
export function normalizeGpgFormat(
  value: string | null | undefined,
): GpgFormat {
  const v = (value ?? '').trim().toLowerCase();
  if (v === 'ssh') return 'ssh';
  if (v === 'openpgp' || v === 'gpg') return 'openpgp';
  return '';
}

export type SigningKeyOption = {
  id: string;
  label: string;
};

/**
 * Parse `gpg --list-secret-keys --with-colons` (or `--list-keys`) output.
 * Prefers the fingerprint when present; falls back to the key id.
 */
export function parseGpgColonKeys(output: string): SigningKeyOption[] {
  const keys: SigningKeyOption[] = [];
  let current: { id: string; fingerprint: string; uid: string } | null = null;

  const flush = () => {
    if (!current) return;
    const id = current.fingerprint || current.id;
    if (!id) {
      current = null;
      return;
    }
    const label = current.uid ? `${id} — ${current.uid}` : id;
    if (!keys.some((k) => k.id === id)) {
      keys.push({ id, label });
    }
    current = null;
  };

  for (const raw of output.replace(/\r\n/g, '\n').split('\n')) {
    const fields = raw.split(':');
    const kind = fields[0];
    if (kind === 'sec' || kind === 'pub') {
      flush();
      current = { id: fields[4] ?? '', fingerprint: '', uid: '' };
      continue;
    }
    if (!current) continue;
    if (kind === 'fpr' && !current.fingerprint) {
      current.fingerprint = fields[9] ?? '';
      continue;
    }
    if (kind === 'uid' && !current.uid) {
      current.uid = fields[9] ?? '';
    }
  }
  flush();
  return keys;
}

/**
 * Parse `ssh-add -L` public-key lines. Git SSH signing accepts the key
 * material or a `.pub` path; the agent listing provides the material.
 */
export function parseSshAddPublicKeys(output: string): SigningKeyOption[] {
  const keys: SigningKeyOption[] = [];
  for (const raw of output.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('The agent has no identities')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const comment = parts.slice(2).join(' ');
    const id = `${parts[0]} ${parts[1]}`;
    const label = comment ? `${parts[0]} ${comment}` : parts[0];
    if (!keys.some((k) => k.id === id)) {
      keys.push({ id, label });
    }
  }
  return keys;
}
