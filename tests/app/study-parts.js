// timeout 110
// Parts that share a page, the outline entry without a title, dates on sections the list does not show, the time of a part
// added where you are, and a recall that was dropped and is wanted again.
const s = app.study;
const li = (t) => $$('.pl-row').find((x) => x.querySelector('b').textContent.startsWith(t));
const line = (t) => words(li(t).querySelector('small'));
const plan = async (deep) => {
  ui.openBook('plan');
  await h.waitFor(() => $$('.pl-row').length, 5000, 'the list');
  await h.sleep(300);
  await press(`#pl-deep [data-deep="${deep}"]`);
  await h.sleep(250);
};
const strip = async (t) => {
  const more = li(t).querySelector('[data-act="pl-more"]');
  if (more.getAttribute('aria-expanded') !== 'true') await press(more); // (the one that was open is open again)
  await h.sleep(250);
};

// ---- notes whose sections begin anywhere on a page: the last page of one part is the first of the next
const a = await read('article.pdf', 1);
await plan(1);
const begins = Object.fromEntries(a.outline.map((o) => [o.title, o.page]));
same('every part is listed from the page it begins on', $$('.pl-row').map((x) => +words(x.querySelector('small span')).split('–')[0]), $$('.pl-row').map((x) => begins[words(x.querySelector('b'))]));
const part = (t) => s.rows(a).find((r) => r.title.startsWith(t));
same('chapter 3 has the page its last section begins on, and so has chapter 4', ['3 ', '3.2', '4 '].map((t) => [part(t).from, part(t).to]), [[5, 7], [7, 7], [7, part('4 ').to]]);
same('what stands under an entry without a title takes its place', [a.outline.some((o) => !o.title), li('Solutions').dataset.d], [false, '0']);
await h.snap('shared', { scale: 0.8 });
ui.closePanel();
reader.goToPage(7);
await still();
await h.sleep(300);
await pickUp(7, 'Line 14 of sheet 7');
await press('#picked [data-mark="yellow"]');
await h.sleep(400);
s.tick(a, part('3.2').k, true);
await shut();

// ---- dates on sections, the list showing chapters only; a part of your own where you are
const m = await read('fixture-outline.pdf', 20);
await plan(1);
$('#pl-dates').open = true;
$('#pl-end').value = new Date((s.today() + 20) * 86400000).toISOString().slice(0, 10);
await press('[data-act="pl-spread"]');
await h.sleep(300);
const rec = s.rec(m.id);
h.check('the sections have dates', Object.keys(rec.due).length > 6, Object.keys(rec.due).length);
await plan(0);
h.check('a chapter whose sections have the dates says by when the next is to be read', $$('.pl-row').every((x) => /next part (by|today|tomorrow|due)/.test(words(x))), $$('.pl-row').map(words).join(' ¦ '));
await h.snap('hidden-dates', { scale: 0.8 });
$('#pl-own').open = true;
for (const [id, v] of [['pl-own-title', 'Problem set 3'], ['pl-own-from', '20'], ['pl-own-to', '24']]) $(`#${id}`).value = v;
await press('[data-act="pl-own-add"]');
await h.sleep(300);
const own = rec.own[rec.own.length - 1];
const secs0 = s.bookSecs(m.id);
later(0, 4 / 60);
const p = onPage(21, 0.5, 0.9);
await h.click(p.x, p.y);
await h.sleep(300);
h.check('four minutes on, the book has them', s.bookSecs(m.id) - secs0 >= 235, s.bookSecs(m.id) - secs0);
near('… and so has the part that was added where you are', rec.per[own.k] || 0, s.bookSecs(m.id) - secs0, 5);

// ---- recalls: what the strip says of them, and one that was dropped
if (!shown('#panel')) await plan(0);
await strip('1. ');
h.check('nothing is said of a recall before the part is read', !shown('#pl-recall'));
await press(li('1. ').querySelector('.pl-tick'));
await press(li('2. ').querySelector('.pl-tick'));
await h.sleep(300);
h.check('ticked: the strip says when it is asked back', /^Recall 1 of 3 (on|in|tomorrow)/.test(words('#pl-recall')), words('#pl-recall'));
await h.snap('strip', { scale: 0.8 });
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(400);
h.check('two days later it is due', /is due/.test(words('#pl-recall')), words('#pl-recall'));
await shut();
ui.openReview({ kind: 'recall' });
await h.sleep(500);
await h.type('x');
await h.key('Enter', { meta: true });
await h.waitFor(() => shown('#rv-cues'), 6000, 'what was in it');
await h.sleep(300);
h.check('what was marked on the shared page is shown when 3.2 is recalled', words('#rv-cues').includes('Line 14'), words('#rv-body').slice(0, 300));
await h.key('1');
await h.sleep(300);
await h.key(' ');
await h.sleep(400);
h.check('chapter 1 comes next', words('.rv-title').startsWith('1.'), words('.rv-title'));
await press('[data-act="rv-drop"]');
await h.sleep(200);
await press('[data-act="rv-drop-yes"]');
await h.sleep(400);
ui.closeReview();
await h.sleep(300);
await read('fixture-outline.pdf', 2);
await plan(0);
await strip('1. ');
h.check('the strip says that it is not asked for any more', /not asked/i.test(words('#pl-recall')), words('#pl-recall'));
await press(li('1. ').querySelector('.pl-tick'));
await h.sleep(300);
await press(li('1. ').querySelector('.pl-tick'));
await h.sleep(300);
const r = rec.recall[s.rows(m).find((x) => x.title.startsWith('1. ')).k];
same('ticked anew, it is asked for again in two days', r && [r.done, r.due - s.today()], [false, 2]);
