#!/usr/bin/env node
// Runs the scenarios of this folder in the real Mac app, against this checkout as it is now (the app is built first, which
// takes a second if nothing of it changed; an app given with --app is taken as it is):
//
//   node tests/app/run.mjs                    all of them, three at a time
//   node tests/app/run.mjs cards plan         only those whose name contains one of these words
//     --jobs N      how many at once                     --app PATH     another Study Shelf.app (default macos/build.noindex/Study Shelf.app)
//     --out DIR     where pictures and results go: a new folder in it for every run (default macos/build.noindex/tests)
//     --log         print what the scenarios say on the way too                     --keep    leave the test libraries
//
// A scenario is a file NAME.js: the body of an async function, run in the page with the driver's `h` (macos/README.md)
// and everything in lib.js. NAME.1.js, NAME.2.js … are run one after the other over the same library: the app is quit
// and started again between them. A first line "// timeout 90" gives it more than 60 seconds. It passes if every h.check
// passed, nothing was thrown, the page wrote no error to the console (not while it was quitting either, when the last things
// are saved) and the app ended as it should. An error it provokes on purpose is named in a line "// provokes import": those
// that begin with that word are let through.
// A flag that ends a loop in a scenario belongs in an object (go.on = false, not run = false): WebKit throws away the code
// of a function that has slept for some seconds, and what it then does to a variable of its own is not seen by a loop
// that was already running.
// Every run has a library of its own (--profile), so your own books are never touched. It goes when the scenario is over, also
// when the whole run is stopped (Ctrl-C).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const args = process.argv.slice(2);
const take = (name, other) => {
  const i = args.indexOf(name);
  return i < 0 ? other : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const jobs = Number(take('--jobs', 3));
if (!(jobs >= 1)) {
  console.error('--jobs wants a number');
  process.exit(64);
}
const other = take('--app', '');
const bin = resolve(other || join(REPO, 'macos/build.noindex/Study Shelf.app'), 'Contents/MacOS/Folio');
const now = new Date();
const stamp = [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('') + process.pid.toString(36);
const out = join(resolve(take('--out', join(REPO, 'macos/build.noindex/tests'))), stamp);
const keep = flag('--keep');
const talk = flag('--log');

if (!other && spawnSync(join(REPO, 'macos/build.sh'), { stdio: ['ignore', 'ignore', 'inherit'] }).status !== 0) {
  console.error('the app could not be built');
  process.exit(2);
}
if (!existsSync(bin)) {
  console.error(`no app at ${bin}`);
  process.exit(2);
}

// ---------------------------------------------------------------- the books to test with (made once, not kept in git)
const books = join(REPO, 'macos/build.noindex/test-books');
if (!existsSync(join(books, 'ready-5'))) {
  console.log('making the test books …');
  await mkdir(books, { recursive: true });
  const run = (cmd, ...a) => {
    const r = spawnSync(cmd, a, { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd} ${a.join(' ')}: ${r.stderr || r.error}`);
  };
  const make = join(HERE, 'make');
  const swift = (name) => (run('xcrun', 'swiftc', '-O', '-o', join(books, name), join(make, `${name}.swift`)), join(books, name));
  run(swift('make-textbook'), join(books, 'fixture-textbook.pdf'));
  run(swift('make-student-set'), books);
  run(process.execPath, join(make, 'make-labels.mjs'), REPO, books);
  run(process.execPath, join(make, 'make-article.mjs'), REPO, books);
  run(process.execPath, join(make, 'make-crafted.mjs'), REPO, books);
  run(process.execPath, join(make, 'make-texts.mjs'), books);
  run(process.execPath, join(make, 'make-big.mjs'), REPO, books);
  for (const f of ['fixture-outline.pdf', 'fixture-plain.pdf', 'fixture-book.txt', 'fixture-image.png']) run('/bin/cp', join(REPO, 'macos/tests/fixtures', f), books);
  await writeFile(join(books, 'ready-5'), ''); // (another number whenever a book is added here: they are made anew then)
}

// ---------------------------------------------------------------- the scenarios
const lib = await readFile(join(HERE, 'lib.js'), 'utf8');
const files = (await readdir(HERE)).filter((f) => f.endsWith('.js') && f !== 'lib.js').sort();
const sets = new Map(); // name → its files, in order
for (const f of files) {
  const name = f.replace(/(\.\d+)?\.js$/, '');
  if (args.length && !args.some((a) => name.includes(a))) continue;
  sets.set(name, [...(sets.get(name) || []), f]);
}
if (!sets.size) {
  console.error('no such scenario');
  process.exit(2);
}

const running = new Set();
const launch = (argv, limit) =>
  new Promise((done) => {
    const p = spawn(bin, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    running.add(p);
    let said = '';
    p.stdout.on('data', (d) => (said += d));
    p.stderr.on('data', (d) => (said += d));
    const late = setTimeout(() => p.kill('SIGKILL'), limit * 1000);
    p.on('close', (code, signal) => (clearTimeout(late), running.delete(p), done({ code, signal, said })));
  });

const profiles = new Set(); // (the libraries there are at this moment)
const forget = async (p) => {
  if (!keep) await launch(['--delete-profile', p], 20);
  profiles.delete(p);
};
let over = false;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(s, async () => {
    if (over) return;
    over = true;
    console.error('stopped');
    await Promise.all([...running].map((p) => new Promise((done) => (p.on('close', done), p.kill('SIGKILL')))));
    await Promise.all([...profiles].map(forget));
    process.exit(130);
  });

const runSet = async ([name, parts]) => {
  const profile = `t-${stamp}-${name}`;
  profiles.add(profile);
  const lines = [];
  let ok = true;
  const t0 = Date.now();
  for (const f of parts) {
    const text = await readFile(join(HERE, f), 'utf8');
    const limit = Number((/^\/\/ timeout (\d+)/.exec(text) || [0, 60])[1]);
    const dir = join(out, f.replace(/\.js$/, ''));
    await mkdir(dir, { recursive: true });
    const script = join(dir, 'script.js');
    await writeFile(
      script,
      `${lib}
let stopped = null;
try {
  await (async () => {
// ================ ${f}
${text}
// ================
  })();
} catch (err) {
  stopped = String((err && err.message) || err);
  await h.snap('stopped', { scale: 0.7 }).catch(() => {});
}
return { checks: h.checks, stopped };
`
    );
    const ran = await launch(['--profile', profile, '--web-root', REPO, '--run-js', script, '--out', dir, '--fixtures', books, '--timeout', String(limit)], limit + 20);
    let r = null;
    try {
      r = JSON.parse(await readFile(join(dir, 'result.json'), 'utf8'));
    } catch (_) {
      // (it never got that far)
    }
    await writeFile(join(dir, 'said.txt'), ran.said);
    // (what it noted: from its answer, or from what it said on the way if it was cut off)
    const checks = (r && r.result && r.result.checks) || [...ran.said.matchAll(/^\[test\] (PASS|FAIL)  (.*?)(?:  —  (.*))?$/gm)].map((m) => ({ pass: m[1] === 'PASS', check: m[2], detail: m[3] || '' }));
    const failed = checks.filter((c) => !c.pass);
    const passed = checks.length - failed.length;
    const stopped = r && (r.error || (r.result && r.result.stopped));
    const meant = (/^\/\/ provokes (.+?)\s*$/m.exec(text) || [])[1];
    const errors = r ? (r.console || []).filter((c) => ['error', 'uncaught', 'unhandledrejection'].includes(c.level) && !(meant && String(c.text).startsWith(meant))) : [];
    // (what went wrong after that, while the app was quitting: the result was written before)
    const done = ran.said.search(/^\[test\] ok:/m);
    const late = done < 0 ? [] : [...ran.said.slice(done).matchAll(/^\[js\] (?:error|uncaught|unhandledrejection): (.*)$/gm)].map((m) => m[1]).filter((x) => !(meant && x.startsWith(meant)));
    const end = ran.signal || (ran.code ? `exit status ${ran.code}` : '');
    const bad = !r || stopped || failed.length || errors.length || !passed || late.length || end;
    if (bad) ok = false;
    if (parts.length > 1) lines.push(`   part ${f}`);
    lines.push(`   ${passed} passed, ${failed.length} failed${!r ? ` · no result (exit ${ran.code}${ran.signal ? `, ${ran.signal}` : ''})` : ''}${r && !passed && !failed.length ? ' · checked nothing' : ''}`);
    if (stopped) lines.push(`   stopped: ${typeof stopped === 'string' ? stopped : JSON.stringify(stopped)}`);
    for (const c of failed) lines.push(`   FAIL  ${c.check}${c.detail ? `  (${c.detail})` : ''}`);
    if (talk) for (const m of ran.said.matchAll(/^\[test\] (?!PASS|FAIL|ok|not ok)(.*)$/gm)) lines.push(`   · ${m[1].slice(0, 1500)}`);
    for (const c of errors.slice(0, 6)) lines.push(`   console: ${String(c.text).slice(0, 300)}`);
    for (const x of late.slice(0, 6)) lines.push(`   while quitting: ${x.slice(0, 300)}`);
    if (end && r && !stopped && !failed.length) lines.push(`   the app ended with ${end}`);
    if (!r) lines.push(ran.said.split('\n').slice(-6).map((l) => `   | ${l}`).join('\n'));
    if (bad) break; // (the next part builds on this one)
  }
  if (over) return false;
  await forget(profile);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${((Date.now() - t0) / 1000).toFixed(0)} s\n${lines.join('\n')}`);
  return ok;
};

const queue = [...sets];
const results = [];
await Promise.all(
  Array.from({ length: Math.max(1, Math.min(jobs, queue.length)) }, async () => {
    while (queue.length && !over) results.push(await runSet(queue.shift()));
  })
);
if (over) await new Promise(() => {}); // (the rest is done where it was stopped)
const good = results.filter(Boolean).length;
console.log(`\n${good} of ${results.length} scenarios passed · pictures and results in ${out}`);
process.exit(results.length && good === results.length ? 0 : 1);
