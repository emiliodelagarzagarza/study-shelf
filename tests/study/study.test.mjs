// js/study/study.js in node, on a stand-in for the database (fake/idb.mjs) and with the real plan, cards, schedule and track.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { world, makeApp, outline, wait } from './fake/world.mjs';

const { fake, kept, heard, badges } = world();
const db = await import('../../js/study/db.js');
const { Study } = await import('../../js/study/study.js');
const { app, told } = makeApp();
const study = new Study(app);
app.study = study;
after(() => clearTimeout(study.turnT));

const b1 = () => app.metas.find((m) => m.id === 'b1');
const key = (title) => study.rows(b1()).find((r) => r.title === title).k;

test('before init: empty answers, nothing changes', async () => {
  assert.equal(study.loaded, false);
  assert.deepEqual(study.set, { idle: 5, recall: true });
  assert.deepEqual(study.rows(b1()), []);
  assert.equal(study.tick(b1(), 'x', true), false);
  assert.deepEqual(study.counts(), { cards: 0, recalls: 0, late: 0, soon: 0, questions: 0 });
  assert.deepEqual(study.queue({ drill: true }), []);
  assert.equal(await study.addCard({ book: 'b1', front: { t: 'q' } }), null);
  assert.equal(await study.pic('c', 'f'), null);
  const r = study.rec('b1');
  assert.notEqual(r, study.rec('b1')); // (not kept)
  study.touch('b1');
  study.saveNow();
  study.libraryChanged();
  assert.equal(study.recs.size, 0);
  assert.deepEqual(told, []);
  assert.equal(study.removeLabel('b1'), 'Remove it, with its marks');
});

test('init: loads, starts the tracker, tells the interface, sets the badge once', async () => {
  const p = study.init();
  assert.equal(study.init(), p);
  await p;
  assert.equal(study.loaded, true);
  assert.equal(study.kept, true);
  assert.equal(typeof heard.window.keydown, 'function'); // (the reading time listens)
  assert.deepEqual(told, [['load', null]]);
  await wait(0);
  assert.deepEqual(badges, [null]);
  assert.equal(typeof heard.document.visibilitychange, 'function');
  assert.equal(typeof heard.window.focus, 'function');
  assert.equal(study.rec('b1'), study.rec('b1'));
  assert.deepEqual(study.counts(), { cards: 0, recalls: 0, late: 0, soon: 0, questions: 1 });
});

test('rows: cached; the same list again when the library hands out new records with the same outline', () => {
  const rows = study.rows(b1());
  assert.equal(rows.length, 6);
  assert.equal(study.rows(b1()), rows);
  app.metas = app.metas.map((m) => ({ ...m, outline: m.outline.map((o) => ({ ...o })) }));
  assert.equal(study.rows(b1()), rows);
  const other = { ...b1(), outline: [...outline(), { title: '3 Groups', page: 19, depth: 0 }] };
  assert.equal(study.rows(other).length, 7);
  assert.equal(study.rows(b1()).length, 6);
});

test('tick: all under it, a recall for the one ticked, written within 400 ms', async () => {
  told.length = 0;
  assert.equal(study.tick(b1(), key('1 Sets'), true), true);
  const rec = study.rec('b1');
  const day = study.today();
  assert.deepEqual(rec.done, { [key('1 Sets')]: day, [key('1.1 Elements')]: day, [key('1.2 Subsets')]: day });
  assert.deepEqual(Object.keys(rec.recall), [key('1 Sets')]);
  assert.deepEqual(rec.recall[key('1 Sets')], { t0: day, step: 0, due: day + 2, done: false });
  assert.deepEqual(told, [['plan', 'b1']]);
  assert.equal(study.tick(b1(), key('1 Sets'), true), false); // (ticked already)
  assert.deepEqual((await db.allRecs()).map((r) => r.id), []);
  await wait(450);
  const stored = await db.allRecs();
  assert.deepEqual(stored.map((r) => r.id), ['b1']);
  assert.ok(stored[0].dwell instanceof Uint16Array);
  assert.equal(stored[0].dwell.length, 20);
  assert.deepEqual(stored[0].done, rec.done);
});

test('untick a part of it: what it is part of is unticked too, and its recall is dropped', () => {
  const rec = study.rec('b1');
  const before = structuredClone([rec.done, rec.recall]);
  assert.equal(study.tick(b1(), key('1.2 Subsets'), false), true);
  assert.deepEqual(Object.keys(rec.done), [key('1.1 Elements')]);
  assert.deepEqual(rec.recall, {});
  // the same tick pressed once more: all of it is back, the chapter's recall with it, and none is begun beside it
  study.tick(b1(), key('1.2 Subsets'), true);
  assert.deepEqual([rec.done, rec.recall], before);
  assert.equal(study.tick(b1(), key('1 Sets'), true), false);
  assert.equal(study.tick(b1(), key('1 Sets'), false), true);
  assert.deepEqual(rec.done, {});
  assert.deepEqual(rec.recall, {});
});

test('recall: due two days on, answered, dropped; the switch', () => {
  const rec = study.rec('b1');
  const k = key('2 Maps');
  study.tick(b1(), k, true);
  assert.deepEqual(study.recallsDue(), []);
  assert.equal(study.answerRecall(b1(), k, 'got'), null); // (not due yet)
  const today = study.today();
  study.today = () => today + 2;
  const due = study.recallsDue();
  assert.equal(due.length, 1);
  assert.equal(due[0].meta, b1());
  assert.equal(due[0].row.k, k);
  assert.equal(study.counts().recalls, 1);
  assert.deepEqual(study.recallsDue({ book: 'b2' }), []);
  assert.equal(study.recallsDue({ shelf: 's-1' }).length, 1);
  assert.deepEqual(study.recallsDue({ shelf: '' }), []);
  study.setting('recall', false);
  assert.deepEqual(study.recallsDue(), []);
  assert.equal(study.counts().recalls, 0);
  study.setting('recall', true);
  assert.equal(study.answerRecall(b1(), k, 'nonsense'), null);
  assert.deepEqual(study.answerRecall(b1(), k, 'got'), { t0: today, step: 1, due: today + 7, done: false });
  assert.equal(study.answerRecall(b1(), k, 'got'), null); // (a second click)
  assert.deepEqual(study.recallsDue(), []);
  assert.equal(study.dropRecall(b1(), k), true);
  assert.deepEqual(rec.recall[k], { t0: today, step: 1, due: null, done: true });
  assert.equal(study.dropRecall(b1(), k), false);
  study.today = () => today + 30;
  assert.deepEqual(study.recallsDue(), []);
  study.today = () => today;
  study.tick(b1(), k, false);
  assert.equal(k in rec.recall, false);
});

test('ticked while recall was off: asked for once it is ticked anew; a stray press on a section of it adds nothing', () => {
  const rec = study.rec('b1');
  const sets = key('1 Sets');
  const today = study.today();
  const day = today + 40; // (a day on which nothing was taken off yet: what was is put back)
  study.today = () => day;
  study.setting('recall', false);
  study.tick(b1(), sets, true);
  study.setting('recall', true);
  assert.deepEqual(rec.recall, {}); // (turning it on asks for nothing by itself)
  study.tick(b1(), sets, false);
  study.tick(b1(), sets, true);
  assert.deepEqual(rec.recall, { [sets]: { t0: day, step: 0, due: day + 2, done: false } });
  study.tick(b1(), key('1.1 Elements'), false);
  study.tick(b1(), key('1.1 Elements'), true);
  assert.deepEqual(Object.keys(rec.recall), [sets]);
  study.tick(b1(), sets, false);
  assert.deepEqual([rec.done, rec.recall], [{}, {}]);
  study.today = () => today;
});

test('settings: kept under folio.study.v1, only what is on offer', () => {
  assert.equal(study.setting('idle'), 5);
  assert.equal(study.setting('idle', 7), 5);
  assert.equal(study.setting('idle', 10), 10);
  assert.equal(study.setting('nothing', 1), undefined);
  assert.deepEqual(JSON.parse(kept.get('folio.study.v1')), { idle: 10, recall: true });
  assert.deepEqual(new Study(app).set, { idle: 10, recall: true });
  study.setting('idle', 5);
});

test('dates: one by hand, the helper, late and soon, cleared', () => {
  const rec = study.rec('b1');
  const day = study.today();
  told.length = 0;
  assert.equal(study.setDue(b1(), key('1.1 Elements'), day - 1), true);
  assert.equal(study.setDue(b1(), key('1.1 Elements'), day - 1), false);
  study.setDue(b1(), key('1.2 Subsets'), day + 7);
  study.setDue(b1(), key('2.1 Images'), day + 8);
  assert.deepEqual(study.partsDue().map((p) => [p.row.title, p.day - day, p.late]), [['1.1 Elements', -1, true], ['1.2 Subsets', 7, false]]);
  assert.deepEqual([study.counts().late, study.counts().soon], [1, 1]);
  study.tick(b1(), key('1.1 Elements'), true);
  assert.deepEqual([study.counts().late, study.counts().soon], [0, 1]);
  study.tick(b1(), key('1.1 Elements'), false);
  assert.equal(study.setDue(b1(), key('1.1 Elements'), null), true);
  assert.equal(study.setDue(b1(), key('1.1 Elements'), null), false);
  assert.equal(study.planDates(b1(), day + 20), true);
  assert.deepEqual(Object.keys(rec.due).sort(), [key('1.1 Elements'), key('1.2 Subsets'), key('2.1 Images'), key('2.2 Inverses')].sort());
  assert.equal(rec.due[key('2.2 Inverses')], day + 20);
  assert.equal(study.clearDates(b1()), true);
  assert.equal(study.clearDates(b1()), false);
  assert.deepEqual(rec.due, {});
  assert.deepEqual(rec.hand, {});
});

test('dates: those set by hand stay when dates are laid over the book', () => {
  const rec = study.rec('b1');
  const day = study.today();
  const mine = study.addOwn(b1(), { title: 'Reading for Tuesday', from: 2, to: 3 });
  const other = study.addOwn(b1(), { title: 'Some time', from: 4, to: 5 });
  study.setDue(b1(), mine, day + 4);
  study.setDue(b1(), key('1.1 Elements'), day + 2);
  assert.equal(study.planDates(b1(), day + 20), true);
  assert.deepEqual([rec.due[mine], rec.due[key('1.1 Elements')]], [day + 4, day + 2]);
  assert.ok(rec.due[other] >= day && rec.due[key('2.2 Inverses')] === day + 20);
  assert.deepEqual(Object.keys(rec.hand).sort(), [mine, key('1.1 Elements')].sort());
  // laid again, by another day: what was laid goes along, what was set by hand does not
  assert.equal(study.planDates(b1(), day + 60), true);
  assert.deepEqual([rec.due[mine], rec.due[key('1.1 Elements')], rec.due[key('2.2 Inverses')]], [day + 4, day + 2, day + 60]);
  // taken away by hand, it is one of the others again
  study.setDue(b1(), key('1.1 Elements'), null);
  assert.equal(rec.hand[key('1.1 Elements')], undefined);
  study.planDates(b1(), day + 60);
  assert.ok(rec.due[key('1.1 Elements')] > day + 2);
  study.removeOwn(b1(), mine);
  study.removeOwn(b1(), other);
  assert.deepEqual([rec.hand, rec.due[mine], rec.due[other]], [{}, undefined, undefined]);
  study.clearDates(b1());
});

test('dates of version 1.0, which did not say who had set them: beside chapters a part of your own keeps its day', async () => {
  const day = study.today();
  const rec = study.rec('b1');
  const mine = study.addOwn(b1(), { title: 'Reading for Tuesday', from: 2, to: 3 });
  Object.assign(rec, { due: { [mine]: day + 4 }, hand: { [mine]: 2 } });
  study.planDates(b1(), day + 20);
  assert.deepEqual([rec.due[mine], rec.hand], [day + 4, { [mine]: 1 }]);
  study.removeOwn(b1(), mine);
  study.clearDates(b1());
  // a book whose list is nothing but parts of your own: they had been laid, and are laid anew
  const plain = { ...b1(), id: 'no chapters', outline: [] };
  const a = study.addOwn(plain, { title: 'First half', from: 1, to: 4 });
  const b = study.addOwn(plain, { title: 'Second half', from: 5, to: 8 });
  const its = study.rec(plain.id);
  Object.assign(its, { due: { [a]: day + 1, [b]: day + 2 }, hand: { [a]: 2, [b]: 2 } });
  study.planDates(plain, day + 20);
  assert.deepEqual([its.due[b], its.hand], [day + 20, {}]);
  await study.bookGone(plain.id);
});

test('a part typed before the printed numbers were known goes to the pages that bear them', () => {
  const m = b1();
  const k = study.addOwn(m, { title: 'Reading for Tuesday', from: 2, to: 3, typed: ['2', '3'] });
  const at = () => study.rows(m).find((r) => r.k === k);
  assert.deepEqual([at().from, at().to, at().typed], [2, 3, true]);
  assert.deepEqual(study.rec('b1').own.at(-1).typed, ['2', '3']);
  m.nums = { v: 1, runs: [[1, null], [3, 2]] }; // (the third page is printed 1)
  assert.deepEqual([at().from, at().to, at().typed], [4, 5, undefined]);
  assert.equal('typed' in study.rec('b1').own.at(-1), false);
  m.nums = { v: 1, runs: [[1, null], [2, 1]] }; // (once found, it stays where it is)
  assert.deepEqual([at().from, at().to], [4, 5]);
  delete m.nums;
  study.removeOwn(m, k);
});

test('own parts and depth', () => {
  const b2 = app.metas.find((m) => m.id === 'b2');
  assert.equal(study.addOwn(b2, { title: '  ', from: 1, to: 2 }), null);
  assert.equal(study.addOwn(b2, { title: 'x', from: 'a', to: 2 }), null);
  const k = study.addOwn(b2, { title: ' Problem set 1 ', from: 9, to: 3 });
  assert.match(k, /^own:[0-9a-z]+$/);
  assert.deepEqual(study.rec('b2').own, [{ k, title: 'Problem set 1', from: 3, to: 8 }]);
  assert.deepEqual(study.rows(b2).map((r) => r.k), [k]);
  study.tick(b2, k, true);
  study.setDue(b2, k, study.today());
  assert.equal(study.removeOwn(b2, k), true);
  assert.equal(study.removeOwn(b2, k), false);
  const rec = study.rec('b2');
  assert.deepEqual([rec.own, rec.done, rec.due, rec.recall], [[], {}, {}, {}]);
  assert.deepEqual(study.rows(b2), []);
  assert.equal(study.setDeep(b1(), 0), true);
  assert.equal(study.setDeep(b1(), 0), false);
  assert.equal(study.planOf(b1()).rows.length, 2);
  assert.equal(study.rows(b1()).length, 6); // (they are all there still, only not shown)
  assert.equal(study.setDeep(b1(), null), true);
  assert.equal(study.planOf(b1()).rows.length, 6);
});

test('saveNow: the tracker settles first, and what waits is written at once', async () => {
  // (a minute and a half on page 3 that the reading time still holds)
  const settle = study.track.settle;
  study.track.settle = () => {
    study.track.settle = settle;
    const rec = study.fit(b1());
    rec.secs += 90;
    rec.dwell[2] += 90;
    rec.days[study.today()] = 90;
    study.touch('b1');
    study.tell('time', 'b1');
  };
  told.length = 0;
  study.saveNow();
  assert.deepEqual(told, [['time', 'b1']]);
  assert.equal(study.saveT, 0);
  assert.equal(study.dirty.size, 0);
  const stored = (await db.allRecs()).find((r) => r.id === 'b1');
  assert.equal(stored.secs, 90);
  assert.equal(stored.dwell[2], 90);
  assert.equal(study.bookSecs('b1'), 90);
  assert.equal(study.bookSecs('nobody'), 0);
  assert.equal(study.secsOn(study.today()), 90);
  assert.equal(study.secsBetween(study.today() - 6, study.today()), 90);
  assert.equal(study.pace('b1'), 150);
});

test('a record of a book that is not in the library is not written', async () => {
  study.rec('ghost').secs = 5;
  study.touch('ghost');
  study.saveNow();
  assert.equal((await db.allRecs()).some((r) => r.id === 'ghost'), false);
  assert.equal(study.dirty.has('ghost'), true); // (it waits: the book may be on its way in)
  app.metas.push({ id: 'ghost', title: 'Late', pages: 3, outline: [], shelf: null });
  study.saveNow();
  assert.equal((await db.allRecs()).some((r) => r.id === 'ghost'), true);
  assert.equal(study.dirty.has('ghost'), false);
  await study.bookGone('ghost');
  app.metas = app.metas.filter((m) => m.id !== 'ghost');
  assert.equal((await db.allRecs()).some((r) => r.id === 'ghost'), false);
});

let made;
test('cards: made with a picture, listed, not in the review today, drilled, graded once', async () => {
  told.length = 0;
  assert.equal(await study.addCard({ book: 'b1', front: { t: ' ' }, back: { t: '' } }), null);
  const png = new Blob(['picture'], { type: 'image/png' });
  made = await study.addCard({ book: 'b1', page: 4, front: { t: '' }, back: { t: ' the answer ' }, box: [0.1, 0.2, 0.5, 0.6], pics: { f: { blob: png, w: 800, h: 600 } } });
  assert.match(made.id, /^c/);
  assert.deepEqual([made.front, made.back], [{ t: '', pic: true }, { t: 'the answer', pic: false }]);
  assert.equal(made.day, study.today());
  assert.deepEqual(told, [['cards', 'b1']]);
  assert.equal(study.card(made.id), made);
  assert.deepEqual(study.cardsOf('b1'), [made]);
  const pic = await study.pic(made.id, 'f');
  assert.deepEqual([pic.w, pic.h, pic.blob.type, await pic.blob.text()], [800, 600, 'image/png', 'picture']);
  assert.equal(await study.pic(made.id, 'b'), null);
  assert.deepEqual((await db.allCards()).map((c) => c.id), [made.id]);
  assert.equal(study.removeLabel('b1'), 'Remove it, with its marks and 1 card');
  // made today: not in the review, in a drill
  assert.deepEqual(study.queue(), []);
  assert.equal(study.counts().cards, 0);
  assert.deepEqual(study.queue({ book: 'b1', drill: true }), [made]);
  assert.deepEqual(study.queue({ shelf: 's-1', drill: true }), [made]);
  assert.deepEqual(study.queue({ shelf: '', drill: true }), []);
  assert.deepEqual(study.queue({ book: 'b2', drill: true }), []);
  // a new card: the grade counts; then it is neither new nor due: practice
  assert.equal(study.grade(made, 3).recorded, true);
  assert.equal(made.sched.reps, 1);
  assert.deepEqual(made.log, [[study.today(), 3]]);
  assert.deepEqual(study.grade(made, 1), { recorded: false });
  assert.deepEqual(study.grade({ id: 'nobody' }, 3), { recorded: false });
  await wait(20);
  assert.equal((await db.allCards())[0].sched.reps, 1);
  // tomorrow a second card, made today, joins the review
  const two = await study.addCard({ book: 'b1', page: 5, front: { t: 'q2' }, back: { t: 'a2' } });
  assert.equal(study.removeLabel('b1'), 'Remove it, with its marks and 2 cards');
  assert.equal(study.removeManyLabel(['b1', 'b2']), 'Delete them, with 2 cards');
  assert.equal(study.removeManyLabel(['b2']), 'Delete them');
  const today = study.today();
  study.today = () => today + 1;
  badges.length = 0;
  assert.equal(study.sync(), true);
  assert.deepEqual(study.queue().map((c) => c.id), [two.id]);
  await wait(0);
  assert.deepEqual(badges, ['1']);
  assert.equal(study.sync(), false);
  await wait(0);
  assert.deepEqual(badges, ['1']); // (only when the number changes)
  // Again: it comes back the same day and counts again
  assert.equal(study.grade(two, 1).recorded, true);
  assert.equal(study.counts().cards, 1);
  assert.equal(study.grade(two, 3).recorded, true);
  assert.equal(study.counts().cards, 0);
  await wait(0);
  assert.deepEqual(badges, ['1', null]);
  study.today = () => today;
  study.sync();
});

test('cards: written on, put aside, a picture taken off, thrown away', async () => {
  const live = await study.saveCard({ id: made.id, front: { t: ' What is it? ' }, back: made.back, off: true }, { f: null, b: { blob: new Blob(['b'], { type: 'image/jpeg' }), w: 2, h: 1 } });
  assert.equal(live, made);
  assert.deepEqual([made.front, made.back, made.off], [{ t: 'What is it?', pic: false }, { t: 'the answer', pic: true }, true]);
  assert.equal(made.sched.reps, 1); // (its schedule is not the composer's to change)
  assert.equal(await study.pic(made.id, 'f'), null);
  assert.equal((await study.pic(made.id, 'b')).blob.type, 'image/jpeg');
  assert.equal(study.queue({ book: 'b1', drill: true }).includes(made), false);
  assert.equal(await study.saveCard({ id: 'nobody' }), null);
  await study.saveCard({ id: made.id, off: false });
  assert.deepEqual([made.front.t, made.off, made.back.pic], ['What is it?', false, true]);
  assert.equal(await study.dropCard(made.id), true);
  assert.equal(await study.dropCard(made.id), false);
  assert.equal(study.card(made.id), null);
  assert.equal(await study.pic(made.id, 'b'), null);
  assert.equal((await db.allCards()).some((c) => c.id === made.id), false);
});

test('the day turns while the app is open: the interface is told to look at everything again', () => {
  const today = study.today();
  told.length = 0;
  study.today = () => today + 1;
  heard.window.focus();
  assert.deepEqual(told, [['load', null]]);
  heard.window.focus();
  assert.deepEqual(told, [['load', null]]);
  study.today = () => today + 2;
  study.tell('time', 'b1');
  assert.deepEqual(told, [['load', null], ['load', null], ['time', 'b1']]);
  study.today = () => today + 3;
  document.hidden = true;
  heard.document.visibilitychange();
  assert.equal(told.length, 3);
  document.hidden = false;
  heard.document.visibilitychange();
  assert.deepEqual(told[3], ['load', null]);
  study.today = () => today;
  study.sync();
});

test('a book set anew with other pages: the record follows at the next look', async () => {
  const b2 = app.metas.find((m) => m.id === 'b2');
  const k = study.addOwn(b2, { title: 'Part', from: 5, to: 8 });
  const rec = study.fit(b2);
  rec.dwell.fill(30, 0, 4);
  study.saveNow();
  b2.pages = 16; // (textbook.js: resetBook does this to the meta)
  const rows = study.rows(b2);
  assert.equal(rec.dwell.length, 16);
  assert.equal(db.seenPages(rec.dwell), 8);
  assert.deepEqual(rec.own, [{ k, title: 'Part', from: 9, to: 16 }]);
  assert.deepEqual([rows[0].from, rows[0].to], [9, 16]);
  assert.equal(study.dirty.has('b2'), true);
  study.saveNow();
  assert.equal((await db.allRecs()).find((r) => r.id === 'b2').dwell.length, 16);
  study.removeOwn(b2, k);
});

test('the interface failing does not break a change', () => {
  const was = app.ui.onStudy;
  app.ui.onStudy = () => {
    throw new Error('ui');
  };
  const warn = console.warn;
  console.warn = () => {};
  assert.equal(study.setDue(b1(), key('2.2 Inverses'), study.today() + 3), true);
  console.warn = warn;
  app.ui.onStudy = was;
  assert.equal(study.rec('b1').due[key('2.2 Inverses')], study.today() + 3);
});

test('a backup and back: into another library, under another id, joined to what is there', async () => {
  // what is here now: b1 with a tick, a date, seconds, and one card with a picture
  study.tick(b1(), key('1.1 Elements'), true);
  const c = await study.addCard({ book: 'b1', page: 2, front: { t: 'front' }, back: { t: '' }, pics: { b: { blob: new Blob(['back picture'], { type: 'image/png' }), w: 30, h: 20 } } });
  study.saveNow();
  const files = await db.studyOut(['b1', 'b2']);
  assert.deepEqual(files.map((f) => f.name), ['study.json', `cards/${c.id}-b.png`]);
  assert.ok(files.every((f) => f.title === ''));
  const json = JSON.parse(await files[0].blob.text());
  assert.deepEqual(json.books.map((r) => r.id), ['b1']);
  assert.ok(Array.isArray(json.books[0].dwell));
  const parts = new Map(files.map((f) => [f.name, f.blob]));

  // where nothing could be read when the app began, and now it can: what was kept is in it, with what came since
  const own = study.rec('b1');
  const since = { kept: false, owed: new Map(), cards: new Map([['new', { ...c, id: 'new', front: { t: 'since' }, back: { t: 'then' } }]]), recs: new Map([['b1', { ...db.newRec('b1'), done: { later: own.done[key('1.1 Elements')] }, days: { 7: 30 }, secs: 30 }]]) };
  const whole = await db.studyOut(['b1', 'b2'], since);
  const joined = JSON.parse(await whole[0].blob.text());
  assert.deepEqual(joined.cards.map((x) => x.id).sort(), [...json.cards.map((x) => x.id), 'new'].sort());
  assert.deepEqual(Object.keys(joined.books[0].done).sort(), [...Object.keys(json.books[0].done), 'later'].sort());
  assert.deepEqual([joined.books[0].days[7], whole.short], [30, undefined]);

  // the same backup brought back into the library it came from: nothing new
  const before = JSON.stringify(json.books[0].done);
  assert.equal(await study.takeBack(parts, new Map([['b1', b1()]])), 'taken');
  assert.equal(JSON.stringify(study.rec('b1').done), before);
  assert.equal(study.cardsOf('b1').length, 2);

  // … and into one where the book has another id, and something of its own
  app.metas.push({ id: 'x9', title: 'Algebra again', pages: 20, outline: outline(), shelf: null });
  const x9 = app.metas[app.metas.length - 1];
  study.tick(x9, key('2 Maps'), true);
  const live = study.rec('x9');
  told.length = 0;
  assert.equal(await study.takeBack(parts, new Map([['b1', x9]])), 'taken');
  assert.equal(study.rec('x9'), live); // (the same object as before: whoever holds it sees what came)
  assert.equal(key('1.1 Elements') in live.done, true);
  assert.equal(key('2 Maps') in live.done, true);
  assert.equal(live.secs, 90);
  assert.deepEqual(told, [['load', null]]);
  const theirs = study.cardsOf('x9');
  assert.equal(theirs.length, 0); // (the cards are here already, under their ids: as they are here)
  // a library that has neither
  for (const card of study.cardsOf('b1')) await study.dropCard(card.id);
  assert.equal(await study.takeBack(parts, new Map([['b1', x9]])), 'taken');
  const came = study.cardsOf('x9');
  assert.equal(came.length, 2); // (the card made here, and the one left from the test before)
  assert.ok(came.every((k) => k.book === 'x9'));
  assert.equal(came.find((k) => k.id === c.id).back.pic, true);
  const pic = await study.pic(c.id, 'b');
  assert.deepEqual([pic.w, pic.h, await pic.blob.text()], [30, 20, 'back picture']);
  const stored = await db.allOut();
  assert.equal(stored.cards.filter((k) => k.book === 'x9').length, came.length);
  assert.equal(stored.recs.find((r) => r.id === 'x9').secs, 90);
  // an old backup (no study.json), no books, rubbish
  assert.equal(await study.takeBack(new Map(), new Map([['b1', x9]])), 'none');
  assert.equal(await study.takeBack(parts, new Map()), 'none');
  const warn = console.warn;
  console.warn = () => {};
  assert.equal(await study.takeBack(new Map([['study.json', new Blob(['{{'])]]), new Map([['b1', x9]])), 'unread');
  console.warn = warn;
});

test('a book is removed: its record, cards and pictures are gone, from memory and from the database', async () => {
  const had = study.cardsOf('x9').map((c) => c.id);
  assert.ok(had.length > 0);
  await study.bookGone('x9');
  app.metas = app.metas.filter((m) => m.id !== 'x9');
  study.libraryChanged();
  assert.equal(study.recs.has('x9'), false);
  assert.deepEqual(study.cardsOf('x9'), []);
  const all = await db.allOut();
  assert.equal(all.recs.some((r) => r.id === 'x9'), false);
  assert.equal(all.cards.some((c) => c.book === 'x9'), false);
  assert.equal(all.pics.some((p) => had.includes(p.card)), false);
  assert.equal(all.recs.some((r) => r.id === 'b1'), true);
  assert.deepEqual(await db.studyOut(['x9']), []);
});

test('cards of a book that is not in the library are not asked and not counted', async () => {
  const c = await study.addCard({ book: 'gone', front: { t: 'q' }, back: { t: 'a' } });
  const today = study.today();
  study.today = () => today + 1;
  assert.deepEqual(study.queue(), []);
  assert.deepEqual(study.queue({ drill: true }).filter((k) => k.book === 'gone'), []);
  study.today = () => today;
  await study.dropCard(c.id);
});

test('every transaction named its stores, and every write asked for readwrite', () => {
  const shapes = new Set(fake.txs.map((t) => `${t.mode}:${t.names.join(',')}`));
  assert.deepEqual([...shapes].sort(), ['readonly:books', 'readonly:books,cards,pics', 'readonly:cards', 'readonly:pics', 'readwrite:books', 'readwrite:books,cards,pics', 'readwrite:cards,pics']);
  // one connection for everything, and one for each time a picture went in (js/idb.js: alone), closed again
  const files = fake.txs.filter((t) => t.file).length;
  assert.ok(files > 0);
  assert.deepEqual([fake.opens, fake.closes], [1 + files, files]);
});
