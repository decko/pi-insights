import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { scanSecrets, type ExecFn } from '../src/gitleaks.ts';

const exec: ExecFn = (command, args, options) =>
  new Promise((resolve, reject) => {
    execFile(command, args, { timeout: options?.timeout ?? 30_000 }, (error, stdout, stderr) => {
      if (error && (error as NodeJS.ErrnoException).code === 'ENOENT') return reject(error);
      resolve({ stdout: stdout.toString(), stderr: stderr.toString(), code: typeof error?.code === 'number' ? error.code : error ? 1 : 0 });
    });
  });

const hasGitleaks = await new Promise<boolean>((resolve) => {
  execFile('gitleaks', ['version'], (error) => resolve(!error));
});

test.skipIf(!hasGitleaks)('detects a fake AWS key, reports only redacted metadata', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-insights-gl-'));
  const file = path.join(dir, 'fake-session.jsonl');
  const fakeKey = ['AKIA', 'WPFMDVZBQXZHQ2LK'].join('');
  fs.writeFileSync(file, JSON.stringify({ type: 'message', message: { role: 'user', content: `key is ${fakeKey}` } }) + '\n');
  try {
    const result = await scanSecrets([file], exec);
    expect(result.status).toBe('findings');
    expect(result.findings.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(fakeKey);
    expect(serialized).not.toContain(dir); // no paths leak into the report
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('empty file list is skipped', async () => {
  const result = await scanSecrets([], exec);
  expect(result.status).toBe('skipped');
});

test.skipIf(!hasGitleaks)('clean session file scans clean', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-insights-gl-'));
  const file = path.join(dir, 'clean-session.jsonl');
  fs.writeFileSync(file, JSON.stringify({ type: 'message', message: { role: 'user', content: 'hello world' } }) + '\n');
  try {
    const result = await scanSecrets([file], exec);
    expect(result.status).toBe('clean');
    expect(result.findings).toEqual([]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
