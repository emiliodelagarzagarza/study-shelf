// timeout 100
// ⌘Z and ⇧⌘Z in a note and in a card's two fields: they take back what was typed there, and never bring in the words of the
// note or the card that was open before.
await read('fixture-outline.pdf', 20);
const right = reader.spreadPages().right;
const make = (t, u, v) => {
  const n = reader.addNote(right, u, v, '');
  n.t = t;
  reader.saveNotes();
  return n;
};
const undo = async (n, redo = false) => {
  for (let i = 0; i < n; i++) {
    await h.key('z', { meta: true, shift: redo });
    await h.sleep(90);
  }
};
const open = async (n) => {
  ui.openNote(n);
  await h.sleep(300);
};
const leave = async () => {
  await h.key('Escape');
  await h.sleep(400);
};
const a = make('First thoughts on the flux', 0.4, 0.3);
const b = make('Kept words of the other', 0.6, 0.6);

// ---------------------------------------------------------------- a note after another
await open(a);
await h.key('a', { meta: true });
await h.type('Second thoughts');
await leave();
await open(b);
h.check('the cursor stands in the note that was opened', document.activeElement === $('#note-text'), document.activeElement.id);
await undo(4);
same('⌘Z in a note that was only opened changes nothing in it', [$('#note-text').value, b.t], ['Kept words of the other', 'Kept words of the other']);
await undo(3, true);
same('nor does ⇧⌘Z', [$('#note-text').value, b.t], ['Kept words of the other', 'Kept words of the other']);
await h.key('ArrowDown', { meta: true });
await h.type(', and more');
same('what is typed goes into it', b.t, 'Kept words of the other, and more');
await undo(6);
same('⌘Z once too often: its own words are back, and no others', b.t, 'Kept words of the other');
for (let i = 0; i < 6 && b.t === 'Kept words of the other'; i++) await undo(1, true); // (the first goes for what was done in the note before, whose field is gone)
h.check('⇧⌘Z does it again', b.t.startsWith('Kept words of the other,') && $('#note-text').value === b.t, b.t);
await undo(6);
await leave();
same('and both are as they were left', [a.t, b.t], ['Second thoughts', 'Kept words of the other']);
await open(a);
await h.key('Backspace', { alt: true });
await h.sleep(100);
await undo(1);
same('in a note opened once more, ⌘Z takes back what was done there', a.t, 'Second thoughts');
await h.key('Enter', { meta: true });
await h.sleep(300);
h.check('⌘Enter still shuts it', !ui.noteOpen);

// ---------------------------------------------------------------- a card after another
const cards = () => [...app.study.cards.values()].map((c) => [c.front.t, c.back.t]);
const newCard = async (q, more) => {
  await pickUp(right, words1);
  await press('#picked [data-act="card"]');
  await h.waitFor(() => shown('#card-pop'), 4000, 'the composer');
  await h.sleep(300);
  await h.type(q);
  await h.key('Tab');
  await h.key('ArrowDown', { meta: true });
  await h.type(more);
  await h.sleep(150);
};
const words1 = (await textOf(right)).split(' ').slice(3, 7).join(' ');
await newCard('First question', ', first');
await h.key('Enter', { meta: true });
await h.waitFor(() => cards().length === 1, 4000, 'the first card');
await still();
await pickUp(right, words1);
await press('#picked [data-act="card"]');
await h.waitFor(() => shown('#card-pop'), 4000, 'the composer');
await h.sleep(300);
await undo(5);
same('⌘Z in the next card brings nothing of the last', [$('#cd-front').value, $('#cd-back').value], ['', words1]);
await undo(3, true);
same('nor does ⇧⌘Z in it', [$('#cd-front').value, $('#cd-back').value], ['', words1]);
await h.type('Second question');
await undo(1);
h.check('⌘Z takes back what was typed in it', $('#cd-front').value.length < 'Second question'.length, $('#cd-front').value);
await h.key('a', { meta: true });
await h.type('Second question');

// ---------------------------------------------------------------- its two sides change places
await press('#card-pop [data-act="swap"]');
await h.sleep(200);
same('the sides changed places', [$('#cd-front').value, $('#cd-back').value], [words1, 'Second question']);
h.check('and the cursor is still in the card', $('#card-pop').contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA', document.activeElement.outerHTML.slice(0, 80));
await undo(4);
same('⌘Z then puts no side’s words into the other', [$('#cd-front').value, $('#cd-back').value], [words1, 'Second question']);
await h.type('!');
await h.sleep(150);
h.check('and it is written on in the field with the cursor', `${$('#cd-front').value}${$('#cd-back').value}`.includes('!'), [$('#cd-front').value, $('#cd-back').value]);
await h.key('Enter', { meta: true });
await h.waitFor(() => cards().length === 2, 4000, 'the second card');
h.check('both cards are kept with their own words', cards().some(([f, k]) => f === 'First question' && k === `${words1}, first`) && cards().some(([f, k]) => (f + k).includes('Second question') && (f + k).includes(words1)), cards());
await still();
same('and none of it reached the book', [reader.tool, reader.placing, reader.spreadPages().right], [null, false, right]);
