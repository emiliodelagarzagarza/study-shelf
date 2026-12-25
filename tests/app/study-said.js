// timeout 110
// What is written in a recall outlives a glance elsewhere; and the review under quick hands.
const m = await read('fixture-outline.pdf', 6);
const s = app.study;
for (const r of s.planOf(m).rows.filter((x) => x.depth === 0).slice(0, 3)) s.tick(m, r.k, true);
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(300);
const told = () => $('#rv-told');
const cursor = () => h.waitFor(() => document.activeElement === told(), 3000, 'the cursor in the field');
const open = async (kind) => {
  ui.openReview({ kind });
  await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the review');
};
const title = () => words('.rv-title');

await open('recall');
await cursor();
const first = title();
await h.type('What I began');
await h.key('Escape');
await h.sleep(100);
h.check('Esc leaves the field and not the review', ui.reviewing && document.activeElement !== told());
await h.key('Escape');
await h.sleep(300);
h.check('Esc again leaves the review', !ui.reviewing);
await open('recall');
await cursor();
same('what was begun is there again', [title(), told().value], [first, 'What I began']);
await h.type(' and ended'); // (the cursor stands at its end)
await h.key('Enter', { meta: true });
await h.sleep(250);
await h.key('2');
await h.sleep(250);
await h.key(' ');
await h.type('straight on'); // (not a moment later)
await h.sleep(150);
same('what is typed right after “Next” goes into the field', [title() !== first, told().value], [true, 'straight on']);
await press('#rv-undo');
await h.sleep(300);
same('the answer taken back: the first one with its words', [title(), told().value], [first, 'What I began and ended']);
await h.key('3');
await h.sleep(250);
await h.key(' ');
await h.sleep(300);
same('and the one after it still has its own', told().value, 'straight on');
await h.key('Escape');
await h.key('Escape');
await h.sleep(300);
h.check('nothing of it goes to the disk', !JSON.stringify([await stored('folio-study', 'books'), { ...localStorage }]).includes('straight on'));

// ---- cards: “Put aside” twice in one breath, and a card higher than the window
for (let i = 1; i <= 4; i++) await s.addCard({ book: m.id, page: i + 2, front: { t: `Question ${i}` }, back: { t: i === 1 ? 'A long answer. '.repeat(260) : `Answer ${i}` } });
later(1);
window.dispatchEvent(new Event('focus'));
await h.sleep(300);
await open('cards');
const aside = $$('#rv-body [data-act="rv-aside"]').find(shown);
if (!aside) await h.key(' ');
await h.sleep(150);
const c = h.center($$('#rv-body [data-act="rv-aside"]').find(shown));
await h.click(c.x, c.y);
await h.click(c.x, c.y, { clickCount: 2 });
await h.sleep(400);
same('a double click on “Put aside” puts one card aside', [...s.cards.values()].filter((x) => x.off).length, 1);
await h.key('Escape');
await h.sleep(300);
for (const x of s.cards.values()) await s.saveCard({ ...x, off: !x.back.t.startsWith('A long') });
await open('cards');
await h.key(' ');
await h.sleep(300);
const body = $('#rv-body');
h.check('the long answer is higher than the window', body.scrollHeight > body.clientHeight + 200, `${body.scrollHeight} in ${body.clientHeight}`);
const from = body.scrollTop;
await h.key('ArrowDown');
await h.key('ArrowDown');
await h.sleep(700);
h.check('the arrow keys scroll it', body.scrollTop > from + 100, `${from} → ${body.scrollTop}`);
const low = body.scrollTop;
await h.key('ArrowUp');
await h.sleep(600);
h.check('… and back', body.scrollTop < low - 50, `${low} → ${body.scrollTop}`);
await h.key('Escape');
