// timeout 110
// Double clicks, and words typed before a button changed its mind; the Study panel's estimates, its drills and the
// keyboard's place in it; the strip under the last row in view, and an empty date.
const twice = async (what) => {
  const c = h.center(typeof what === 'string' ? await h.waitFor(() => $$(what).find(shown), 4000, what) : what);
  await h.click(c.x, c.y);
  await h.click(c.x, c.y, { clickCount: 2 });
  await h.sleep(500);
};
const m = await read('fixture-outline.pdf', 12);
const s = app.study;
const here = () => reader.pageHere();
const at = here();

// ---- “Make a card of it”, twice
await pickUp(12, 'the number of trials');
await twice('#picked [data-act="card"]');
h.check('a double click on “Make a card of it” leaves the card open', shown('#card-pop') && !s.cards.size, `${s.cards.size} cards`);
h.check('and the cursor in its question', document.activeElement === $('#cd-front'));

// ---- “Blank it out” takes nothing away that was typed
await h.type('What is n here?');
await press('[data-act="blank"]');
await h.sleep(150);
const gap = $('#cd-front').value;
h.check('the sentence has a gap', gap.includes('[…]') && gap !== 'What is n here?', gap);
await press('#cd-front');
await h.key('End', { meta: true }).catch(() => {});
$('#cd-front').setSelectionRange(gap.length, gap.length);
await h.type(' (Hint: count)');
await press('[data-act="blank"]');
await h.sleep(150);
same('pressed again, the question typed before is back', $('#cd-front').value, 'What is n here?');
await press('[data-act="blank"]');
await h.sleep(150);
same('and once more, the gap with what was added to it', $('#cd-front').value, `${gap} (Hint: count)`);
await press('[data-act="swap"]');
await press('[data-act="blank"]');
await h.sleep(150);
same('swapped, the other version has changed sides too', [$('#cd-front').value, $('#cd-back').value], ['the number of trials', 'What is n here?']);
await press('[data-act="swap"]');

// ---- “Done”, twice
await twice('#card-pop [data-act="done"]');
await still();
same('a double click on “Done” keeps the card once and turns no page', [s.cards.size, here(), shown('#card-pop')], [1, at, false]);

// ---- a sticky note's own button, twice
await pickUp(12, 'the number of trials');
await press('#picked [data-act="note"]');
await h.sleep(300);
await h.type('One?');
await press('#note-pop [data-act="ask"]');
await h.sleep(200);
const done = $$('#note-pop button').filter(shown).pop();
h.log('the note’s last button:', done && (done.getAttribute('aria-label') || words(done)));
await twice(done);
await still();
same('nor does a double click on the button of a note', [here(), shown('#note-pop')], [at, false]);

// a second question, and a card with one side only, and most of a chapter read
await pickUp(12, 'the number of trials');
await press('#picked [data-act="note"]');
await h.sleep(300);
await h.type('Two?');
await press('#note-pop [data-act="ask"]');
await h.key('Escape');
await h.sleep(300);
await shut();
const [one] = [...s.cards.values()];
await s.saveCard({ ...one, back: { t: '', pic: false } });
const row = s.rows(m).find((r) => r.title.startsWith('2.1'));
s.setDue(m, row.k, s.today() + 3);
const rec = s.rec(m.id);
for (let p = row.from; p < row.to; p++) rec.dwell[p] = 60;

// ---- the questions
await h.key('s');
await h.sleep(500);
await press('#panel [data-tab="ask"]');
await h.sleep(300);
same('two questions', $$('#sy-ask .sy-q').length, 2);
await twice($('#sy-ask .sy-q label'));
same('a double click ticks one of them', [$$('#sy-ask .sy-q').length, m.notes.filter((n) => n.answered).length], [1, 1]);
await h.sleep(500);
await press('#sy-ask [data-act="answered"]');
await h.sleep(200);
same('both are listed', $$('#sy-ask .sy-q').length, 2);
await press('#sy-ask .sy-q.done label');
await h.sleep(300);
await press('#sy-ask [data-act="answered"]').catch(() => {});
await h.sleep(200);

// with the keyboard: Tab to the first tick, Space, and the keyboard is on the next one
$('#sy-ask .sy-q input').focus();
await h.key(' ');
await h.sleep(300);
const now = document.activeElement;
h.check('ticked with the keyboard, the next one has it', now && now.matches('#sy-ask .sy-q input'), now && now.outerHTML.slice(0, 100));

// ---- today: what is left of a part, not all of it
await press('#panel [data-tab="today"]');
await h.sleep(300);
h.log('to read:', words('#sy-today .rows.books'));
h.check('the part says how much of it is left', /· about \d+ min left ·/.test(words('#sy-today .rows.books')), words('#sy-today .rows.books'));
await h.snap('today', { scale: 1 });
await press('#panel [data-tab="books"]');
await h.sleep(300);
h.check('no drill where the only card is not finished', !$$('#sy-books [data-act="drill"]').length, words('#sy-books'));
await h.snap('books', { scale: 0.8 });
await h.key('Escape');
await h.sleep(300);

// ---- the strip under the last row in view, and a date that is not set
await read('fixture-outline.pdf', 12);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await h.sleep(400);
const box = $('#panel').getBoundingClientRect();
const last = $$('.pl-row').filter((li) => li.getBoundingClientRect().bottom <= Math.min(box.bottom, window.innerHeight)).pop();
const more = last.querySelector('[data-act="pl-more"]');
const c = h.center(more);
await h.click(c.x, c.y);
await h.sleep(300);
const strip = last.querySelector('.pl-strip').getBoundingClientRect();
const view = ui.panelBody.getBoundingClientRect();
h.check('the strip under the last row in view is in view', strip.bottom <= view.bottom + 1, `${Math.round(strip.bottom)} of ${Math.round(view.bottom)}`);
const grey = getComputedStyle(last.querySelector('.pl-date'));
h.check('an empty date is grey', +grey.opacity < 0.7, `${grey.opacity} ${grey.color}`);
await h.snap('strip', { scale: 1 });
const f = last.querySelector('.pl-date');
f.value = new Date((s.today() + 9) * 86400000).toISOString().slice(0, 10);
f.dispatchEvent(new Event('change', { bubbles: true }));
await h.sleep(300);
same('a date that is set is not', getComputedStyle(last.querySelector('.pl-date')).opacity, '1');
await h.snap('dated', { scale: 1 });
