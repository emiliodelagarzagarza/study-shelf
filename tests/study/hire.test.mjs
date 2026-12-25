// Workers and files of the app that never come (js/hire.js): WebKit calls them off when its storage process ends, and says nothing.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

let hands; // what becomes of the coming workers: 'here' | 'silent' | an Error (its message is the event's)
let made;
globalThis.Worker = class extends EventTarget {
  constructor(url, options) {
    super();
    this.url = String(url);
    this.options = options;
    this.over = false;
    made.push(this);
    const how = hands.length ? hands.shift() : 'here';
    if (how === 'silent') return;
    queueMicrotask(() => this.dispatchEvent(how instanceof Error ? Object.assign(new Event('error'), { message: how.message }) : new Event('message')));
  }
  terminate() {
    this.over = true;
  }
};
let count = 0;
/** The module as it is when the app has just been started. */
const fresh = () => import(`../../js/hire.js?${++count}`);
const FILE = 'folio://app/js/type/worker.js';
/** Lets time go by until it has come to an end: → [what became of it, after how many milliseconds]. */
const after = async (promise) => {
  let got = null;
  promise.then((v) => (got = { v }), (err) => (got = { err }));
  let ms = 0;
  for (; !got && ms < 200000; ms += 100) {
    for (let i = 0; i < 12; i++) await null;
    if (got) break;
    mock.timers.tick(100);
  }
  return [got, ms];
};
beforeEach(() => {
  hands = [];
  made = [];
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

test('a worker that says a word is taken as it is', async () => {
  const { hire } = await fresh();
  const [got, ms] = await after(hire(FILE));
  assert.equal(got.v, made[0]);
  assert.equal(ms, 0);
  assert.deepEqual([made.length, made[0].url, made[0].options.type, made[0].over], [1, FILE, 'module', false]);
});

test('one that says nothing is let go after three seconds, and another taken from another address', async () => {
  const { hire } = await fresh();
  hands = ['silent'];
  const [got, ms] = await after(hire(FILE));
  assert.equal(got.v, made[1]);
  assert.ok(ms >= 3000 && ms <= 3300, String(ms));
  assert.deepEqual(made.map((w) => [w.url, w.over]), [[FILE, true], ['folio://app/again-1/js/type/worker.js', false]]);
});

test('from then on everything is asked for at the new address, for the old one is dead', async () => {
  const { hire } = await fresh();
  hands = ['silent', 'silent'];
  await after(hire(FILE));
  const [, ms] = await after(hire('folio://app/vendor/pdfjs/pdf.worker.min.mjs'));
  assert.equal(ms, 0);
  assert.deepEqual(made.map((w) => w.url), [FILE, 'folio://app/again-1/js/type/worker.js', 'folio://app/again-2/js/type/worker.js', 'folio://app/again-2/vendor/pdfjs/pdf.worker.min.mjs']);
});

test('two that are caught by the same thing go on to one address', async () => {
  const { hire } = await fresh();
  hands = ['silent', 'silent'];
  const [got] = await after(Promise.all([hire(FILE), hire(FILE)]));
  assert.equal(got.v.length, 2);
  assert.deepEqual(made.map((w) => w.url), [FILE, FILE, 'folio://app/again-1/js/type/worker.js', 'folio://app/again-1/js/type/worker.js']);
});

test('one that fails is replaced at once', async () => {
  const { hire } = await fresh();
  hands = [new Error('no')];
  const [got, ms] = await after(hire(FILE));
  assert.equal(got.v, made[1]);
  assert.ok(ms <= 200, String(ms));
  assert.equal(made[0].over, true);
});

test('after four it is given up, and said why', async () => {
  const { hire } = await fresh();
  hands = [new Error('no'), new Error('no'), new Error('no'), new Error('not at all')];
  const [{ err }] = await after(hire(FILE));
  assert.equal(err.message, 'not at all');
  hands = ['silent', 'silent', 'silent', 'silent'];
  const [late, ms] = await after(hire(FILE));
  assert.match(late.err.message, /does not start/);
  assert.ok(ms >= 45000 && ms < 47000, String(ms));
  assert.ok(made.every((w) => w.over));
  assert.equal(made.length, 8);
  const [well] = await after(hire(FILE)); // (and the next one is asked for all the same)
  assert.equal(well.v, made[8]);
});

test('in a browser the address stays what it is', async () => {
  const { hire } = await fresh();
  hands = ['silent'];
  await after(hire(new URL('https://example.org/folio/js/type/worker.js')));
  assert.deepEqual(made.map((w) => w.url), ['https://example.org/folio/js/type/worker.js', 'https://example.org/folio/js/type/worker.js']);
});

// ---------------------------------------------------------------- files
const answers = (...list) => {
  const calls = [];
  globalThis.fetch = (url) => {
    calls.push(String(url));
    const a = list.length > 1 ? list.shift() : list[0];
    return a === 'silent' ? new Promise(() => {}) : a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  return calls;
};
const file = (...bytes) => ({ ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer });

test('a file that does not come is asked for again', async () => {
  const { bring } = await fresh();
  const calls = answers('silent', { ok: true, arrayBuffer: () => new Promise(() => {}) }, file(1, 2, 3));
  const [got, ms] = await after(bring('folio://app/assets/type/a.bin'));
  assert.deepEqual([...new Uint8Array(got.v)], [1, 2, 3]);
  assert.equal(calls.length, 3);
  assert.ok(ms >= 9000 && ms < 9500, String(ms));
});

test('an empty one is a file too', async () => {
  const { bring } = await fresh();
  const calls = answers(file());
  const [got] = await after(bring('folio://app/assets/type/a.txt'));
  assert.equal(got.v.byteLength, 0);
  assert.equal(calls.length, 1);
});

test('one that is not there, or cannot be fetched, is not', async () => {
  const { bring } = await fresh();
  const calls = answers({ ok: false });
  const [missing] = await after(bring('folio://app/assets/type/a.bin'));
  assert.match(missing.err.message, /a\.bin is missing/);
  assert.equal(calls.length, 1);
  answers(new TypeError('Load failed'));
  const [failed] = await after(bring('folio://app/assets/type/a.bin'));
  assert.equal(failed.err.message, 'Load failed');
});

test('and after four times it is given up', async () => {
  const { bring } = await fresh();
  const calls = answers('silent');
  const [got] = await after(bring('folio://app/assets/type/a.bin'));
  assert.match(got.err.message, /does not come/);
  assert.equal(calls.length, 4);
});
