import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { parseArgs, HELP } from './args.ts';
import { collect } from './collector.ts';
import { scanSecrets, type ExecFn } from './gitleaks.ts';
import { renderReport } from './report.ts';
import { readState, advanceState } from './state.ts';
import { fileURLToPath } from 'node:url';
import { parseSince, stateKey, stampForFilename, dayStamp } from './util.ts';

const EXTENSION_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export default function piInsightsExtension(pi: ExtensionAPI) {
  const exec: ExecFn = async (command, args, options) => {
    const res = await pi.exec(command, args, options);
    return { stdout: res.stdout, stderr: res.stderr, code: res.code };
  };

  pi.registerCommand('insights', {
    description: 'Analyze past pi sessions and write a local HTML insights report',
    handler: async (args, ctx) => {
      try {
        const flags = parseArgs(args ?? '');
        if (flags.help) {
          ctx.ui.notify(HELP, 'info');
          return;
        }
        if (flags.error) {
          ctx.ui.notify(`/insights: ${flags.error}`, 'error');
          return;
        }

        const now = new Date();
        const sessionsRoot = process.env['PI_AGENT_SESSIONS_DIR'] ?? path.join(os.homedir(), '.pi', 'agent', 'sessions');
        const outDir = process.env['PI_INSIGHTS_DIR']
          ?? (flags.scope === 'user' ? path.join(os.homedir(), '.pi', 'insights') : path.join(ctx.cwd, '.pi', 'insights'));
        fs.mkdirSync(outDir, { recursive: true });

        const key = stateKey(flags.scope, ctx.cwd);
        const state = readState(outDir);
        let window;
        try {
          window = parseSince(flags.since, state.runs[key], now);
        } catch (error) {
          ctx.ui.notify(`/insights: ${(error as Error).message}`, 'error');
          return;
        }

        const scanStart = new Date().toISOString();
        ctx.ui.notify('/insights: scanning session files…', 'info');
        const { aggregate, files } = collect({
          sessionsRoot,
          scope: flags.scope,
          cwd: ctx.cwd,
          sinceMs: window.sinceMs,
          windowLabel: window.label,
          now,
        });

        if (flags.gitleaks) {
          ctx.ui.notify(`/insights: scanning ${files.length} session file(s) with gitleaks…`, 'info');
          aggregate.gitleaks = await scanSecrets(files, exec);
        }

        const stamp = stampForFilename(now);
        const aggregatePath = path.join(outDir, `aggregate-${stamp}.json`);
        const reportPath = path.join(outDir, `report-${stamp}.html`);
        const findingsPath = path.join(outDir, `findings-${stamp}.md`);
        fs.writeFileSync(aggregatePath, JSON.stringify(aggregate, null, 2) + '\n', 'utf8');
        fs.writeFileSync(reportPath, renderReport(aggregate), 'utf8');
        advanceState(outDir, key, scanStart);

        const t = aggregate.totals;
        ctx.ui.notify(
          `/insights: ${aggregate.sessionsIncluded} session(s), ${t.toolErrors} tool error(s), gitleaks: ${aggregate.gitleaks.status}. Report: ${reportPath}`,
          'info',
        );

        let openIt = flags.open;
        if (openIt === undefined) {
          openIt = await ctx.ui.confirm('Open report?', reportPath);
        }
        if (openIt) {
          const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd.exe' : 'xdg-open';
          const openerArgs = process.platform === 'win32' ? ['/c', 'start', '', reportPath] : [reportPath];
          try {
            await pi.exec(opener, openerArgs, { timeout: 10_000 });
          } catch (error) {
            ctx.ui.notify(`/insights: could not open browser: ${(error as Error).message}`, 'warning');
          }
        }

        if (flags.review === false) return;

        await ctx.waitForIdle();
        let advisor = flags.advisor;
        if (advisor === undefined) {
          advisor = await ctx.ui.confirm(
            'Run advisor review?',
            'Sends a redacted aggregate summary (counts and ratios only — no transcripts, no tool output, no secrets) to the configured advisor model.',
          );
        }

        const advisorStep = advisor
          ? 'Then call ask_advisor with a concise summary of the findings (max ~8 KiB, aggregates only — never quote transcript or tool output) and append its second opinion as a "## Second opinion (advisor)" section IN THE FINDINGS FILE.'
          : 'Do NOT call ask_advisor; the user declined the advisor pass.';
        const renderStep = `FINALLY, embed the findings into the HTML report by running exactly: bun run ${EXTENSION_DIR}/src/render-findings.ts ${reportPath} ${findingsPath}`;

        pi.sendUserMessage(
          `/insights report is ready. Read the aggregate at ${aggregatePath} and the rendered report at ${reportPath}. ` +
          `Write your findings and concrete proposed changes to ${findingsPath} as markdown (context management, compaction behavior, tool error patterns — especially MCP/subagent/browsermcp, model/thinking churn, prompt-loadout bloat, and secret-scan results). ` +
          `Propose specific changes (AGENTS.md / CLAUDE.md / settings / new hooks or extensions / workflow) but do NOT edit anything until I approve. Any proposal that is code, config or a paste-in snippet MUST be a fenced code block in the findings file so it becomes a copyable card in the report. ` +
          `${advisorStep} ${renderStep}`,
        );
      } catch (error) {
        ctx.ui.notify(`/insights failed: ${(error as Error).stack ?? (error as Error).message}`, 'error');
      }
    },
  });
}
