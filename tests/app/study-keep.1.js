// timeout 100
// Keeping: a backup holds everything about studying and gives it back; a book removed takes its records along.
// (a second book: into an empty library a backup brings its settings too, and the page starts afresh)
await book('pset.pdf');
const m = await read('fixture-outline.pdf', 12);
await pickUp(13, 'the average over many runs');
await press('#picked [data-act="card"]');
await h.sleep(300);
await h.type('A question');
await h.key('Enter', { meta: true });
await h.waitFor(() => app.study.cards.size === 1, 4000, 'the card');
await h.sleep(300);
await h.key('x');
await h.sleep(200);
const a = onPage(12, 0.1, 0.1);
const b = onPage(12, 0.92, 0.36);
await h.drag(a.x, a.y, b.x, b.y);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the snip');
await h.type('A question about a picture');
await h.key('Enter', { meta: true });
await h.waitFor(() => app.study.cards.size === 2, 4000, 'the second card');
const rows = app.study.rows(m);
app.study.tick(m, rows[0].k, true);
app.study.setDue(m, rows[5].k, app.study.today() + 4);
app.study.addOwn(m, { title: 'Mine', from: 3, to: 9 });
app.study.setting('idle', 10);
const card = [...app.study.cards.values()].find((c) => c.back.pic);
const pic = await app.study.pic(card.id, 'b');
const sum = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
const was = { pic: await sum(pic.blob), done: Object.keys(app.study.rec(m.id).done).length, own: app.study.rec(m.id).own.length, due: Object.values(app.study.rec(m.id).due) };
localStorage.setItem('zz.test.was', JSON.stringify(was));
await shut();
await h.sleep(500);
// the backup, through the button a person presses
ui.openSettings();
await h.sleep(500);
await press('#st-save');
const path = await h.savedFile(/\.(zip|folio)$/i, 30000);
h.log('backup', path);
localStorage.setItem('zz.test.path', path);
await h.sleep(300);
ui.closePanel();
// the book goes, and everything about it
ui.openDetails(app.metas.find((x) => x.id === m.id));
await h.sleep(500);
await press('#panel [data-tab="book"]');
await h.sleep(300);
await press('#panel [data-act="remove"]');
await h.sleep(300);
h.log('the bin says:', $('#panel [data-act="remove-yes"]').getAttribute('aria-label'));
h.check('the bin says the cards go too', /2 cards/.test($('#panel [data-act="remove-yes"]').getAttribute('aria-label')));
await press('#panel [data-act="remove-yes"]');
await h.waitFor(() => app.metas.length === 1, 9000, 'the book to go');
await h.sleep(600);
same('nothing of it is left on disk', [(await stored('folio-study', 'books')).length, (await stored('folio-study', 'cards')).length, (await stored('folio-study', 'pics')).length], [0, 0, 0]);
same('nor in memory', [app.study.recs.size, app.study.cards.size], [0, 0]);
// brought back
await h.native('openFiles', { paths: [path] });
await h.waitFor(() => app.metas.length === 2 && app.study.cards.size === 2, 30000, 'the backup to come back');
await h.sleep(1200);
const back = app.metas.find((x) => x.fileName === 'fixture-outline.pdf');
const rec = app.study.rec(back.id);
const c2 = [...app.study.cards.values()].find((c) => c.back.pic);
const p2 = c2 && (await app.study.pic(c2.id, 'b'));
same('all of it is back', { pic: p2 && (await sum(p2.blob)), done: Object.keys(rec.done).length, own: rec.own.length, due: Object.values(rec.due) }, was);
// once more: nothing is doubled
await h.native('openFiles', { paths: [path] });
await h.sleep(3000);
same('brought back twice, nothing is doubled', [app.metas.length, app.study.cards.size, app.study.rec(back.id).own.length], [2, 2, 1]);
await h.sleep(600);
