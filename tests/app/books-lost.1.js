// timeout 170
// provokes import
// WebKit keeps the databases in a process of its own, and with them every file the page holds. When that process ends, those files
// can no longer be read (js/idb.js). Here it ends while a backup is made, while a text is brought in, and while a card
// with a picture is being written: what was asked for is done all the same, and nothing hangs.
const s = app.study;
const { openBackup } = await import('/js/backup.js');
await h.waitFor(() => s.loaded, 5000, 'the records');
const m = await read('fixture-outline.pdf', 12);
const pic = await reader.snipPicture(12, [0.05, 0.05, 0.95, 0.6]);
const card = await s.addCard({ book: m.id, page: 12, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'Question' }, back: { t: 'Answer' }, pics: { f: pic, b: null } });
const said = [];
const toast0 = ui.toast.bind(ui);
ui.toast = (...a) => (a[2] == null && said.push(String(a[0])), toast0(...a));
const after = (promise, ms) => Promise.race([promise.then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) })), h.sleep(ms).then(() => ({ late: true }))]);
const working = async (name) => {
  const store = await import('/js/store.js');
  const got = await after(store.putMarks(m.id, 41, [{ t: 'pen', c: '#000', w: 1, p: [0.1, 0.1, 0.2, 0.2] }]), 6000);
  h.check(`${name}: the library takes what is written next`, !got.late && !got.e, got);
};

// ---------------------------------------------------------------- a card open in the composer, its picture in hand
ui.openCard(s.card(card.id));
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the card with its picture');
await h.native('loseStorage');
await h.sleep(300);
await press('#card-pop [data-act="swap"]');
await h.key('Enter', { meta: true });
await h.waitFor(() => !shown('#card-pop'), 4000, 'the composer to go');
await h.waitFor(() => said.length, 8000, 'what the toast says').catch(() => {});
same('the card is kept', said, ['Card kept']);
h.check('and owes nothing', s.safe && !s.owed.size, [s.kept, s.owed.size]);
const moved = await s.pic(card.id, 'b');
h.check('its picture has gone to the other side', !!moved && (await createImageBitmap(moved.blob)).width === pic.w, moved && [moved.w, moved.h]);
await working('after the card');
await shut();
await h.sleep(400);

// ---------------------------------------------------------------- a backup
await book('scan.pdf');
await book('article.pdf');
let given = 0;
const give0 = app.giveFile;
app.giveFile = function (file, ...a) {
  given = file.size;
  return give0.call(this, file, ...a);
};
for (const [n, delay] of [0, 40, 90, 160, 260, 420].entries()) {
  said.length = 0;
  given = 0;
  const run = app.backUp();
  await h.sleep(delay);
  const went = h.native('loseStorage');
  const got = await after(run, 25000);
  await went;
  await h.sleep(200);
  const name = `a backup, the process gone after ${delay} ms`;
  h.log(`${name}: ${JSON.stringify(said)}, ${given} bytes, backing ${app.backing}`);
  h.check(`${name}: it is done and says so`, !got.late && !app.backing && said.length === 1 && /^3 books saved$/.test(said[0]), [got, said, app.backing]);
  const all = await h.native('savedFiles');
  const path = ((all || []).map((f) => f.path || f).filter((p) => /\.zip$/i.test(p)))[n];
  const [item] = path ? await h.native('fileItems', { paths: [path] }) : [];
  const back = item ? await (await fetch(`folio://app/__native/open/${item.token}`)).blob() : null;
  const kept = back ? await openBackup(back).catch((e) => String(e)) : null;
  const study = kept && kept.parts ? JSON.parse(await kept.parts.get('study.json').text()) : null;
  h.check(`${name}: the file holds everything`, !!study && back.size === given && kept.lib.books.length === 3 && study.cards.length === 1 && study.pics.length === 1, [path, back && back.size, given, kept && kept.lib ? kept.lib.books.length : kept]);
}
await working('after the backups');

// ---------------------------------------------------------------- a text brought in: Folio makes a PDF of it, in hand until it is written
const long = (n) => `# A text of its own, ${n}\n\n${Array.from({ length: 900 }, (_, i) => `Paragraph ${i} of text ${n}: the heap keeps the smallest key at its root, and every parent is no larger than its children.`).join('\n\n')}\n`;
for (const [n, delay] of [0, 120, 300, 600, 1000].entries()) {
  said.length = 0;
  const run = app.addFiles([new File([long(n)], `text-${n}.md`, { type: 'text/markdown' })]);
  await h.sleep(delay);
  await h.native('loseStorage');
  const got = await after(run, 25000);
  await h.sleep(200);
  const there = app.metas.some((x) => x.fileName === `text-${n}.md`);
  h.log(`a text, the process gone after ${delay} ms: ${there ? 'there' : 'not there'}, ${JSON.stringify(said)}`);
  // (it may be refused: the file it is made of can be lost for good. But then it is said, and nothing hangs)
  h.check(`a text, the process gone after ${delay} ms: it comes to an end`, !got.late && !app.importing, got);
  h.check(`a text, the process gone after ${delay} ms: it is there, or it is said that it is not`, there || said.some((t) => /could not|cannot|can’t|failed/i.test(t)), said);
  await working(`after the text of ${delay} ms`);
}
await book('labels.pdf');
const now = app.metas.map((x) => x.fileName).sort();
h.check('another book goes in', now.includes('labels.pdf'), now);
localStorage.setItem('test.lost', JSON.stringify({ now, card: card.id, w: pic.w }));
