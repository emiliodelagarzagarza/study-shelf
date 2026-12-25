// timeout 120
// provokes could not load
// Pictures on cards and WebKit's storage process, which holds every file of the page's and may end at any moment:
// while a backup's pictures are being read in, while a card is opened, and in the middle of several things being written.
const s = app.study;
const store = await import('/js/store.js');
const { makeBackup } = await import('/js/backup.js');
await h.waitFor(() => s.loaded, 5000, 'the records');
const m = await read('fixture-outline.pdf', 5);
const box = [0.05, 0.05, 0.95, 0.6];
const f = await reader.snipPicture(5, box);
const b = await reader.snipPicture(6, box);
await shut();
const lose = async () => {
  await h.native('loseStorage');
  await h.sleep(120);
};
const after = (promise, ms) => Promise.race([Promise.resolve(promise).then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) })), h.sleep(ms).then(() => 'too late')]);
const hash = async (x) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await x.arrayBuffer()))].slice(0, 6).join('.');
const [F, B] = [await hash(new Blob([f.bytes])), await hash(new Blob([b.bytes]))];
const pics = async (id) => {
  const out = {};
  for (const p of (await stored('folio-study', 'pics')).filter((x) => x.card === id)) out[p.id.slice(-1)] = await hash(p.blob);
  return out;
};
const get0 = Blob.prototype.arrayBuffer;

// ---------------------------------------------------------------- a card is opened, and the process ends between its record and its pictures
for (const [act, sel, want] of [
  ['its sides swapped', '#card-pop [data-act="swap"]', { f: B, b: F }],
  ['only put aside', '#card-pop [data-act="aside"]', { f: F, b: B }],
]) {
  const card = await s.addCard({ book: m.id, page: 5, box, front: { t: 'Q' }, back: { t: 'A' }, pics: { f, b } });
  let n = 0;
  Blob.prototype.arrayBuffer = async function () {
    if (!n && this.type === 'image/png') {
      n = 1;
      await lose();
    }
    return get0.call(this);
  };
  ui.openCard(s.card(card.id));
  await h.waitFor(() => shown('#card-pop') && $$('#card-pop img').length === 2, 8000, 'both pictures in the composer').catch((e) => h.log(String(e)));
  await h.sleep(300);
  Blob.prototype.arrayBuffer = get0;
  h.check(`${act}: both pictures are to be seen`, $$('#card-pop img').length === 2);
  await press(sel);
  await press('#card-pop [data-act="done"]');
  await h.sleep(700);
  const now = await pics(card.id);
  same(`${act}: both pictures are kept`, [now.f, now.b], [want.f, want.b]);
  await s.dropCard(card.id);
}

// ---------------------------------------------------------------- a backup's cards: the process ends when the last picture has been read in
for (let i = 0; i < 4; i++) await s.addCard({ book: m.id, page: 5, box, front: { t: `Q${i}` }, back: { t: `A${i}` }, pics: { f, b: i % 2 ? b : null } });
const bytes = await (await makeBackup(app.metas, undefined, s)).arrayBuffer();
const zip = () => new File([bytes.slice(0)], 'Folio.zip', { type: 'application/zip' }); // (anew each time: it is lost with the process too)
const plain = await book('fixture-plain.pdf');
await app.removeBook(app.metas.find((x) => x.id === m.id));
await h.sleep(400);
same('nothing is left of the cards', [(await stored('folio-study', 'cards')).length, (await stored('folio-study', 'pics')).length], [0, 0]);
const said = [];
const toast0 = ui.toast.bind(ui);
ui.toast = (...a) => (a[2] == null && said.push(String(a[0])), toast0(...a));
let seen = 0;
let hit = false;
Blob.prototype.arrayBuffer = async function () {
  const got = await get0.call(this);
  const head = new Uint8Array(got, 0, Math.min(4, got.byteLength));
  if (app.importing && head[0] === 0x89 && head[1] === 0x50 && ++seen === 6 && !hit) {
    hit = true;
    await lose();
  }
  return got;
};
await app.addFiles([zip()]);
await h.waitFor(() => !app.importing, 30000, 'the backup');
Blob.prototype.arrayBuffer = get0;
await h.sleep(400);
h.log(`the process ended: ${hit}; said ${JSON.stringify(said)}`);
const count = async () => [(await stored('folio-study', 'cards')).length, (await stored('folio-study', 'pics')).length];
same('all of it is stored', [hit, await after(count(), 5000), s.safe, s.owed.size], [true, { v: [4, 6] }, true, 0]);
same('and it is said', said[said.length - 1], '1 added');

// ---------------------------------------------------------------- no room for it at first: it waits, and is written with the next thing
await app.removeBook(app.metas.find((x) => x.fileName === 'fixture-outline.pdf'));
await h.sleep(300);
const put0 = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (...a) {
  if (this.name === 'pics') throw Object.assign(new Error('no room (a test)'), { name: 'QuotaExceededError' });
  return put0.apply(this, a);
};
await app.addFiles([zip()]);
await h.waitFor(() => !app.importing, 30000, 'the backup');
same('they wait', [s.safe, s.owed.size], [false, 4]);
await lose(); // (what waits is not lost with it)
IDBObjectStore.prototype.put = put0;
const card = await after(s.addCard({ book: plain.id, page: 1, front: { t: 'new' }, back: { t: 'card' } }).then((c) => c.id), 8000);
h.check('a new card is kept', !!card.v, card);
await h.waitFor(() => s.safe, 12000, 'the rest to be written').catch((e) => h.log(String(e)));
same('and all that waited', [await after(count(), 5000), s.owed.size], [{ v: [5, 6] }, 0]);
const right = new Set((await Promise.all((await stored('folio-study', 'pics')).map((p) => hash(p.blob)))));
same('with the pictures they had', [...right].sort(), [F, B].sort());

// ---------------------------------------------------------------- files that are lost while other things wait: nobody waits for ever
const dead = new Blob([f.bytes], { type: 'image/png' });
await lose();
const like = app.metas[0];
const all = await after(
  Promise.allSettled([
    store.addBook({ ...like, id: 'dead1', title: 'Dead 1' }, () => ({ blob: dead, cover: dead })),
    store.putMarks(like.id, 3, [{ tool: 'pen', c: [0, 0, 0], a: 1, w: 0.003, tip: 'round', pts: [0.1, 0.1, 0.2, 0.2], wf: [1, 1] }]),
    store.addBook({ ...like, id: 'dead2', title: 'Dead 2' }, () => ({ blob: dead, cover: dead })),
    store.putBook(like),
    store.getMarks(like.id),
    store.bytesOf(like.id),
  ]),
  15000,
);
same('everything comes to an end', all === 'too late' ? all : all.v.map((x) => x.status), ['rejected', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
same('and nothing is there by halves', (await stored('folio-library', 'books')).filter((x) => /^dead/.test(x.id)).length, 0);
