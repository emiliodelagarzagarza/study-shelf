// timeout 150
// A file opened with Folio (from the Finder, or let go over its icon in the Dock) is shown, whatever was going on: what was
// being written is kept, and nothing stays in front of the book.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const from = (...names) => h.native('openFiles', { paths: names.map((n) => h.fixturePath(n)) });
const open = () => (reader.isOpen && reader.meta ? reader.meta.fileName : null);
const lies = async (file, what) => {
  const ok = await h.waitFor(() => open() === file && reader.phase === 'reading', 20000, `${file} to lie open`).then(() => true, () => false);
  if (ok) await still();
  await h.sleep(400);
  h.check(`${what}: the book lies open`, ok, [open(), reader.phase]);
  h.check(`${what}: and nothing in front of it`, !ui.panelMode && !ui.reviewing && !shown('#card-pop') && !reader.snipping && !app.paused, { panel: ui.panelMode, review: ui.reviewing, card: shown('#card-pop'), snip: !!reader.snipping, paused: app.paused });
  await h.snap(what.replace(/[^a-z]+/gi, '-'), { scale: 0.4 });
};
const names = () => app.metas.map((m) => m.fileName).sort();
await from('fixture-outline.pdf');
await lies('fixture-outline.pdf', 'a new file');
reader.goToPage(12);
await still();
await from('fixture-outline.pdf');
await h.sleep(1500);
h.check('the one that lies open already: it stays where it is', open() === 'fixture-outline.pdf' && Object.values(reader.spreadPages()).includes(12), [open(), reader.spreadPages()]);
await shut();
await from('fixture-outline.pdf');
await lies('fixture-outline.pdf', 'one that is in the library');
same('and it is there once', names(), ['fixture-outline.pdf']);

// ---- a card is being written
await pickUp(12, (await textOf(12)).split(' ').slice(12, 16).join(' '));
await press('#picked [data-act="card"]');
await h.type('half a question');
await from('fixture-book.txt');
await lies('fixture-book.txt', 'while a card is being written');
same('the card is kept', [...s.cards.values()].map((c) => /half a question/.test(c.front.t + c.back.t)), [true]);

// ---- snipping
await h.key('x');
await h.waitFor(() => reader.snipping, 3000, 'the snip');
await from('fixture-plain.pdf');
await lies('fixture-plain.pdf', 'while snipping');
await shut();

// ---- a panel on the shelf
await press('#study-btn');
await h.sleep(500);
await from('fixture-outline.pdf');
await lies('fixture-outline.pdf', 'over the Study panel');
await shut();
ui.openSettings();
await h.sleep(400);
await from('fixture-plain.pdf');
await lies('fixture-plain.pdf', 'over the settings');
await shut();

// ---- a review
const m = app.metas.find((x) => x.fileName === 'fixture-outline.pdf');
for (const t of ['one', 'two']) await s.addCard({ book: m.id, page: 12, front: { t }, back: { t: 'x' } });
ui.openReview();
await h.waitFor(() => ui.reviewing && $('[data-act="rv-show"], #rv-foot button'), 5000, 'the review');
await h.sleep(400);
await from('fixture-plain.pdf');
await lies('fixture-plain.pdf', 'over a review');
await shut();

// ---- something small open on the shelf
await press('#light-btn');
await h.waitFor(() => ui.popped, 3000, 'the lamps');
await from('fixture-outline.pdf');
await lies('fixture-outline.pdf', 'over the lamps');
h.check('and the lamps are put away', !ui.popped && !shown('#light-pop'), ui.popped && ui.popped.id);

// ---- the same one again while it is being shut
reader.close();
await h.sleep(150);
h.check('(it is on its way shut)', reader.isOpen && reader.phase === 'closing', reader.phase);
await from('fixture-outline.pdf');
await h.waitFor(() => reader.phase !== 'closing', 8000, 'the book to be shut');
await lies('fixture-outline.pdf', 'asked for while it was being shut');
await shut();

// ---- two, one right after the other: the later one is what you wanted last
await from('fixture-book.txt');
await h.waitFor(() => reader.isOpen, 8000, 'the first to begin to open');
h.log('the first is', open(), reader.phase);
await from('fixture-plain.pdf');
await lies('fixture-plain.pdf', 'a second one right after');
await shut();
await h.sleep(2500);
h.check('and none opens by itself afterwards', !reader.isOpen && !app.pending, [open(), app.pending]);

// ---- several at once: the shelf stands at the last; what lies open stays open
await from('fixture-book.txt', 'fixture-outline.pdf');
await h.sleep(2500);
h.check('several: none is opened, the shelf stands at the last', !reader.isOpen && app.shelf.entries[app.shelf.selected].meta.fileName === 'fixture-outline.pdf', [open(), app.shelf.entries[app.shelf.selected] && app.shelf.entries[app.shelf.selected].meta.fileName]);
await read('fixture-outline.pdf', 12);
await from('fixture-book.txt', 'fixture-plain.pdf');
await h.sleep(2000);
h.check('several, while a book lies open: it stays open where it was', open() === 'fixture-outline.pdf' && Object.values(reader.spreadPages()).includes(12), [open(), reader.spreadPages()]);
same('no book twice', names(), ['fixture-book.txt', 'fixture-outline.pdf', 'fixture-plain.pdf']);
