// … and after the app was quit and started again; then two days later.
const m = await book('fixture-outline.pdf');
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const rec = app.study.rec(m.id);
same('the ticks, the dates and the part are still there', [Object.keys(rec.done).length, Object.keys(rec.due).length > 4, rec.own.length], [5, true, 1]);
h.log('counts today', app.study.counts(), 'badge', await h.native('badge'));
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(600);
const c = app.study.counts();
h.check('two days on the ticked parts are asked for', c.recalls >= 2, c);
h.log('badge', await h.native('badge'));
ui.studyToggle();
await h.sleep(900);
await h.snap('two-days-on', { scale: 1 });
h.log(words('#panel-body'));
