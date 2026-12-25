// Writes sw.js's two lines that are not written by hand: the files a browser keeps for reading offline, and the version
// they are kept under. Run it after any change to the web part (the Mac app does not use sw.js):
//
//   node tools/build-sw.mjs          bring sw.js up to date
//   node tools/build-sw.mjs --check  only say whether it is (exit code 1: it is not)
//
// The files are those that were listed before and still exist, and every script and stylesheet under js/ and css/.
// The version is a hash of what is in them, so it changes when, and only when, one of them does.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sw = join(root, 'sw.js');
const text = readFileSync(sw, 'utf8');
const listed = JSON.parse(/^const FILES = (\[.*\]);$/m.exec(text)[1]);

/** Every file under a folder whose name ends in `end`, as the page asks for it. */
const under = (dir, end) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? under(`${dir}/${f.name}`, end) : f.name.endsWith(end) ? [`${dir}/${f.name}`] : []));
const code = (f) => /^(css|js)\//.test(f);
const page = listed.filter((f) => !f.includes('/') || f === './').filter((f) => f === './' || existsSync(join(root, f)));
const rest = listed.filter((f) => f.includes('/') && f !== './' && !code(f) && existsSync(join(root, f)));
const files = [...page, ...under('css', '.css').sort(), ...under('js', '.js').sort(), ...rest];

const sum = createHash('sha256');
for (const f of files) if (f !== './') sum.update(f).update('\0').update(readFileSync(join(root, f)));
const version = sum.digest('hex').slice(0, 12);

const next = text.replace(/^const VERSION = '.*';$/m, `const VERSION = '${version}';`).replace(/^const FILES = \[.*\];$/m, `const FILES = ${JSON.stringify(files)};`);
if (next === text) console.log(`sw.js is up to date: ${files.length} files, version ${version}`);
else if (process.argv.includes('--check')) {
  console.log(`sw.js is not up to date: ${files.length} files, version ${version}`);
  process.exitCode = 1;
} else {
  writeFileSync(sw, next);
  console.log(`sw.js written: ${files.length} files, version ${version} (${files.length - listed.length} more than before)`);
}
