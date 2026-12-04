/**
 * Small Markdown → HTML converter for cheat sheet content.
 * Covers ATX headings, fences, tables, lists, quotes, links, images, emphasis.
 */

/**
 * @param {string} text
 */
export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * @param {string} text
 */
export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** Allow only safe absolute URL schemes in rendered links/images. */
export function isSafeAbsoluteUrl(href) {
  return /^(https?:|mailto:)/i.test(href);
}

/**
 * @param {string} href
 * @param {string} sheetDir posix dir of the source .md (e.g. "vim")
 */
export function rewriteHref(href, sheetDir) {
  if (!href || href.startsWith('#')) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return isSafeAbsoluteUrl(href) ? href : '#';
  }
  const [pathPart, hash = ''] = href.split('#');
  if (!pathPart) return href;
  let resolved;
  if (pathPart.startsWith('/')) {
    resolved = pathPart.replace(/^\//, '');
  } else {
    const base = sheetDir ? sheetDir.split('/') : [];
    const parts = [...base];
    for (const seg of pathPart.split('/')) {
      if (seg === '.' || seg === '') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    resolved = parts.join('/');
  }
  if (resolved.endsWith('.md')) {
    const id = resolved
      .replace(/\.md$/i, '')
      .split('/')
      .join('--')
      .replace(/[^\w-]+/g, '-');
    return hash ? `#${id}--${slugify(hash)}` : `#${id}`;
  }
  // images and other assets are copied under assets/<path>
  return `assets/${resolved}${hash ? `#${hash}` : ''}`;
}

/**
 * @param {string} text
 * @param {string} sheetDir
 */
export function inlineMarkdown(text, sheetDir) {
  let out = escapeHtml(text);
  // images
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, href) => {
    const src = rewriteHref(href, sheetDir);
    return `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" />`;
  });
  // links
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label, href) => {
    const dest = rewriteHref(href, sheetDir);
    const external = isSafeAbsoluteUrl(href);
    const rel = external ? ' rel="noopener noreferrer"' : '';
    const target = external ? ' target="_blank"' : '';
    return `<a href="${escapeHtml(dest)}"${target}${rel}>${label}</a>`;
  });
  // Drop javascript:/data: images after rewriteHref neutralized them to "#"
  out = out.replace(/<img src="#"([^>]*)>/g, '<!-- blocked image -->');

  // inline code
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  // bold / italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/_([^_]+)_/g, '<em>$1</em>');
  return out;
}

/**
 * @param {string} md
 * @param {{ sheetDir?: string, idPrefix?: string }} [opts]
 */
export function markdownToHtml(md, opts = {}) {
  const sheetDir = opts.sheetDir ?? '';
  const idPrefix = opts.idPrefix ?? '';
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  /** @type {string[]} */
  const html = [];
  let i = 0;
  /** @type {Set<string>} */
  const usedIds = new Set();

  const uniqueId = (base) => {
    let id = `${idPrefix}${base}`;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${idPrefix}${base}-${n++}`;
    }
    usedIds.add(id);
    return id;
  };

  while (i < lines.length) {
    const line = lines[i];

    // fenced code
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      const lang = fence[1] || '';
      i += 1;
      /** @type {string[]} */
      const buf = [];
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1; // closing fence
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      html.push(`<pre><code${cls}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // heading
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = uniqueId(slugify(text));
      html.push(`<h${level} id="${id}">${inlineMarkdown(text, sheetDir)}</h${level}>`);
      i += 1;
      continue;
    }

    // hr
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      html.push('<hr />');
      i += 1;
      continue;
    }

    // blockquote
    if (line.startsWith('>')) {
      /** @type {string[]} */
      const buf = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      html.push(`<blockquote>${inlineMarkdown(buf.join(' '), sheetDir)}</blockquote>`);
      continue;
    }

    // table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const splitRow = (row) =>
        row
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
      const header = splitRow(line);
      i += 2; // skip header + separator
      /** @type {string[][]} */
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${header.map((c) => `<th>${inlineMarkdown(c, sheetDir)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inlineMarkdown(c, sheetDir)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      html.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // lists
    const ul = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const ol = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (ul || ol) {
      const ordered = Boolean(ol);
      const tag = ordered ? 'ol' : 'ul';
      /** @type {string[]} */
      const items = [];
      while (i < lines.length) {
        const m = ordered
          ? lines[i].match(/^\s*\d+\.\s+(.+)$/)
          : lines[i].match(/^\s*[-*+]\s+(.+)$/);
        if (!m) break;
        items.push(`<li>${inlineMarkdown(m[1], sheetDir)}</li>`);
        i += 1;
      }
      html.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }

    // blank
    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }

    // paragraph
    /** @type {string[]} */
    const buf = [];
    while (i < lines.length && lines[i].trim() !== '') {
      if (
        lines[i].startsWith('#') ||
        lines[i].startsWith('```') ||
        lines[i].startsWith('>') ||
        /^(\s*)[-*+]\s+/.test(lines[i]) ||
        /^(\s*)\d+\.\s+/.test(lines[i]) ||
        (/\|/.test(lines[i]) && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1]))
      ) {
        break;
      }
      buf.push(lines[i]);
      i += 1;
    }
    html.push(`<p>${inlineMarkdown(buf.join(' '), sheetDir)}</p>`);
  }

  return html.join('\n');
}
