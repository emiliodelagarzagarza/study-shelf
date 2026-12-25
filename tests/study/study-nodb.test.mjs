// The database cannot be opened: everything goes on in memory, nothing is thrown, one line per kind of failure.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { world, makeApp, wait } from './fake/world.mjs';

const { fake, badges } = world();
fake.failOpen = true;
const warned = [];
console.warn = (...a) => void warned.push(String(a[0]));
const db = await import('../../js/study/db.js');
const { Study } = await import('../../js/study/study.js');
const { app, told } = makeApp();
const study = new Study(app);
after(() => clearTimeout(study.turnT));
const b1 = () => app.metas[0];

test('no database: init is through all the same, and says so once', async () => {
  await study.init();
  assert.equal(study.loaded, true);
  assert.equal(study.kept, false);
  assert.deepEqual(told, [['load', null]]);
  assert.deepEqual(warned, ['study: the records cannot be read', 'study: the cards cannot be read']);
});

test('no database: everything works for as long as the app is open', async () => {
  const k = study.rows(b1())[0].k;
  assert.equal(study.tick(b1(), k, true), true);
  await wait(450);
  assert.equal(study.dirty.size, 0);
  // (whoever makes or changes a card hears that it is not kept; it is there all the same)
  assert.equal(study.safe, false);
  await assert.rejects(study.addCard({ book: 'b1', front: { t: 'q' }, back: { t: 'a' } }));
  const [c] = study.cardsOf('b1');
  assert.ok(c);
  assert.equal(study.grade(c, 3).recorded, true);
  assert.equal(await study.pic(c.id, 'f'), null);
  await assert.rejects(study.saveCard({ id: c.id, off: true }));
  assert.equal(study.card(c.id).off, true);
  study.saveNow();
  await assert.rejects(study.dropCard(c.id));
  assert.equal(study.card(c.id), null);
  assert.equal(await db.studyOut(['b1']), null); // (whoever asks can say that they are not in the backup)
  const out = await db.studyOut(['b1'], study); // (with what is in memory they are)
  assert.equal(out.length, 1);
  assert.equal(out.short, 'your cards and study records'); // (there may be more than that, and it is said)
  assert.equal(await db.studyOut(['b2'], study), null); // (nothing of this one is known: not the same as nothing kept)
  assert.ok(k in JSON.parse(await out[0].blob.text()).books[0].done);
  assert.equal(await db.allRecs(), null);
  assert.equal(await db.putRec(study.rec('b1')), false);
  assert.equal(await db.allOut(), null);
  assert.equal(await db.allIn({ recs: [study.rec('b1')] }), false);
  assert.equal(await db.allIn({}), true); // (nothing to write)
  await study.bookGone('b2');
  assert.ok(fake.opens > 1); // (whoever asks next tries again: it may open after all)
  assert.equal(new Set(warned).size, warned.length); // (each line once)
});

test('no database: a backup brought back is joined in memory only', async () => {
  const json = { v: 1, books: [{ id: 'b1', done: { x: 5 }, days: { 5: 60 } }], cards: [{ id: 'c9', book: 'b1', made: 1, front: { t: 'q' }, back: { t: 'a' } }], pics: [] };
  const parts = new Map([['study.json', new Blob([JSON.stringify(json)])]]);
  assert.equal(await study.takeBack(parts, new Map([['b1', b1()]])), 'unsaved');
  assert.equal(study.rec('b1').done.x, 5);
  assert.equal(study.card('c9').book, 'b1');
});
