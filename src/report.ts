import type { Aggregate } from './collector.ts';
import { escapeHtml, humanTokens, humanCost } from './util.ts';

function row(cells: string[]): string {
  return '<tr>' + cells.map((c) => `<td>${c}</td>`).join('') + '</tr>';
}

export function renderReport(agg: Aggregate): string {
  const e = escapeHtml;
  const t = agg.totals;
  const cachePct = (t.cacheHitRatio * 100).toFixed(1);
  const maxDayTokens = Math.max(1, ...agg.perDay.map((d) => d.tokens));
  const bars = agg.perDay.map((d) => {
    const w = Math.round((d.tokens / maxDayTokens) * 100);
    return `<div class="bar-row"><span class="bar-label">${e(d.day)}</span><span class="bar" style="width:${w}%"></span><span class="bar-val">${humanTokens(d.tokens)} · ${d.sessions}s · ${d.errors}err</span></div>`;
  }).join('\n');

  const topRows = agg.topSessions.map((s) => row([
    e(s.date), e(s.project), humanTokens(s.tokens), humanCost(s.cost), String(s.compactions), String(s.errors),
  ])).join('\n');

  const toolRows = agg.toolUsage.slice(0, 25).map((u) => {
    const cls = u.errorRate >= 0.1 ? ' class="bad"' : '';
    return `<tr${cls}><td>${e(u.tool)}</td><td>${u.calls}</td><td>${u.errors}</td><td>${(u.errorRate * 100).toFixed(1)}%</td></tr>`;
  }).join('\n');

  const interestingPrefixes = /^(mcp__|wtmcp-dev_|browsermcp__|subagent$|session_recall$)/;
  const hot = agg.toolUsage.filter((u) => interestingPrefixes.test(u.tool) && u.errors > 0)
    .map((u) => `<li><code>${e(u.tool)}</code> — ${u.errors} error(s) in ${u.calls} call(s) (${(u.errorRate * 100).toFixed(1)}%)</li>`)
    .join('\n');

  const gl = agg.gitleaks;
  const gitleaksSection = (() => {
    switch (gl.status) {
      case 'disabled': return '<p class="muted">Secret scan disabled (--no-gitleaks).</p>';
      case 'skipped': return '<p class="muted">No session files in scope; secret scan skipped.</p>';
      case 'unavailable': return `<p class="warn">gitleaks not available — scan skipped. ${e(gl.message ?? '')}</p>`;
      case 'failed': return `<p class="warn">gitleaks failed — results below are metrics only. ${e(gl.message ?? '')}</p>`;
      case 'clean': return '<p class="ok">No leaks detected in the session files scanned.</p>';
      case 'findings': {
        const rows = gl.findings.map((f) => row([e(f.ruleId), e(f.file), f.line === undefined ? '–' : String(f.line)])).join('\n');
        return `<p class="warn">Possible leaks detected (redacted; ${e(gl.message ?? '')}). Rotate any real credentials and remove them from shell/env before recording sessions.</p>
<table><thead><tr><th>Rule</th><th>Session file</th><th>Line</th></tr></thead><tbody>${rows}</tbody></table>`;
      }
      default: return `<p class="muted">Secret scan status: ${e(gl.status)}</p>`;
    }
  })();

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>pi-insights report — ${e(agg.generatedAt)}</title>
<style>
:root { color-scheme: dark; }
body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #0f1419; color: #d8dee9; margin: 0; padding: 2rem; line-height: 1.5; }
h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
h2 { font-size: 1.15rem; border-bottom: 1px solid #2b3440; padding-bottom: 0.35rem; margin-top: 2rem; }
.cards { display: flex; flex-wrap: wrap; gap: 0.75rem; margin: 1rem 0; }
.card { background: #161d27; border: 1px solid #232d3a; border-radius: 8px; padding: 0.75rem 1rem; min-width: 10rem; }
.card .n { font-size: 1.4rem; font-weight: 700; }
.card .l { font-size: 0.78rem; color: #8a97a8; text-transform: uppercase; letter-spacing: 0.04em; }
table { border-collapse: collapse; width: 100%; font-size: 0.88rem; margin: 0.5rem 0 1rem; }
th, td { text-align: left; padding: 0.35rem 0.6rem; border-bottom: 1px solid #232d3a; }
th { color: #8a97a8; font-weight: 600; }
tr.bad td { color: #ff9d9d; }
.bar-row { display: flex; align-items: center; gap: 0.6rem; margin: 0.15rem 0; font-size: 0.8rem; }
.bar-label { width: 6.5rem; color: #8a97a8; font-variant-numeric: tabular-nums; }
.bar { background: #4a7dbb; height: 0.85rem; border-radius: 2px; min-width: 2px; }
.bar-val { color: #8a97a8; }
.ok { color: #7ee2a8; } .warn { color: #ffc978; } .muted { color: #8a97a8; }
code { background: #161d27; border: 1px solid #232d3a; border-radius: 4px; padding: 0 0.35em; }
.note { background: #161d27; border-left: 3px solid #4a7dbb; padding: 0.6rem 0.8rem; border-radius: 4px; font-size: 0.85rem; color: #aab6c5; }
footer { margin-top: 2.5rem; font-size: 0.78rem; color: #66748a; border-top: 1px solid #232d3a; padding-top: 0.75rem; }
</style>
</head>
<body>
<h1>pi-insights <span class="muted">·</span> ${e(agg.scope)} scope</h1>
<p class="muted">Generated ${e(agg.generatedAt)} · window: ${e(agg.window.label)} · sessions included: ${agg.sessionsIncluded} (excluded: ${agg.sessionsExcluded}, unreadable: ${agg.sessionsFailed})</p>

<div class="cards">
  <div class="card"><div class="n">${humanTokens(t.tokensIn + t.tokensOut)}</div><div class="l">tokens (in+out)</div></div>
  <div class="card"><div class="n">${humanTokens(t.cacheRead)}</div><div class="l">cache reads</div></div>
  <div class="card"><div class="n">${cachePct}%</div><div class="l">cache hit ratio</div></div>
  <div class="card"><div class="n">${humanCost(t.costTotal)}</div><div class="l">est. cost</div></div>
  <div class="card"><div class="n">${t.compactions}</div><div class="l">compactions</div></div>
  <div class="card"><div class="n">${t.toolErrors}</div><div class="l">tool errors / ${t.toolCalls} calls</div></div>
  <div class="card"><div class="n">${t.modelChanges}</div><div class="l">model switches</div></div>
  <div class="card"><div class="n">${t.thinkingChanges}</div><div class="l">thinking-level changes</div></div>
</div>

<h2>Daily activity</h2>
${bars || '<p class="muted">No activity in this window.</p>'}

<h2>Top sessions by tokens</h2>
<table><thead><tr><th>Date</th><th>Project</th><th>Tokens</th><th>Cost</th><th>Compactions</th><th>Tool errors</th></tr></thead>
<tbody>${topRows || '<tr><td colspan="6" class="muted">No sessions in window.</td></tr>'}</tbody></table>

<h2>Compactions &amp; context</h2>
<ul>
  <li>${t.compactions} compaction(s), ${humanTokens(t.compactionTokensBefore)} tokens summarized; ${t.hookCompactions} from extension hooks</li>
  <li>${t.branchSummaries} branch summaries (/tree navigation)</li>
  <li>Assistant messages: ${t.assistantMessages} · user messages: ${t.userMessages}</li>
</ul>

<h2>Tool calls &amp; errors</h2>
<table><thead><tr><th>Tool</th><th>Calls</th><th>Errors</th><th>Error rate</th></tr></thead>
<tbody>${toolRows || '<tr><td colspan="4" class="muted">No tool calls in window.</td></tr>'}</tbody></table>
${hot ? `<div class="note"><strong>Errors in MCP/subagent tools:</strong><ul>${hot}</ul></div>` : ''}

<h2>Secret scan (gitleaks)</h2>
${gitleaksSection}

<h2>Findings &amp; recommendations</h2>
<!--FINDINGS-->
<p class="muted">Findings pending: run <code>/insights</code> with the review follow-up enabled, or run <code>bun run &lt;extension-dir&gt;/src/render-findings.ts this-report findings-&lt;timestamp&gt;.md</code> to embed an existing findings markdown file.</p>
<!--/FINDINGS-->

<div class="note"><strong>Privacy:</strong> this report contains aggregates and redacted metadata only — no prompts, no tool arguments, no error output. Keep it local; do not commit it. Session files were read locally and never uploaded.</div>
<footer>pi-insights · generated locally · window since ${e(agg.window.since)}</footer>
</body>
</html>
`;
}
