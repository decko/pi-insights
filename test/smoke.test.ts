import { test, expect, afterEach } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import extension from '../src/index.ts';
import { makeFixture, writeSession, sessionEntries, type Fixture } from './helpers.ts';

let fixture: Fixture | undefined;
const savedEnv: Record<string, string | undefined> = {};
afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
    delete savedEnv[k];
  }
  fixture?.cleanup(); fixture = undefined;
});

test('/insights project scope end-to-end with mocked pi', async () => {
  fixture = makeFixture();
  const now = Date.now();
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now - 86_400_000));
  for (const k of ['PI_AGENT_SESSIONS_DIR', 'PI_INSIGHTS_DIR']) {
    savedEnv[k] = process.env[k];
  }
  process.env['PI_AGENT_SESSIONS_DIR'] = fixture.root;
  process.env['PI_INSIGHTS_DIR'] = fixture.out;

  let registered: { name: string; def: { handler: (args: string, ctx: unknown) => Promise<void> } } | undefined;
  const sent: string[] = [];
  const notifications: Array<{ msg: string; level: string }> = [];
  const pi = {
    registerCommand(name: string, def: never) { registered = { name, def: def as never } as never; },
    exec: async () => ({ stdout: '', stderr: '', code: 0 }),
    sendUserMessage(msg: string) { sent.push(msg); },
  };
  const ctx = {
    cwd: fixture.cwd,
    ui: {
      notify(msg: string, level: string) { notifications.push({ msg, level }); },
      confirm: async () => false,
    },
    waitForIdle: async () => {},
  };

  extension(pi as never);
  expect(registered?.name).toBe('insights');
  await registered!.def.handler('--scope project --no-open --no-advisor', ctx);

  const errors = notifications.filter((n) => n.level === 'error');
  expect(errors).toEqual([]);

  const files = fs.readdirSync(fixture.out);
  const report = files.find((f) => f.startsWith('report-') && f.endsWith('.html'));
  const aggregate = files.find((f) => f.startsWith('aggregate-'));
  expect(report).toBeTruthy();
  expect(aggregate).toBeTruthy();
  expect(files).toContain('last-run.json');

  const html = fs.readFileSync(path.join(fixture.out, report!), 'utf8');
  expect(html).toContain('pi-insights');
  expect(html).toContain('Secret scan');
  expect(html).not.toContain('TOOL_OUTPUT_MARKER'); // no transcript content in report
  expect(html).not.toContain('hello TOOL_OUTPUT_MARKER');
  expect(html).toContain('Skip to content');
  expect(html).toContain('id="glance"');
  expect(html).toContain('class="nav-toc"');
  expect(html).toContain('<svg');
  expect(html).toContain('id="copy-status"');

  // follow-up turn was requested (review default on)
  expect(sent.length).toBe(1);
  expect(sent[0]).toContain('aggregate-');

  // last-run advanced
  const state = JSON.parse(fs.readFileSync(path.join(fixture.out, 'last-run.json'), 'utf8')) as { runs: Record<string, string> };
  expect(Object.values(state.runs).length).toBe(1);
});

test('/insights --no-review skips follow-up', async () => {
  fixture = makeFixture();
  const now = Date.now();
  writeSession(fixture.projectDir, sessionEntries(fixture.cwd, now));
  for (const k of ['PI_AGENT_SESSIONS_DIR', 'PI_INSIGHTS_DIR']) savedEnv[k] = process.env[k];
  process.env['PI_AGENT_SESSIONS_DIR'] = fixture.root;
  process.env['PI_INSIGHTS_DIR'] = fixture.out;

  let handler: ((args: string, ctx: unknown) => Promise<void>) | undefined;
  const sent: string[] = [];
  const notifications: Array<{ msg: string; level: string }> = [];
  const pi = {
    registerCommand(_name: string, def: { handler: never }) { handler = def.handler; },
    exec: async () => ({ stdout: '', stderr: '', code: 0 }),
    sendUserMessage(msg: string) { sent.push(msg); },
  };
  const ctx = {
    cwd: fixture.cwd,
    ui: { notify(msg: string, level: string) { notifications.push({ msg, level }); }, confirm: async () => false },
    waitForIdle: async () => {},
  };
  extension(pi as never);
  await handler!('--scope project --no-open --no-advisor --no-review --gitleaks', ctx);
  expect(notifications.filter((n) => n.level === 'error')).toEqual([]);
  expect(sent.length).toBe(0);
});
