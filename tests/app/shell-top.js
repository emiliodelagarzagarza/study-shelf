// timeout 150
// In the Mac app the page runs on behind the title bar. A press there moves the window and never reaches the page, so nothing
// that is to be pressed may stand under it: not the bars, not a panel, not what stands beside a word high on a page.
const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 0;
h.check('the page knows how high the title bar is', bar >= 20 && bar <= 60, bar);

const [w0, h0] = [innerWidth, innerHeight];

const under = (root = 'body') =>
  [...$(root).querySelectorAll('button, input, textarea, summary, select, a[href]')]
    .filter((el) => shown(el) && !el.closest('[inert]') && getComputedStyle(el).pointerEvents !== 'none') // (bars that have gone for reading stand a little higher)
    .filter((el) => {
      // (what is scrolled out of its list is not there to be pressed)
      let r = el.getBoundingClientRect();
      let top = r.top;
      for (let e = el.parentElement; e; e = e.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowY)) top = Math.max(top, e.getBoundingClientRect().top);
      return r.bottom > 0 && top < bar;
    })
    .map((el) => `${el.id || el.dataset.act || words(el).slice(0, 30)} at ${Math.round(el.getBoundingClientRect().top)}`);
const clear = async (name) => {
  await h.sleep(350);
  same(`${name}: nothing to press lies under the title bar`, under(), []);
  await h.snap(name.replace(/\W+/g, '-'), { scale: 0.6 });
};

const m = await book('fixture-outline.pdf');
await h.sleep(600);
await clear('the shelf');
// a title over the shelf that is too long to stand between the buttons stands below them, in a low window too
await book('fixture-book.txt');
await h.sleep(700);
for (const [w, ht] of [[900, 600], [1000, 600], [1000, 700], [1280, 860]]) {
  await h.native('resize', { width: w, height: ht });
  await h.sleep(900);
  const { em, list, shared } = app.titles;
  const over = list
    .map((t) => ({ t: t.set, wide: t.w[0] * t.front, head: shared.line.value - 0.72 * em * t.front }))
    .filter((t) => t.wide > innerWidth - 2 * 205 && t.head < bar + 44);
  same(`no title runs into the buttons (${w} by ${ht})`, over, []);
}
await h.native('resize', { width: w0, height: h0 });
await h.sleep(600);
await press('#study-btn');
await clear('the study panel');
await press('#study-btn');
ui.openSettings();
await clear('the settings');
ui.closePanel();
await read('fixture-outline.pdf', 6);
ui.pokeChrome();
await clear('a book');
// the open book lies under the strip in any window, and a page read from its top begins there
const strip = app.overTop;
for (const [w, ht] of [[1280, 860], [900, 600], [760, 950]]) {
  await h.native('resize', { width: w, height: ht });
  await h.sleep(900);
  await still();
  const head = Math.round(reader.solo ? onPage(reader.pageHere(), 0.5, 0).y : reader.projectBook(reader.readFit()).top);
  h.check(`the book lies under the title bar (${w} by ${ht})`, head >= strip && head < strip + 60, [head, strip]);
}
await h.native('resize', { width: w0, height: h0 });
await h.sleep(900);
await still();
reader.toggleZoomAt(innerWidth * 0.7, innerHeight * 0.4);
await h.sleep(1200);
const near = reader.pageHere();
await h.key('ArrowRight');
await still();
await h.sleep(1200);
const upper = Math.round(onPage(reader.pageHere(), 0.5, 0).y);
h.check('close up, the next page is read from its top', reader.pageHere() !== near && upper >= strip - 1 && upper < strip + 40, [near, reader.pageHere(), upper, strip]);
reader.home();
await h.sleep(800);
reader.goToPage(6);
await still();
ui.pokeChrome();
await h.sleep(600);
ui.openBook('plan');
await clear('the chapters');
ui.closePanel();
await h.sleep(300);

// words in the first line of a page: the bar that comes with them, then a card made of them, then a note
const t = await h.waitFor(() => reader.text.words(6), 8000, 'the words');
const line = t.lines[0];
const said = t.str.slice(line.a, line.b).trim();
await pickUp(6, said.split(/\s+/).slice(0, 2).join(' '));
await clear('words picked up');
const pop = $('#picked').getBoundingClientRect();
h.log(`words at ${Math.round(reader.pickedBox().t)}, their bar at ${Math.round(pop.top)} to ${Math.round(pop.bottom)}`);
await press('#picked [data-act="card"]');
await h.waitFor(() => shown('#card-pop'), 4000, 'the composer');
await clear('the composer beside words high up');
const top = $('#bar').getBoundingClientRect();
h.check('the composer stands under the bar', $('#card-pop').getBoundingClientRect().top >= top.bottom - 1, [$('#card-pop').getBoundingClientRect().top, top.bottom]);
// a long answer: it grows down, and then up, but not under the bar
$('#cd-back').focus();
$('#cd-back').value = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
$('#cd-back').dispatchEvent(new Event('input', { bubbles: true }));
$('#cd-front').value = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
$('#cd-front').dispatchEvent(new Event('input', { bubbles: true }));
await h.sleep(300);
const pr = $('#card-pop').getBoundingClientRect();
h.check('grown long it stays between the bars', pr.top >= top.bottom - 1 && pr.bottom <= innerHeight - 60, [pr.top, pr.bottom, innerHeight]);
await clear('a long card');
$('#cd-front').value = 'What is it?';
$('#cd-back').value = 'This';
await press('#card-pop [data-act="done"]');
await h.sleep(500);

// a sticky note at the head of the page
const note = reader.addNote(6, 0.6, 0.02);
await h.sleep(300);
ui.openNote(note);
await clear('a note at the head of a page');
h.check('it stands under the bar', $('#note-pop').getBoundingClientRect().top >= top.bottom - 1, [$('#note-pop').getBoundingClientRect().top, top.bottom]);
ui.closePopovers();

// the review
await shut();
await app.study.addCard({ book: m.id, page: 7, front: { t: 'What bounds the sum?' }, back: { t: 'The square root of the time' } });
later(3);
await press('#study-btn');
await h.sleep(400);
await press('#sy-today [data-act="review"], #sy-today .btn.main');
await h.waitFor(() => shown('#review'), 5000, 'the review');
await clear('the review');
await h.key(' ');
await clear('the review with its answer');
