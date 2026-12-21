# pi-insights

A [pi](https://github.com/earendil-works/pi) extension adding an `/insights` command that reviews your past pi sessions and produces a local HTML insights report — context-management signals, tool-usage patterns, and a gitleaks secret scan of the session files themselves.

**Status:** pre-release (v0.1). Everything runs locally; nothing is uploaded anywhere by the extension itself.

## What it reports

- Token/cost totals, cache-hit ratio, per-day activity chart
- Compaction count and summarized token volume, branch summaries, model and thinking-level churn
- Per-tool call counts, error counts and error rates — with MCP/subagent/browsermcp errors called out
- Top sessions by token volume
- **Possible secrets in sessions** (via `gitleaks dir --redact`), reported as redacted metadata only
- Report: skip link + TOC, At-a-Glance (deterministic, data-derived), CSS grid cards, inline SVG day charts, light/dark via `prefers-color-scheme`, `prefers-reduced-motion` respected; fenced code blocks in findings render as copyable cards (Copy button, clipboard API + fallback)
- Findings + concrete proposed changes (AGENTS.md / CLAUDE.md / settings / hooks / new tools) are written by the agent to `findings-<timestamp>.md` next to the report **for your approval** — nothing is edited automatically. Findings are then embedded into the HTML report itself by `src/render-findings.ts` (safe markdown render), so the single report file carries metrics + findings + optional advisor second opinion

## Install

```bash
git clone <this repo> ~/dev/pi-insights   # or wherever you keep source
ln -s ~/dev/pi-insights/src ~/.pi/agent/extensions/pi-insights
```

Then `/reload` in pi (or restart). Type `/insights --help` to verify.

## Usage

```
/insights [--scope user|project] [--since 7d|2w|30d|all|last-run|ISO-date]
          [--open|--no-open] [--advisor|--no-advisor] [--review|--no-review]
          [--gitleaks|--no-gitleaks]
```

Defaults: `--scope user` (all sessions under `~/.pi/agent/sessions/`), `--since 7d`, ask before opening a browser, ask before the advisor pass, review follow-up on, gitleaks on.

- **user scope** output → `~/.pi/insights/`
- **project scope** output → `<cwd>/.pi/insights/`

Each run writes `aggregate-<ts>.json`, `report-<ts>.html` and advances `last-run.json` (used by `--since last-run`). Findings land in `findings-<ts>.md`.

## Privacy & security

- The report contains **aggregates and redacted metadata only** — never prompts, tool arguments, error output, or file paths beyond project basenames and session-file basenames for secret-scan hits.
- `findings-*.md` is agent-authored from the aggregate JSON; raw transcript content is never embedded.
- The advisor step is **opt-in per run** (or via `--advisor`) and sends only a ≤8 KiB redacted aggregate summary to the configured advisor model. Decline it and nothing leaves your machine except the local report.
- The secret scan uses hardlinks in a private (0700) temp directory, cleans up on success and failure, and never copies session data off disk.
- **Do not commit `.pi/insights/` or any `report-*`/`aggregate-*` output to git.** Reports are gitignored in this repo and should be in yours too.
- The gitleaks scan is pattern-based; "possible leaks" is not a guarantee — treat clean results with the same care.
- This repo is secret-scanned (pre-commit + CI) and ships no session data or credentials. Review it before installing: extensions run with your full system permissions.

## Development

```bash
bun test        # unit + integration tests (gitleaks integration tests skip if binary missing)
bun run typecheck
bun run src/render-findings.ts <report.html> <findings.md>   # re-embed findings into an existing report
```

Layout: `src/index.ts` (command), `src/collector.ts` (JSONL → aggregate), `src/gitleaks.ts` (secret scan), `src/report.ts` (HTML), `src/args.ts`, `src/state.ts`, `src/util.ts`.

## License

MIT + NO CLAUDE License (MITNC-1.0) — see [LICENSE](./LICENSE) and [mitncpulse.dev](https://mitncpulse.dev/#about). Note: MITNC excludes Anthropic/Claude as an Excluded Party; redistribution to Excluded Parties is void per Section 2.
