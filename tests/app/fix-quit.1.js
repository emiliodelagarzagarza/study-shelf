// timeout 60
// A part of a page snipped for a card's other side, and the app quit at once, while its picture is still being drawn.
await read('fixture-outline.pdf', 12);
const drag = async (u0, v0, u1, v1) => {
  const a = onPage(12, u0, v0);
  const b = onPage(12, u1, v1);
  await h.drag(a.x, a.y, b.x, b.y);
};
await h.key('x');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode');
await drag(0.1, 0.1, 0.9, 0.4);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the first picture');
await h.waitFor(() => document.activeElement && document.activeElement.id === 'cd-front', 3000, 'the cursor in the question');
await h.type('Typed before the second snip');
await press('#card-pop [data-act="snip"]');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode again');
await drag(0.1, 0.5, 0.9, 0.9);
const d = ui.cardOpen;
h.check('the card is not kept yet', !!d && app.study.cards.size === 0);
h.log('the second picture is still being drawn:', !!(d && ['f', 'b'].some((s) => d[s].pic && d[s].pic.busy)));
// (and here the app is quit)
