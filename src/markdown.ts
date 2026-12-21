/**
 * Minimal, safe markdown renderer. The input is escaped FIRST, so raw HTML
 * (e.g. <script>) can never reach the output; only the markdown constructs
 * this file explicitly supports become tags.
 */

function inline(text: string): string {
  let out = text;
  // inline code first: `code` (content already escaped, so it stays inert)
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);
  // bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // italic (single asterisk, no nesting games)
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  // links [text](url) — url must be http(s) or https/mailto; no javascript: URLs
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    if (/^(https?:|mailto:)/i.test(url)) return `<a href="${url}" rel="noopener noreferrer">${label}</a>`;
    return label;
  });
  return out;
}

function isTableSep(line: string): boolean {
  return /^\s*\|[\s:|-]+\|?\s*$/.test(line) && line.includes('-');
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

export function renderMarkdownSafe(md: string): string {
  // Escape everything up front: any pre-existing HTML in the source becomes inert text.
  const escaped = md
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  const lines = escaped.split('\n');
  const html: string[] = [];
  let i = 0;
  let paragraph: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];
  let listBuf: Array<{ ordered: boolean; item: string }> = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      html.push(`<p>${inline(paragraph.join(' '))}</p>`);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listBuf.length === 0) return;
    const tag = listBuf[0]!.ordered ? 'ol' : 'ul';
    html.push(`<${tag}>`);
    for (const item of listBuf) html.push(`<li>${inline(item.item)}</li>`);
    html.push(`</${tag}>`);
    listBuf = [];
  };

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const fence = /^```/.test(raw);
    if (fence) {
      if (inCode) {
        html.push(`<figure class="copy-block"><figcaption><button type="button" class="copy-btn" data-copy-target>Copy</button></figcaption><pre><code>${codeBuf.join('\n')}</code></pre></figure>`);
        codeBuf = [];
        inCode = false;
      } else {
        flushParagraph();
        flushList();
        inCode = true;
      }
      i++;
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      i++;
      continue;
    }

    // table: header row, separator, body rows
    if (raw.trim().startsWith('|') && i + 1 < lines.length && isTableSep(lines[i + 1] ?? '')) {
      flushParagraph();
      flushList();
      const header = splitRow(raw);
      html.push('<table><thead><tr>' + header.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>');
      i += 2;
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        const cells = splitRow(lines[i] ?? '');
        html.push('<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
        i++;
      }
      html.push('</tbody></table>');
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1]!.length + 1; // shift down one so findings fit under <h2>
      html.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      i++;
      continue;
    }

    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(raw);
    if (li) {
      flushParagraph();
      const ordered = /\d+\./.test(li[2]!);
      listBuf.push({ ordered, item: li[3]! });
      i++;
      continue;
    }

    if (raw.trim() === '') {
      flushParagraph();
      flushList();
      i++;
      continue;
    }

    flushList();
    paragraph.push(raw.trim());
    i++;
  }
  if (inCode) html.push(`<figure class="copy-block"><figcaption><button type="button" class="copy-btn" data-copy-target>Copy</button></figcaption><pre><code>${codeBuf.join('\n')}</code></pre></figure>`);
  flushParagraph();
  flushList();
  return html.join('\n');
}
