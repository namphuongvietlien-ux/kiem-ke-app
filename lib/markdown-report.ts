/** Render a trusted markdown report to HTML. Escapes raw text, then applies a small markdown subset. */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(value: string): string {
  let html = escapeHtml(value);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" rel="noreferrer">$1</a>');
  return html;
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function alignmentFor(sepCell: string): string {
  const cell = sepCell.trim();
  if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
  if (cell.endsWith(':')) return 'right';
  return 'left';
}

export function stripFrontmatter(markdown: string): string {
  if (!markdown.startsWith('---\n') && !markdown.startsWith('---\r\n')) return markdown;
  const end = markdown.indexOf('\n---', 3);
  if (end === -1) return markdown;
  const after = markdown.slice(end + 4);
  return after.replace(/^\r?\n/, '');
}

const NOTE_HINT =
  /chỉ đọc|không ghi|không đổi tồn|không sửa|công thức|cách tính|quy tắc|lưu ý|đã tra|file excel|thành tiền sau thuế|ba file|thống kê|không thay biên bản|kính gửi|trạng thái đợt|phần việc còn lại|chi tiết|báo cáo `|văn bản quy trình|ngày đọc|không bịa|giá vốn|đối chiếu|chỉ áp|kịch bản|không tự động/i;

function isReportNote(text: string): boolean {
  const plain = text.replace(/[*_`]/g, '').trim();
  if (!plain) return false;
  if (NOTE_HINT.test(plain)) return true;
  return !/\d/.test(plain);
}

function noteHtml(inner: string): string {
  return `<details class="report-note mb-2"><summary aria-label="Ghi chú">ⓘ</summary><div class="report-note-body small text-muted mt-1">${inner}</div></details>`;
}

export function markdownToHtml(markdown: string, options?: { collapseNotes?: boolean }): string {
  const collapseNotes = Boolean(options?.collapseNotes);
  const lines = stripFrontmatter(markdown).replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;

  const flushParagraph = (buf: string[]) => {
    if (buf.length === 0) return;
    const text = buf.join(' ');
    const body = `<p>${renderInline(text)}</p>`;
    html.push(collapseNotes && isReportNote(text) ? noteHtml(body) : body);
    buf.length = 0;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level} class="fw-bold mt-4 mb-2">${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map(alignmentFor);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      html.push('<div class="table-responsive mb-3"><table class="table table-sm table-bordered align-middle">');
      html.push('<thead class="table-light"><tr>');
      headers.forEach((cell, idx) => {
        const align = aligns[idx] || 'left';
        html.push(`<th class="text-${align === 'left' ? 'start' : align}">${renderInline(cell)}</th>`);
      });
      html.push('</tr></thead><tbody>');
      rows.forEach((row) => {
        html.push('<tr>');
        headers.forEach((_, idx) => {
          const align = aligns[idx] || 'left';
          html.push(`<td class="text-${align === 'left' ? 'start' : align}">${renderInline(row[idx] || '')}</td>`);
        });
        html.push('</tr>');
      });
      html.push('</tbody></table></div>');
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      const visible = collapseNotes ? items.filter((item) => !isReportNote(item)) : items;
      const hidden = collapseNotes ? items.filter((item) => isReportNote(item)) : [];
      if (visible.length) {
        html.push('<ul class="mb-3">');
        for (const item of visible) html.push(`<li>${renderInline(item)}</li>`);
        html.push('</ul>');
      }
      if (hidden.length) {
        html.push(
          noteHtml(`<ul class="mb-0">${hidden.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`)
        );
      }
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      html.push('<ol class="mb-3">');
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        html.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      html.push('</ol>');
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].trim().startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    flushParagraph(para);
  }

  return html.join('\n');
}
