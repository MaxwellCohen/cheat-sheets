#!/usr/bin/env node
/**
 * Verify relative Markdown and image links resolve on disk.
 * Usage: node scripts/check-links.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { walkMarkdown } from './lib/catalog.mjs';
import { root } from './lib/paths.mjs';

/** Strip optional title: path "title" or path 'title' */
function linkTarget(raw) {
  const trimmed = raw.trim();
  const m = trimmed.match(/^([^"'\s]+)/);
  return m ? m[1] : trimmed;
}

/** Remove fenced and inline code so example paths like `![](file.svg)` are ignored. */
function stripCode(body) {
  return body
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/`[^`\n]+`/g, (span) => ' '.repeat(span.length));
}

/**
 * @param {string} file
 * @param {string} body
 */
function collectRelativeTargets(file, body) {
  const scan = stripCode(body);
  /** @type {{ raw: string, target: string, line: number }[]} */
  const found = [];
  const patterns = [
    /!\[[^\]]*\]\(([^)]+)\)/g, // images
    /\[[^\]]*\]\(([^)]+)\)/g, // links
  ];

  for (const re of patterns) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(scan)) !== null) {
      const raw = match[1];
      const target = linkTarget(raw);
      if (!target || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
        continue;
      }
      const line = scan.slice(0, match.index).split('\n').length;
      found.push({ raw, target, line });
    }
  }
  return found;
}

const mdFiles = [
  path.join(root, 'README.md'),
  ...walkMarkdown(root),
];
/** @type {string[]} */
const errors = [];
let checked = 0;

for (const file of mdFiles) {
  if (!fs.existsSync(file)) continue;
  const body = fs.readFileSync(file, 'utf8');
  const relFile = path.relative(root, file);
  const seen = new Set();

  for (const { target, line } of collectRelativeTargets(file, body)) {
    const key = `${line}:${target}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const withoutHash = target.split('#')[0];
    if (!withoutHash) continue;

    const resolved = path.resolve(path.dirname(file), withoutHash);
    checked += 1;
    if (!fs.existsSync(resolved)) {
      errors.push(`${relFile}:${line} → missing ${target}`);
    }
  }
}

if (errors.length) {
  console.error(`check-links: ${errors.length} broken relative link(s) (${checked} checked)\n`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}

console.log(`check-links: ok (${checked} relative targets in ${mdFiles.length} markdown files)`);
