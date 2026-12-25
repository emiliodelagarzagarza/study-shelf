// timeout 120
// A text book is set anew in larger type while it lies open: it has other pages then. What was ticked stays ticked, and the
// cards, the parts added by hand and the time spent go along with their words.
const s = app.study;
await book('fixture-outline.pdf'); // (a second book, so that the library is never empty)
const m = await read('fixture-book.txt', 4);
const before = m.pages;
const rows = s.rows(m);
h.log(`${before} pages, parts: ${rows.map((r) => `${r.title} ${r.from}–${r.to}`).join(' | ')}`);
// some words from the middle of a page, as they stand in its text
const phrase = (t) => t.split(' ').slice(Math.floor(t.split(' ').length / 2)).slice(0, 5).join(' ');
const p = Math.min(before - 2, Math.max(4, Math.round(before * 0.6)));
const mid = phrase(await textOf(p));
const first = (await textOf(p)).split(' ').slice(0, 5).join(' ');
const card = await s.addCard({ book: m.id, page: p, front: { t: 'Where does this stand?' }, back: { t: mid } });
const own = s.addOwn(m, { title: 'A part of my own', from: p, to: p + 1 });
const titles = s.addOwn(m, { title: 'Before it begins', from: 2, to: 4 });
const ticked = rows[1];
s.tick(m, ticked.k, true);
s.rec(m.id).dwell.fill(0);
for (let n = 1; n <= p; n++) s.rec(m.id).dwell[n - 1] = 40;
s.touch(m.id);
h.log(`page ${p}: "${mid}" in the middle, "${first}" at its head`);
await app.resetText(m.id, { ...m.text.choice, style: m.text.style, size: 4, lead: 3 });
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.meta.pages !== before, 20000, 'the book to lie open again');
await still();
reader.text.hurry();
await h.waitFor(() => reader.text.ready, 20000, 'its text');
const now = reader.meta;
h.check('it has more pages in larger type', now.pages > before, [before, now.pages]);
const at = s.card(card.id).page;
const there = [await textOf(at), await textOf(Math.min(now.pages, at + 1))]; // (the middle of a page's words may stand a little below the middle of the page)
h.check('the card is on the page its words are on', there.some((t) => t.includes(mid)) && at !== p, `page ${p} → ${at}: ${there[0].slice(0, 90)}…`);
const part = s.rec(now.id).own.find((o) => o.k === own);
h.check('the part added by hand begins on the page its first words are on', (await textOf(part.from)).includes(first.split(' ').slice(0, 3).join(' ')), `${p}–${p + 1} → ${part.from}–${part.to}`);
const first3 = s.rec(now.id).own.find((o) => o.k === titles);
same('one over the title pages, which have no words to follow, is on them still', [first3.from, first3.to], [2, 4]);
const again = s.rows(now);
h.check('the parts are the same, on other pages', again.filter((r) => !r.own).map((r) => r.k).join() === rows.map((r) => r.k).join() && again.some((r) => !r.own && r.to !== (rows.find((x) => x.k === r.k) || {}).to));
h.check('what was ticked is ticked', s.planOf(now).done[s.planOf(now).rows.findIndex((r) => r.k === ticked.k)] === true);
const seen = [...s.rec(now.id).dwell].filter((x) => x >= 20).length;
near('as much of it counts as read as before', seen / now.pages, p / before, 0.06);
h.check('there is a place for each page', s.rec(now.id).dwell.length === now.pages, s.rec(now.id).dwell.length);
ui.openBook('plan');
await h.sleep(500);
await h.snap('after', { scale: 1 });
ui.closePanel();
app.saveNow();
await h.sleep(700);
return { id: m.id, card: card.id, page: at, own, from: part.from, to: part.to, pages: now.pages };
