#!/usr/bin/env node
/**
 * Build a self-contained searchable cheat-sheet viewer into viewer/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog, searchCatalog } from './lib/catalog.mjs';
import { markdownToHtml } from './lib/markdown.mjs';
import { root, viewerDir } from './lib/paths.mjs';

const assetsDir = path.join(viewerDir, 'assets');
const CATEGORY_ORDER = ['React', 'TanStack', 'Docker', 'Editor', 'Git', 'Web platform', 'Other'];

const sheets = loadCatalog();
fs.rmSync(viewerDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

/** Repo-relative paths of non-Markdown files the sheets link to (images etc.). */
/** @type {Set<string>} */
const assets = new Set();
/** @type {object[]} */
const payload = [];

for (const sheet of sheets) {
  const sheetDir = path.posix.dirname(sheet.path);
  const html = markdownToHtml(sheet.body, {
    sheetDir: sheetDir === '.' ? '' : sheetDir,
    idPrefix: `${sheet.id}--`,
    onAsset: (rel) => assets.add(rel),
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

for (const rel of assets) {
  const src = path.join(root, rel);
  // Only regular files outside viewer/ itself; dangling links are check-links' job.
  if (src.startsWith(viewerDir + path.sep) || !fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
  const dest = path.join(assetsDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

const rank = (c) => (CATEGORY_ORDER.includes(c) ? CATEGORY_ORDER.indexOf(c) : CATEGORY_ORDER.length);
const categories = [...new Set(payload.map((s) => s.category))].sort(
  (a, b) => rank(a) - rank(b) || a.localeCompare(b),
);

/** JSON that is safe inside an inline <script> (no "</script>" or "<!--" can appear). */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cheat sheets</title>
  <link rel="icon" href="data:," />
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
        --warn: #9a6700;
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
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }
    .nav a {
      display: block;
      color: var(--text);
      text-decoration: none;
      padding: 0.45rem 0.65rem;
      border-radius: 8px;
      font-size: 0.92rem;
    }
    .nav a:hover { background: var(--panel-2); }
    .nav a:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .content:focus { outline: none; }
    .nav a[aria-current="page"] {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
    .nav a .path {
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
    .toolbar .title { font-weight: 600; }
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
    .content blockquote > :first-child { margin-top: 0; }
    .content blockquote > :last-child { margin-bottom: 0; }
    .content .alert-title { font-weight: 700; color: var(--accent); }
    .content .alert-warning, .content .alert-caution { border-left-color: var(--warn); }
    .content .alert-warning .alert-title, .content .alert-caution .alert-title { color: var(--warn); }
    .content li > ul, .content li > ol { margin: 0.2rem 0; }
    .empty { color: var(--muted); padding: 2rem 0.5rem; }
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
        <span class="title" id="sheet-title"></span>
        <span class="hint" id="sheet-path"></span>
      </div>
      <article class="content" id="content" tabindex="-1">
        <p class="empty">Pick a sheet from the list, or search for a command / API.</p>
      </article>
    </main>
  </div>
  <script id="sheets-data" type="application/json">${scriptJson(payload)}</script>
  <script>
    const sheets = JSON.parse(document.getElementById('sheets-data').textContent);
    const byId = new Map(sheets.map((s) => [s.id, s]));
    const categories = ${scriptJson(categories)};
    const nav = document.getElementById('nav');
    const searchInput = document.getElementById('search');
    const searchMeta = document.getElementById('search-meta');
    const content = document.getElementById('content');
    const sheetTitle = document.getElementById('sheet-title');
    const sheetPath = document.getElementById('sheet-path');
    let currentId = '';
    let hits = [];

    // Same function the tests exercise (scripts/lib/catalog.mjs).
    const searchCatalog = ${searchCatalog.toString()};

    const queryTerms = () => searchInput.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);

    function renderNav() {
      const ranked = queryTerms().length > 0;
      const frag = document.createDocumentFragment();
      const addLink = ({ sheet }) => {
        const a = document.createElement('a');
        a.href = '#' + sheet.id;
        a.dataset.id = sheet.id;
        a.textContent = sheet.title;
        const p = document.createElement('span');
        p.className = 'path';
        p.textContent = sheet.path;
        a.append(p);
        frag.append(a);
      };
      if (!hits.length) {
        const p = document.createElement('p');
        p.className = 'empty';
        p.textContent = 'No matches';
        frag.append(p);
      } else if (ranked) {
        hits.forEach(addLink); // best match first
      } else {
        for (const cat of categories) {
          const h = document.createElement('h2');
          h.className = 'cat';
          h.textContent = cat;
          frag.append(h);
          hits.filter((hit) => hit.sheet.category === cat).forEach(addLink);
        }
      }
      nav.replaceChildren(frag);
      syncCurrent();
    }

    function syncCurrent() {
      for (const a of nav.querySelectorAll('a[data-id]')) {
        if (a.dataset.id === currentId) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    }

    /** Hash is "<sheet id>" or "<sheet id>--<heading slug>". */
    function parseHash() {
      let raw = location.hash.slice(1);
      try { raw = decodeURIComponent(raw); } catch {}
      if (byId.has(raw)) return { id: raw, anchor: '' };
      let best = '';
      for (const id of byId.keys()) {
        if (raw.startsWith(id + '--') && id.length > best.length) best = id;
      }
      return best ? { id: best, anchor: raw } : null;
    }

    /** Render the current sheet and wrap search-term matches in <mark>. */
    function renderContent() {
      const sheet = byId.get(currentId);
      if (!sheet) return;
      content.innerHTML = sheet.html; // built by scripts/lib/markdown.mjs, which escapes all sheet text
      const terms = queryTerms();
      if (!terms.length) return;
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        const text = node.nodeValue;
        const lower = text.toLowerCase();
        if (lower.length !== text.length) continue;
        const frag = document.createDocumentFragment();
        let pos = 0;
        while (pos < text.length) {
          let at = -1;
          let len = 0;
          for (const term of terms) {
            const k = lower.indexOf(term, pos);
            if (k !== -1 && (at === -1 || k < at)) { at = k; len = term.length; }
          }
          if (at === -1) break;
          const mark = document.createElement('mark');
          mark.textContent = text.slice(at, at + len);
          frag.append(text.slice(pos, at), mark);
          pos = at + len;
        }
        if (pos > 0) {
          frag.append(text.slice(pos));
          node.replaceWith(frag);
        }
      }
    }

    /** Show the sheet named by the URL hash (first sheet when there is none yet). */
    function route(moveFocus) {
      const target = parseHash() || (currentId ? null : sheets[0] && { id: sheets[0].id, anchor: '' });
      if (!target) return;
      const sheet = byId.get(target.id);
      currentId = sheet.id;
      sheetTitle.textContent = sheet.title;
      sheetPath.textContent = sheet.path;
      document.title = sheet.title + ' — Cheat sheets';
      renderContent();
      syncCurrent();
      if (moveFocus) content.focus({ preventScroll: true });
      const el = (target.anchor && document.getElementById(target.anchor)) || content.querySelector('mark');
      if (el) el.scrollIntoView({ block: target.anchor ? 'start' : 'center' });
      else content.scrollTop = 0;
    }

    function refresh() {
      hits = searchCatalog(sheets, searchInput.value);
      searchMeta.textContent = queryTerms().length
        ? hits.length + ' match' + (hits.length === 1 ? '' : 'es')
        : sheets.length + ' sheets';
      renderNav();
      renderContent();
    }

    searchInput.addEventListener('input', refresh);
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && hits.length) {
        const hash = '#' + hits[0].sheet.id;
        if (location.hash === hash) route(true);
        else location.hash = hash;
      } else if (e.key === 'Escape') {
        searchInput.value = '';
        refresh();
        searchInput.blur();
      }
    });
    window.addEventListener('hashchange', () => route(true));
    window.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== searchInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    });

    refresh();
    route(false);
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(viewerDir, 'index.html'), indexHtml, 'utf8');

console.log(`build-viewer: wrote ${payload.length} sheets → ${path.relative(root, viewerDir)}/`);
