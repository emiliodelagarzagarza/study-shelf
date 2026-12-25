// timeout 80
// Reading time: counted from what is touched; a long gap counts a minute; it is kept by page, part and day.
const m = await read('fixture-outline.pdf', 12);
const secs = () => app.study.bookSecs(m.id);
await h.mouse('move', 640, 300);
await h.key('ArrowRight'); // (a touch: the clock runs)
await still();
const t0 = secs();
later(0, 3 / 60); // three minutes over pages 14 and 15
await h.key('ArrowRight');
await still();
await h.sleep(200);
near('three minutes read are three minutes', secs() - t0, 180, 6);
const t1 = secs();
later(0, 40 / 60); // forty minutes away from the desk
await h.key('ArrowRight');
await still();
await h.sleep(200);
near('forty minutes away count one', secs() - t1, 60, 6);
app.study.track.closed ? null : null;
const rec = app.study.rec(m.id);
h.check('pages 14 and 15 were seen, 2 was not', rec.dwell[13] >= 20 && rec.dwell[14] >= 20 && rec.dwell[1] === 0, [...rec.dwell].slice(10, 20));
ui.openBook('plan');
await h.sleep(700);
h.log('head:', words('#pl-sum'), '|', words('#pl-time'));
await h.snap('chapters', { scale: 1 });
const row = (t) => $$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith(t));
h.check('the time stands beside the part it was read in', /3 min|4 min/.test(words(row('2.2').querySelector('small'))), words(row('2.2')));
ui.closePanel();
// the window goes away: what has run is kept at once
await h.sleep(500);
app.saveNow();
await h.sleep(500);
const [kept] = await stored('folio-study', 'books');
near('kept on disk', kept.secs, secs(), 2);
