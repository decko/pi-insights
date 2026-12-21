export interface InsightsFlags {
  scope: 'user' | 'project';
  since?: string;
  open?: boolean;
  advisor?: boolean;
  review?: boolean;
  gitleaks: boolean;
  help: boolean;
  error?: string;
}

export const HELP = `/insights [options] — analyze past pi sessions and write a local HTML report

Options:
  --scope user|project   Which sessions to analyze (default: user = all sessions;
                         project = only sessions for the current directory)
  --since WINDOW         7d | 2w | 30d | all | last-run | ISO date (default: 7d)
                         'last-run' starts from the last successful /insights run for this scope
  --open / --no-open     Open the report in a browser (default: ask)
  --advisor / --no-advisor  Run an advisor-model review of the findings (default: ask).
                         Sends only a redacted aggregate summary to the configured advisor model.
  --review / --no-review Send a follow-up turn asking the agent to write findings and
                         propose concrete changes (default: on)
  --gitleaks / --no-gitleaks  Scan in-scope session files for secrets with gitleaks (default: on)
  --help                 Show this help

Output: ~/.pi/insights/ (user scope) or <cwd>/.pi/insights/ (project scope)
Reports stay on disk locally; they contain aggregates and redacted metadata only.`;

function tokenize(input: string): string[] {
  const m = input.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  return m.map((t) => (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) ? t.slice(1, -1) : t));
}

export function parseArgs(argv: string): InsightsFlags {
  const flags: InsightsFlags = { scope: 'user', gitleaks: true, help: false };
  const tokens = tokenize(argv);
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i] as string;
    const eq = raw.indexOf('=');
    const key = eq === -1 ? raw : raw.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : raw.slice(eq + 1);
    const next = (): string | undefined => inlineValue ?? (tokens[++i] as string | undefined);
    switch (key) {
      case '--scope': {
        const v = (next() ?? '').toLowerCase();
        if (v !== 'user' && v !== 'project') return { ...flags, error: `--scope must be user|project, got '${v}'` };
        flags.scope = v;
        break;
      }
      case '--since':
        flags.since = next();
        if (!flags.since) return { ...flags, error: '--since requires a value' };
        break;
      case '--open': flags.open = true; break;
      case '--no-open': flags.open = false; break;
      case '--advisor': flags.advisor = true; break;
      case '--no-advisor': flags.advisor = false; break;
      case '--review': flags.review = true; break;
      case '--no-review': flags.review = false; break;
      case '--gitleaks': flags.gitleaks = true; break;
      case '--no-gitleaks': flags.gitleaks = false; break;
      case '--help': case '-h': flags.help = true; break;
      default: return { ...flags, error: `unknown option: ${key}` };
    }
  }
  return flags;
}
