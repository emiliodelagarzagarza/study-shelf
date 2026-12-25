// timeout 110
// The composer: what is typed in it is never lost, whatever else is pressed meanwhile, and all of it can be reached in a low window.
const m = await read('fixture-outline.pdf', 6);
const s = app.study;
const focus = () => (document.activeElement && document.activeElement.id) || '';
const cursor = (id) => h.waitFor(() => focus() === id, 3000, `the cursor in ${id}`);
const kept = () => [...s.cards.values()].sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
const last = () => kept().pop();
/** The composer on words of the page that lies open. */
const compose = async (page = 6) => {
  const t = await h.waitFor(() => reader.text.words(page), 8000, 'the words');
  const line = t.lines.find((l) => l.b - l.a > 50);
  const got = await pickUp(page, t.str.slice(line.a, line.b).trim().split(/\s+/).slice(1, 5).join(' '));
  await press('#picked [data-act="card"]');
  await cursor('cd-front');
  return got;
};

const got = await compose();
same('the words are the answer, and the cursor is in the question', [$('#cd-back').value, focus()], [got, 'cd-front']);

// ---- the bars, with the composer open
await h.type('What does ');
ui.pokeChrome();
await h.sleep(500);
await press('#rb-bookmark');
await h.type('it say?');
same('a button of the bar does not take the cursor away', [$('#cd-front').value, focus(), !!reader.tool], ['What does it say?', 'cd-front', false]);

// ---- an accent or a Chinese character being typed: its Esc and Enter are the keyboard's
$('#cd-front').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true, cancelable: true }));
await h.sleep(150);
h.check('an Esc of the input method does not shut it', shown('#card-pop'));

// ---- “Blank it out”, there and back again
await press('#cd-back');
document.execCommand('selectAll');
document.execCommand('insertText', false, 'What I say it is.');
const blank = () => $$('#cd-acts button').find((b) => /blank/i.test(words(b)));
const texts = () => [$('#cd-front').value, $('#cd-back').value];
const plain = texts();
await press(blank());
await h.sleep(150);
h.check('“Blank it out” asks with the sentence of the page and a gap in it', texts()[0].includes('[…]') && texts()[1] === got, texts().join(' | '));
await press(blank());
await h.sleep(150);
same('pressed again both sides are as they were', texts(), plain);
await h.key('Escape');
await h.waitFor(() => !shown('#card-pop'), 3000, 'the composer to shut');
await h.sleep(200);
same('Esc keeps the card', [last().front.t, last().back.t], plain);

// ---- its row in the list pressed again while it stands there with something new in it
ui.openBook('cards');
await h.sleep(450);
const row = () => $$('[data-pane="cards"] [data-card]').filter(shown)[0];
await press(row());
await cursor('cd-front');
$('#cd-front').setSelectionRange(1e4, 1e4);
await h.type(' Really?');
await h.sleep(500); // (longer than a double click)
await press(row());
await h.sleep(300);
same('the same card asked for again stands as you left it', $('#cd-front').value, `${plain[0]} Really?`);
await press('#cd-acts [data-act="snip"]'); // (the panel gives way to the page)
await h.waitFor(() => reader.snipping, 3000, 'the snip mode');
ui.openBook('cards');
await h.sleep(450);
await press(row());
await h.sleep(300);
h.check('… also when it is only out of the way for a snip, which is over then', shown('#card-pop') && !reader.snipping && $('#cd-front').value === `${plain[0]} Really?`, `${$('#cd-front').value}`);
await h.key('Enter', { meta: true });
await h.sleep(300);
same('⌘Enter keeps it', last().front.t, `${plain[0]} Really?`);

// ---- a long text is not cut by being looked at
const long = 'a long answer '.repeat(200) + 'THE END';
await s.saveCard({ ...last(), back: { ...last().back, t: long } });
await press(row());
await cursor('cd-front');
await h.key('Escape');
await h.sleep(300);
same('a card of 2,800 letters is whole after a look at it', last().back.t.length, long.length);

// ---- the bin asks once more; the second click of a double one is no answer
await press(row());
await cursor('cd-front');
const n = kept().length;
const bin = $$('#cd-foot button').find((b) => /delete/i.test(`${b.getAttribute('aria-label') || ''} ${words(b)}`));
const c = h.center(bin);
await h.click(c.x, c.y);
await h.click(c.x, c.y, { clickCount: 2 });
await h.sleep(300);
h.check('a double click on the bin deletes nothing', kept().length === n && shown('#card-pop'));
await h.key('Escape');
await h.sleep(300);
if (ui.panelMode) ui.closePanel();

// ---- two pictures in the smallest window
await h.native('resize', { width: 900, height: 600 });
await h.sleep(900);
await still();
const { left, right } = reader.spreadPages();
const snip = async (page) => {
  const [a, b] = [onPage(page, 0.15, 0.3), onPage(page, 0.85, 0.5)];
  await h.drag(a.x, a.y, b.x, b.y, { steps: 8 });
  await h.waitFor(() => shown('#card-pop'), 5000, 'the composer');
  await h.sleep(300);
};
await h.key('x');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode');
await snip(right);
await press('#cd-acts [data-act="snip"]');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode again');
await snip(left);
const inside = (what) => {
  const r = $(what).getBoundingClientRect();
  const p = $('#card-pop').getBoundingClientRect();
  return r.top >= p.top - 1 && r.bottom <= p.bottom + 1 && p.bottom <= innerHeight && p.top >= 0;
};
const free = (id) => $(`#${id}`).getBoundingClientRect().bottom <= $('#cd-foot').getBoundingClientRect().top + 1;
h.check('two pictures at 900 by 600: “Done” is in view', inside('#cd-foot [data-act="done"]'));
h.check('… and so is the field with the cursor, clear of the foot', !!focus() && inside(`#${focus()}`) && free(focus()), focus());
await h.key('Tab');
await h.sleep(150);
if (/^cd-(front|back)$/.test(focus())) h.check('… and the one Tab leads to', inside(`#${focus()}`) && free(focus()), focus());
await h.snap('two-pictures-low-window', { scale: 0.8 });
$('#cd-back').focus({ preventScroll: true });
await h.key('Tab', { shift: true });
await h.sleep(150);
h.check('⇧Tab from the answer goes to the buttons of its picture', document.activeElement.matches('button') && !!document.activeElement.closest('#card-pop'), document.activeElement.outerHTML.slice(0, 120));
$('#cd-front').focus({ preventScroll: true });
await h.key('Tab');
await h.sleep(150);
same('Tab from the question goes straight to the answer', focus(), 'cd-back');
await h.key('Escape');
await h.sleep(400);
h.check('it is kept with both', !!last().front.pic && !!last().back.pic);
