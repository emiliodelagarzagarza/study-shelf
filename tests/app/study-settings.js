// timeout 90
// Settings, chosen in the menu bar while a recall is being written or cards are gone through: they are seen, and nothing is lost.
const m = await read('fixture-outline.pdf', 2);
await app.study.addCard({ book: m.id, page: 2, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'First' }, back: { t: 'Answer one' } });
await app.study.addCard({ book: m.id, page: 3, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'Second' }, back: { t: 'Answer two' } });
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await press($$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith('1. ')).querySelector('.pl-tick'));
await h.sleep(500);
ui.closePanel();
await shut();
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(500);
const settings = async (what) => {
  await h.native('menu', { title: 'Settings…' });
  await h.sleep(700);
  h.check(`${what}: Settings lie open, and nothing over them`, !ui.reviewing && ui.panelMode === 'settings' && shown('#pe-lib'), JSON.stringify([ui.reviewing, ui.panelMode]));
  const button = $('#st-save');
  button.scrollIntoView({ block: 'nearest' });
  await h.frames(2);
  const c = h.center(button);
  h.check(`${what}: they can be pressed`, button.contains(document.elementFromPoint(c.x, c.y)));
  ui.closePanel();
  await h.sleep(500);
};
const study = async (act) => {
  if (ui.panelMode !== 'study') await h.key('s');
  await h.sleep(600);
  await press(`#sy-today [data-act="${act}"]`);
  await h.sleep(600);
};
await study('recall');
await h.type('Order counts in a permutation and not in a combination.');
await settings('from a recall');
await study('recall');
same('the recall goes on where it was, with its words', $('#rv-told').value, 'Order counts in a permutation and not in a combination.');
await press('[data-act="rv-close"]');
await h.sleep(500);

await study('review');
await h.key(' ');
await h.sleep(400);
await h.key('3');
await h.sleep(600);
await settings('from the cards');
const cards = await stored('folio-study', 'cards');
same('of the two cards one has been graded, and that is kept', cards.map((c) => c.sched.reps > 0).sort(), [false, true]);
