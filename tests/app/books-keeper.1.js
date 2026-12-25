// timeout 90
// WebKit keeps the databases in a process of its own. It ends under the running app (js/idb.js): what is being written at that
// moment, and everything done from then on, is kept all the same.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const m = await read('fixture-outline.pdf', 12);
await s.addCard({ book: m.id, page: 12, front: { t: 'before' }, back: { t: 'a' } });
reader.toggleBookmark();
await h.sleep(500);
const store = await import('/js/store.js');
const errors = [];
let sent = 0;
let done = 0;
const go = { on: true };
// writes all the while, so that some fall into the moment in which the process is gone and nobody knows yet
const busy = (async () => {
  while (go.on) {
    const n = ++sent;
    store.putMarks(m.id, 40, [{ n, t: 'pen', c: '#000', w: 1, p: [0.1, 0.1, 0.2, 0.2] }]).then(() => done++, (e) => errors.push(`${n}: ${e && e.name}: ${e && e.message}`));
    await h.sleep(20);
  }
})();
await h.sleep(500);
await h.native('loseStorage');
await h.sleep(3000);
go.on = false;
await busy;
await h.waitFor(() => done + errors.length === sent, 15000, 'the writes to be answered').catch(() => {});
h.log(`writes: ${sent} asked for, ${done} done, ${errors.length} failed`, errors.slice(0, 4).join(' | '));
h.check('every write was done', done === sent, [sent, done, errors.length]);
// going on as if nothing had happened
await store.putMarks(m.id, 40, []);
reader.goToPage(16);
await still();
await h.sleep(900);
reader.toggleBookmark();
await h.sleep(300);
const words16 = (await textOf(16)).split(' ').slice(12, 16).join(' ');
await pickUp(16, words16);
await press('#picked [data-act="card"]');
await h.type('after');
await h.key('Enter', { meta: true });
await h.waitFor(() => s.cards.size === 2, 4000, 'the second card');
await still();
await h.key('x');
await h.sleep(250);
const a = onPage(16, 0.1, 0.1);
const b = onPage(16, 0.92, 0.36);
await h.drag(a.x, a.y, b.x, b.y);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the snip');
await h.type('with a picture');
await h.key('Enter', { meta: true });
await h.waitFor(() => s.cards.size === 3, 4000, 'the third card');
await still();
await pickUp(17, (await textOf(17)).split(' ').slice(12, 16).join(' '));
await press('#picked [data-mark="yellow"]');
await h.sleep(600);
s.tick(m, s.rows(m)[1].k, true);
s.setDue(m, s.rows(m)[5].k, s.today() + 4);
h.check('the Study panel has nothing to complain of', s.safe, [s.kept, s.stuck, s.owed.size]);
await shut();
await book('article.pdf');
h.check('a new book goes in', app.metas.length === 2, app.metas.map((x) => x.fileName));
await h.sleep(900);
ui.openSettings();
await h.sleep(500);
await press('#st-save');
const path = await h.savedFile(/\.(zip|folio)$/i, 60000).catch((e) => String(e));
h.check('a backup can be made', /zip$/.test(path), path);
h.log('toast', words('#toast'));
localStorage.setItem('test.lost', JSON.stringify({ id: m.id, spread: app.metas.find((x) => x.id === m.id).spread, bookmarks: app.metas.find((x) => x.id === m.id).bookmarks }));
