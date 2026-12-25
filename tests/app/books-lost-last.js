// timeout 150
// provokes could not load
// WebKit's storage process ends in the last moment of a backup, when all has been read and nothing has been put together yet:
// the file is whole all the same. And a file that can no longer be read at all: the backup is made without it, and names it.
const s = app.study;
const store = await import('/js/store.js');
const { openBackup } = await import('/js/backup.js');
const m = await read('fixture-outline.pdf', 12);
const pic = await reader.snipPicture(12, [0.05, 0.05, 0.95, 0.6]);
await s.addCard({ book: m.id, page: 12, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'Question' }, back: { t: 'Answer' }, pics: { f: pic, b: null } });
await shut();
await book('pset.pdf');
await book('fixture-book.txt');
const said = [];
let last = false;
const toast0 = ui.toast.bind(ui);
ui.toast = (...a) => {
  if (a[2] == null) said.push(String(a[0]));
  last = a[2] > 0.9; // (the last of its nine files)
  return toast0(...a);
};
const saved = async () => {
  const path = (await h.native('savedFiles')).map((f) => f.path || f).filter((p) => /\.zip$/i.test(p)).pop();
  const [item] = await h.native('fileItems', { paths: [path] });
  return window.__folioNativeInternal.fileFromItem(item);
};
const read0 = Blob.prototype.arrayBuffer;
for (const go of [1, 2, 3]) {
  let ended = 0;
  Blob.prototype.arrayBuffer = async function () {
    const b = await read0.call(this);
    if (last && !ended) {
      ended = 1;
      await h.native('loseStorage');
      await h.sleep(120);
    }
    return b;
  };
  said.length = 0;
  await app.backUp();
  Blob.prototype.arrayBuffer = read0;
  const file = await saved();
  const back = await openBackup(file);
  const sizes = back && back.lib.books.map((b) => (back.parts.get(b.file) || {}).size === b.size);
  const study = back && JSON.parse(await back.parts.get('study.json').text());
  const png = study && back.parts.get(study.pics[0].file);
  same(`${go}: what is said`, [ended, said], [1, ['3 books saved']]);
  same(`${go}: every file is in it, whole`, [sizes, png && (await createImageBitmap(png)).width], [[true, true, true], pic.w]);
}

// ---------------------------------------------------------------- one that cannot be read, however often it is asked for
// (WebKit's own fault, js/store.js: copyOf. A file that was read from the database is written over the record it came from)
const spoil = async (db, name, key) => {
  for (let i = 0; i < 8; i++) {
    const rec = (await stored(db, name)).find((r) => r.id === key);
    await new Promise((ok, no) => {
      const q = indexedDB.open(db);
      q.onsuccess = () => {
        const t = q.result.transaction(name, 'readwrite');
        t.objectStore(name).put(rec);
        t.oncomplete = () => (q.result.close(), ok());
        t.onabort = () => (q.result.close(), no(t.error));
      };
    });
    const now = (await stored(db, name)).find((r) => r.id === key).blob;
    if (await now.arrayBuffer().then(() => false, () => true)) return true;
  }
  return false;
};
const other = app.metas.find((x) => x.fileName === 'pset.pdf');
h.check('a file is made unreadable', await spoil('folio-library', 'files', other.id));
said.length = 0;
await app.backUp();
same('the backup is made without it, and names it', said, [`2 books saved, but “${other.title}” could not be read`]);
let back = await openBackup(await saved());
const has = () => back.lib.books.map((b) => [b.fileName, back.parts.has(b.file)]).sort();
same('the others are in it, and what is known of that one', has(), [['fixture-book.txt', true], ['fixture-outline.pdf', true], ['pset.pdf', false]]);
const card = (await stored('folio-study', 'pics'))[0].id;
h.check('and a picture is', await spoil('folio-study', 'pics', card));
said.length = 0;
await app.backUp();
same('both are named', said, [`2 books saved, but “${other.title}” and a picture on a card could not be read`]);
back = await openBackup(await saved());
const study = JSON.parse(await back.parts.get('study.json').text());
same('the card itself is in it', [study.cards.length, back.parts.has(study.pics[0].file)], [1, false]);
// brought back: the rest comes, and that one is named as missing
await book('fixture-plain.pdf');
await app.removeBooks(app.metas.filter((x) => x.fileName !== 'fixture-plain.pdf'));
await h.sleep(400);
said.length = 0;
await app.bringBack(await saved());
await h.sleep(600);
same('brought back: what is said', said[said.length - 1], `2 added, missing: ${other.title}`);
same('what is there', app.metas.map((x) => x.fileName).sort(), ['fixture-book.txt', 'fixture-outline.pdf', 'fixture-plain.pdf']);
same('the card has its words, and no picture', [...s.cards.values()].map((c) => [c.front.t, c.front.pic]), [['Question', false]]);
