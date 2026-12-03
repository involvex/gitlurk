import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import path from 'node:path';

const entry = path.join(import.meta.dir, '..', 'src', 'index.ts');

async function invoke(
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return await new Promise((resolve, reject) => {
    const child = spawn('bun', [entry], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    child.stdin.write(`${JSON.stringify({ method, params })}\n`);
    child.stdin.end();
  });
}

describe('example.hello invoke protocol', () => {
  test('runs contributed hello.say command', async () => {
    const result = await invoke('hello.say', { repoPath: process.cwd() });
    expect(result.code).toBe(0);
    const payload = JSON.parse(result.stdout) as {
      ok: boolean;
      message: string;
    };
    expect(payload.ok).toBe(true);
    expect(payload.message).toContain('Hello from example.hello');
  });

  test('rejects unknown methods', async () => {
    const result = await invoke('hello.missing');
    expect(result.code).toBe(1);
    const payload = JSON.parse(result.stdout) as {
      ok: boolean;
      error: string;
    };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('Unknown method');
  });
});
