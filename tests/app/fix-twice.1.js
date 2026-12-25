// Command-Q pressed twice, the second time while the app is still saving for the first: AppKit would end the app at once then.
// Here a card whose picture is still being drawn.
await read('fixture-outline.pdf', 12);
const snip = reader.snipPicture.bind(reader);
reader.snipPicture = async (...a) => {
  const got = await snip(...a);
  await h.sleep(1100); // (a large page takes this long)
  return got;
};
await h.key('x');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode');
const a = onPage(12, 0.1, 0.1);
const b = onPage(12, 0.9, 0.4);
await h.drag(a.x, a.y, b.x, b.y);
await h.waitFor(() => shown('#card-pop') && document.activeElement && document.activeElement.id === 'cd-front', 6000, 'the cursor in the question');
await h.type('Typed, and then Command-Q twice');
const d = ui.cardOpen;
h.check('the card is not kept yet, its picture still on the way', !!d && app.study.cards.size === 0 && ['f', 'b'].some((s) => d[s].pic && d[s].pic.busy));
await h.quit({ checks: h.checks }, 'terminate', { again: 250 });
