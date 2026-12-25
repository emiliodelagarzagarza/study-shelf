// timeout 120
// While something is being written, a click beside its field, on a button or on a colour, and the slightest pinch leave the
// cursor where it is: what is typed next would be keys of the book. After a new shelf the next name can be typed at once, and
// Esc shuts what a slider or a tick is in.
const m = await read('fixture-outline.pdf', 6);
const at = () => (document.activeElement ? document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName : '');
const book0 = () => [reader.s, reader.tool, reader.placing, (m.bookmarks || []).length];
const { right } = reader.spreadPages();

// ---------------------------------------------------------------- a note made of words: its quote, its rim, a pinch
const some = (await textOf(right)).split(' ').slice(3, 7).join(' ');
await pickUp(right, some);
await press('#picked [data-act="note"]');
await h.waitFor(() => at() === 'note-text', 3000, 'the note');
await h.type('Why ');
const was = book0();
await press('#note-quote');
await h.type('does ');
const box = $('#note-pop').getBoundingClientRect();
await h.click(box.right - 5, box.top + box.height / 2);
await h.type('it ');
await h.pinch(innerWidth * 0.3, innerHeight / 2, 1.01, 1);
await h.sleep(200);
await h.pinch(innerWidth * 0.3, innerHeight / 2, 0.99, 1);
await h.sleep(200);
await h.type('bend');
await h.sleep(300);
await still();
same('a click on a note’s quote or on its rim, and the slightest pinch: it is written on', [at(), $('#note-text').value, m.notes.at(-1).t], ['note-text', 'Why does it bend', 'Why does it bend']);
same('and none of it reached the book', book0(), was);
await h.pinch(innerWidth * 0.3, innerHeight / 2, 1.6);
await h.sleep(600);
h.check('a pinch that is meant puts the note away and brings the page nearer', !ui.noteOpen && reader.zoomed, `${!!ui.noteOpen} ${reader.zoom}`);
reader.home();
await h.sleep(900);

// ---------------------------------------------------------------- a bookmark being named, and its colour
await h.key('b');
await h.sleep(300);
ui.openBook('flags');
await h.waitFor(() => $$('.flag input').some(shown), 4000, 'the bookmarks');
await press($$('.flag input').find(shown));
await h.type('Brag');
const tool = [reader.s, reader.tool];
await press('.flag .strip');
await h.type('g peaks');
await h.sleep(300);
const name = $$('.flag input').find(shown);
same('a click on a bookmark’s colour while it is being named: the name is written on', [document.activeElement === name, name.value], [true, 'Bragg peaks']);
same('and none of it reached the book', [reader.s, reader.tool], tool);
await h.key('Enter');
await h.sleep(300);
same('name and colour are kept', [Object.values(m.flagNames || {}), Object.keys(m.flagColors || {}).length], [['Bragg peaks'], 1]);
ui.closePanel();
await h.sleep(300);

// ---------------------------------------------------------------- Esc on a slider, and on a tick, that Tab went to
const tabTo = async (what, test) => {
  for (let i = 0; i < 60; i++) {
    await h.key('Tab');
    await h.sleep(25);
    if (document.activeElement && test(document.activeElement)) return;
  }
  throw new Error(`Tab does not get to ${what}`);
};
await h.key('l');
await h.sleep(400);
await tabTo('a slider', (x) => x.type === 'range');
await h.key('Escape');
await h.sleep(400);
same('Esc on a slider shuts the light, and the book stays open', [!!ui.popped, reader.isOpen, reader.phase], [false, true, 'reading']);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the chapters');
await tabTo('a tick', (x) => x.type === 'checkbox');
await h.key('Escape');
await h.sleep(400);
same('Esc on a chapter’s tick shuts the panel, and the book stays open', [ui.panelMode, reader.isOpen, reader.phase], [null, true, 'reading']);

// ---------------------------------------------------------------- a recall, and a click beside its field
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the chapters');
await press($$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith('1. ')).querySelector('.pl-tick'));
await h.sleep(500);
ui.closePanel();
await shut();
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(500);
app.ui.openReview({ kind: 'recall' });
await h.waitFor(() => at() === 'rv-told', 4000, 'the cursor in the recall');
await h.type('The first');
const field = $('#rv-told').getBoundingClientRect();
await h.click(field.left + field.width / 2, field.top - 24);
await h.type(' thing');
const foot = $('#rv-body').getBoundingClientRect();
await h.click(foot.left + 12, foot.bottom - 8);
await h.type(' is that order counts');
await h.sleep(200);
same('clicks beside the recall’s field: it is written on, and nothing is shown', [at(), $('#rv-told').value, ui.review.shown, ui.reviewing], ['rv-told', 'The first thing is that order counts', false, true]);
await press('[data-act="rv-show"]');
await h.sleep(400);
h.check('the button still shows what the chapter holds', ui.review.shown);
await h.key('Escape');
await h.sleep(400);

// ---------------------------------------------------------------- new shelves, one after the other
await press('#sort-btn');
await h.sleep(300);
await press('#ap-group [data-group="shelves"]');
await h.sleep(500);
await press('#ap-new-shelf');
await h.type('Calculus');
await h.key('Enter');
await h.sleep(250);
await h.type('Physics');
await h.key('Enter');
await h.sleep(250);
await h.type('Chemistry');
await press('#ap-shelves [data-add]');
await h.sleep(250);
same('three shelves named one after the other', [app.shelves.map((s) => s.name), at(), $('#ap-new-shelf').value, reader.isOpen], [['Calculus', 'Physics', 'Chemistry'], 'ap-new-shelf', '', false]);
