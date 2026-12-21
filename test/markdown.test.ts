import { test, expect } from 'bun:test';
import { renderMarkdownSafe } from '../src/markdown.ts';
import fs from 'node:fs';

test('headings, tables, lists render; raw HTML is escaped', () => {
  const html = renderMarkdownSafe(`# Title\n\nSome **bold** and \`code\`.\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n- two\n\n1. first\n2. second`);
  expect(html).toContain('<h2>Title</h2>');
  expect(html).toContain('<strong>bold</strong>');
  expect(html).toContain('<code>code</code>');
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
  expect(html).toContain('<table>');
  expect(html).toContain('<th>a</th>');
  expect(html).toContain('<ul>');
  expect(html).toContain('<ol>');
});

test('javascript: links are not rendered as anchors', () => {
  const html = renderMarkdownSafe('[click](javascript:alert(1))');
  expect(html).not.toContain('href=');
  expect(html).toContain('click');
});

test('fenced code block is inert', () => {
  const html = renderMarkdownSafe('```\n<b>not bold</b>\n```');
  expect(html).toContain('<pre><code>');
  expect(html).not.toContain('<b>not bold</b>');
});

test('render-findings CLI embeds into report', () => {
  const dir = fs.mkdtempSync('/tmp/pi-insights-render-');
  const report = dir + '/report.html';
  const findings = dir + '/findings.md';
  fs.writeFileSync(report, '<html><body><!--FINDINGS-->\nstub\n<!--/FINDINGS--></body></html>');
  fs.writeFileSync(findings, '# Findings\n\n**bold finding**\n\n<img src=x onerror=alert(1)>');
  const proc = Bun.spawnSync(['bun', 'run', import.meta.dir + '/../src/render-findings.ts', report, findings]);
  expect(proc.exitCode).toBe(0);
  const out = fs.readFileSync(report, 'utf8');
  expect(out).toContain('<h2>Findings</h2>');
  expect(out).toContain('<strong>bold finding</strong>');
  expect(out).not.toContain('<img src=x');
  expect(out).toContain('&lt;img');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fenced code blocks get a copy button and stay escaped', () => {
  const html = renderMarkdownSafe('```\n<b>x</b>\n```');
  expect(html).toContain('class="copy-btn"');
  expect(html).toContain('<figure class="copy-block">');
  expect(html).toContain('&lt;b&gt;');
});
