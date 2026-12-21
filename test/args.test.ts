import { test, expect } from 'bun:test';
import { parseArgs } from '../src/args.ts';

test('defaults', () => {
  const f = parseArgs('');
  expect(f.scope).toBe('user');
  expect(f.gitleaks).toBe(true);
  expect(f.help).toBe(false);
});

test('scope and since', () => {
  const f = parseArgs('--scope project --since 30d');
  expect(f.scope).toBe('project');
  expect(f.since).toBe('30d');
});

test('equals syntax', () => {
  const f = parseArgs('--scope=project --since=last-run');
  expect(f.scope).toBe('project');
  expect(f.since).toBe('last-run');
});

test('flags', () => {
  const f = parseArgs('--no-open --advisor --no-review --no-gitleaks');
  expect(f.open).toBe(false);
  expect(f.advisor).toBe(true);
  expect(f.review).toBe(false);
  expect(f.gitleaks).toBe(false);
});

test('unknown option errors', () => {
  expect(parseArgs('--bogus').error).toContain('--bogus');
});

test('bad scope errors', () => {
  expect(parseArgs('--scope nope').error).toContain('--scope');
});

test('missing since value errors', () => {
  expect(parseArgs('--since').error).toContain('--since');
});
