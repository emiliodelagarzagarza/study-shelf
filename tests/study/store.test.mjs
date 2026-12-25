// What the library's store promises when something cannot be written (a full disk), and when a book is removed or set anew
// while something of it is still under way (js/store.js). Over the stand-in database of these tests.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './fake/idb.mjs';

const fake = install();
const store = await import('../../js/store.js');

const said = [];
store.onUnsaved((ok) => said.push(ok));
mock.timers.enable({ apis: ['setTimeout'] }); // (the stand-in answers with setImmediate, which goes on as ever)
const settled = async () => {
  for (let i = 0; i < 60; i++) await new Promise((go) => setImmediate(go));
};
/** So long goes by, and whatever was waiting for it is done. */
const later = async (ms) => {
  mock.timers.tick(ms);
  await settled();
};
const rows = (name) => fake.dbs.get('folio-library').stores.get(name).rows;
const stroke = (n) => ({ tool: 'pen', pts: [n, n] });
const failed = (p) => p.then(() => false, () => true);
const file = () => ({ blob: new Blob(['%PDF']), cover: null });

beforeEach(async () => {
  fake.failWrites = false;
  store.again();
  await later(20000);
  said.length = 0;
  assert.equal(store.waiting(), false);
});

test('what could not be written is said once, tried again by itself, and said again when all of it is there', async () => {
  await store.addBook({ id: 'a', title: 'A' }, file);
  const book = { id: 'a', title: 'A, second edition' };
  fake.failWrites = true;
  assert.equal(await failed(store.putBook(book)), true);
  assert.deepEqual([said, store.waiting(), rows('books').get('a').title], [[false], true, 'A']);
  await later(15000);
  await later(15000);
  assert.deepEqual([said, store.waiting()], [[false], true]); // (tried twice more, and not a word)
  fake.failWrites = false;
  await later(15000);
  assert.deepEqual([said, store.waiting(), rows('books').get('a').title], [[false, true], false, 'A, second edition']);
  const n = fake.txs.length;
  await later(60000);
  assert.equal(fake.txs.length, n); // (nothing is left to be tried)
});

test('it is there again only when everything is', async () => {
  fake.failWrites = true;
  await failed(store.putBook({ id: 'b', title: 'B' }));
  await failed(store.putMarks('b', 3, [stroke(1)]));
  assert.deepEqual(said, [false, false]);
  fake.failWrites = (name) => name === 'marks';
  await later(15000);
  assert.deepEqual([rows('books').get('b').title, rows('marks').has('b|3'), said, store.waiting()], ['B', false, [false, false], true]);
  fake.failWrites = false;
  await later(15000);
  assert.deepEqual([rows('marks').get('b|3').strokes, said, store.waiting()], [[stroke(1)], [false, false, true], false]);
});

test('what waits never goes over something newer', async () => {
  fake.failWrites = true;
  await failed(store.putMarks('c', 1, [stroke(1)]));
  fake.failWrites = false;
  await store.putMarks('c', 1, [stroke(1), stroke(2)]);
  assert.deepEqual([said, store.waiting()], [[false, true], false]);
  await later(30000);
  assert.equal(rows('marks').get('c|1').strokes.length, 2);
  // … nor does one that fails when the newer one is on its way already
  said.length = 0;
  let n = 0;
  fake.failWrites = () => n++ === 0;
  const [first] = await Promise.all([failed(store.putMarks('c', 2, [stroke(1)])), store.putMarks('c', 2, [stroke(3)])]);
  assert.deepEqual([first, said, store.waiting()], [true, [], false]);
  await later(30000);
  assert.deepEqual(rows('marks').get('c|2').strokes, [stroke(3)]);
});

test('a book opened again shows the marks that wait, and not those that were rubbed out', async () => {
  await store.putMarks('d', 1, [stroke(1)]);
  await store.putMarks('d', 2, [stroke(2)]);
  fake.failWrites = true;
  await failed(store.putMarks('d', 1, []));
  await failed(store.putMarks('d', 5, [stroke(5)]));
  assert.deepEqual([...(await store.getMarks('d'))], [[2, [stroke(2)]], [5, [stroke(5)]]]);
  assert.deepEqual([...(await store.getMarks('dd'))], []); // (whose name only begins alike)
  fake.failWrites = false;
  await later(15000);
  assert.deepEqual([...rows('marks').keys()].filter((k) => k.startsWith('d|')), ['d|2', 'd|5']);
});

test('many books at once: all of them are kept, and all of them wait', async () => {
  fake.failWrites = true;
  await failed(store.putBooks([{ id: 'e', order: 1 }, { id: 'f', order: 2 }]));
  fake.failWrites = false;
  await store.putBook({ id: 'f', order: 3 });
  assert.equal(store.waiting(), true);
  await later(15000);
  assert.deepEqual([rows('books').get('e').order, rows('books').get('f').order, store.waiting()], [1, 3, false]);
  await store.putBooks([]);
});

test('a removed book does not come back, whatever was still under way for it', async () => {
  await store.addBook({ id: 'g', title: 'G' }, file);
  fake.failWrites = true;
  await failed(store.putBook({ id: 'g', title: 'G, renamed' }));
  await failed(store.putMarks('g', 1, [stroke(1)]));
  fake.failWrites = false;
  const going = store.deleteBook('g');
  await store.putBook({ id: 'g', title: 'G, late' });
  await store.putBooks([{ id: 'g', title: 'G, later' }, { id: 'h', title: 'H' }]);
  await store.putMarks('g', 2, [stroke(2)]);
  await going;
  assert.equal(await store.resetBook({ id: 'g', title: 'G, set anew' }, file, new Map([[1, [stroke(1)]]])), false);
  await later(30000);
  assert.deepEqual([rows('books').has('g'), rows('files').has('g'), [...rows('marks').keys()].filter((k) => k.startsWith('g|')), rows('books').get('h').title], [false, false, [], 'H']);
  // (brought back from a backup it is a book like any other)
  await store.addBook({ id: 'g', title: 'G again' }, file);
  await store.putBook({ id: 'g', title: 'G again, renamed' });
  assert.equal(rows('books').get('g').title, 'G again, renamed');
});

test('a book that could not be removed is still there, and is written as before', async () => {
  await store.addBook({ id: 'i', title: 'I' }, file);
  fake.failWrites = true;
  assert.equal(await failed(store.deleteBook('i')), true);
  fake.failWrites = false;
  await store.putBook({ id: 'i', title: 'I, renamed' });
  assert.equal(rows('books').get('i').title, 'I, renamed');
});

test('set anew, a book has its new marks alone, and none that waited for its old pages', async () => {
  await store.addBook({ id: 'j', title: 'J', pages: 9 }, file);
  await store.putMarks('j', 9, [stroke(9)]);
  fake.failWrites = true;
  await failed(store.putMarks('j', 7, [stroke(7)]));
  fake.failWrites = false;
  assert.equal(await store.resetBook({ id: 'j', title: 'J', pages: 4 }, file, new Map([[3, [stroke(7)]], [4, []]])), true);
  await later(30000);
  assert.deepEqual([...(await store.getMarks('j'))], [[3, [stroke(7)]]]);
  assert.equal(rows('books').get('j').pages, 4);
});

test('set anew with its marks left as they are, what waited of them goes on waiting', async () => {
  await store.addBook({ id: 'k', title: 'K', pages: 9 }, file);
  await store.putMarks('k', 5, [stroke(5)]);
  fake.failWrites = true;
  await failed(store.putMarks('k', 5, [])); // (rubbed out)
  fake.failWrites = false;
  assert.equal(await store.resetBook({ id: 'k', title: 'K', pages: 9 }, file), true);
  assert.deepEqual([rows('marks').has('k|5'), (await store.getMarks('k')).size, store.waiting()], [true, 0, true]);
  await later(15000);
  assert.deepEqual([rows('marks').has('k|5'), store.waiting(), said], [false, false, [false, true]]);
});

test('the one thing that waited was of a book that is removed: nothing waits any more, and that is said', async () => {
  await store.addBook({ id: 'l', title: 'L' }, file);
  fake.failWrites = true;
  await failed(store.putBook({ id: 'l', title: 'L, renamed' }));
  fake.failWrites = false;
  await store.deleteBook('l');
  assert.deepEqual([store.waiting(), said], [false, [false, true]]);
});
