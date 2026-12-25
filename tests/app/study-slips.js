// timeout 110
// Slips in the review: a wrong key, a double click, and ⌘Enter after the field was left with Esc.
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const s = app.study;
const m = await book('fixture-outline.pdf');
const cards = [];
for (let i = 1; i <= 4; i++) cards.push(await s.addCard({ book: m.id, page: i + 2, front: { t: `Question ${i}` }, back: { t: `Answer ${i}` } }));
const part = s.rows(m).find((r) => r.title.startsWith('2.1'));
s.tick(m, part.k, true);
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(400);
same('four cards and one chapter are due', [s.counts().cards, s.counts().recalls], [4, 1]);

// ---- cards: the wrong key
ui.openReview({ kind: 'cards' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the first card');
const left = () => words('#rv-left');
const asked = () => words('#rv-body .rv-text');
h.check('nothing to take back at first', !shown('#rv-undo'));
await h.key('z');
await h.sleep(150);
same('and z does nothing then', left(), '4 left');
const first = s.card(ui.review.at);
const before = JSON.stringify([first.sched, first.log]);
const q = asked();
await h.key(' ');
await h.sleep(150);
await h.key('4');
await h.sleep(300);
h.check('the wrong key was taken for a grade', JSON.stringify([first.sched, first.log]) !== before && asked() !== q && left() === '3 left', left());
h.check('now there is something to take back', shown('#rv-undo'));
await h.snap('after-the-wrong-key', { scale: 0.8 });
await h.key('z');
await h.sleep(300);
same('z: the same card is there again', [asked(), left()], [q, '4 left']);
h.check('with its answer to be seen', shown('.rv-back'));
same('its schedule is as it was', JSON.stringify([first.sched, first.log]), before);
await h.snap('taken-back', { scale: 0.8 });
await h.key('1');
await h.sleep(300);
same('graded Again now', [first.sched.reps, first.log.length, left()], [1, 1, '4 left']);

// two grades back, the second with ⌘Z and the button; the one graded Again is not asked twice then
const second = ui.review.at;
await h.key(' ');
await h.sleep(150);
await h.key('3');
await h.sleep(300);
await press('#rv-undo');
await h.sleep(300);
same('the button takes back the last one', [ui.review.at, left()], [second, '4 left']);
await h.key('z', { meta: true });
await h.sleep(300);
same('⌘Z the one before it', [ui.review.at, left(), JSON.stringify([first.sched, first.log])], [first.id, '4 left', before]);
h.check('and there is none before that', !shown('#rv-undo'));

// ---- a double click on the button that shows the answer is no grade
await press('[data-act="rv-show"]').catch(() => {}); // (its answer is to be seen already)
await h.key('3');
await h.sleep(300);
const third = ui.review.at;
const b = h.center('[data-act="rv-show"]');
await h.click(b.x, b.y);
await h.click(b.x, b.y, { clickCount: 2 });
await h.sleep(300);
h.check('a double click on “Show the answer” shows it and grades nothing', ui.review.at === third && ui.review.shown && s.card(third).log.length === 0, `${asked()}, ${left()}, log ${JSON.stringify(s.card(third).log)}`);
for (let i = 0; i < 6 && ui.review && ui.review.at; i++) {
  if (!ui.review.shown) await h.key(' ');
  await h.sleep(120);
  await h.key('3');
  await h.sleep(250);
}
same('the numbers at the end count each card once', words('.rv-line'), '4 cards');
await h.key('z');
await h.sleep(300);
h.check('the last one can be taken back from the end', !!ui.review.at && ui.review.shown && left() === '1 left', left());
await h.key('3');
await h.sleep(300);
same('… and graded again', words('.rv-line'), '4 cards');
await h.key('Escape');
await h.sleep(400);
same('nothing is left for today', s.counts().cards, 0);

// ---- a chapter told back
ui.openReview({ kind: 'recall' });
await h.waitFor(() => document.activeElement === $('#rv-told'), 4000, 'the field');
await h.type('Pivots and halves');
await h.key('Escape');
await h.sleep(200);
h.check('Esc leaves the field, not the review', ui.reviewing && document.activeElement !== $('#rv-told'));
await h.key('Enter', { meta: true });
await h.waitFor(() => shown('#rv-cues'), 4000, 'what was in it, by ⌘Enter after Esc').catch(() => {});
h.check('⌘Enter goes on after Esc as well', shown('#rv-cues'));
const state = JSON.stringify(s.rec(m.id).recall[part.k]);
await h.key('3');
await h.sleep(300);
h.check('the wrong answer is said to come back', shown('.rv-said') && JSON.stringify(s.rec(m.id).recall[part.k]) !== state, words('.rv-said'));
await h.key('z');
await h.sleep(300);
same('z takes it back, and what was written still stands there', [JSON.stringify(s.rec(m.id).recall[part.k]), $('#rv-told').value, $$('#rv-foot [data-act="rv-told"]').length], [state, 'Pivots and halves', 3]);
await h.snap('recall-taken-back', { scale: 0.8 });
await h.key('1');
await h.sleep(300);
await h.key(' ');
await h.sleep(300);
same('the end counts one', words('.rv-line'), '1 chapter: 1 got');
await h.key('z');
await h.waitFor(() => shown('#rv-cues'), 4000, 'the chapter again, from the end');
same('from the end it is there again, with what was in it', [JSON.stringify(s.rec(m.id).recall[part.k]), left()], [state, '1 left']);
await h.key('Escape');
await h.sleep(400);
same('left like that, it is still to be told back', s.counts().recalls, 1);

// ---- a double click on “Show what was in it”
ui.openReview({ kind: 'recall' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the chapter');
await h.sleep(200);
const c = h.center('[data-act="rv-show"]');
await h.click(c.x, c.y);
await h.click(c.x, c.y, { clickCount: 2 });
await h.sleep(300);
same('a double click there is no answer', JSON.stringify(s.rec(m.id).recall[part.k]), state);
await h.key('Escape');
