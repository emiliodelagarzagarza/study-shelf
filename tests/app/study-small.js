// timeout 100
// The smallest window the app allows, and dark pages: everything can still be reached.
const inside = (sel) => { const el = $(sel); if (!el) return `${sel} is missing`; const r = el.getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 ? true : `${sel}: ${[r.left, r.top, r.right, r.bottom].map(Math.round)} in ${innerWidth}×${innerHeight}`; };
const small = async (w, ht) => { await h.native('resize', { width: w, height: ht }); await h.sleep(900); };
const m = await read('fixture-outline.pdf', 12);
await small(900, 600);
h.log('window', innerWidth, innerHeight);
await still();
await h.sleep(500);
await pickUp(12, 'the number of trials');
await press('#picked [data-act="card"]');
await h.sleep(500);
await h.snap('composer-small', { scale: 1 });
h.check('the composer lies in the window', inside('#card-pop') === true, inside('#card-pop'));
await h.type('A question');
await h.key('Escape');
await h.sleep(500);
await h.key('x');
await h.sleep(200);
const a = onPage(12, 0.1, 0.1);
const b = onPage(12, 0.92, 0.5);
await h.drag(a.x, a.y, b.x, b.y);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the snip');
await h.sleep(400);
await h.snap('snip-small', { scale: 1 });
h.check('with a picture it still does', inside('#card-pop') === true, inside('#card-pop'));
await h.type('A question about a picture');
await h.key('Escape');
await h.sleep(500);
ui.openBook('plan');
await h.sleep(600);
await h.snap('chapters-small', { scale: 1 });
ui.openBook('cards');
await h.sleep(500);
await h.snap('cards-small', { scale: 1 });
ui.closePanel();
// dark pages
$('#lp-dark') ? $('#lp-dark').click() : null;
await h.sleep(800);
ui.pokeChrome();
await h.sleep(500);
await press('#rb-snip');
await h.sleep(200);
const c = onPage(13, 0.1, 0.1);
const d = onPage(13, 0.9, 0.4);
await h.drag(c.x, c.y, d.x, d.y);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the snip on dark pages');
await h.sleep(400);
await h.snap('snip-dark', { scale: 1 });
await h.type('A dark one');
await h.key('Escape');
await h.sleep(500);
await shut();
ui.openReview({ kind: 'cards', drill: true });
await h.sleep(500);
for (let i = 0; i < 3; i++) {
  await h.key(' ');
  await h.sleep(300);
  if ($('.rv-pic')) { await h.snap(`review-dark-${i}`, { scale: 1 }); }
  h.check(`the grades are in the window (${i + 1})`, inside('#rv-foot') === true, inside('#rv-foot'));
  await h.key('3');
  await h.sleep(300);
}
await h.key('Escape');
await h.sleep(300);
await h.key('s');
await h.sleep(600);
await h.snap('study-small', { scale: 1 });
