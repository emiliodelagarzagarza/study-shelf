// timeout 170
// While the type of a much marked text is being changed: the book is shut, keys are pressed, its title is typed, another book is
// asked for, the pages of a part are. And a text that an older Folio left with its file behind its record is set right before it
// is handed on, opened or not; a backup made of one goes to its words too.
const { alongLine, wordsUnder } = await import('/js/words.js');
const { boxes, readPage } = await import('/js/text.js');
const { openPdf } = await import('/js/pdfdoc.js');
const store = await import('/js/store.js');
let count = 0;
const long = (paras) =>
  Array.from({ length: paras }, (_, i) => `${i % 30 ? '' : `Chapter ${i / 30 + 1}\n\n`}${Array.from({ length: 34 }, (_, k) => (k % 6 === 3 ? `uq${String(++count).padStart(5, '0')}` : ['under', 'the', 'lamp', 'every', 'field', 'had', 'a', 'road'][(i + k) % 8])).join(' ')}.`).join('\n\n');
const add = async (name, paras) => {
  await app.addFiles([new File([long(paras)], name, { type: 'text/plain' })]);
  return app.metas.find((x) => x.fileName === name);
};
/** Three highlights on each of these pages of the text that lies open. */
const dress = async (pages) => {
  for (const p of pages) {
    const t = await h.waitFor(() => reader.text.words(p), 8000, 'the words of a page');
    const uq = [...t.str.matchAll(/uq\d{5}/g)].map((x) => x.index);
    if (uq.length < 8) continue;
    const list = [[uq[2], uq[4] + 7], [uq[6], uq[6] + 7]].flatMap(([a, b]) => boxes(t, a, b).map((x) => alongLine(t, x, 'yellow')));
    reader.ink.marks.set(p, list);
    await store.putMarks(reader.meta.id, p, list);
  }
};
const lay = async (doc, n) => {
  const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
  return readPage(doc, n, vp.width / vp.height);
};
/** How many highlights there are, and how many of them do not lie on their words in this PDF. */
const astray = async (id, blob) => {
  const doc = await openPdf(await blob.arrayBuffer());
  const out = [0, 0, doc.numPages];
  for (const r of (await stored('folio-library', 'marks')).filter((x) => x.bookId === id)) {
    const t = r.page <= doc.numPages ? await lay(doc, r.page) : null;
    for (const s of r.strokes) if (s.t) (out[0]++, t && wordsUnder(t, { pts: s.pts }) === s.t) || out[1]++;
  }
  doc.destroy();
  return out;
};
const record = async (id) => (await stored('folio-library', 'books')).find((x) => x.id === id);
const file = async (id) => (await stored('folio-library', 'files')).find((x) => x.id === id);
const whole = async (id, what) => {
  const [rec, f, m] = [await record(id), await file(id), app.metas.find((x) => x.id === id)];
  same(`${what}: record, file and what is in memory are of one setting`, [rec.pages, rec.size, m.pages, m.size], [f.map.lines.length, f.blob.size, f.map.lines.length, f.blob.size]);
  const [all, off] = await astray(id, f.blob);
  h.check('… and every highlight lies on its words', all > 0 && !off, `${off} of ${all} astray`);
};

// ---------------------------------------------------------------- shut while the picture lies over it
await book('fixture-outline.pdf');
const m = await add('long.txt', 1500);
await read('long.txt', 9);
await dress(Array.from({ length: 145 }, (_, i) => 9 + i));
await h.sleep(700);
ui.openType(reader.meta);
await h.waitFor(() => ui.panelMode === 'type' && !!$('#panel [data-style="modern"]'), 6000, 'the type panel');
await h.sleep(400);
const flags = (reader.meta.bookmarks || []).length;
await press('#panel [data-style="modern"]');
await h.waitFor(() => !!reader.held, 15000, 'the picture over it');
await h.key('b');
const early = [!!reader.held, (reader.meta.bookmarks || []).length];
await h.key('Escape');
await h.key('Escape');
const then = [reader.isOpen, !!reader.held];
await app.resetting;
await h.waitFor(() => !reader.isOpen, 8000, 'the book to be shut').catch(() => {});
await h.sleep(800);
same('a key pressed meanwhile puts no bookmark into it', early, [true, flags]);
same('(it was shut while the picture lay over it)', then, [true, true]);
same('it is shut when it has been set, and no picture is left', [reader.isOpen, !!$('canvas.held'), document.body.dataset.mode], [false, false, 'shelf']);
h.check('and nothing says that it went wrong', !/could not/.test(words('#toast')), words('#toast'));
await whole(m.id, 'set and shut');
await read('fixture-outline.pdf', 6);
h.check('another book can be opened and lies there', reader.isOpen && reader.meta.fileName === 'fixture-outline.pdf' && !$('canvas.held'), reader.meta && reader.meta.fileName);
await shut();

// ---------------------------------------------------------------- its title typed while it is being set
let n = 0;
let on = true;
const type = (async () => {
  while (on) {
    m.title = `My own title ${++n}`;
    await app.updateMeta(m);
    await h.sleep(35);
  }
})();
await app.resetText(m.id, { style: 'novel', size: 4, lead: 3 });
on = false;
await type;
await h.sleep(400);
same(`a title changed ${n > 5 ? 'again and again ' : ''}while it is being set is the last one typed, here and on the disk`, [m.title, (await record(m.id)).title], [`My own title ${n}`, `My own title ${n}`]);
await whole(m.id, 'set while its title was typed');

// ---------------------------------------------------------------- a part's pages asked for while it is being set
const flat = (x) => x.replace(/\s+/g, ' ');
/** The words of the PDF that lies on the (test) clipboard. */
const handed = async () => {
  const [item] = await h.native('fileItems', { paths: (await h.native('pasteboard')).files.slice(0, 1) });
  const doc = await openPdf(await (await window.__folioNativeInternal.fileFromItem(item)).arrayBuffer());
  let all = '';
  for (let k = 1; k <= doc.numPages; k++) all += ` ${(await lay(doc, k)).str}`;
  const out = [doc.numPages, flat(all)];
  doc.destroy();
  return out;
};
await read('long.txt', 9);
const top = /uq\d{5}/.exec(await textOf(60))[0]; // (the first of the made-up words on the page where it begins)
app.study.addOwn(reader.meta, { title: 'My own part', from: 60, to: 62 });
const mine = () => app.study.rows(m).find((r) => r.title === 'My own part');
const then2 = mine();
const run2 = app.resetText(m.id, { style: 'classic', size: 5 });
await h.sleep(60);
const sent = ui.studyPagesPdf(m, then2);
await run2;
await h.waitFor(() => /copied/.test(words('#toast')), 20000, 'the pages');
const [pagesOut, wordsOut] = await handed();
const now2 = mine();
h.check('the part stands on other pages now', now2.from !== then2.from, [then2.from, now2.from]);
h.check('what was handed over is that part, as it is now', wordsOut.includes(top) && pagesOut === now2.to - now2.from + 1, [pagesOut, now2.to - now2.from + 1, top, wordsOut.slice(0, 120)]);
h.check('… and called by its pages', words('#toast').includes(`Pages ${now2.from}–${now2.to} copied`), words('#toast'));
ui.hideToast();
await shut();

// ---------------------------------------------------------------- a file behind its record, never opened since
const lib = (mode, work) =>
  new Promise((ok, no) => {
    const q = indexedDB.open('folio-library');
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction('files', mode);
      const r = work(tx.objectStore('files'));
      tx.oncomplete = () => (q.result.close(), ok(r.result));
      tx.onabort = () => (q.result.close(), no(tx.error));
    };
  });
const s = await add('short.txt', 330);
await read('short.txt', 9);
await dress([9, 10, 22, 40]);
await h.sleep(700);
await shut();
const copy = async (b) => new Blob([await b.arrayBuffer()], { type: b.type });
/** Its type is changed, and the file it had before is put back under the new record. */
const lag = async (choice) => {
  const f = await lib('readonly', (x) => x.get(s.id));
  const before = { ...f, blob: await copy(f.blob), src: await copy(f.src) };
  await app.resetText(s.id, choice);
  await h.sleep(500);
  await lib('readwrite', (x) => x.put(before));
  return before.map.lines.length !== s.pages || before.blob.size !== s.size;
};
let given = null;
const give = app.giveFile;
app.giveFile = async (f) => ((given = f), true);
same('(the file is behind its record)', await lag({ style: 'novel', size: 4, lead: 3 }), true);
await app.exportBook(s);
const out = await astray(s.id, given);
h.check('exported from the shelf: every highlight lies on its words', out[0] > 0 && !out[1] && out[2] === s.pages, `${out[1]} of ${out[0]} astray, ${out[2]} pages, the record says ${s.pages}`);
await whole(s.id, 'exported');
same('(behind once more)', await lag({ style: 'classic' }), true);
await app.backUp();
await whole(s.id, 'backed up');
same('the backup is made', /\.zip$/.test(given.name), true);
app.giveFile = give;

// ---------------------------------------------------------------- and a backup that an older Folio made of it, as it lay there
const { makeBackup } = await import('/js/backup.js');
same('(and behind for the last time)', await lag({ style: 'novel', size: 4, lead: 3 }), true);
const zip = await (await makeBackup(app.metas, undefined, app.study)).arrayBuffer();
await app.setRight(s);
await app.resetText(s.id, { style: 'classic', size: 1 });
await h.sleep(400);
await whole(s.id, 'whole again, in another type');
const lit = async () => (await stored('folio-library', 'marks')).filter((x) => x.bookId === s.id).reduce((k, x) => k + x.strokes.filter((l) => l.t).length, 0);
const before2 = await lit();
const page2 = (await stored('folio-library', 'marks')).filter((x) => x.bookId === s.id && x.strokes.length)[1];
await store.putMarks(s.id, page2.page, []); // (these are only in the backup from here on)
await app.bringBack(new File([zip], 'older.zip', { type: 'application/zip' }));
await h.sleep(500);
await whole(s.id, 'the backup brought back beside it');
same('… and there are as many as there were', await lit(), before2);

// ---------------------------------------------------------------- another book asked for while a text that lies shut is being set
for (const f of ['pset.pdf', 'article.pdf', 'fixture-plain.pdf']) await book(f);
const asked = [];
/** The shelf stands at this text, and here is a book far from it. */
const far = async () => {
  app.selectBook(s.id);
  await h.sleep(700);
  const { entries, selected } = app.shelf;
  return (selected < entries.length / 2 ? entries[entries.length - 1] : entries[0]).meta;
};
for (const wait of [0, 50, 100, 160, 230]) {
  const meta = await far();
  const run = app.resetText(s.id, { style: 'classic', size: wait % 100 ? 2 : 5 });
  await h.sleep(wait);
  app.openBookById(meta.id);
  await run;
  await h.waitFor(() => reader.isOpen, 4000, 'the book').catch(() => {});
  asked.push(reader.isOpen && reader.meta.id === meta.id ? 'opened' : `${meta.fileName} did not open after ${wait} ms`);
  await shut();
}
same('it opens', asked, Array(5).fill('opened'));
// picked only, and the shelf is still on its way to it; and asked for while the library is read again for another reason
const come = [];
for (const wait of [0, 50, 100, 160, 230]) {
  const meta = await far();
  const run = app.resetText(s.id, { style: 'classic', size: wait % 100 ? 2 : 5 });
  await h.sleep(wait);
  app.selectBook(meta.id);
  await run;
  await h.sleep(900);
  come.push(app.currentMeta().id === meta.id ? 'there' : `at ${app.currentMeta().fileName} after ${wait} ms`);
}
same('one that is only picked comes to the front', come, Array(5).fill('there'));
const last = await far();
app.openBookById(last.id);
await h.sleep(60);
await app.loadLibrary(s.id); // (as when a file has come in: it goes to that one)
await h.waitFor(() => reader.isOpen, 4000, 'the book').catch(() => {});
same('one asked for opens though another comes in meanwhile', reader.isOpen && reader.meta.fileName, last.fileName);
await shut();
