// timeout 120
// A book of 1,500 pages with 30 chapters and 1,230 entries in its outline: all of them are there, and the list stays quick.
const t0 = performance.now();
const m = await book('big.pdf');
h.log(`imported in ${Math.round(performance.now() - t0)} ms`);
same('the whole outline is kept', [m.outline.length, m.outline.filter((o) => o.depth === 0).length, m.outline[m.outline.length - 1].title], [1230, 30, '30.8.4 Part']);
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const rows = s.rows(m);
same('and all of it is in the list', [rows.length, rows.filter((r) => r.depth === 0).length], [1230, 30]);
await read('big.pdf', 1480);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 8000, 'the list');
await h.sleep(500);
same('it shows chapters by itself, all thirty', $$('.pl-row').length, 30);
h.check('and the last one is where you are', $$('.pl-row')[29].classList.contains('here'), words('.pl-row.here'));
/** The longest the page stood still while `go` was at work and half a second after. */
const stall = async (go) => {
  let last = performance.now();
  let worst = 0;
  let on = true;
  const beat = () => {
    const now = performance.now();
    worst = Math.max(worst, now - last);
    last = now;
    if (on) setTimeout(beat, 0);
  };
  beat();
  await go();
  await h.sleep(500);
  on = false;
  return Math.round(worst);
};
const all = await stall(() => press('[data-deep="3"]'));
same('everything: 1,230 rows', $$('.pl-row').length, 1230);
await h.snap('everything', { scale: 0.7 });
const tick = await stall(() => press($$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith('30 ')).querySelector('.pl-tick')));
same('the last chapter is ticked, with all that is in it', $$('.pl-row.pl-done').length, 41);
s.planDates(m, s.today() + 60);
await h.sleep(300);
const dated = Object.keys(s.rec(m.id).due).length;
const turn = await stall(() => (reader.goToPage(700), still()));
const tickDated = await stall(() => press($$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith('29 ')).querySelector('.pl-tick')));
h.log(`the page stood still for: all rows ${all} ms, a tick ${tick} ms, a turn ${turn} ms, a tick with ${dated} dates ${tickDated} ms`);
h.check('a tick takes no time you would notice', tick < 250 && tickDated < 250, `${tick} and ${tickDated} ms`);
await press('[data-deep="0"]');
await h.sleep(300);
await h.snap('chapters', { scale: 0.7 });
h.log('sum:', words('#pl-sum'));
// (what the PDF calls its pages is not said in it: what is printed on them is read once it is open)
await h.waitFor(() => reader.meta.nums, 60000, 'the numbers printed on the pages');
h.check('the pages are called by what is printed on them', reader.pageName(700) === '700', reader.pageName(700));

// ---- the same book as the original Folio kept it, with the first 400 entries of its outline: opened once, it has them all
await shut();
const store = await import('/js/store.js');
const old = app.metas.find((x) => x.id === m.id); // (the record the app has: it is the same one for as long as it runs)
old.outline = old.outline.slice(0, 400);
await store.putBook(old);
await app.loadLibrary();
await h.sleep(300);
same('a book from before has only part of its chapters in the list', s.rows(app.metas.find((x) => x.id === m.id)).filter((r) => r.depth === 0).length, 10);
await read('big.pdf', 3);
await h.waitFor(() => reader.meta.outline.length > 400, 20000, 'the outline to be read').catch(() => {});
same('… and once it has been opened, all of them', s.rows(reader.meta).filter((r) => r.depth === 0).length, 30);
await shut();
same('… for good', (await store.listBooks()).find((x) => x.id === m.id).outline.length, 1230);
