// timeout 80
// … the next day: they are due, and are reviewed with the keyboard alone.
await h.waitFor(() => app.study.loaded, 5000, 'the records');
same('all three are there after a restart', app.study.cards.size, 3);
later(1);
window.dispatchEvent(new Event('focus'));
await h.sleep(600);
same('all three are due the day after', app.study.counts().cards, 3);
same('and the Dock says so', ((await h.native('badge')) || {}).badge, '3');
await h.key('s');
await h.sleep(800);
h.check('s opens the Study panel', shown('#panel') && ui.panelMode === 'study');
await h.snap('study', { scale: 0.7 });
await press('#sy-today [data-act="review"], #sy-today .btn.main');
await h.sleep(500);
h.check('the review is up', ui.reviewing && shown('#review'));
await h.snap('question', { scale: 1 });
const grades = [];
for (let i = 0; i < 6 && ui.review && ui.review.at; i++) {
  h.check(`card ${i + 1}: the answer is hidden`, !shown('.rv-back'));
  await h.key(' ');
  await h.sleep(250);
  h.check(`card ${i + 1}: Space shows it`, shown('.rv-back'));
  if (i === 0) h.log('foot:', words('#rv-foot'));
  if (i === 0 || $('.rv-pic')) await h.snap(`answer-${i + 1}`, { scale: 1 });
  const g = i === 0 ? '1' : '3';
  grades.push([ui.review.at, g]);
  await h.key(g);
  await h.sleep(350);
}
h.log('graded', JSON.stringify(grades));
same('the one graded Again came back in the same sitting', grades.length, 4);
await h.snap('end', { scale: 1 });
h.log('end:', words('#rv-body'));
await h.key('Escape');
await h.sleep(500);
h.check('Esc leaves', !ui.reviewing && !shown('#review'));
same('nothing is left for today', app.study.counts().cards, 0);
same('the Dock is clear', ((await h.native('badge')) || {}).badge, null);
await h.sleep(500);
const kept = await stored('folio-study', 'cards');
h.log('schedules', JSON.stringify(kept.map((c) => [c.sched.reps, c.sched.lapses, c.sched.due - app.study.today(), c.log])));
h.check('every grade is on disk', kept.every((c) => c.sched.reps >= 1 && c.log.length >= 1));
