// timeout 100
// A field that comes up has the cursor at once. A letter typed before it stood there would go to the book behind, where p is
// the pen, n a note and the space bar the next page.
const s = app.study;
const m = await read('fixture-outline.pdf', 12);
const quiet = () => !reader.flights.length && !reader.tool && !reader.placing && reader.spreadPages().left === 12;
const kept = async (n) => {
  await h.waitFor(() => s.cards.size === n, 4000, `card ${n}`);
  await still(); // (words by the outer edge: the leaf the press had lifted lies down again)
};

// a snip
await h.key('x');
await h.sleep(250);
const a = onPage(12, 0.1, 0.1);
const b = onPage(12, 0.92, 0.36);
await h.drag(a.x, a.y, b.x, b.y);
await h.type('A question about a picture');
await h.sleep(700); // (its picture comes meanwhile)
same('typed right after a snip: all of it is in the card', $('#cd-front').value, 'A question about a picture');
h.check('and none of it reached the book', quiet(), [reader.flights.length, reader.tool, reader.placing, reader.spreadPages()]);
await h.key('Enter', { meta: true });
await kept(1);

// words picked up
await pickUp(12, 'the number of trials');
await press('#picked [data-act="card"]');
await h.type('How many are there');
await h.sleep(300);
same('typed right after “Make a card of it”', $('#cd-front').value, 'How many are there');
await still();
h.check('none of it reached the book', quiet(), [reader.flights.length, reader.tool, reader.placing, reader.spreadPages()]);
await h.key('Enter', { meta: true });
await kept(2);

// the same from the keyboard: the key that presses the button writes nothing
await pickUp(12, 'the number of trials');
$('#picked [data-act="card"]').focus();
await h.key('Enter');
await h.waitFor(() => shown('#card-pop'), 3000, 'the composer');
await h.sleep(200);
same('the button pressed with Enter: the field is empty, and has the cursor', [$('#cd-front').value, document.activeElement && document.activeElement.id], ['', 'cd-front']);
await h.type('Third');
same('what is typed then goes in', $('#cd-front').value, 'Third');
await h.key('Enter', { meta: true });
await kept(3);
await pickUp(12, 'the number of trials');
$('#picked [data-act="card"]').focus();
await h.key(' ');
await h.waitFor(() => shown('#card-pop'), 3000, 'the composer');
await h.sleep(200);
same('and with the space bar', [$('#cd-front').value, document.activeElement && document.activeElement.id], ['', 'cd-front']);
await h.type('Fourth');
await h.key('Enter', { meta: true });
await kept(4);
h.check('the book has kept still', quiet(), [reader.flights.length, reader.tool, reader.placing, reader.spreadPages()]);

// a note
await h.key('n');
await h.sleep(250);
const at = onPage(13, 0.5, 0.8);
await h.click(at.x, at.y);
await h.type('Why open so soon');
await h.sleep(300);
same('typed right after a note was put down', [$('#note-text').value, reader.meta.notes.length], ['Why open so soon', 1]);
h.check('none of it reached the book', quiet(), [reader.flights.length, reader.tool, reader.placing, reader.spreadPages()]);
await h.key('Escape');
await h.sleep(300);
same('it is kept', reader.meta.notes[0].t, 'Why open so soon');

// a kept card, from the list
ui.openBook('cards');
await h.sleep(500);
const row = $$('#panel button').find((x) => shown(x) && words(x).includes('Third'));
await press(row);
await h.type('more: ');
await h.sleep(300);
h.check('a kept card opened from the list: what is typed goes into its question', $('#cd-front').value.includes('more: '), $('#cd-front').value);
await still();
h.check('none of it reached the book', quiet(), [reader.flights.length, reader.tool, reader.placing, reader.spreadPages()]);
await h.key('Enter', { meta: true });
await h.sleep(300);
h.check('and it is kept', [...s.cards.values()].some((c) => c.front.t.includes('more:')), [...s.cards.values()].map((c) => c.front.t));
