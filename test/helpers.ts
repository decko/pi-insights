import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeProjectDir } from '../src/util.ts';

export interface Fixture {
  root: string;          // sessions root
  out: string;           // insights out dir
  cwd: string;           // project cwd
  projectDir: string;    // encoded project dir under root
  cleanup: () => void;
}

export function makeFixture(): Fixture {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-insights-test-'));
  const root = path.join(base, 'sessions');
  const out = path.join(base, 'insights');
  const cwd = path.join(base, 'proj-x');
  fs.mkdirSync(cwd, { recursive: true });
  const projectDir = path.join(root, encodeProjectDir(cwd));
  fs.mkdirSync(projectDir, { recursive: true });
  return {
    root, out, cwd, projectDir,
    cleanup: () => { try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* best effort */ } },
  };
}

let seq = 0;
export function writeSession(dir: string, entries: Array<Record<string, unknown>>): string {
  const file = path.join(dir, `session-${seq++}.jsonl`);
  fs.writeFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
  return file;
}

export function sessionEntries(cwd: string, tsMs: number): Array<Record<string, unknown>> {
  const ts = new Date(tsMs).toISOString();
  return [
    { type: 'session', version: 3, id: 'deadbeef', timestamp: ts, cwd },
    { type: 'message', id: 'u1', parentId: null, timestamp: ts, message: { role: 'user', content: 'hello TOOL_OUTPUT_MARKER', timestamp: tsMs } },
    { type: 'message', id: 'a1', parentId: 'u1', timestamp: ts, message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }], model: 'test-model', usage: { input: 100, output: 20, cacheRead: 900, cacheWrite: 0, cost: { total: 0.01 } }, timestamp: tsMs } },
    { type: 'message', id: 't1', parentId: 'a1', timestamp: ts, message: { role: 'toolResult', toolCallId: 'c1', toolName: 'bash', content: [{ type: 'text', text: 'output with TOOL_OUTPUT_MARKER' }], isError: true, timestamp: tsMs } },
    { type: 'compaction', id: 'c9', parentId: 't1', timestamp: ts, summary: 's', firstKeptEntryId: 'a1', tokensBefore: 50000 },
    { type: 'model_change', id: 'm1', parentId: 'c9', timestamp: ts, provider: 'p', modelId: 'm' },
  ];
}
