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
