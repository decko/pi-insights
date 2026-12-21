import { test, expect, afterEach } from 'bun:test';
import fs from 'node:fs';
import { collect } from '../src/collector.ts';
import { makeFixture, writeSession, sessionEntries, type Fixture } from './helpers.ts';

let fixture: Fixture | undefined;
afterEach(() => { fixture?.cleanup(); fixture = undefined; });

test('collects in-window sessions, excludes old ones', () => {
  fixture = makeFixture();
  const now = Date.now();
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now - 86_400_000)); // 1 day ago
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now - 40 * 86_400_000)); // 40 days ago
  const { aggregate, files } = collect({
    sessionsRoot: fixture.root,
    scope: 'project',
    cwd: fixture.cwd,
    sinceMs: now - 7 * 86_400_000,
    windowLabel: 'test',
    now: new Date(now),
  });
  expect(files.length).toBe(1);
  expect(aggregate.sessionsIncluded).toBe(1);
  expect(aggregate.sessionsExcluded).toBe(1);
  expect(aggregate.totals.tokensIn).toBe(100);
  expect(aggregate.totals.cacheRead).toBe(900);
  expect(aggregate.totals.costTotal).toBeCloseTo(0.01, 6);
  expect(aggregate.totals.compactions).toBe(1);
  expect(aggregate.totals.modelChanges).toBe(1);
  expect(aggregate.totals.toolErrors).toBe(1);
  expect(aggregate.totals.toolCalls).toBe(1);
  expect(aggregate.toolUsage.find((t) => t.tool === 'bash')?.errors).toBe(1);
  expect(aggregate.topSessions.length).toBe(1);
  expect(aggregate.topSessions[0]?.project).toBe('proj-x');
});

test('all-time window includes everything', () => {
  fixture = makeFixture();
  const now = Date.now();
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now - 400 * 86_400_000));
  const { aggregate } = collect({
    sessionsRoot: fixture.root,
    scope: 'project',
    cwd: fixture.cwd,
    sinceMs: 0,
    windowLabel: 'all',
    now: new Date(now),
  });
  expect(aggregate.sessionsIncluded).toBe(1);
});

test('unreadable/corrupt lines are tolerated', () => {
  fixture = makeFixture();
  const now = Date.now();
  const file = writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now));
  fs.appendFileSync(file, 'this is not json\n');
  const { aggregate } = collect({
    sessionsRoot: fixture.root,
    scope: 'project',
    cwd: fixture.cwd,
    sinceMs: 0,
    windowLabel: 'all',
    now: new Date(now),
  });
  expect(aggregate.sessionsIncluded).toBe(1);
});

test('user scope picks up all project dirs', () => {
  fixture = makeFixture();
  const now = Date.now();
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now));
  const { aggregate } = collect({
    sessionsRoot: fixture.root,
    scope: 'user',
    cwd: '/nonexistent-elsewhere',
    sinceMs: now - 7 * 86_400_000,
    windowLabel: 'test',
    now: new Date(now),
  });
  expect(aggregate.sessionsIncluded).toBe(1);
});

test('session-start vs mid-session churn and error classes', () => {
  fixture = makeFixture();
  const now = Date.now();
  const ts = new Date(now).toISOString();
  const file = writeSession(fixture.projectDir, [
    { type: 'session', version: 3, id: 'x', timestamp: ts, cwd: fixture.cwd },
    { type: 'model_change', id: 'm0', parentId: null, timestamp: ts, provider: 'p', modelId: 'a' },
    { type: 'thinking_level_change', id: 't0', parentId: 'm0', timestamp: ts, thinkingLevel: 'low' },
    { type: 'message', id: 'u1', parentId: 't0', timestamp: ts, message: { role: 'user', content: 'hi', timestamp: now } },
    { type: 'model_change', id: 'm1', parentId: 'u1', timestamp: ts, provider: 'p', modelId: 'b' },
    { type: 'message', id: 'a1', parentId: 'm1', timestamp: ts, message: { role: 'assistant', content: [{ type: 'text', text: 'x' }], usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } }, timestamp: now } },
    { type: 'message', id: 't1', parentId: 'a1', timestamp: ts, message: { role: 'toolResult', toolCallId: 'c', toolName: 'bash', content: [{ type: 'text', text: 'No such file or directory' }], isError: true, timestamp: now } },
    { type: 'message', id: 't2', parentId: 't1', timestamp: ts, message: { role: 'toolResult', toolCallId: 'd', toolName: 'bash', content: [{ type: 'text', text: 'Error: Request failed with status code 401' }], isError: true, timestamp: now } },
  ]);
  const { aggregate } = collect({
    sessionsRoot: fixture.root,
    scope: 'project',
    cwd: fixture.cwd,
    sinceMs: now - 86_400_000,
    windowLabel: 'test',
    now: new Date(now),
  });
  expect(aggregate.totals.modelChangesInit).toBe(1);
  expect(aggregate.totals.modelChangesMid).toBe(1);
  expect(aggregate.totals.thinkingChangesInit).toBe(1);
  expect(aggregate.totals.thinkingChangesMid).toBe(0);
  expect(aggregate.errorClasses['not_found']).toBe(1);
  expect(aggregate.errorClasses['auth']).toBe(1);
  expect(JSON.stringify(aggregate)).not.toContain('No such file');
  expect(JSON.stringify(aggregate)).not.toContain('401');
});

test('session name from session_info is used for top sessions (project fallback)', () => {
  fixture = makeFixture();
  const now = Date.now();
  const ts = new Date(now).toISOString();
  writeSession(fixture.projectDir, [
    { type: 'session', version: 3, id: 'named', timestamp: ts, cwd: fixture.cwd },
    { type: 'session_info', id: 's1', parentId: null, timestamp: ts, name: 'PULP-2905 review' },
    { type: 'message', id: 'u1', parentId: 's1', timestamp: ts, message: { role: 'user', content: 'hi', timestamp: now } },
    { type: 'message', id: 'a1', parentId: 'u1', timestamp: ts, message: { role: 'assistant', content: [{ type: 'text', text: 'x' }], usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } }, timestamp: now } },
  ]);
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now)); // unnamed
  const { aggregate } = collect({
    sessionsRoot: fixture.root,
    scope: 'project',
    cwd: fixture.cwd,
    sinceMs: now - 86_400_000,
    windowLabel: 'test',
    now: new Date(now),
  });
  const named = aggregate.topSessions.find((s) => s.name);
  expect(named?.name).toBe('PULP-2905 review');
  expect(named?.project).toBe('proj-x');
  expect(aggregate.topSessions.every((s) => s.name === 'PULP-2905 review' || s.name === undefined)).toBe(true);
});
