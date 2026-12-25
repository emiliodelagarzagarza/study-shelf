// timeout 90
// When this computer has no room left: nothing pretends to be kept, the Study panel says so, and what was typed is not lost.
const m = await read('fixture-outline.pdf', 12);
const put = IDBObjectStore.prototype.put;
let full = true;
let refused = 0;
IDBObjectStore.prototype.put = function (...a) {
  if (full && this.transaction.db.name === 'folio-study') {
    refused++;
    throw new DOMException('no room left', 'QuotaExceededError');
  }
  return put.apply(this, a);
};
// a card that cannot be written: the toast says so, and it is there all the same while the app is open
await pickUp(13, 'the average over many runs');
await press('#picked [data-act="card"]');
await h.sleep(300);
await h.type('A question');
await h.key('Enter', { meta: true });
const said = await h.waitFor(() => /Could not save/.test(words('#toast')), 4000, 'the toast').then(() => words('#toast'), () => `it says: ${words('#toast')}`);
h.check('a card that cannot be kept: the toast says so', said === 'Could not save the card' && refused > 0, `${said}, ${refused} writes refused`);
h.check('… and what was typed is there still', app.study.cardsOf(m.id).length === 1 && app.study.cardsOf(m.id)[0].front.t === 'A question', app.study.cardsOf(m.id).map((c) => c.front.t));
await h.snap('no-room-card', { scale: 1 });
// the record of a book: a tick
app.study.tick(m, app.study.rows(m)[0].k, true);
await h.sleep(1500);
await shut();
await press('#study-btn');
await h.waitFor(() => shown('#sy-today'), 4000, 'the Study panel');
await h.sleep(300);
h.check('the Study panel says that nothing is kept', shown('.sy-lost'), words('.sy-lost'));
h.check('… and that Folio keeps trying, not that it is to be quit: what waits would be lost', /keeps trying/.test(words('.sy-lost')) && !/open it again/.test(words('.sy-lost')), words('.sy-lost'));
await h.snap('no-room-panel', { scale: 1 });
// room again
full = false;
const parts = app.study.rows(m).filter((r) => r.depth === 0);
app.study.tick(m, parts[parts.length - 1].k, true);
await h.waitFor(() => !shown('.sy-lost'), 8000, 'the line to go').then(() => h.check('with room again the line goes', true), (e) => h.check('with room again the line goes', false, String(e)));
IDBObjectStore.prototype.put = put;
await h.sleep(400);
const disk = await new Promise((ok, no) => {
  const r = indexedDB.open('folio-study');
  r.onsuccess = () => {
    const t = r.result.transaction(['books', 'cards']);
    const rec = t.objectStore('books').get(m.id);
    const cards = t.objectStore('cards').getAll();
    t.oncomplete = () => ok({ rec: rec.result, cards: cards.result });
    t.onerror = no;
  };
  r.onerror = no;
});
same('… and both ticks are on the disk', Object.keys((disk.rec && disk.rec.done) || {}), Object.keys(app.study.rec(m.id).done));
same('… and so is the card', disk.cards.map((c) => c.front.t), ['A question']);

// ---- the records could not even be read when Folio started: only the next start can do that, and that is what is said
app.study.kept = false;
app.study.say('load', null);
await h.sleep(400);
h.check('records that could not be read: the panel says to open Folio again', /could not be opened/.test(words('.sy-lost')) && /open it again/.test(words('.sy-lost')), words('.sy-lost'));
h.check('… and so does the message', /could not be opened/.test(words('#toast')) && !/keeps trying/.test(words('#toast')), words('#toast'));
app.study.kept = true;
