// The page itself: what may run in it, and that what comes out of a book's file is escaped where it becomes HTML.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const REPO = new URL('../../', import.meta.url);
const html = await readFile(new URL('index.html', REPO), 'utf8');

test('the import map is the one the page allows to run', () => {
  const maps = [...html.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(maps.length, 1);
  const is = createHash('sha256').update(maps[0]).digest('base64');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'self';/); // (nothing from elsewhere: no picture, no frame, no style sheet)
  assert.match(html, /frame-src 'none';/);
  assert.ok(html.includes(`'sha256-${is}'`), `index.html has to allow 'sha256-${is}'`);
});

test('no other code stands in the page', () => {
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)].map((m) => m[1].trim());
  assert.deepEqual(inline, ['type="importmap"']);
  assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i);
  assert.doesNotMatch(html, /script-src[^;"]*'unsafe-inline'/);
});

test('names of pages, titles and authors are escaped where they become HTML', async () => {
  const from = new URL('js/', REPO);
  const names = (await readdir(from)).filter((f) => /^(ui|main).*\.js$/.test(f));
  const bad = [];
  for (const f of names) {
    const lines = (await readFile(new URL(f, from), 'utf8')).split('\n');
    lines.forEach((line, i) => {
      if (!/<\/?[a-z]/.test(line)) return; // (no HTML is made in it)
      for (const m of line.matchAll(/\$\{(?!esc\()([^{}`]*(?:pageName\(|nums\.name\(|\.title\b|\.author\b|\.fileName\b|\.cloth\b)[^{}`]*)\}/g)) {
        // (a comparison is only true or false; drill() in ui-study.js and kinds() in ui-panel.js escape what they are given)
        if (/\besc\(|\bdrill\(|\bkinds\(|===/.test(m[1])) continue;
        bad.push(`${f}:${i + 1}: \${${m[1]}}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});
