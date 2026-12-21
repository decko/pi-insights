import fs from 'node:fs';
import path from 'node:path';
import { basename, dayStamp, encodeProjectDir } from './util.ts';

export interface SessionStats {
  project: string;
  firstTs: number;
  lastTs: number;
  userMessages: number;
  assistantMessages: number;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheWrite: number;
  costTotal: number;
  compactions: number;
  compactionTokensBefore: number;
  hookCompactions: number;
  branchSummaries: number;
  modelChanges: number;
  thinkingChanges: number;
  toolCalls: Record<string, number>;
  toolErrors: Record<string, number>;
  badLines: number;
}

export interface Aggregate {
  generatedAt: string;
  scope: 'user' | 'project';
  window: { since: string; label: string };
  sessionsIncluded: number;
  sessionsExcluded: number;
  sessionsFailed: number;
  totals: {
    tokensIn: number;
    tokensOut: number;
    cacheRead: number;
    cacheWrite: number;
    costTotal: number;
    cacheHitRatio: number;
    userMessages: number;
    assistantMessages: number;
    compactions: number;
    compactionTokensBefore: number;
    hookCompactions: number;
    branchSummaries: number;
    modelChanges: number;
    thinkingChanges: number;
    toolCalls: number;
    toolErrors: number;
  };
  perDay: Array<{ day: string; tokens: number; sessions: number; errors: number }>;
  toolUsage: Array<{ tool: string; calls: number; errors: number; errorRate: number }>;
  topSessions: Array<{ date: string; project: string; tokens: number; cost: number; compactions: number; errors: number }>;
  gitleaks: { status: string; findings: Array<{ ruleId: string; file: string; line?: number }>; message?: string };
}

export interface CollectResult {
  aggregate: Aggregate;
  files: string[];
}

interface CollectorOptions {
  sessionsRoot: string;
  scope: 'user' | 'project';
  cwd: string;
  sinceMs: number;
  windowLabel: string;
  now: Date;
}

export function listSessionFiles(root: string, scope: 'user' | 'project', cwd: string): string[] {
  const encode = encodeProjectDir;
  const dirs = scope === 'project'
    ? [path.join(root, encode(path.resolve(cwd)))]
    : (() => {
        try {
          return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name));
        } catch {
          return [];
        }
      })();
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(full);
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

function parseUsageCost(usage: Record<string, unknown>): number {
  const cost = usage['cost'];
  if (typeof cost === 'number') return cost;
  if (cost && typeof cost === 'object') {
    const total = (cost as Record<string, unknown>)['total'];
    if (typeof total === 'number') return total;
  }
  return 0;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function collectFile(file: string, sinceMs: number): SessionStats | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const stats: SessionStats = {
    project: 'unknown', firstTs: Infinity, lastTs: 0,
    userMessages: 0, assistantMessages: 0,
    tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0,
    compactions: 0, compactionTokensBefore: 0, hookCompactions: 0,
    branchSummaries: 0, modelChanges: 0, thinkingChanges: 0,
    toolCalls: {}, toolErrors: {}, badLines: 0,
  };
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      stats.badLines++;
      continue;
    }
    const ts = Date.parse(typeof entry['timestamp'] === 'string' ? entry['timestamp'] : '') || 0;
    if (ts > 0) {
      if (ts < stats.firstTs) stats.firstTs = ts;
      if (ts > stats.lastTs) stats.lastTs = ts;
    }
    const type = entry['type'];
    if (type === 'session') {
      const cwd = typeof entry['cwd'] === 'string' ? entry['cwd'] : '';
      if (cwd) stats.project = basename(cwd);
      continue;
    }
    if (type === 'compaction') {
      stats.compactions++;
      stats.compactionTokensBefore += num(entry['tokensBefore']);
      if (entry['fromHook'] === true) stats.hookCompactions++;
      continue;
    }
    if (type === 'branch_summary') { stats.branchSummaries++; continue; }
    if (type === 'model_change') { stats.modelChanges++; continue; }
    if (type === 'thinking_level_change') { stats.thinkingChanges++; continue; }
    if (type !== 'message') continue;
    const message = entry['message'] as Record<string, unknown> | undefined;
    if (!message || typeof message !== 'object') continue;
    const role = message['role'];
    if (role === 'user') { stats.userMessages++; continue; }
    if (role === 'assistant') {
      stats.assistantMessages++;
      const usage = (message['usage'] ?? {}) as Record<string, unknown>;
      stats.tokensIn += num(usage['input']);
      stats.tokensOut += num(usage['output']);
      stats.cacheRead += num(usage['cacheRead']);
      stats.cacheWrite += num(usage['cacheWrite']);
      stats.costTotal += parseUsageCost(usage);
      continue;
    }
    if (role === 'toolResult') {
      const tool = typeof message['toolName'] === 'string' ? (message['toolName'] as string) : 'unknown';
      stats.toolCalls[tool] = (stats.toolCalls[tool] ?? 0) + 1;
      if (message['isError'] === true) stats.toolErrors[tool] = (stats.toolErrors[tool] ?? 0) + 1;
    }
  }
  if (stats.firstTs === Infinity) {
    // No parseable timestamps: fall back to file mtime for windowing.
    try {
      const mtime = fs.statSync(file).mtimeMs;
      stats.firstTs = mtime;
      stats.lastTs = mtime;
    } catch {
      return null;
    }
  }
  if (stats.lastTs < sinceMs) return null;
  return stats;
}

export function collect(options: CollectorOptions): CollectResult {
  const { sessionsRoot, scope, cwd, sinceMs, windowLabel, now } = options;
  const files = listSessionFiles(sessionsRoot, scope, cwd);
  let included = 0, excluded = 0, failed = 0;
  const tot = {
    tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0,
    userMessages: 0, assistantMessages: 0, compactions: 0, compactionTokensBefore: 0,
    hookCompactions: 0, branchSummaries: 0, modelChanges: 0, thinkingChanges: 0,
    toolCalls: 0, toolErrors: 0,
  };
  const toolUsage = new Map<string, { calls: number; errors: number }>();
  const perDay = new Map<string, { tokens: number; sessions: number; errors: number }>();
  const topSessions: Aggregate['topSessions'] = [];
  const scannedFiles: string[] = [];
  for (const file of files) {
    const s = collectFile(file, sinceMs);
    if (s === null) {
      // null means either unreadable or out of window; distinguish by existence
      try { fs.statSync(file); excluded++; } catch { failed++; }
      continue;
    }
    // collectFile stats tool calls on toolResult messages; but we also need them for included sessions:
    included++;
    scannedFiles.push(file);
    tot.tokensIn += s.tokensIn; tot.tokensOut += s.tokensOut;
    tot.cacheRead += s.cacheRead; tot.cacheWrite += s.cacheWrite; tot.costTotal += s.costTotal;
    tot.userMessages += s.userMessages; tot.assistantMessages += s.assistantMessages;
    tot.compactions += s.compactions; tot.compactionTokensBefore += s.compactionTokensBefore;
    tot.hookCompactions += s.hookCompactions; tot.branchSummaries += s.branchSummaries;
    tot.modelChanges += s.modelChanges; tot.thinkingChanges += s.thinkingChanges;
    let sessionToolCalls = 0, sessionToolErrors = 0;
    for (const [tool, calls] of Object.entries(s.toolCalls)) {
      const errors = s.toolErrors[tool] ?? 0;
      const cur = toolUsage.get(tool) ?? { calls: 0, errors: 0 };
      cur.calls += calls; cur.errors += errors;
      toolUsage.set(tool, cur);
      sessionToolCalls += calls; sessionToolErrors += errors;
    }
    tot.toolCalls += sessionToolCalls; tot.toolErrors += sessionToolErrors;
    const day = dayStamp(new Date(s.lastTs));
    const d = perDay.get(day) ?? { tokens: 0, sessions: 0, errors: 0 };
    d.tokens += s.tokensIn + s.tokensOut; d.sessions += 1; d.errors += sessionToolErrors;
    perDay.set(day, d);
    topSessions.push({
      date: day,
      project: s.project,
      tokens: s.tokensIn + s.tokensOut,
      cost: s.costTotal,
      compactions: s.compactions,
      errors: sessionToolErrors,
    });
  }
  topSessions.sort((a, b) => b.tokens - a.tokens);
  const toolUsageArr = [...toolUsage.entries()]
    .map(([tool, v]) => ({ tool, calls: v.calls, errors: v.errors, errorRate: v.calls === 0 ? 0 : v.errors / v.calls }))
    .sort((a, b) => b.errors - a.errors || b.calls - a.calls);
  const denom = tot.cacheRead + tot.tokensIn;
  const aggregate: Aggregate = {
    generatedAt: now.toISOString(),
    scope,
    window: { since: new Date(sinceMs).toISOString(), label: windowLabel },
    sessionsIncluded: included,
    sessionsExcluded: excluded,
    sessionsFailed: failed,
    totals: { ...tot, cacheHitRatio: denom === 0 ? 0 : tot.cacheRead / denom },
    perDay: [...perDay.entries()].map(([day, v]) => ({ day, ...v })).sort((a, b) => a.day.localeCompare(b.day)),
    toolUsage: toolUsageArr,
    topSessions: topSessions.slice(0, 12),
    gitleaks: { status: 'disabled', findings: [] },
  };
  return { aggregate, files: scannedFiles };
}
