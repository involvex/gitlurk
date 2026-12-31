import { describe, expect, test } from 'bun:test';
import {
  isGitTruthy,
  normalizeGpgFormat,
  parseGpgColonKeys,
  parseSshAddPublicKeys,
} from '../gpg-config';

describe('isGitTruthy', () => {
  test('accepts common true spellings', () => {
    expect(isGitTruthy('true')).toBe(true);
    expect(isGitTruthy('TRUE')).toBe(true);
    expect(isGitTruthy('1')).toBe(true);
    expect(isGitTruthy('yes')).toBe(true);
    expect(isGitTruthy('on')).toBe(true);
  });

  test('rejects falsey values', () => {
    expect(isGitTruthy(null)).toBe(false);
    expect(isGitTruthy('')).toBe(false);
    expect(isGitTruthy('false')).toBe(false);
    expect(isGitTruthy('0')).toBe(false);
  });
});

describe('normalizeGpgFormat', () => {
  test('maps known formats', () => {
    expect(normalizeGpgFormat('ssh')).toBe('ssh');
    expect(normalizeGpgFormat('openpgp')).toBe('openpgp');
    expect(normalizeGpgFormat('gpg')).toBe('openpgp');
    expect(normalizeGpgFormat(null)).toBe('');
    expect(normalizeGpgFormat('other')).toBe('');
  });
});

const GPG_COLON = [
  'sec:u:255:22:ABCDEF1234567890:0:0:::::::',
  'fpr:::::::::0123456789ABCDEF0123456789ABCDEF01234567:',
  'uid:u::::0:0:HASH::Ada Lovelace <ada@example.com>::::::::::0:',
  'ssb:u:255:22:1111111111111111:0:0:::::::',
  'sec:u:255:22:FEDCBA0987654321:0:0:::::::',
  'uid:u::::0:0:HASH2::Grace Hopper <grace@example.com>::::::::::0:',
].join('\n');

describe('parseGpgColonKeys', () => {
  test('prefers fingerprint and first uid', () => {
    expect(parseGpgColonKeys(GPG_COLON)).toEqual([
      {
        id: '0123456789ABCDEF0123456789ABCDEF01234567',
        label:
          '0123456789ABCDEF0123456789ABCDEF01234567 — Ada Lovelace <ada@example.com>',
      },
      {
        id: 'FEDCBA0987654321',
        label: 'FEDCBA0987654321 — Grace Hopper <grace@example.com>',
      },
    ]);
  });

  test('returns empty for blank or agent-less output', () => {
    expect(parseGpgColonKeys('')).toEqual([]);
    expect(parseGpgColonKeys('tru::1:2:3')).toEqual([]);
  });
});

describe('parseSshAddPublicKeys', () => {
  test('parses ssh-add -L lines', () => {
    const output = [
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeKeyMaterialForTest ada@host',
      'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQFakeRsaMaterial',
    ].join('\n');
    expect(parseSshAddPublicKeys(output)).toEqual([
      {
        id: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeKeyMaterialForTest',
        label: 'ssh-ed25519 ada@host',
      },
      {
        id: 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQFakeRsaMaterial',
        label: 'ssh-rsa',
      },
    ]);
  });

  test('ignores empty agent messages', () => {
    expect(parseSshAddPublicKeys('The agent has no identities.')).toEqual([]);
    expect(parseSshAddPublicKeys('')).toEqual([]);
  });
});
