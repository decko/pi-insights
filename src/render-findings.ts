/**
 * Re-render a report's findings section deterministically.
 * Usage (after the agent writes findings-<ts>.md):
 *   bun run <extension-dir>/src/render-findings.ts <report.html> <findings.md>
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderMarkdownSafe } from './markdown.ts';

const [reportPath, findingsPath] = process.argv.slice(2);
if (!reportPath || !findingsPath) {
  console.error('usage: bun run render-findings.ts <report.html> <findings.md>');
  process.exit(2);
}
const reportAbs = path.resolve(reportPath);
const findingsAbs = path.resolve(findingsPath);

let html: string;
try { html = fs.readFileSync(reportAbs, 'utf8'); } catch (e) { console.error(`cannot read report: ${(e as Error).message}`); process.exit(1); }
let md: string;
try { md = fs.readFileSync(findingsAbs, 'utf8'); } catch (e) { console.error(`cannot read findings: ${(e as Error).message}`); process.exit(1); }

const startMarker = '<!--FINDINGS-->';
const endMarker = '<!--/FINDINGS-->';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker);
if (start === -1 || end === -1 || end < start) {
  console.error('findings markers not found in report (expected <!--FINDINGS-->…<!--/FINDINGS-->)');
  process.exit(1);
}
const body = renderMarkdownSafe(md);
const updated = html.slice(0, start + startMarker.length) + '\n' + body + '\n' + html.slice(end);
fs.writeFileSync(reportAbs, updated, 'utf8');
console.log(`embedded ${findingsAbs} into ${reportAbs}`);
