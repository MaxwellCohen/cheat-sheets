#!/usr/bin/env node
/**
 * Tests for catalog search, markdown rendering, and built viewer output.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog, searchCatalog, titleFromMarkdown, headingsFromMarkdown } from './lib/catalog.mjs';
import {
  markdownToHtml,
  rewriteHref,
  escapeHtml,
  slugify,
  isSafeAbsoluteUrl,
} from './lib/markdown.mjs';
import { viewerDir } from './lib/paths.mjs';
import { createViewerServer, resolveViewerPath } from './serve-viewer.mjs';

let failed = 0;

/**
 * @param {string} name
 * @param {() => void | Promise<void>} fn
 */
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

console.log('check-viewer:');

await test('escapeHtml escapes entities', () => {
  assert.equal(escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
});

await test('slugify builds heading ids', () => {
  assert.equal(slugify('Hello World!'), 'hello-world');
});

await test('rewriteHref maps md links to hash ids and assets', () => {
  assert.equal(rewriteHref('my-neovim.md', 'vim'), '#vim--my-neovim');
  assert.equal(rewriteHref('../react/hooks.md', 'tanstack'), '#react--hooks');
  assert.equal(rewriteHref('hjkl-compass.svg', 'vim'), 'assets/vim/hjkl-compass.svg');
  assert.equal(rewriteHref('https://example.com', 'vim'), 'https://example.com');
  assert.equal(rewriteHref('#section', 'vim'), '#section');
  assert.equal(rewriteHref('javascript:alert(1)', 'vim'), '#');
  assert.equal(rewriteHref('data:text/html,x', 'vim'), '#');
  assert.equal(isSafeAbsoluteUrl('https://x.test'), true);
  assert.equal(isSafeAbsoluteUrl('javascript:alert(1)'), false);
});

await test('resolveViewerPath blocks path traversal', () => {
  assert.ok(resolveViewerPath('/index.html')?.endsWith(`${path.sep}index.html`));
  assert.equal(resolveViewerPath('/../package.json'), null);
  assert.equal(resolveViewerPath('/assets/../../package.json'), null);
});

await test('markdownToHtml renders headings, code, tables, lists', () => {
  const html = markdownToHtml(
    [
      '# Title',
      '',
      'A paragraph with `code` and **bold**.',
      '',
      '```js',
      'const x = 1',
      '```',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '- item one',
      '- item two',
    ].join('\n'),
    { sheetDir: 'react', idPrefix: 'demo--' },
  );
  assert.match(html, /<h1 id="demo--title">Title<\/h1>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<pre><code class="language-js">const x = 1<\/code><\/pre>/);
  assert.match(html, /<th>A<\/th>/);
  assert.match(html, /<li>item one<\/li>/);
});

await test('markdownToHtml rewrites local images', () => {
  const html = markdownToHtml('![compass](hjkl-compass.svg)', { sheetDir: 'vim' });
  assert.match(html, /src="assets\/vim\/hjkl-compass\.svg"/);
  assert.match(html, /alt="compass"/);
});

await test('markdownToHtml blocks javascript images', () => {
  const html = markdownToHtml('![x](javascript:alert(1))', { sheetDir: 'vim' });
  assert.doesNotMatch(html, /javascript:/i);
});

await test('catalog loads cheat sheets with categories', () => {
  const sheets = loadCatalog();
  assert.ok(sheets.length >= 10, `expected many sheets, got ${sheets.length}`);
  assert.ok(sheets.every((s) => s.title && s.path && s.category && s.id));
  assert.ok(sheets.some((s) => s.path.startsWith('react/')));
  assert.ok(sheets.some((s) => s.category === 'Docker'));
});

await test('titleFromMarkdown uses first h1', () => {
  assert.equal(titleFromMarkdown('intro\n\n# Real Title\n'), 'Real Title');
});

await test('headingsFromMarkdown ignores # inside fences', () => {
  const headings = headingsFromMarkdown('# Title\n\n```bash\n# not a heading\n```\n\n## Real\n');
  assert.deepEqual(headings, ['Title', 'Real']);
});

await test('searchCatalog ranks title hits above body', () => {
  const sheets = loadCatalog();
  const hooks = searchCatalog(sheets, 'hooks');
  assert.ok(hooks.length > 0);
  assert.match(hooks[0].sheet.path, /hooks\.md$/);

  const rebase = searchCatalog(sheets, 'force-with-lease');
  assert.ok(rebase.some((h) => h.sheet.path === 'git/git.md'));

  const query = searchCatalog(sheets, 'invalidateQueries');
  assert.ok(query.some((h) => h.sheet.path === 'tanstack/query.md'));

  const worktrees = searchCatalog(sheets, 'worktree');
  assert.ok(worktrees.some((h) => h.sheet.path === 'git/git.md'));

  const empty = searchCatalog(sheets, '   ');
  assert.equal(empty.length, sheets.length);

  const miss = searchCatalog(sheets, 'zzznomatchtermzzz');
  assert.equal(miss.length, 0);
});

await test('sheet ids never contain slashes (hash routing)', () => {
  const sheets = loadCatalog();
  assert.ok(sheets.every((s) => !s.id.includes('/')));
  assert.ok(sheets.some((s) => s.id === 'tanstack--query'));
  assert.ok(sheets.some((s) => s.id === 'HTML--images' || s.id === 'html--images'));
});

await test('viewer build output exists and embeds sheets', () => {
  const index = path.join(viewerDir, 'index.html');
  const meta = path.join(viewerDir, 'sheets.json');
  assert.ok(fs.existsSync(index), 'viewer/index.html missing — run npm run build');
  assert.ok(fs.existsSync(meta), 'viewer/sheets.json missing');
  const html = fs.readFileSync(index, 'utf8');
  assert.match(html, /id="sheets-data"/);
  assert.match(html, /id="search"/);
  assert.match(html, /aria-live="polite"/);
  const sheets = JSON.parse(fs.readFileSync(meta, 'utf8'));
  assert.ok(Array.isArray(sheets) && sheets.length >= 10);
  assert.ok(sheets.every((s) => s.id && s.title && s.path));
  const svg = path.join(viewerDir, 'assets', 'vim', 'hjkl-compass.svg');
  assert.ok(fs.existsSync(svg), 'expected copied vim SVG asset');
});

await test('built viewer HTML is not executable script-injection via raw <', () => {
  const html = fs.readFileSync(path.join(viewerDir, 'index.html'), 'utf8');
  const m = html.match(/<script id="sheets-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'sheets-data JSON script missing');
  assert.doesNotMatch(m[1], /</, 'JSON payload should escape < as \\u003c');
  JSON.parse(m[1]);
});

await test('viewer server serves index and rejects traversal', async () => {
  const server = createViewerServer();
  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  try {
    const index = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(index.status, 200);
    const body = await index.text();
    assert.match(body, /Cheat sheets/);

    const svg = await fetch(`http://127.0.0.1:${port}/assets/vim/hjkl-compass.svg`);
    assert.equal(svg.status, 200);

    const traversed = await fetch(`http://127.0.0.1:${port}/../package.json`);
    assert.ok([403, 404].includes(traversed.status), `unexpected status ${traversed.status}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

if (failed) {
  console.error(`check-viewer: ${failed} failed`);
  process.exit(1);
}
console.log('check-viewer: ok');
