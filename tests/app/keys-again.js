// timeout 90
// A note, or a card, that was just shut and is opened again to go on with it: the cursor stands behind its words.
await read('fixture-outline.pdf', 20);
const { right } = reader.spreadPages();
const spot = (n) => {
  const s = reader.noteOnScreen(n);
  return [(s.l + s.r) / 2, (s.t + s.b) / 2];
};
await h.key('n');
await h.sleep(250);
const p = onPage(right, 0.5, 0.4);
await h.click(p.x, p.y);
await h.waitFor(() => !!ui.noteOpen, 3000, 'the note');
await h.type('Why does it bend');
await h.key('Escape');
await h.sleep(500);
const n = reader.meta.notes.at(-1);
const reopen = async () => {
  await h.click(...spot(n));
  await h.waitFor(() => ui.noteOpen === n, 3000, 'the note again');
  await h.sleep(300);
};
await reopen();
await h.type(', see 1.2');
same('what is added to a note goes on where it ended', n.t, 'Why does it bend, see 1.2');
await h.key('Escape');
await h.sleep(500);
await reopen();
await h.type('!');
same('and once more', n.t, 'Why does it bend, see 1.2!');
await h.key('z', { meta: true });
await h.sleep(200);
same('undo takes back what was typed this time, and no more', n.t, 'Why does it bend, see 1.2');
await h.key('Escape');
await h.sleep(400);

const s = app.study;
await pickUp(right, (await textOf(right)).split(' ').slice(3, 7).join(' '));
await press('#picked [data-act="card"]');
await h.waitFor(() => shown('#card-pop'), 4000, 'the composer');
await h.sleep(200);
await h.type('What is it');
const back = $('#cd-back').value;
await h.key('Enter', { meta: true });
await h.waitFor(() => s.cards.size === 1, 4000, 'the card');
await still();
await h.sleep(400);
const card = () => [...s.cards.values()][0];
ui.openBook('cards');
await h.sleep(600);
await press($$('#panel [data-card]').find(shown));
await h.waitFor(() => shown('#card-pop'), 4000, 'the composer again');
await h.sleep(300);
await h.type(' called');
await h.key('Tab');
await h.type(' (so named)');
await h.key('Enter', { meta: true });
await h.sleep(500);
same('what is added to a card goes on where each side ended', [card().front.t, card().back.t], ['What is it called', `${back} (so named)`]);
