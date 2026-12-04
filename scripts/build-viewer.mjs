#!/usr/bin/env node
/**
 * Build a self-contained searchable cheat-sheet viewer into viewer/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog } from './lib/catalog.mjs';
import { markdownToHtml, escapeHtml } from './lib/markdown.mjs';
import { root, viewerDir } from './lib/paths.mjs';

const assetsDir = path.join(viewerDir, 'assets');

function rimraf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Copy binary/text assets referenced by relative image links (SVGs, etc.).
 * @param {string} absMd
 * @param {string} body
 */
function copyLinkedAssets(absMd, body) {
  const dir = path.dirname(absMd);
  const re = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    const target = m[1];
    if (!target || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const withoutHash = target.split('#')[0];
    const src = path.resolve(dir, withoutHash);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
    const rel = path.relative(root, src);
    const dest = path.join(assetsDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

const sheets = loadCatalog();
rimraf(viewerDir);
fs.mkdirSync(assetsDir, { recursive: true });

/** @type {object[]} */
const payload = [];

for (const sheet of sheets) {
  const abs = path.join(root, sheet.path);
  copyLinkedAssets(abs, sheet.body);
  const sheetDir = path.posix.dirname(sheet.path);
  const html = markdownToHtml(sheet.body, {
    sheetDir: sheetDir === '.' ? '' : sheetDir,
    idPrefix: `${sheet.id}--`,
  });
  payload.push({
    id: sheet.id,
    path: sheet.path,
    title: sheet.title,
    category: sheet.category,
    headings: sheet.headings,
    searchText: sheet.searchText,
    html,
  });
}

const categories = [...new Set(payload.map((s) => s.category))].sort((a, b) => {
  const order = ['React', 'TanStack', 'Docker', 'Editor', 'Git', 'Web platform', 'Other'];
  return order.indexOf(a) - order.indexOf(b) || a.localeCompare(b);
});

const dataJson = JSON.stringify(payload).replace(/</g, '\\u003c');

const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cheat sheets</title>
  <style>
    :root {
      --bg: #0f1419;
      --panel: #1a222c;
      --panel-2: #222c38;
      --text: #e7ecf1;
      --muted: #9aa7b5;
      --accent: #3d9cf0;
      --accent-soft: rgba(61, 156, 240, 0.15);
      --border: #2c3846;
      --code-bg: #0b1015;
      --ok: #3ecf8e;
      --warn: #e6b84d;
      --radius: 10px;
      --font: "IBM Plex Sans", "Segoe UI", system-ui, sans-serif;
      --mono: "IBM Plex Mono", "SF Mono", ui-monospace, monospace;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f4f7fb;
        --panel: #ffffff;
        --panel-2: #eef3f8;
        --text: #172033;
        --muted: #5b6b7c;
        --accent: #1769c4;
        --accent-soft: rgba(23, 105, 196, 0.12);
        --border: #d5dee8;
        --code-bg: #eef2f7;
      }
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body {
      margin: 0;
      font-family: var(--font);
      color: var(--text);
      background:
        radial-gradient(1200px 600px at 10% -10%, rgba(61,156,240,0.12), transparent 55%),
        radial-gradient(900px 500px at 100% 0%, rgba(62,207,142,0.08), transparent 50%),
        var(--bg);
      line-height: 1.5;
    }
    a { color: var(--accent); }
    .skip {
      position: absolute; left: -999px; top: 0;
      background: var(--accent); color: #fff; padding: 0.5rem 1rem; z-index: 10;
    }
    .skip:focus { left: 0; }
    .app {
      display: grid;
      grid-template-columns: minmax(240px, 300px) 1fr;
      height: 100%;
      max-width: 1400px;
      margin: 0 auto;
    }
    @media (max-width: 800px) {
      .app { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
      .sidebar { border-right: none; border-bottom: 1px solid var(--border); max-height: 42vh; }
    }
    .sidebar {
      background: color-mix(in srgb, var(--panel) 92%, transparent);
      backdrop-filter: blur(8px);
      border-right: 1px solid var(--border);
      display: flex; flex-direction: column; min-height: 0;
    }
    .brand {
      padding: 1rem 1rem 0.5rem;
    }
    .brand h1 {
      margin: 0;
      font-size: 1.15rem;
      letter-spacing: -0.02em;
    }
    .brand p {
      margin: 0.25rem 0 0;
      color: var(--muted);
      font-size: 0.85rem;
    }
    .search-wrap { padding: 0.75rem 1rem; }
    .search-wrap label { display: block; font-size: 0.75rem; color: var(--muted); margin-bottom: 0.35rem; }
    #search {
      width: 100%;
      border: 1px solid var(--border);
      background: var(--panel-2);
      color: var(--text);
      border-radius: 8px;
      padding: 0.65rem 0.75rem;
      font: inherit;
    }
    #search:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .search-meta {
      min-height: 1.25rem;
      font-size: 0.8rem;
      color: var(--muted);
      padding: 0 1rem 0.5rem;
    }
    .nav {
      overflow: auto;
      padding: 0 0.5rem 1rem;
      min-height: 0;
    }
    .cat {
      margin: 0.75rem 0.5rem 0.25rem;
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }
    .nav button {
      display: block;
      width: 100%;
      text-align: left;
      border: 0;
      background: transparent;
      color: var(--text);
      padding: 0.45rem 0.65rem;
      border-radius: 8px;
      cursor: pointer;
      font: inherit;
      font-size: 0.92rem;
    }
    .nav button:hover { background: var(--panel-2); }
    .nav button[aria-current="page"] {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
    .nav button .path {
      display: block;
      font-size: 0.72rem;
      color: var(--muted);
      margin-top: 0.1rem;
    }
    .main {
      min-width: 0; min-height: 0;
      display: flex; flex-direction: column;
    }
    .toolbar {
      display: flex; gap: 0.75rem; align-items: center; justify-content: space-between;
      padding: 0.85rem 1.25rem;
      border-bottom: 1px solid var(--border);
      background: color-mix(in srgb, var(--panel) 85%, transparent);
    }
    .toolbar h2 { margin: 0; font-size: 1rem; font-weight: 600; }
    .toolbar .hint { color: var(--muted); font-size: 0.8rem; }
    .content {
      overflow: auto;
      padding: 1.25rem 1.5rem 3rem;
      min-height: 0;
    }
    .content :is(h1,h2,h3,h4) { scroll-margin-top: 1rem; letter-spacing: -0.01em; }
    .content h1 { font-size: 1.75rem; margin-top: 0; }
    .content h2 { font-size: 1.3rem; border-bottom: 1px solid var(--border); padding-bottom: 0.3rem; }
    .content pre {
      background: var(--code-bg);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.9rem 1rem;
      overflow: auto;
      font-family: var(--mono);
      font-size: 0.85rem;
    }
    .content code {
      font-family: var(--mono);
      font-size: 0.9em;
      background: var(--code-bg);
      padding: 0.1em 0.35em;
      border-radius: 4px;
    }
    .content pre code { background: none; padding: 0; }
    .table-wrap { overflow: auto; margin: 1rem 0; border: 1px solid var(--border); border-radius: var(--radius); }
    .content table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
    .content th, .content td { border-bottom: 1px solid var(--border); padding: 0.5rem 0.65rem; text-align: left; vertical-align: top; }
    .content th { background: var(--panel-2); }
    .content img { max-width: 100%; height: auto; border-radius: 8px; background: #111; }
    .content blockquote {
      margin: 1rem 0; padding: 0.5rem 1rem; border-left: 3px solid var(--accent);
      background: var(--accent-soft); color: var(--text);
    }
    .empty { color: var(--muted); padding: 2rem 0; }
    mark {
      background: color-mix(in srgb, var(--warn) 45%, transparent);
      color: inherit;
      padding: 0 0.1em;
      border-radius: 2px;
    }
  </style>
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <div class="app">
    <aside class="sidebar">
      <div class="brand">
        <h1>Cheat sheets</h1>
        <p>Search across every sheet</p>
      </div>
      <div class="search-wrap">
        <label for="search">Search sheets (press /)</label>
        <input id="search" type="search" placeholder="hooks, rebase, srcset…" autocomplete="off" spellcheck="false" />
      </div>
      <div class="search-meta" id="search-meta" aria-live="polite"></div>
      <nav class="nav" id="nav" aria-label="Cheat sheets"></nav>
    </aside>
    <main class="main">
      <div class="toolbar">
        <h2 id="sheet-title">Select a sheet</h2>
        <span class="hint" id="sheet-path"></span>
      </div>
      <article class="content" id="content" tabindex="-1">
        <p class="empty">Pick a sheet from the list, or search for a command / API.</p>
      </article>
    </main>
  </div>
  <script id="sheets-data" type="application/json">${dataJson}</script>
  <script>
    const sheets = JSON.parse(document.getElementById('sheets-data').textContent);
    const byId = Object.fromEntries(sheets.map((s) => [s.id, s]));
    const nav = document.getElementById('nav');
    const searchInput = document.getElementById('search');
    const searchMeta = document.getElementById('search-meta');
    const content = document.getElementById('content');
    const sheetTitle = document.getElementById('sheet-title');
    const sheetPath = document.getElementById('sheet-path');
    const categories = ${JSON.stringify(categories)};

    function search(query) {
      const q = query.trim().toLowerCase();
      if (!q) return sheets.map((s) => ({ sheet: s, score: 0 }));
      const terms = q.split(/\\s+/).filter(Boolean);
      const hits = [];
      for (const sheet of sheets) {
        const title = sheet.title.toLowerCase();
        const pathL = sheet.path.toLowerCase();
        const headings = sheet.headings.join('\\n').toLowerCase();
        const body = sheet.searchText.toLowerCase();
        let score = 0;
        let ok = true;
        for (const term of terms) {
          if (title.includes(term)) score += 100;
          else if (pathL.includes(term)) score += 80;
          else if (headings.includes(term)) score += 40;
          else if (body.includes(term)) score += 10;
          else { ok = false; break; }
        }
        if (ok) hits.push({ sheet, score });
      }
      hits.sort((a, b) => b.score - a.score || a.sheet.title.localeCompare(b.sheet.title));
      return hits;
    }

    function renderNav(hits) {
      const grouped = new Map(categories.map((c) => [c, []]));
      for (const hit of hits) {
        const list = grouped.get(hit.sheet.category) || grouped.get('Other') || [];
        list.push(hit);
        grouped.set(hit.sheet.category, list);
      }
      const parts = [];
      for (const [cat, list] of grouped) {
        if (!list.length) continue;
        parts.push('<div class="cat">' + cat + '</div>');
        for (const { sheet } of list) {
          parts.push(
            '<button type="button" data-id="' + sheet.id + '">' +
              sheet.title +
              '<span class="path">' + sheet.path + '</span>' +
            '</button>'
          );
        }
      }
      nav.innerHTML = parts.join('') || '<p class="empty">No matches</p>';
      for (const btn of nav.querySelectorAll('button[data-id]')) {
        btn.addEventListener('click', () => openSheet(btn.getAttribute('data-id')));
      }
      syncCurrent();
    }

    function sheetIdFromHash() {
      const raw = location.hash.replace(/^#/, '');
      if (!raw) return '';
      // Prefer longest matching sheet id (ids use --, not /).
      const ids = Object.keys(byId).sort((a, b) => b.length - a.length);
      return ids.find((id) => raw === id || raw.startsWith(id + '--')) || raw;
    }

    function syncCurrent() {
      const id = sheetIdFromHash();
      for (const btn of nav.querySelectorAll('button[data-id]')) {
        btn.setAttribute('aria-current', btn.getAttribute('data-id') === id ? 'page' : 'false');
      }
    }

    function openSheet(id, push = true) {
      const sheet = byId[id];
      if (!sheet) return;
      if (push) history.pushState(null, '', '#' + id);
      sheetTitle.textContent = sheet.title;
      sheetPath.textContent = sheet.path;
      content.innerHTML = sheet.html;
      syncCurrent();
      content.focus({ preventScroll: true });
      content.scrollTop = 0;
      // Jump to in-sheet heading when hash is sheetId--heading
      const raw = location.hash.replace(/^#/, '');
      if (raw.startsWith(id + '--')) {
        const el = document.getElementById(raw);
        if (el) el.scrollIntoView();
      }
    }

    function refresh() {
      const hits = search(searchInput.value);
      const q = searchInput.value.trim();
      searchMeta.textContent = q
        ? hits.length + ' match' + (hits.length === 1 ? '' : 'es')
        : sheets.length + ' sheets';
      renderNav(hits);
    }

    searchInput.addEventListener('input', refresh);
    window.addEventListener('hashchange', () => {
      const id = sheetIdFromHash();
      if (id && byId[id]) openSheet(id, false);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== searchInput && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
      if (e.key === 'Escape' && document.activeElement === searchInput) {
        searchInput.value = '';
        refresh();
        searchInput.blur();
      }
    });

    refresh();
    const initial = sheetIdFromHash();
    if (initial && byId[initial]) openSheet(initial, false);
    else if (sheets[0]) openSheet(sheets[0].id, false);
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(viewerDir, 'index.html'), indexHtml, 'utf8');
fs.writeFileSync(
  path.join(viewerDir, 'sheets.json'),
  JSON.stringify(
    payload.map(({ id, path: p, title, category, headings }) => ({ id, path: p, title, category, headings })),
    null,
    2,
  ) + '\n',
  'utf8',
);

console.log(`build-viewer: wrote ${payload.length} sheets → ${path.relative(root, viewerDir)}/`);
