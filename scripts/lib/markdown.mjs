/**
 * Small Markdown → HTML converter for cheat sheet content.
 *
 * Covers the GFM subset the sheets use: ATX headings, fenced code, tables
 * (alignment, escaped pipes), nested lists, task items, blockquotes and
 * `> [!NOTE]` alerts, links, images, code spans, emphasis, strikethrough.
 * Raw HTML is never passed through — it is escaped and shown as text.
 */

/**
 * @param {string} text
 */
export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * GitHub-style heading slug: lowercase, drop punctuation, one hyphen per space.
 * @param {string} text
 */
export function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Sheet id for a repo-relative Markdown path ("tanstack/query.md" → "tanstack--query").
 * Uses -- between segments so URL hashes stay single-segment.
 * @param {string} relPath
 */
export function sheetIdFromPath(relPath) {
  return relPath
    .replace(/\.md$/i, '')
    .split('/')
    .join('--')
    .replace(/[^\w-]+/g, '-');
}

/** Allow only safe absolute URL schemes in rendered links/images. */
export function isSafeAbsoluteUrl(href) {
  return /^(https?:|mailto:)/i.test(href);
}

function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Map a Markdown link target to a viewer URL.
 * - absolute http(s)/mailto: unchanged; any other scheme → null (blocked)
 * - `#heading` → `#<idPrefix>heading`
 * - `other.md#heading` → `#<sheet id>--heading`
 * - anything else → `assets/<repo-relative path>` (reported through onAsset)
 *
 * @param {string} href
 * @param {{ sheetDir?: string, idPrefix?: string, onAsset?: (relPath: string) => void }} [opts]
 * @returns {string | null}
 */
export function rewriteHref(href, opts = {}) {
  const { sheetDir = '', idPrefix = '', onAsset } = opts;
  if (!href) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return isSafeAbsoluteUrl(href) ? href : null;
  }
  const hashAt = href.indexOf('#');
  const pathPart = hashAt === -1 ? href : href.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : href.slice(hashAt + 1);
  if (!pathPart) return `#${idPrefix}${slugify(safeDecode(hash))}`;

  /** @type {string[]} */
  const parts = pathPart.startsWith('/') || !sheetDir ? [] : sheetDir.split('/');
  for (const seg of safeDecode(pathPart).split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  const resolved = parts.join('/');
  if (/\.md$/i.test(resolved)) {
    const id = sheetIdFromPath(resolved);
    return hash ? `#${id}--${slugify(safeDecode(hash))}` : `#${id}`;
  }
  onAsset?.(resolved);
  const encoded = parts.map(encodeURIComponent).join('/');
  return `assets/${encoded}${hash ? `#${hash}` : ''}`;
}

const LINK_DEST = String.raw`\(\s*((?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`;
const IMAGE_RE = new RegExp(String.raw`!\[([^\]]*)\]` + LINK_DEST, 'g');
const LINK_RE = new RegExp(String.raw`\[((?:[^\[\]]|\[[^\[\]]*\])+)\]` + LINK_DEST, 'g');

/**
 * Replace code spans (any backtick run length) using `stash`.
 * @param {string} text
 * @param {(html: string) => string} stash
 */
function extractCodeSpans(text, stash) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '\\' && text[i + 1] === '`') {
      out += '\\`';
      i += 2;
      continue;
    }
    if (text[i] !== '`') {
      out += text[i];
      i += 1;
      continue;
    }
    let run = 1;
    while (text[i + run] === '`') run += 1;
    const ticks = '`'.repeat(run);
    let close = -1;
    let from = i + run;
    while (from < text.length) {
      const at = text.indexOf(ticks, from);
      if (at === -1) break;
      let end = at + run;
      while (text[end] === '`') end += 1;
      if (end - at === run) {
        close = at;
        break;
      }
      from = end;
    }
    if (close === -1) {
      out += ticks;
      i += run;
      continue;
    }
    let code = text.slice(i + run, close).replace(/\n/g, ' ');
    if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) {
      code = code.slice(1, -1);
    }
    out += stash(`<code>${escapeHtml(code)}</code>`);
    i = close + run;
  }
  return out;
}

/** Emphasis on already-escaped text. */
function emphasize(escaped) {
  return escaped
    .replace(/\*\*(?!\s)([^*]+?)(?<!\s)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![\w_])__(?!\s)([^_]+?)(?<!\s)__(?![\w_])/g, '<strong>$1</strong>')
    .replace(/(?<![\w*])\*(?![\s*])([^*]+?)(?<![\s*])\*(?!\*)/g, '<em>$1</em>')
    .replace(/(?<![\w_])_(?![\s_])([^_]+?)(?<![\s_])_(?![\w_])/g, '<em>$1</em>')
    .replace(/~~(?!\s)([^~]+?)(?<!\s)~~/g, '<del>$1</del>');
}

/**
 * @param {string} text
 * @param {{ sheetDir?: string, idPrefix?: string, onAsset?: (relPath: string) => void }} [opts]
 */
export function inlineMarkdown(text, opts = {}) {
  /** @type {string[]} */
  const stashed = [];
  // Private-use delimiters; strip them from input so content cannot forge a placeholder.
  const stash = (html) => `${stashed.push(html) - 1}`;
  let out = text.replace(/[]/g, '');

  out = extractCodeSpans(out, stash);
  out = out.replace(/\\([!-/:-@[-`{-~])/g, (_, ch) => stash(escapeHtml(ch)));
  out = out.replace(IMAGE_RE, (_, alt, href) => {
    const src = rewriteHref(href, opts);
    // Blocked scheme: keep the alt text, drop the image.
    if (src === null) return stash(escapeHtml(alt));
    return stash(`<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />`);
  });
  out = out.replace(LINK_RE, (_, label, href) => {
    const inner = emphasize(escapeHtml(label));
    const dest = rewriteHref(href, opts);
    if (dest === null) return stash(inner);
    const external = isSafeAbsoluteUrl(dest) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return stash(`<a href="${escapeHtml(dest)}"${external}>${inner}</a>`);
  });
  out = out.replace(/<(https?:\/\/[^\s<>]+)>/g, (_, url) =>
    stash(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`),
  );

  out = emphasize(escapeHtml(out));
  out = out.replace(/(?: {2,}|\\)\n/g, '<br />\n');

  const restore = (s) => s.replace(/(\d+)/g, (_, n) => restore(stashed[Number(n)]));
  return restore(out);
}

/** Text content of rendered inline HTML (for heading slugs). */
function textOf(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const HR_RE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\S.*)$/;
const TABLE_DELIM_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i;

const indentOf = (line) => line.match(/^\s*/)[0].length;

/** Split a table row on unescaped pipes. */
function splitRow(row) {
  const cells = row
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/);
  return cells.map((c) => c.trim().replace(/\\\|/g, '|'));
}

const isTableStart = (lines, i) =>
  lines[i].includes('|') &&
  i + 1 < lines.length &&
  lines[i + 1].includes('-') &&
  TABLE_DELIM_RE.test(lines[i + 1]) &&
  (lines[i + 1].includes('|') || splitRow(lines[i]).length === 1);

const startsBlock = (lines, i) =>
  FENCE_RE.test(lines[i]) ||
  HEADING_RE.test(lines[i]) ||
  HR_RE.test(lines[i]) ||
  /^ {0,3}>/.test(lines[i]) ||
  LIST_RE.test(lines[i]) ||
  isTableStart(lines, i);

/**
 * @param {string} md
 * @param {{ sheetDir?: string, idPrefix?: string, onAsset?: (relPath: string) => void }} [opts]
 */
export function markdownToHtml(md, opts = {}) {
  const idPrefix = opts.idPrefix ?? '';
  /** @type {Map<string, number>} */
  const usedSlugs = new Map();
  const inline = (text) => inlineMarkdown(text, opts);

  // GitHub numbering for repeated headings: foo, foo-1, foo-2…
  const uniqueId = (slug) => {
    const seen = usedSlugs.get(slug) ?? 0;
    usedSlugs.set(slug, seen + 1);
    return `${idPrefix}${seen ? `${slug}-${seen}` : slug}`;
  };

  /**
   * @param {string[]} lines
   * @param {boolean} tight render paragraphs without <p> (tight list items)
   * @returns {string}
   */
  const blocks = (lines, tight = false) => {
    /** @type {string[]} */
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (/^\s*$/.test(line)) {
        i += 1;
        continue;
      }

      const fence = line.match(FENCE_RE);
      if (fence) {
        const [, indent, marker, lang] = fence;
        const close = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`);
        const strip = new RegExp(`^\\s{0,${indent.length}}`);
        /** @type {string[]} */
        const buf = [];
        i += 1;
        while (i < lines.length && !close.test(lines[i])) {
          buf.push(lines[i].replace(strip, ''));
          i += 1;
        }
        i += 1; // closing fence (or end of input)
        const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        html.push(`<pre><code${cls}>${escapeHtml(buf.join('\n'))}</code></pre>`);
        continue;
      }

      const heading = line.match(HEADING_RE);
      if (heading) {
        const level = heading[1].length;
        const inner = inline(heading[2]);
        const id = uniqueId(slugify(textOf(inner)));
        html.push(`<h${level} id="${escapeHtml(id)}">${inner}</h${level}>`);
        i += 1;
        continue;
      }

      if (HR_RE.test(line)) {
        html.push('<hr />');
        i += 1;
        continue;
      }

      if (/^ {0,3}>/.test(line)) {
        /** @type {string[]} */
        const buf = [];
        while (i < lines.length && /^ {0,3}>/.test(lines[i])) {
          buf.push(lines[i].replace(/^ {0,3}>\s?/, ''));
          i += 1;
        }
        const alert = buf[0].match(ALERT_RE);
        if (alert) {
          const kind = alert[1].toLowerCase();
          const label = kind[0].toUpperCase() + kind.slice(1);
          html.push(
            `<blockquote class="alert alert-${kind}"><p class="alert-title">${label}</p>\n${blocks(buf.slice(1))}</blockquote>`,
          );
        } else {
          html.push(`<blockquote>${blocks(buf)}</blockquote>`);
        }
        continue;
      }

      if (isTableStart(lines, i)) {
        const header = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map((c) => {
          if (/^:-+:$/.test(c)) return ' style="text-align:center"';
          if (/^-+:$/.test(c)) return ' style="text-align:right"';
          return '';
        });
        i += 2; // header + delimiter
        /** @type {string[][]} */
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          rows.push(splitRow(lines[i]));
          i += 1;
        }
        const cell = (tag, c, n) => `<${tag}${aligns[n] ?? ''}>${inline(c ?? '')}</${tag}>`;
        const thead = `<thead><tr>${header.map((c, n) => cell('th', c, n)).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows
          .map((r) => `<tr>${header.map((_, n) => cell('td', r[n], n)).join('')}</tr>`)
          .join('')}</tbody>`;
        html.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      const first = line.match(LIST_RE);
      if (first) {
        const baseIndent = first[1].length;
        const ordered = /\d/.test(first[2]);
        /** @type {string[]} */
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(LIST_RE);
          if (!m || m[1].length !== baseIndent || /\d/.test(m[2]) !== ordered) break;
          const contentIndent = baseIndent + m[2].length + m[3].length;
          /** @type {string[]} */
          const body = [m[4]];
          let loose = false;
          i += 1;
          while (i < lines.length) {
            const next = lines[i];
            if (/^\s*$/.test(next)) {
              // A blank line stays in the item only if indented content follows.
              let j = i;
              while (j < lines.length && /^\s*$/.test(lines[j])) j += 1;
              if (j >= lines.length || indentOf(lines[j]) <= baseIndent) break;
              loose = true;
              while (i < j) {
                body.push('');
                i += 1;
              }
              continue;
            }
            if (indentOf(next) > baseIndent) {
              body.push(next.slice(Math.min(indentOf(next), contentIndent)));
            } else if (body[body.length - 1] !== '' && !startsBlock(lines, i)) {
              body.push(next.trim()); // lazy paragraph continuation
            } else {
              break;
            }
            i += 1;
          }
          const task = body[0].match(/^\[([ xX])\]\s+(.*)$/);
          let box = '';
          if (task) {
            box = `<input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'} /> `;
            body[0] = task[2];
          }
          items.push(`<li>${box}${blocks(body, !loose)}</li>`);
          // Skip blank lines between sibling items.
          let j = i;
          while (j < lines.length && /^\s*$/.test(lines[j])) j += 1;
          const sibling = j < lines.length ? lines[j].match(LIST_RE) : null;
          if (sibling && sibling[1].length === baseIndent && /\d/.test(sibling[2]) === ordered) i = j;
        }
        const start = ordered ? Number.parseInt(first[2], 10) : 1;
        const open = ordered ? (start === 1 ? '<ol>' : `<ol start="${start}">`) : '<ul>';
        html.push(`${open}${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }

      // Paragraph: always consumes at least the current line.
      /** @type {string[]} */
      const buf = [line.trimStart()];
      i += 1;
      while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines, i)) {
        buf.push(lines[i].trimStart());
        i += 1;
      }
      const text = inline(buf.join('\n').replace(/\s+$/, ''));
      html.push(tight ? text : `<p>${text}</p>`);
    }

    return html.join('\n');
  };

  return blocks(md.replace(/\r\n?/g, '\n').split('\n'));
}
