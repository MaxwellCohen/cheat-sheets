import fs from 'node:fs';
import path from 'node:path';
import { sheetIdFromPath } from './markdown.mjs';
import { root } from './paths.mjs';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'viewer', 'scripts']);

/** @type {Record<string, string>} */
const CATEGORY_BY_DIR = {
  react: 'React',
  tanstack: 'TanStack',
  docker: 'Docker',
  vim: 'Editor',
  git: 'Git',
  css: 'Web platform',
  HTML: 'Web platform',
  html: 'Web platform',
};

/**
 * @param {string} dir
 * @returns {string[]}
 */
export function walkMarkdown(dir = root) {
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(full));
    else if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md') {
      files.push(full);
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

/**
 * @param {string} body
 */
export function titleFromMarkdown(body) {
  return headingsFromMarkdown(body, 1)[0] ?? 'Untitled';
}

/**
 * Plain-text headings (markup stripped), optionally only up to `maxLevel`.
 * @param {string} body
 * @param {number} [maxLevel]
 * @returns {string[]}
 */
export function headingsFromMarkdown(body, maxLevel = 6) {
  /** @type {string[]} */
  const headings = [];
  // Ignore fenced code so shell comments like `# optional` are not headings.
  const withoutFences = body.replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, ' '));
  for (const line of withoutFences.split('\n')) {
    const m = line.match(/^(#{1,6})\s+(.+)$/);
    if (!m || m[1].length > maxLevel) continue;
    const text = m[2]
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#*`[\]]/g, '')
      .trim();
    if (text) headings.push(text);
  }
  return headings;
}

/**
 * Plain text for search (strips fences and most markup).
 * @param {string} body
 */
export function searchTextFromMarkdown(body) {
  // Keep code contents — cheat sheets are mostly commands/APIs inside fences and backticks.
  return body
    .replace(/```\w*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/`([^`\n]+)`/g, ' $1 ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]+\)/g, ' $1 ')
    .replace(/[#>*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string} absPath
 */
export function sheetMeta(absPath) {
  const rel = path.relative(root, absPath).split(path.sep).join('/');
  const top = rel.split('/')[0];
  const body = fs.readFileSync(absPath, 'utf8');
  const title = titleFromMarkdown(body);
  const headings = headingsFromMarkdown(body);
  const searchText = searchTextFromMarkdown(body);
  return {
    id: sheetIdFromPath(rel),
    path: rel,
    title,
    category: CATEGORY_BY_DIR[top] ?? 'Other',
    headings,
    searchText,
    body,
  };
}

/**
 * @returns {ReturnType<typeof sheetMeta>[]}
 */
export function loadCatalog() {
  return walkMarkdown().map(sheetMeta);
}

/**
 * Ranked search over catalog entries.
 * Must stay self-contained: build-viewer inlines this function's source into the page.
 * @param {ReturnType<typeof sheetMeta>[]} sheets
 * @param {string} query
 */
export function searchCatalog(sheets, query) {
  const q = query.trim().toLowerCase();
  if (!q) {
    return sheets.map((s) => ({ sheet: s, score: 0, match: /** @type {'all'} */ ('all') }));
  }
  const terms = q.split(/\s+/).filter(Boolean);
  /** @type {{ sheet: ReturnType<typeof sheetMeta>, score: number, match: string }[]} */
  const hits = [];

  for (const sheet of sheets) {
    const title = sheet.title.toLowerCase();
    const pathL = sheet.path.toLowerCase();
    const headings = sheet.headings.join('\n').toLowerCase();
    const body = sheet.searchText.toLowerCase();
    let score = 0;
    /** @type {string} */
    let match = 'body';
    let ok = true;

    for (const term of terms) {
      if (title.includes(term)) {
        score += 100;
        match = 'title';
      } else if (pathL.includes(term)) {
        score += 80;
        if (match === 'body') match = 'path';
      } else if (headings.includes(term)) {
        score += 40;
        if (match === 'body') match = 'heading';
      } else if (body.includes(term)) {
        score += 10;
      } else {
        ok = false;
        break;
      }
    }
    if (ok) hits.push({ sheet, score, match });
  }

  hits.sort((a, b) => b.score - a.score || a.sheet.title.localeCompare(b.sheet.title));
  return hits;
}
