// The next start: all of it was written down.
const s = app.study;
const m = app.metas.find((x) => x.fileName === 'fixture-book.txt');
const [rec] = (await stored('folio-study', 'books')).filter((r) => r.id === m.id);
const [card] = (await stored('folio-study', 'cards')).filter((c) => c.book === m.id);
h.check('the record on the disk has the new pages', rec.dwell.length === m.pages && rec.own.length === 2 && rec.own.every((o) => o.to <= m.pages), [rec.dwell.length, m.pages, rec.own]);
same('the card on the disk is where it is in the app', card.page, s.card(card.id).page);
await read('fixture-book.txt', card.page);
const text = `${await textOf(card.page)} ${card.page < m.pages ? await textOf(card.page + 1) : ''}`;
h.check('and its words are there', text.includes(card.back.t), card.back.t);
