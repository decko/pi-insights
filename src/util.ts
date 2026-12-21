import path from 'node:path';

/** Encode a cwd the same way pi names its session dirs: '--home-user-project--' */
export function encodeProjectDir(cwd: string): string {
  const stripped = cwd.replace(/^[a-zA-Z]:/, '').replace(/^[/\\]+/, '');
  return '--' + stripped.replace(/[/\\:]/g, '-') + '--';
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function basename(p: string): string {
  const b = path.basename(p);
  return b === '' ? p : b;
}

export interface Window {
  sinceMs: number;
  label: string;
}

export function parseSince(
  arg: string | undefined,
  lastRun: string | undefined,
  now: Date,
): Window {
  const nowMs = now.getTime();
  const a = (arg ?? '7d').trim().toLowerCase();
  if (a === 'all') return { sinceMs: 0, label: 'all time' };
  if (a === 'last-run') {
    if (!lastRun) throw new Error('no previous /insights run recorded for this scope (use --since 7d)');
    const ms = Date.parse(lastRun);
    if (Number.isNaN(ms)) throw new Error(`unparseable last-run timestamp: ${lastRun}`);
    return { sinceMs: ms, label: `since last run (${lastRun})` };
  }
  const m = /^(\d+)([dw])$/.exec(a);
  if (m) {
    const n = Number(m[1]);
    const days = m[2] === 'w' ? n * 7 : n;
    if (n === 0 || days > 3650) throw new Error(`--since out of range: ${a}`);
    return { sinceMs: nowMs - days * 86_400_000, label: `last ${n}${m[2]}` };
  }
  const parsed = Date.parse(a);
  if (!Number.isNaN(parsed)) return { sinceMs: parsed, label: `since ${a}` };
  throw new Error(`unrecognized --since value: ${a} (expected 7d, 2w, 30d, all, last-run, or an ISO date)`);
}

export function humanTokens(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}

export function humanCost(usd: number): string {
  return '$' + (usd < 10 ? usd.toFixed(2) : usd.toFixed(0));
}

export function dayStamp(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function stampForFilename(d: Date): string {
  return d.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

export function stateKey(scope: 'user' | 'project', cwd: string): string {
  return scope === 'project' ? `project:${path.resolve(cwd)}` : 'user';
}
