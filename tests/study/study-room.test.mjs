// A write fails (the disk is full): what it held waits, the Study panel is told, and all of it is written as soon as
// something can be written again: records, cards as they are by then, their pictures, and cards thrown away meanwhile.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { world, makeApp, wait } from './fake/world.mjs';

const { fake } = world({ native: false });
const warned = [];
console.warn = (...a) => void warned.push(String(a[0]));
const db = await import('../../js/study/db.js');
const { Study } = await import('../../js/study/study.js');
const { app, told } = makeApp();
const study = new Study(app);
after(() => [study.turnT, study.againT].forEach(clearTimeout));
const b1 = () => app.metas[0];
const png = (words) => ({ blob: new Blob([words], { type: 'image/png' }), w: 3, h: 2 });
const onDisk = async () => new Map((await db.allCards()).map((c) => [c.id, c]));
const loads = () => told.filter(([kind]) => kind === 'load').length;

beforeEach(async () => {
  await study.init();
  told.length = 0;
});

test('a record that could not be written is written at the next save', async () => {
  assert.equal(study.kept, true);
  assert.equal(study.safe, true);
  fake.failWrites = true;
  study.tick(b1(), study.rows(b1())[0].k, true);
  await wait(460);
  assert.deepEqual([...study.dirty], ['b1']);
  assert.equal(study.saveT, 0); // (no timer runs after it: it waits for the next change or save)
  assert.deepEqual(await db.allRecs(), []);
  assert.equal(study.safe, false);
  assert.equal(loads(), 1); // (the panel is told, once)
  fake.failWrites = false;
  study.saveNow();
  assert.deepEqual((await db.allRecs()).map((r) => r.id), ['b1']);
  await wait(20);
  assert.equal(study.dirty.size, 0);
  assert.equal(study.safe, true);
  assert.equal(loads(), 2);
  assert.deepEqual(warned, ['study: a record could not be written']);
});

let card;
test('a card that could not be written stays, and is written with its picture by the next thing that can be', async () => {
  fake.failWrites = true;
  await assert.rejects(study.addCard({ book: 'b1', front: { t: 'q' }, back: { t: 'a' }, pics: { f: png('one') } }));
  [card] = study.cardsOf('b1');
  assert.equal(card.front.t, 'q');
  assert.equal((await onDisk()).size, 0);
  assert.equal(await study.pic(card.id, 'f'), null); // (all or nothing: the picture is not there without its card)
  // written on again, still with no room: a picture on the other side, the first one replaced
  await assert.rejects(study.saveCard({ id: card.id, back: { t: 'a, and why' } }, { b: png('two') }));
  await assert.rejects(study.saveCard({ id: card.id }, { f: png('three') }));
  study.grade(card, 3);
  await wait(20);
  assert.equal(study.safe, false);
  fake.failWrites = false;
  const other = await study.addCard({ book: 'b1', front: { t: 'another' }, back: { t: 'one' } });
  await wait(20);
  const disk = await onDisk();
  assert.deepEqual([...disk.keys()].sort(), [card.id, other.id].sort());
  assert.equal(disk.get(card.id).back.t, 'a, and why');
  assert.equal(disk.get(card.id).sched.reps, 1);
  assert.equal(await (await study.pic(card.id, 'f')).blob.text(), 'three');
  assert.equal(await (await study.pic(card.id, 'b')).blob.text(), 'two');
  assert.equal(study.safe, true);
  assert.equal(study.owed.size, 0);
  assert.equal(loads(), 2); // (that it is not kept, and that it is again)
});

test('the panel does not say that all is well while a card is still waiting', async () => {
  fake.failWrites = true;
  await assert.rejects(study.saveCard({ id: card.id, front: { t: 'changed' } }));
  const seen = [];
  const say = study.say;
  study.say = (kind, id) => {
    if (kind === 'load') seen.push(study.safe);
    say.call(study, kind, id);
  };
  // the record can be written, the cards cannot
  const real = fake.failWrites;
  assert.equal(real, true);
  fake.failWrites = (name) => name !== 'books';
  study.tick(b1(), study.rows(b1())[1].k, true);
  study.saveNow();
  await wait(30);
  assert.equal(study.owed.size, 1);
  assert.equal(study.safe, false);
  assert.ok(!seen.includes(true));
  fake.failWrites = false;
  study.saveNow(); // (nothing new to write: what is owed is written all the same)
  await wait(20);
  assert.equal((await onDisk()).get(card.id).front.t, 'changed');
  assert.equal(study.safe, true);
  assert.deepEqual(seen.slice(-1), [true]);
  study.say = say;
});

test('a card thrown away while there is no room is gone from the disk afterwards', async () => {
  fake.failWrites = true;
  await assert.rejects(study.dropCard(card.id));
  assert.equal(study.card(card.id), null);
  assert.equal((await onDisk()).has(card.id), true);
  fake.failWrites = false;
  study.saveNow();
  await wait(20);
  assert.equal((await onDisk()).has(card.id), false);
  assert.equal(await study.pic(card.id, 'f'), null);
});

test('what is owed for a book that is removed is forgotten', async () => {
  fake.failWrites = true;
  await assert.rejects(study.addCard({ book: 'b2', front: { t: 'q2' }, back: { t: 'a2' } }));
  assert.equal(study.owed.size, 1);
  fake.failWrites = false;
  await study.bookGone('b2');
  assert.equal(study.owed.size, 0);
  study.saveNow();
  await wait(20);
  assert.equal([...(await onDisk()).values()].some((c) => c.book === 'b2'), false);
});

test('a backup brought back with no room: all of it is written later, pictures too', async () => {
  const json = { v: 1, books: [{ id: 'b1', done: { far: 5 } }], cards: [{ id: 'cback', book: 'b1', made: 1, front: { t: 'from the backup', pic: true }, back: { t: 'a' } }], pics: [{ id: 'cback:f', card: 'cback', file: 'cards/cback-f.png', w: 3, h: 2 }] };
  const parts = new Map([
    ['study.json', new Blob([JSON.stringify(json)])],
    ['cards/cback-f.png', new Blob(['picture from the backup'])],
  ]);
  fake.failWrites = true;
  assert.equal(await study.takeBack(parts, new Map([['b1', b1()]])), 'unsaved');
  assert.equal(study.card('cback').front.t, 'from the backup');
  assert.equal(study.safe, false);
  const { blob, bytes, type } = study.owed.get('cback').f;
  assert.deepEqual([blob, bytes instanceof ArrayBuffer, type], [undefined, true, 'image/png']); // (a Blob can be lost: js/idb.js)
  fake.failWrites = false;
  study.saveNow();
  await wait(30);
  assert.equal((await onDisk()).has('cback'), true);
  assert.equal(await (await study.pic('cback', 'f')).blob.text(), 'picture from the backup');
  assert.equal((await db.allRecs()).find((r) => r.id === 'b1').done.far, 5);
  assert.equal(study.safe, true);
});

test('without the Mac app there is no badge, and nothing fails for it', () => {
  assert.equal(globalThis.folioNative, undefined);
  assert.equal(study.sync(), false);
  assert.equal(typeof study.badge, 'number');
});

test('a picture that can never be kept holds up nothing else', async () => {
  await assert.rejects(study.addCard({ book: 'b1', front: { t: 'q3' }, back: { t: '' }, pics: { b: { blob: () => {}, w: 1, h: 1 } } }));
  const fine = await study.addCard({ book: 'b1', front: { t: 'q4' }, back: { t: 'a4' } });
  await wait(20);
  const disk = await onDisk();
  assert.equal(disk.has(fine.id), true);
  assert.equal([...disk.values()].some((c) => c.front.t === 'q3'), false);
  assert.equal(study.safe, false);
});
