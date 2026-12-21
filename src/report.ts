import type { Aggregate } from './collector.ts';
import { escapeHtml, humanTokens, humanCost } from './util.ts';

function row(cells: string[]): string {
  return '<tr>' + cells.map((c) => `<td>${c}</td>`).join('') + '</tr>';
}

export function renderReport(agg: Aggregate): string {
  const e = escapeHtml;
  const t = agg.totals;
  const cachePct = (t.cacheHitRatio * 100).toFixed(1);
  const maxDayErrors = Math.max(1, ...agg.perDay.map((d) => d.errors));
  const barsSvg = (values: number[], width = 720, height = 120, cls: string): string => {
    const bw = Math.floor((width - 8) / Math.max(1, values.length)) - 4;
    const max = Math.max(1, ...values);
    const bars = values.map((v, i) => {
      const h = Math.max(1, Math.round((v / max) * (height - 8)));
      const x = 4 + i * ((width - 8) / Math.max(1, values.length));
      return `<rect class="${cls}" x="${x.toFixed(1)}" y="${height - h}" width="${bw}" height="${h}" rx="1.5"><title>${e(agg.perDay[i]?.day ?? '')}: ${v}</title></rect>`;
    }).join('');
    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-hidden="true" preserveAspectRatio="none">${bars}</svg>`;
  };

  const tokensSvg = barsSvg(agg.perDay.map((d) => d.tokens), 720, 110, 'chart-bar');
  const errorsSvg = barsSvg(agg.perDay.map((d) => d.errors), 720, 110, 'chart-bar chart-bar-err');

  const topSessionsSvg = (() => {
    const top = agg.topSessions.slice(0, 6);
    const max = Math.max(1, ...top.map((s) => s.tokens));
    return top.map((s) => {
      const w = Math.round((s.tokens / max) * 100);
      return `<div class="bar-row"><span class="bar-label">${e(s.date)} · ${e(s.project)}</span><span class="bar" style="width:${w}%"></span><span class="bar-val">${humanTokens(s.tokens)}</span></div>`;
    }).join('\n');
  })();

  // At-a-Glance: deterministic, data-derived bullets — the agent-written findings follow below.
  const glance = [
    t.cacheHitRatio >= 0.9
      ? `<li><strong>Cache economics look good:</strong> ${(t.cacheHitRatio * 100).toFixed(1)}% hit ratio and ${humanTokens(t.cacheRead)} cached tokens read. Cache misses concentrate on model switches and new sessions.</li>`
      : `<li><strong>Cache hits are weak:</strong> only ${(t.cacheHitRatio * 100).toFixed(1)}% — long prefixes may be churning or sessions are starting cold too often.</li>`,
    t.compactions === 0
      ? `<li><strong>Zero compactions in ${agg.sessionsIncluded} session(s)</strong> — long sessions likely carry a growing prefix; see Context section.</li>`
      : `<li>${t.compactions} compaction(s) summarized ${humanTokens(t.compactionTokensBefore)} tokens so far.</li>`,
    t.toolErrors > 0
      ? `<li><strong>${t.toolErrors} tool errors (${((t.toolErrors / Math.max(1, t.toolCalls)) * 100).toFixed(1)}% of calls)</strong> — highest-risk tools are listed under Tool calls &amp; errors.</li>`
      : '<li>No tool errors recorded.</li>',
    agg.gitleaks.status === 'findings'
      ? `<li><strong>${agg.gitleaks.findings.length}${agg.gitleaks.message?.startsWith('+') ? '+' : ''} possible secret(s) in transcripts</strong> — triage and rotate; see Secret scan.</li>`
      : `<li>Secret scan status: ${e(agg.gitleaks.status)}.</li>`,
    `<li>Model churn: ${t.modelChangesMid} mid-session switch(es) (${t.modelChangesInit} session-start) across ${agg.sessionsIncluded} session(s); thinking changes: ${t.thinkingChangesMid} mid-session (${t.thinkingChangesInit} start).</li>`,
  ].join('\n');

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
<meta name="color-scheme" content="dark light">
<title>pi-insights report — ${e(agg.generatedAt)}</title>
<style>
@layer reset, base, components;
@layer reset {
  * { box-sizing: border-box; }
  body { margin: 0; }
  button { font: inherit; }
}
@layer base {
  :root {
    color-scheme: dark;
    --bg: #0f1419; --panel: #161d27; --border: #232d3a; --text: #d8dee9; --muted: #8a97a8;
    --accent: #5b9bd9; --accent-soft: #1d2b3c; --ok: #7ee2a8; --warn: #ffc978; --bad: #ff9d9d;
    --focus: #8ec7ff; --mark: #f5d576;
  }
  @media (prefers-color-scheme: light) {
    :root {
      color-scheme: light;
      --bg: #f8fafc; --panel: #ffffff; --border: #e2e8f0; --text: #334155; --muted: #64748b;
      --accent: #2563eb; --accent-soft: #eff6ff; --ok: #15803d; --warn: #b45309; --bad: #b91c1c;
      --focus: #1d4ed8; --mark: #fde68a;
    }
  }
  body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; padding: 2rem 1.25rem; }
  ::selection { background: var(--mark); color: #111; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
}
@layer components {
  .skip-link { position: absolute; left: 1rem; top: -3rem; z-index: 10; padding: 0.6rem 1rem; background: var(--panel); border: 1px solid var(--border); border-radius: 6px; color: var(--text); text-decoration: none; transition: top .15s ease; }
  .skip-link:focus { top: 0.75rem; }
  .container { max-width: 72rem; margin: 0 auto; }
  header.page-head { margin-bottom: 1rem; }
  .eyebrow { color: var(--muted); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.08em; }
  h1 { font-size: clamp(1.5rem, 2.5vw, 2.1rem); margin: 0.25rem 0; line-height: 1.2; }
  h2 { font-size: 1.2rem; border-bottom: 1px solid var(--border); padding-bottom: 0.35rem; margin-top: 2.25rem; scroll-margin-top: 1rem; }
  h2 + .section-intro { color: var(--muted); font-size: 0.85rem; margin: -0.4rem 0 0.8rem; }
  .muted { color: var(--muted); }
  .subtitle { color: var(--muted); margin: 0; }
  .nav-toc { display: flex; flex-wrap: wrap; gap: 0.4rem; padding: 0.75rem; background: var(--panel); border: 1px solid var(--border); border-radius: 0.6rem; }
  .nav-toc a { font-size: 0.78rem; color: var(--muted); text-decoration: none; padding: 0.35rem 0.65rem; border-radius: 999px; background: transparent; border: 1px solid transparent; transition: background .15s ease, color .15s ease, border-color .15s ease; }
  .nav-toc a:hover { color: var(--text); background: var(--accent-soft); border-color: var(--border); }
  .glance { background: var(--accent-soft); border: 1px solid var(--accent); border-radius: 0.8rem; padding: 1rem 1.25rem; margin: 1.25rem 0; }
  .glance-title { font-weight: 650; margin-bottom: 0.5rem; color: var(--text); }
  .glance ul { margin: 0.25rem 0 0 1.1rem; padding: 0; }
  .glance li { margin: 0.3rem 0; font-size: 0.92rem; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); gap: 0.7rem; margin: 1rem 0; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 0.6rem; padding: 0.8rem 1rem; }
  .card .n { font-size: 1.35rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .card .l { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin: 0.5rem 0 1rem; }
  @media (max-width: 640px) { .charts { grid-template-columns: 1fr; } }
  .chart-card { background: var(--panel); border: 1px solid var(--border); border-radius: 0.6rem; padding: 0.75rem 1rem; }
  .chart-title { font-size: 0.74rem; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 0.4rem; }
  .chart-card svg { width: 100%; height: 110px; display: block; }
  .chart-bar { fill: var(--accent); }
  .chart-bar-err { fill: var(--bad); }
  .bar-row { display: flex; align-items: center; gap: 0.6rem; margin: 0.15rem 0; font-size: 0.8rem; }
  .bar-label { width: 10.5rem; color: var(--muted); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar { background: var(--accent); height: 0.8rem; border-radius: 3px; min-width: 2px; transition: width .2s ease; }
  .bar-val { color: var(--muted); font-variant-numeric: tabular-nums; }
  table { border-collapse: collapse; width: 100%; font-size: 0.86rem; margin: 0.5rem 0 1rem; }
  th, td { text-align: left; padding: 0.35rem 0.6rem; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; }
  tr.bad td { color: var(--bad); }
  .ok { color: var(--ok); } .warn { color: var(--warn); }
  code { background: var(--panel); border: 1px solid var(--border); border-radius: 4px; padding: 0 0.35em; font-size: 0.85em; }
  pre { background: var(--panel); border: 1px solid var(--border); border-radius: 0.5rem; padding: 0.75rem; overflow-x: auto; }
  pre code { background: none; border: none; padding: 0; font-size: 0.82rem; }
  .copy-block { position: relative; margin: 0.75rem 0; }
  .copy-block figcaption { display: flex; justify-content: flex-end; margin-bottom: -1px; border-bottom: 1px solid var(--border); padding: 0.25rem 0.4rem 0.25rem 0; background: var(--panel); border: 1px solid var(--border); border-bottom: none; border-radius: 0.5rem 0.5rem 0 0; }
  .copy-block pre { border-radius: 0 0 0.5rem 0.5rem; margin: 0; }
  .copy-btn { border: 1px solid var(--border); background: transparent; color: var(--muted); border-radius: 999px; padding: 0.2rem 0.7rem; font-size: 0.72rem; cursor: pointer; transition: color .15s ease, background .15s ease, border-color .15s ease; }
  .copy-btn:hover { color: var(--text); background: var(--accent-soft); }
  .copy-btn[data-copied="true"] { color: var(--ok); border-color: var(--ok); }
  details.error-classes { margin: 0.25rem 0 1rem; font-size: 0.9rem; }
  details.error-classes summary { cursor: pointer; color: var(--muted); padding: 0.25rem 0; }
  .note { background: var(--panel); border-left: 3px solid var(--accent); padding: 0.65rem 0.85rem; border-radius: 0.4rem; font-size: 0.85rem; color: var(--muted); }
  .status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  footer { margin-top: 2.25rem; font-size: 0.78rem; color: var(--muted); border-top: 1px solid var(--border); padding-top: 0.75rem; display: flex; flex-wrap: wrap; gap: 0.5rem 1.25rem; justify-content: space-between; }
  footer nav { display: flex; gap: 0.75rem; }
  footer a { color: var(--muted); }
}
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<div class="container">
<header class="page-head">
  <p class="eyebrow">pi-insights · ${e(agg.scope)} scope</p>
  <h1>pi-insights report</h1>
  <p class="subtitle">Generated ${e(agg.generatedAt)} · window: ${e(agg.window.label)} · sessions included: ${agg.sessionsIncluded} (excluded: ${agg.sessionsExcluded}, unreadable: ${agg.sessionsFailed})</p>
</header>

<nav class="nav-toc" aria-label="Report sections">
  <a href="#glance">At a glance</a>
  <a href="#overview">Overview</a>
  <a href="#activity">Daily activity</a>
  <a href="#tokens">Top sessions</a>
  <a href="#context">Compactions &amp; context</a>
  <a href="#tools">Tools &amp; errors</a>
  <a href="#secrets">Secret scan</a>
  <a href="#findings">Findings</a>
</nav>

<main id="main">

<div class="glance" id="glance">
  <div class="glance-title">At a glance</div>
  <ul>${glance}</ul>
  <p class="muted" style="margin-bottom:0">Deterministic, data-derived. Agent-written analysis, proposals and advisor second opinion are in <a href="#findings">Findings</a>.</p>
</div>

<h2 id="overview">Overview</h2>
<p class="section-intro">Token and cost rollup for the window. Cache reads typically dwarf uncached input — see Context.</p>
<div class="cards">
  <div class="card"><div class="n">${humanTokens(t.tokensIn + t.tokensOut)}</div><div class="l">tokens (in+out)</div></div>
  <div class="card"><div class="n">${humanTokens(t.cacheRead)}</div><div class="l">cache reads</div></div>
  <div class="card"><div class="n">${cachePct}%</div><div class="l">cache hit ratio</div></div>
  <div class="card"><div class="n">${humanCost(t.costTotal)}</div><div class="l">est. cost</div></div>
  <div class="card"><div class="n">${t.compactions}</div><div class="l">compactions</div></div>
  <div class="card"><div class="n">${t.toolErrors}</div><div class="l">tool errors / ${t.toolCalls} calls</div></div>
  <div class="card"><div class="n">${t.modelChangesMid}</div><div class="l">mid-session model switches</div></div>
  <div class="card"><div class="n">${t.thinkingChanges}</div><div class="l">thinking-level changes</div></div>
</div>

<h2 id="activity">Daily activity</h2>
<p class="section-intro">Tokens in+out per day, with error counts on the secondary chart. Hover bars for exact values.</p>
<div class="charts">
  <div class="chart-card"><div class="chart-title">Tokens in+out / day</div>${tokensSvg}</div>
  <div class="chart-card"><div class="chart-title">Tool errors / day</div>${errorsSvg}</div>
</div>

<h2 id="tokens">Top sessions by tokens</h2>
<table><thead><tr><th>Date</th><th>Project</th><th>Tokens</th><th>Cost</th><th>Compactions</th><th>Tool errors</th></tr></thead>
<tbody>${topRows || '<tr><td colspan="6" class="muted">No sessions in window.</td></tr>'}</tbody></table>

<h2 id="context">Compactions &amp; context</h2>
<ul>
  <li>${t.compactions} compaction(s), ${humanTokens(t.compactionTokensBefore)} tokens summarized; ${t.hookCompactions} from extension hooks</li>
  <li>${t.branchSummaries} branch summaries (/tree navigation)</li>
  <li>Assistant messages: ${t.assistantMessages} · user messages: ${t.userMessages}</li>
  <li>Model switches: ${t.modelChanges} total — ${t.modelChangesInit} at session start, ${t.modelChangesMid} mid-session</li>
  <li>Thinking-level changes: ${t.thinkingChanges} total — ${t.thinkingChangesInit} at session start, ${t.thinkingChangesMid} mid-session</li>
</ul>

<h2 id="tools">Tool calls &amp; errors</h2>
<p class="section-intro">Sorted by errors. Rows in red have ≥10% error rate.</p>
<table><thead><tr><th>Tool</th><th>Calls</th><th>Errors</th><th>Error rate</th></tr></thead>
<tbody>${toolRows || '<tr><td colspan="4" class="muted">No tool calls in window.</td></tr>'}</tbody></table>
${hot ? `<div class="note"><strong>Errors in MCP/subagent tools:</strong><ul>${hot}</ul></div>` : ''}
${Object.keys(agg.errorClasses ?? {}).length > 0 ? `<details class="error-classes"><summary>Error classes (buckets; raw content never leaves the scanner)</summary>
<table><thead><tr><th>Class</th><th>Count</th></tr></thead>
<tbody>${Object.entries(agg.errorClasses).map(([cls, n]) => `<tr><td>${e(cls)}</td><td>${n}</td></tr>`).join('')}</tbody></table>
</details>` : ''}

<h2 id="secrets">Secret scan (gitleaks)</h2>
${gitleaksSection}

<h2 id="findings">Findings &amp; recommendations</h2>
<!--FINDINGS-->
<p class="muted">Findings pending: run <code>/insights</code> with the review follow-up enabled, or run <code>bun run &lt;extension-dir&gt;/src/render-findings.ts this-report findings-&lt;timestamp&gt;.md</code> to embed an existing findings markdown file.</p>
<!--/FINDINGS-->

<div class="note"><strong>Privacy:</strong> this report contains aggregates and redacted metadata only — no prompts, no tool arguments, no error output. Keep it local; do not commit it. Session files were read locally and never uploaded.</div>
</main>
<footer><span>pi-insights · generated locally · window since ${e(agg.window.since)}</span><nav aria-label="Footer"><a href="#glance">Top</a><a href="#overview">Overview</a><a href="#findings">Findings</a></nav></footer>
</div>

<p class="status" role="status" aria-live="polite" id="copy-status"></p>
<script>
(() => {
  const statusEl = document.getElementById('copy-status');
  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };
  const fallbackCopy = (text) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'absolute';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  };
  document.addEventListener('click', async (event) => {
    const btn = event.target.closest('.copy-btn[data-copy-target]');
    if (!btn) return;
    const block = btn.closest('.copy-block');
    const code = block?.querySelector('pre code');
    if (!code) return;
    const text = code.textContent ?? '';
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; }
      else ok = fallbackCopy(text);
    } catch { ok = fallbackCopy(text); }
    setStatus(ok ? 'Copied to clipboard.' : 'Copy failed — select the code manually.');
    if (ok) {
      btn.dataset.copied = 'true';
      const label = btn.textContent;
      btn.textContent = 'Copied';
      window.setTimeout(() => { btn.dataset.copied = 'false'; btn.textContent = label ?? 'Copy'; }, 1600);
    }
  });
})();
</script>
</body>
</html>
`;
}
