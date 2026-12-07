#!/usr/bin/env node
/**
 * Tests for catalog search, markdown rendering, and built viewer output.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { loadCatalog, searchCatalog, titleFromMarkdown, headingsFromMarkdown } from './lib/catalog.mjs';
import {
  markdownToHtml,
  inlineMarkdown,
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

const md = (text, opts = { sheetDir: 'vim', idPrefix: 'demo--' }) => markdownToHtml(text, opts);

await test('escapeHtml escapes entities', () => {
  assert.equal(escapeHtml(`<a & "b" 'c'>`), '&lt;a &amp; &quot;b&quot; &#39;c&#39;&gt;');
});

await test('slugify matches GitHub heading anchors', () => {
  assert.equal(slugify('Hello World!'), 'hello-world');
  assert.equal(slugify('Invalidation & cache writes'), 'invalidation--cache-writes');
  assert.equal(slugify('Status flags (v5)'), 'status-flags-v5');
});

await test('rewriteHref maps md links, anchors and assets', () => {
  const opts = { sheetDir: 'vim', idPrefix: 'vim--vim-motions--' };
  assert.equal(rewriteHref('my-neovim.md', opts), '#vim--my-neovim');
  assert.equal(rewriteHref('../react/hooks.md', { sheetDir: 'tanstack' }), '#react--hooks');
  assert.equal(rewriteHref('../git/git.md#Rebasing-branches', opts), '#git--git--rebasing-branches');
  assert.equal(rewriteHref('#word-motions', opts), '#vim--vim-motions--word-motions');
  assert.equal(rewriteHref('https://example.com/a?b=1&c=2', opts), 'https://example.com/a?b=1&c=2');
  assert.equal(rewriteHref('../../../etc/passwd', opts), 'assets/etc/passwd');
  /** @type {string[]} */
  const seen = [];
  assert.equal(
    rewriteHref('hjkl-compass.svg', { ...opts, onAsset: (rel) => seen.push(rel) }),
    'assets/vim/hjkl-compass.svg',
  );
  assert.deepEqual(seen, ['vim/hjkl-compass.svg']);
});

await test('unsafe URL schemes are blocked', () => {
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd']) {
    assert.equal(rewriteHref(href), null, href);
    assert.equal(isSafeAbsoluteUrl(href), false, href);
  }
  assert.equal(isSafeAbsoluteUrl('https://x.test'), true);
  const html = md('[click](javascript:alert(1)) ![pic](data:text/html,boom) <javascript:alert(1)>');
  assert.doesNotMatch(html, /<a |<img |href=|src=/);
  assert.match(html, /click/);
});

await test('raw HTML and attribute breakouts are escaped', () => {
  const html = md(
    [
      '# <img src=x onerror=alert(1)>',
      '',
      '<script>alert(1)</script> and <b onclick="x">bold</b>',
      '',
      '![a" onerror="alert(1)](x.png) [l](https://x.test/"onmouseover="alert(1))',
      '',
      '```js" onload="alert(1)',
      '</code></pre><script>alert(2)</script>',
      '```',
      '',
      '| <i>h</i> |',
      '| --- |',
      '| <svg/onload=alert(3)> |',
      '',
      '> <iframe src="javascript:alert(4)"></iframe>',
      '',
      '- <a href="javascript:alert(5)">x</a>',
    ].join('\n'),
  );
  // Every tag in the output must come from the renderer's own vocabulary.
  const tags = new Set([...html.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
  for (const tag of tags) {
    assert.ok(
      ['h1', 'p', 'img', 'a', 'pre', 'code', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'ul', 'li'].includes(tag),
      `unexpected <${tag}> in output`,
    );
  }
  // No attribute may be introduced by sheet text: quotes inside values stay escaped.
  for (const [tag] of html.matchAll(/<[a-zA-Z][^>]*>/g)) {
    assert.doesNotMatch(tag.replace(/"[^"]*"/g, '""'), /\son\w+=/i, tag);
  }
  assert.match(html, /alt="a&quot; onerror=&quot;alert\(1\)"/);
});

await test('placeholders cannot be forged from sheet text', () => {
  const html = inlineMarkdown('`a` 0 7');
  assert.equal(html, '<code>a</code> 0 7');
});

await test('inline: code spans, emphasis and links do not corrupt each other', () => {
  assert.equal(inlineMarkdown('`snake_case_name` and `a * b * c`'), '<code>snake_case_name</code> and <code>a * b * c</code>');
  assert.equal(inlineMarkdown('`` <SPACE>` ``'), '<code>&lt;SPACE&gt;`</code>');
  assert.equal(inlineMarkdown('use my_var_name here'), 'use my_var_name here');
  assert.equal(inlineMarkdown('**bold** *it* _it_ ~~gone~~'), '<strong>bold</strong> <em>it</em> <em>it</em> <del>gone</del>');
  assert.equal(
    inlineMarkdown('[`useQuery`](https://x.test/a_b_c?d=1&e=2 "title")'),
    '<a href="https://x.test/a_b_c?d=1&amp;e=2" target="_blank" rel="noopener noreferrer"><code>useQuery</code></a>',
  );
  assert.match(inlineMarkdown('[wiki](https://x.test/Foo_(bar))'), /href="https:\/\/x\.test\/Foo_\(bar\)"/);
  assert.equal(inlineMarkdown('2 \\* 3 \\* 4'), '2 * 3 * 4');
});

await test('markdownToHtml renders headings, code, tables, lists', () => {
  const html = md(
    [
      '# Title',
      '',
      'A paragraph with `code` and **bold**.',
      '',
      '```js',
      'const x = 1 < 2',
      '```',
      '',
      '| A | B |',
      '| --- | :-: |',
      '| `a \\| b` | 2 |',
      '',
      '- item one',
      '- item two',
    ].join('\n'),
  );
  assert.match(html, /<h1 id="demo--title">Title<\/h1>/);
  assert.match(html, /<p>A paragraph with <code>code<\/code> and <strong>bold<\/strong>\.<\/p>/);
  assert.match(html, /<pre><code class="language-js">const x = 1 &lt; 2<\/code><\/pre>/);
  assert.match(html, /<th>A<\/th><th style="text-align:center">B<\/th>/);
  assert.match(html, /<td><code>a \| b<\/code><\/td><td style="text-align:center">2<\/td>/);
  assert.match(html, /<ul><li>item one<\/li><li>item two<\/li><\/ul>/);
});

await test('markdownToHtml nests lists and keeps blocks inside items', () => {
  const html = md(
    ['1. first', '   - child `a`', '   - child b', '', '   ```bash', '   echo hi', '   ```', '2. second', '', 'after'].join('\n'),
  );
  assert.equal(
    html.replace(/\n/g, ''),
    '<ol><li><p>first</p><ul><li>child <code>a</code></li><li>child b</li></ul>' +
      '<pre><code class="language-bash">echo hi</code></pre></li><li>second</li></ol><p>after</p>',
  );
  assert.match(md('- [x] done\n- [ ] todo'), /<li><input type="checkbox" disabled checked \/> done<\/li><li><input type="checkbox" disabled \/> todo<\/li>/);
  assert.match(md('3. three\n4. four'), /<ol start="3">/);
});

await test('markdownToHtml renders alerts and blockquotes', () => {
  const alert = md('> [!IMPORTANT]\n> Use `--force-with-lease`.');
  assert.match(alert, /<blockquote class="alert alert-important"><p class="alert-title">Important<\/p>\n<p>Use <code>--force-with-lease<\/code>\.<\/p><\/blockquote>/);
  assert.match(md('> plain\n> quote'), /<blockquote><p>plain\nquote<\/p><\/blockquote>/);
});

await test('markdownToHtml heading ids: unique, GitHub-numbered, from text content', () => {
  const html = md('## Usage\n\n## Usage\n\n## `useQuery` & [link](https://x.test)');
  assert.match(html, /<h2 id="demo--usage">/);
  assert.match(html, /<h2 id="demo--usage-1">/);
  assert.match(html, /<h2 id="demo--usequery--link">/);
});

await test('markdownToHtml terminates on malformed input', () => {
  const html = md(['#nospace', '```c++ title="x"', 'int a;', '- ', '* ', '>', '|', '---|', '1.', '```', '#', '~~~', 'unclosed'].join('\n'));
  assert.match(html, /<p>#nospace<\/p>/);
  assert.match(html, /<pre><code class="language-c\+\+">int a;/);
  assert.match(html, /<pre><code>unclosed<\/code><\/pre>/);
});

await test('markdownToHtml rewrites local images', () => {
  const html = md('![compass](hjkl-compass.svg)');
  assert.match(html, /<img src="assets\/vim\/hjkl-compass\.svg" alt="compass" loading="lazy" \/>/);
});

await test('catalog loads cheat sheets with categories', () => {
  const sheets = loadCatalog();
  assert.ok(sheets.length >= 10, `expected many sheets, got ${sheets.length}`);
  assert.ok(sheets.every((s) => s.title && s.title !== 'Untitled' && s.path && s.category && s.id));
  assert.ok(sheets.every((s) => s.category !== 'Other'), 'every sheet folder should have a category');
  assert.ok(sheets.some((s) => s.path.startsWith('react/')));
  assert.ok(sheets.some((s) => s.category === 'Docker'));
});

await test('titleFromMarkdown uses first real h1 as plain text', () => {
  assert.equal(titleFromMarkdown('intro\n\n# Real Title\n'), 'Real Title');
  assert.equal(titleFromMarkdown('```bash\n# comment\n```\n\n## Sub\n\n# The `<picture>` [element](x.md)\n'), 'The <picture> element');
  assert.equal(titleFromMarkdown('no heading'), 'Untitled');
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

  const multi = searchCatalog(sheets, 'docker   VOLUMES');
  assert.ok(multi.length > 0 && multi.every((h) => h.sheet.path.startsWith('docker/')));

  const empty = searchCatalog(sheets, '   ');
  assert.equal(empty.length, sheets.length);

  const miss = searchCatalog(sheets, 'zzznomatchtermzzz');
  assert.equal(miss.length, 0);
});

await test('sheet ids never contain slashes (hash routing)', () => {
  const sheets = loadCatalog();
  assert.ok(sheets.every((s) => /^[\w-]+$/.test(s.id)));
  assert.equal(new Set(sheets.map((s) => s.id)).size, sheets.length, 'sheet ids must be unique');
  assert.ok(sheets.some((s) => s.id === 'tanstack--query'));
  assert.ok(sheets.some((s) => s.id === 'HTML--images' || s.id === 'html--images'));
});

const indexPath = path.join(viewerDir, 'index.html');
const builtHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
const scripts = [...builtHtml.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
/** @type {{ id: string, path: string, title: string, html: string }[]} */
const built = scripts.length ? JSON.parse(scripts[0][2]) : [];

await test('viewer build output exists and embeds every sheet', () => {
  assert.ok(builtHtml, 'viewer/index.html missing — run npm run build');
  assert.equal(scripts.length, 2, 'expected exactly the data script and the app script');
  assert.match(scripts[0][1], /id="sheets-data" type="application\/json"/);
  assert.doesNotMatch(scripts[0][2], /</, 'JSON payload should escape < as \\u003c');
  assert.deepEqual(
    built.map((s) => s.path),
    loadCatalog().map((s) => s.path),
  );
  assert.match(builtHtml, /id="search"/);
  assert.match(builtHtml, /aria-live="polite"/);
});

await test('viewer app script compiles and runs the tested search function', () => {
  new vm.Script(scripts[1][2], { filename: 'viewer-inline.js' });
  assert.ok(scripts[1][2].includes(searchCatalog.toString()));
});

await test('built sheets contain only renderer-generated tags and attributes', () => {
  const allowedTags = new Set(
    'h1 h2 h3 h4 h5 h6 p br hr a img code pre strong em del blockquote ul ol li input div table thead tbody tr th td'.split(' '),
  );
  const allowedAttrs = new Set('id href target rel src alt loading class style start type disabled checked'.split(' '));
  for (const sheet of built) {
    for (const [, close, tag, attrs] of sheet.html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>/g)) {
      assert.ok(allowedTags.has(tag), `${sheet.path}: unexpected <${close}${tag}>`);
      for (const [, name, value = ''] of attrs.matchAll(/\s+([\w-]+)(?:="([^"]*)")?/g)) {
        assert.ok(allowedAttrs.has(name), `${sheet.path}: unexpected attribute ${name} on <${tag}>`);
        if (name === 'href' || name === 'src') {
          assert.match(value, /^(https?:|mailto:|#|assets\/)/, `${sheet.path}: unsafe ${name} ${value}`);
        }
      }
    }
    // Anything that looks like a tag but did not match the strict shape above is a bug.
    const loose = sheet.html.match(/<[a-zA-Z/!][^>]*>/g) ?? [];
    const strict = sheet.html.match(/<\/?[a-zA-Z][\w-]*(?:\s+[\w-]+(?:="[^"]*")?)*\s*\/?>/g) ?? [];
    assert.equal(loose.length, strict.length, `${sheet.path}: malformed tag in output`);
  }
});

await test('every in-viewer link and asset in the built sheets resolves', () => {
  const ids = new Set(built.map((s) => s.id));
  for (const sheet of built) {
    for (const [, id] of sheet.html.matchAll(/ id="([^"]+)"/g)) {
      assert.ok(!ids.has(id), `duplicate id ${id}`);
      ids.add(id);
    }
  }
  for (const sheet of built) {
    for (const [, href] of sheet.html.matchAll(/ href="#([^"]*)"/g)) {
      assert.ok(ids.has(href), `${sheet.path}: link to #${href} has no target`);
    }
    for (const [, src] of sheet.html.matchAll(/ (?:src|href)="(assets\/[^"#]+)/g)) {
      assert.ok(fs.existsSync(path.join(viewerDir, decodeURIComponent(src))), `${sheet.path}: missing ${src}`);
    }
  }
  assert.ok(fs.existsSync(path.join(viewerDir, 'assets', 'vim', 'hjkl-compass.svg')), 'expected copied vim SVG asset');
});

await test('resolveViewerPath blocks path traversal', () => {
  assert.equal(resolveViewerPath('/'), indexPath);
  assert.equal(resolveViewerPath('/index.html'), indexPath);
  assert.equal(resolveViewerPath('/../package.json'), null);
  assert.equal(resolveViewerPath('/assets/../../package.json'), null);
  assert.equal(resolveViewerPath('/%2e%2e/package.json'), null);
  assert.equal(resolveViewerPath('/..%2fpackage.json'), null);
  assert.equal(resolveViewerPath('//etc/passwd'), path.join(viewerDir, 'etc', 'passwd'));
  assert.equal(resolveViewerPath('/%E0%A4%A'), null);
  assert.equal(resolveViewerPath('/index.html%00.svg'), null);
});

await test('viewer server serves index and rejects traversal', async () => {
  const server = createViewerServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  // Raw request: fetch() would normalize "/../" away before it reaches the server.
  const raw = (reqPath, method = 'GET') =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: reqPath, method }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on('error', reject);
      req.end();
    });
  try {
    const index = await raw('/');
    assert.equal(index.status, 200);
    assert.match(index.headers['content-type'], /^text\/html/);
    assert.equal(index.body, builtHtml);

    const svg = await raw('/assets/vim/hjkl-compass.svg?v=1');
    assert.equal(svg.status, 200);
    assert.equal(svg.headers['content-type'], 'image/svg+xml');

    const secret = fs.readFileSync(path.join(viewerDir, '..', 'package.json'), 'utf8');
    for (const p of ['/../package.json', '/assets/../../package.json', '/%2e%2e/package.json', '/..%2fpackage.json']) {
      const res = await raw(p);
      assert.equal(res.status, 403, p);
      assert.notEqual(res.body, secret);
    }
    assert.equal((await raw('/%E0%A4%A')).status, 403);
    assert.equal((await raw('/missing.html')).status, 404);
    assert.equal((await raw('/assets')).status, 404);
    assert.equal((await raw('/', 'POST')).status, 405);
    const headRes = await raw('/', 'HEAD');
    assert.equal(headRes.status, 200);
    assert.equal(headRes.body, '');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

if (failed) {
  console.error(`check-viewer: ${failed} failed`);
  process.exit(1);
}
console.log('check-viewer: ok');
