import fs from 'node:fs';
import path from 'node:path';

interface StateFile {
  version: 1;
  runs: Record<string, string>;
}

function statePath(outdir: string): string {
  return path.join(outdir, 'last-run.json');
}

export function readState(outdir: string): StateFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath(outdir), 'utf8')) as Partial<StateFile>;
    if (parsed && typeof parsed === 'object' && parsed.runs && typeof parsed.runs === 'object') {
      return { version: 1, runs: parsed.runs as Record<string, string> };
    }
  } catch { /* missing or corrupt state: start fresh */ }
  return { version: 1, runs: {} };
}

/** Advance the high-water mark only after a fully successful run. */
export function advanceState(outdir: string, key: string, iso: string): void {
  const state = readState(outdir);
  state.runs[key] = iso;
  fs.writeFileSync(statePath(outdir), JSON.stringify(state, null, 2) + '\n', 'utf8');
}
