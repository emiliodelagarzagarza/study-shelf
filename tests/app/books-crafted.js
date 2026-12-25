// timeout 170
// A book whose title, author, contents, page names and words are all HTML (make/make-crafted.mjs): wherever Folio shows
// them they are read as words. No element of theirs comes into the page, and nothing they say is run.
const got = []; // what came into the page out of the book, and where
let where = 'the start';
const mine = (el) => el.nodeType === 1 && (el.matches('[data-crafted]') ? [el] : [...el.querySelectorAll('[data-crafted]')]);
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'attributes') got.push(`${where}: ${m.target.tagName} was given ${m.attributeName}`);
    else for (const n of m.addedNodes) for (const el of mine(n) || []) got.push(`${where}: ${el.outerHTML.slice(0, 110)}`);
  }
}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-crafted'] });
const quiet = async (place, is, what) => {
  await h.sleep(350);
  h.check(`${place}: it is there, as words`, is, what);
  h.check(`${place}: nothing of it came in as HTML`, !got.length && window.crafted === undefined, [...got.splice(0).slice(0, 3), `run ${window.crafted || 0} times`]);
  window.crafted = undefined;
  where = `after ${place}`;
};
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');

// ---- first the test itself: does it see what it looks for?
const probe = document.createElement('div');
document.body.append(probe);
probe.innerHTML = '<b data-crafted></b>';
await h.sleep(50);
h.check('an element of that kind is noticed', got.splice(0).length > 0);
probe.remove();

const m = await read('crafted.pdf', 6);
const evil = 'data-crafted src="none"';
same('its title, author and page names are HTML', [m.title.includes(evil), m.author.includes(evil), reader.pageName(6).includes(evil), (m.outline || []).every((o) => o.title.includes(evil))], [true, true, true, true]);
await quiet('the open book', words('#rb-left').includes(evil), words('#rb-left'));

ui.toggleGoto(true);
$('#goto-num').blur(); // (while the cursor stands in the field, the page's name is only grey in it)
await quiet('“Go to a page”', $('#goto-num').value.includes(evil));
ui.toggleGoto(false);
await h.sleep(200);

ui.openBook('contents');
await h.sleep(500);
await quiet('Contents', $$('#panel [data-pane="contents"] .n').filter((x) => words(x).includes(evil)).length === 6, words('#panel [data-pane="contents"]').slice(0, 200));
await press($$('#panel [data-pane="contents"] [data-page]')[4]);
await h.sleep(1500);
await still();
await quiet('the way back', shown('#rb-back') && words('#rb-back').includes(evil), words('#rb-back'));

for (const tab of ['plan', 'pages', 'flags', 'notes']) {
  if (tab === 'flags') reader.toggleBookmark();
  ui.openBook(tab);
  await h.sleep(500);
  if (tab === 'plan') {
    await h.waitFor(() => $$('.pl-row').length, 6000, 'the chapters');
    await press($$('.pl-row')[1].querySelector('[data-act="pl-more"]'));
  }
  await quiet({ plan: 'Chapters', pages: 'Pages', flags: 'Bookmarks', notes: 'Your notes' }[tab], tab === 'notes' || $(`#panel [data-pane="${tab}"]`).innerHTML.includes('&lt;img') || words('#panel').includes(evil));
}

ui.openSearch('craftedword');
await h.waitFor(() => $$('.finds li').length > 5, 9000, 'what was found');
await press($$('.finds li button')[8]);
await h.sleep(1500);
await still();
await quiet('the search', words('#panel').includes(evil) || shown('#finder'), words('#finder'));
ui.openSearch('Heading5');
await h.waitFor(() => $$('.finds li').length, 9000, 'what was found');
await quiet('a search which finds the HTML', $$('.finds li').some((x) => words(x).includes('data-crafted')), words('.finds'));
if (shown('#find-end')) await press('#find-end');
if (ui.panelMode) ui.closePanel();
await h.sleep(400);

// ---- a highlight, a note, a question and cards of its words
const n = reader.pageHere();
reader.goToPage(9);
await h.sleep(900);
await still();
await pickUp(9, 'craftedword9 and <b data-crafted>says</b>');
await quiet('picked up words', shown('#picked'));
await press('#picked [data-act="note"]');
await h.sleep(400);
await h.type('<img data-crafted src="none" onerror="window.crafted = 1">?');
await press('#note-pop [data-act="ask"]');
await quiet('a note', shown('#note-pop'));
await h.key('Escape');
await h.sleep(500);
await pickUp(9, 'Line 4 of sheet 9 is craftedword9 and <b data-crafted>says</b>');
await press('#picked [data-act="card"]');
await h.waitFor(() => shown('#card-pop'), 4000, 'the composer');
await quiet('the card composer', $('#cd-back').value.includes('<b data-crafted>') || $('#cd-front').value.includes('<b data-crafted>'), [$('#cd-front').value, $('#cd-back').value]);
await h.key('Escape');
await h.sleep(500);
if (shown('#card-pop')) ui.shut && ui.pop && (await h.key('Escape'));
await s.addCard({ book: m.id, page: 9, front: { t: '<img data-crafted src="none" onerror="window.crafted = 1">' }, back: { t: 'x" data-crafted="1"><b data-crafted>back</b>' } });
ui.openBook('cards');
await h.sleep(500);
await quiet('Cards', words('#panel').includes('<img data-crafted'), words('#panel').slice(0, 200));
ui.openBook('notes');
await h.sleep(500);
await quiet('Your notes, with a note', words('#panel').includes('<img data-crafted'), words('#panel').slice(0, 200));
ui.closePanel();
await h.sleep(300);

// ---- the review, and a recall of one of its parts
const rows = s.planOf(m).rows;
s.tick(m, rows[0].k, true);
s.setDue(m, rows[1].k, s.today() - 1);
later(3);
window.dispatchEvent(new Event('focus'));
await h.sleep(300);
ui.openReview({ kind: 'cards' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the review');
await h.key(' ');
await quiet('a review', words('#rv-body').includes('<img data-crafted') || words('#rv-body').includes('craftedword9'), words('#rv-body').slice(0, 300));
await press($$('#rv-body [data-act="rv-edit"], #review [data-act="rv-edit"]').find(shown));
await quiet('a card changed in it', $$('#rv-front, #rv-back').length === 2);
await h.key('Escape');
await h.sleep(200);
await h.key('Escape');
await h.sleep(300);
if (ui.reviewing) await h.key('Escape');
await h.sleep(300);
ui.openReview({ kind: 'recall' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the recall');
await quiet('a recall', words('#rv-body').includes(evil), words('#rv-body').slice(0, 300));
await h.key('Escape');
await h.sleep(200);
await press($$('#review [data-act="rv-show"]').find(shown));
await h.sleep(900);
await quiet('what was in the part', shown('#rv-cues'), words('#rv-cues').slice(0, 300));
await h.key('Escape');
await h.sleep(300);
if (ui.reviewing) await h.key('Escape');
await h.sleep(300);

// ---- on the shelf
await shut();
app.selectBook(m.id);
await h.sleep(600);
await quiet('the shelf', words('#bar-name').includes(evil) || !shown('#bar-name'), words('#bar-name'));
ui.openDetails(app.metas.find((x) => x.id === m.id));
await h.sleep(900);
await quiet('its details', words('#panel .goon').includes(evil) && words('#panel h1').includes(evil), words('#panel .goon'));
await press('#panel [data-tab="book"]');
await quiet('the book itself', $('#f-title').value.includes(evil));
ui.closePanel();
await h.sleep(300);
ui.openIndex();
await quiet('All books', words('#panel').includes(evil));
for (const tab of ['today', 'books', 'ask']) {
  ui.openStudy(tab);
  await h.sleep(500);
  await quiet(`Study, ${tab}`, words(`#sy-${tab}`).includes(tab === 'ask' ? '<img data-crafted' : evil), words(`#sy-${tab}`).slice(0, 200));
}
ui.closePanel();
await h.sleep(300);

// ---- the same in a text, which Folio sets into pages itself
const md = await read('crafted.md', 2);
h.log('the title of the text:', md.title, '· its parts:', JSON.stringify((md.outline || []).map((o) => o.title)));
h.check('nothing of a text is taken for HTML of ours', md.title.length > 0 && !got.length && window.crafted === undefined, [md.title, ...got]);
ui.openBook('contents');
await h.sleep(500);
await quiet('a text and its Contents', $$('#panel [data-pane="contents"] li').length >= 4 && words('#panel').includes('data-crafted'), words('#panel').slice(0, 200));
ui.openBook('plan');
await h.sleep(500);
await quiet('its Chapters', words('#panel').includes('data-crafted'));
await shut();

// ---- and code that somebody forgot to keep out would not be run: the page forbids it (index.html)
const bad = document.createElement('div');
bad.innerHTML = '<button type="button" onclick="window.crafted = 7">x</button>';
document.body.append(bad);
bad.firstChild.click();
const script = document.createElement('script');
script.textContent = 'window.crafted = 8';
document.body.append(script);
await h.sleep(600);
same('code written into the page is not run', window.crafted, undefined);
bad.remove();
script.remove();
