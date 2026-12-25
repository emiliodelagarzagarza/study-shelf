// A tick pressed by mistake, and a grade or an answer given by mistake: the way back (js/study/study.js: tick, ungrade,
// unanswerRecall; db.js: takeOff, putBack).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { world, makeApp } from './fake/world.mjs';

world({ native: false });
const { Study } = await import('../../js/study/study.js');
const { app, told } = makeApp();
const study = new Study(app);
after(() => [study.turnT, study.againT, study.saveT].forEach(clearTimeout));
const b1 = () => app.metas[0];
const key = (title) => study.rows(b1()).find((r) => r.title === title).k;
const press = (title, on) => study.tick(b1(), key(title), on);
const rec = () => study.rec('b1');
const now = () => structuredClone([rec().done, rec().recall]);
const DAY = study.today();
const goTo = (n) => (study.today = () => DAY + n);

beforeEach(async () => {
  await study.init();
  rec().done = {};
  rec().recall = {};
  study.off.clear();
  study.flip = null;
  goTo(0);
});

/** Both sections of chapter 1 read a day apart, each recalled once: what a stray press must not cost. */
const twoRead = () => {
  press('1.1 Elements', true);
  goTo(1);
  press('1.2 Subsets', true);
  goTo(3);
  for (const x of study.recallsDue()) study.answerRecall(x.meta, x.row.k, 'got');
  goTo(5);
  assert.equal(Object.keys(rec().recall).length, 2);
  return now();
};

test('a stray press on a chapter: pressed again, every day and every recall is back, and nothing is added', () => {
  const was = twoRead();
  press('1 Sets', false);
  assert.deepEqual(now(), [{}, {}]);
  press('1 Sets', true);
  assert.deepEqual(now(), was);
  // and once more: the third press takes it away, the fourth brings it back
  press('1 Sets', false);
  assert.deepEqual(now(), [{}, {}]);
  press('1 Sets', true);
  assert.deepEqual(now(), was);
});

test('a stray tick on a chapter that is read in part: taken away again, the part that was read still is', () => {
  press('1.1 Elements', true);
  const was = now();
  goTo(1);
  press('1 Sets', true);
  assert.equal(Object.keys(rec().done).length, 3);
  press('1 Sets', false);
  assert.deepEqual(now(), was);
});

test('a stray press on a chapter: its sections ticked again one by one have their days and recalls back', () => {
  const was = twoRead();
  press('1 Sets', false);
  press('1.2 Subsets', true);
  assert.deepEqual(now(), [{ [key('1.2 Subsets')]: was[0][key('1.2 Subsets')] }, { [key('1.2 Subsets')]: was[1][key('1.2 Subsets')] }]);
  press('1.1 Elements', true);
  assert.deepEqual(now(), was);
});

test('… also when another part was ticked in between', () => {
  const was = twoRead();
  press('1 Sets', false);
  press('2 Maps', true);
  press('1 Sets', true);
  const [done, recall] = now();
  for (const k of Object.keys(was[0])) assert.equal(done[k], was[0][k]);
  for (const k of Object.keys(was[1])) assert.deepEqual(recall[k], was[1][k]);
  assert.equal(key('1 Sets') in recall, false); // (its sections are asked for, as before)
  assert.equal(key('1 Sets') in done, false);
  assert.deepEqual(recall[key('2 Maps')], { t0: DAY + 5, step: 0, due: DAY + 7, done: false });
});

test('a chapter ticked as a whole: one section off and on again, another tick between, and the chapter is asked for when it was', () => {
  press('2 Maps', true);
  goTo(2);
  study.answerRecall(b1(), key('2 Maps'), 'got');
  const was = now();
  press('2.1 Images', false);
  assert.deepEqual(Object.keys(rec().recall), []);
  press('1.1 Elements', true);
  press('2.1 Images', true);
  const [done, recall] = now();
  for (const k of Object.keys(was[0])) assert.equal(done[k], was[0][k]);
  assert.deepEqual(recall[key('2 Maps')], was[1][key('2 Maps')]);
  assert.equal(key('2.1 Images') in recall, false);
});

test('what is read for the first time is asked for, whatever else comes back with it', () => {
  press('1.1 Elements', true);
  goTo(4);
  press('1.1 Elements', false);
  press('2 Maps', true); // (so that it is not the same press once more)
  press('1 Sets', true);
  const [done, recall] = now();
  assert.equal(done[key('1.1 Elements')], DAY);
  assert.equal(done[key('1.2 Subsets')], DAY + 4);
  assert.deepEqual(recall[key('1 Sets')], { t0: DAY + 4, step: 0, due: DAY + 6, done: false });
});

test('the next day a tick is a new one', () => {
  twoRead();
  press('1 Sets', false);
  goTo(6);
  press('1 Sets', true);
  const [done, recall] = now();
  assert.deepEqual(Object.values(done), [DAY + 6, DAY + 6, DAY + 6]);
  assert.deepEqual(recall, { [key('1 Sets')]: { t0: DAY + 6, step: 0, due: DAY + 8, done: false } });
});

test('a recall answered in between is not undone by a tick', () => {
  press('1 Sets', true);
  press('2 Maps', true);
  goTo(2);
  press('2 Maps', false);
  study.answerRecall(b1(), key('1 Sets'), 'got');
  const step = rec().recall[key('1 Sets')];
  assert.equal(step.step, 1);
  press('2 Maps', true);
  assert.deepEqual(rec().recall[key('1 Sets')], step);
  assert.equal(rec().recall[key('2 Maps')].due, DAY + 2); // (due today, as it was)
});

test('a wrong grade is taken back: schedule and log are as before, and the card can be graded again', async () => {
  const card = await study.addCard({ book: 'b1', page: 2, front: { t: 'q' }, back: { t: 'a' } });
  goTo(1);
  const before = structuredClone([card.sched, card.log]);
  const got = study.grade(card, 4);
  assert.equal(got.recorded, true);
  assert.notDeepEqual([card.sched, card.log], before);
  assert.equal(study.grade(card, 3).recorded, false); // (graded today already: practice)
  assert.equal(study.ungrade(card.id, got.was), true);
  assert.deepEqual([card.sched, card.log], before);
  told.length = 0;
  assert.equal(study.grade(card, 3).recorded, true);
  assert.deepEqual(told, [['cards', 'b1']]);
  await study.dropCard(card.id);
  assert.equal(study.ungrade(card.id, got.was), false);
});

test('a wrong answer to a recall is taken back', () => {
  press('2 Maps', true);
  goTo(2);
  const [{ meta, row, state }] = study.recallsDue();
  const was = structuredClone(state);
  study.answerRecall(meta, row.k, 'lost');
  assert.deepEqual(study.recallsDue(), []);
  assert.equal(study.unanswerRecall(meta, row.k, state), true);
  assert.deepEqual(rec().recall[row.k], was);
  assert.equal(study.recallsDue().length, 1);
  press('2 Maps', false);
  assert.equal(study.unanswerRecall(meta, row.k, state), false); // (no longer read)
});
