import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { basename } from './util.ts';

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}
export type ExecFn = (command: string, args: string[], options?: { timeout?: number }) => Promise<ExecResult>;

export interface GitleaksResult {
  /** clean | findings | unavailable | failed | skipped | disabled */
  status: 'clean' | 'findings' | 'unavailable' | 'failed' | 'skipped';
  findings: Array<{ ruleId: string; file: string; line?: number }>;
  message?: string;
}

const MAX_FINDINGS_IN_REPORT = 50;

interface RawFinding {
  RuleID?: string;
  ruleID?: string;
  File?: string;
  file?: string;
  StartLine?: number;
  startLine?: number;
}

export async function scanSecrets(files: string[], exec: ExecFn): Promise<GitleaksResult> {
  if (files.length === 0) return { status: 'skipped', findings: [], message: 'no session files in scope' };

  let tmp: string;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-insights-secrets-'));
    fs.chmodSync(tmp, 0o700);
  } catch (error) {
    return { status: 'failed', findings: [], message: `could not create temp dir: ${(error as Error).message}` };
  }

  try {
    let linked = 0;
    for (const file of files) {
      const dest = path.join(tmp, `${linked}-${basename(file)}`);
      try {
        fs.linkSync(file, dest);
      } catch {
        try { fs.copyFileSync(file, dest); } catch { /* skip unreadable file */ }
      }
      linked++;
    }

    const reportPath = path.join(tmp, 'gitleaks-report.json');
    let result: ExecResult;
    try {
      result = await exec('gitleaks', ['dir', '--redact', '--report-format', 'json', '--report-path', reportPath, tmp], { timeout: 300_000 });
    } catch (error) {
      const msg = (error as Error).message ?? String(error);
      if (/ENOENT|not found|spawn/i.test(msg)) {
        return { status: 'unavailable', findings: [], message: 'gitleaks binary not found (install: https://github.com/gitleaks/gitleaks)' };
      }
      return { status: 'failed', findings: [], message: `gitleaks failed to run: ${msg.slice(0, 200)}` };
    }

    let raw: RawFinding[] = [];
    try {
      const text = fs.readFileSync(reportPath, 'utf8');
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) raw = parsed as RawFinding[];
    } catch {
      if (result.code === 0) return { status: 'clean', findings: [] };
      return { status: 'failed', findings: [], message: `gitleaks exited with code ${result.code} and no parseable report` };
    }

    // Allowlisted metadata only: rule id, file basename, line number. Never match/secret content.
    const seen = new Set<string>();
    const findings: GitleaksResult['findings'] = [];
    for (const f of raw) {
      const ruleId = String(f.RuleID ?? f.ruleID ?? 'unknown');
      const fileName = basename(String(f.File ?? f.file ?? 'unknown'));
      const line = typeof f.StartLine === 'number' ? f.StartLine : f.startLine;
      const key = `${ruleId}:${fileName}:${line ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(line === undefined ? { ruleId, file: fileName } : { ruleId, file: fileName, line });
      if (findings.length >= MAX_FINDINGS_IN_REPORT) break;
    }
    if (findings.length === 0 && result.code === 0) return { status: 'clean', findings: [] };
    if (findings.length === 0 && result.code === 1) return { status: 'clean', findings: [] };
    if (findings.length === 0) return { status: 'failed', findings: [], message: `gitleaks exited with code ${result.code}` };
    return { status: 'findings', findings, message: `${findings.length}${raw.length > findings.length ? '+' : ''} finding(s); run 'gitleaks dir --redact <session-dir>' locally for details` };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
