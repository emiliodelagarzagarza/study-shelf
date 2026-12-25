// timeout 110
// Every control of the study parts has a name, its words can be read against what lies behind them, and nothing sticks out.
const m = await read('fixture-outline.pdf', 6);
const s = app.study;
const colour = (css) => {
  const n = (css.match(/[\d.]+/g) || []).map(Number);
  const by = css.startsWith('color(') ? 255 : 1;
  return css === 'transparent' ? [0, 0, 0, 0] : [n[0] * by, n[1] * by, n[2] * by, n[3] ?? 1];
};
const lay = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
const ground = (el) => {
  const up = [];
  for (let e = el; e; e = e.parentElement) up.unshift(e);
  return up.reduce((c, e) => lay(colour(getComputedStyle(e).backgroundColor), c), [255, 255, 255]);
};
const lum = (c) => c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
/** How far an element's words stand off from what is behind them (1 … 21). */
const contrast = (el) => {
  const g = ground(el);
  const c = colour(getComputedStyle(el).color);
  let o = 1;
  for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
  const [x, y] = [lum(lay([c[0], c[1], c[2], c[3] * o], g)), lum(g)].sort((a, b) => b - a);
  return (x + 0.05) / (y + 0.05);
};
const called = (el) => (el.getAttribute('aria-label') || (el.labels && [...el.labels].map(words).join(' ')) || words(el) || el.title || el.placeholder || '').trim();
const look = async (name, root) => {
  const box = $(root);
  const seen = [...box.querySelectorAll('button, input, textarea, summary, select, a[href]')].filter((el) => shown(el) || (el.type === 'checkbox' && shown(el.parentElement)));
  h.check(`${name}: every control has a name`, seen.length > 0 && seen.every(called), seen.filter((el) => !called(el)).map((el) => el.outerHTML.slice(0, 90)));
  const low = [];
  for (const el of box.querySelectorAll('*')) {
    if (!shown(el) || el.closest(':disabled') || ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const c = contrast(el);
    if (c < 3) low.push([words(el).slice(0, 40), +c.toFixed(2)]);
  }
  h.check(`${name}: its words can be read`, !low.length, low);
  const out = [...box.querySelectorAll('*')].filter((el) => {
    if (!shown(el) || getComputedStyle(el).display === 'inline') return false;
    const r = el.getBoundingClientRect();
    return r.left < -1 || r.right > innerWidth + 1;
  });
  h.check(`${name}: nothing sticks out at the sides`, !out.length, out.map((el) => el.outerHTML.slice(0, 80)));
  await h.snap(name.replace(/\W+/g, '-'), { scale: 0.7 });
};

const rows = s.planOf(m).rows;
s.tick(m, rows[0].k, true);
s.setDue(m, rows[1].k, s.today() - 1);
s.setDue(m, rows[2].k, s.today() + 3);
s.addOwn(m, { title: 'Reading for Monday', from: 9, to: 12 });
await s.addCard({ book: m.id, page: 7, front: { t: 'What bounds the sum?' }, back: { t: 'The square root of the time' } });
await s.addCard({ book: m.id, page: 12, front: { t: 'And the second?' }, back: { t: 'The number of trials' } });

ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 6000, 'the list');
await h.sleep(400);
await press($$('.pl-row').find((x) => words(x).startsWith('2')).querySelector('[data-act="pl-more"]'));
await h.sleep(300);
await look('chapters', '#panel');
ui.openBook('cards');
await h.sleep(450);
await look('cards', '#panel');
await press($$('[data-pane="cards"] [data-card]').filter(shown)[0]);
await h.waitFor(() => document.activeElement && document.activeElement.id === 'cd-front', 3000, 'the composer');
await h.sleep(400); // (it fades in)
await look('composer', '#card-pop');
await h.key('Escape');
await h.sleep(300);
if (ui.panelMode) ui.closePanel();
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(400);
ui.openStudy('today');
await h.sleep(500);
await look('study', '#panel');
ui.closePanel();
await h.sleep(300);
ui.openReview({ kind: 'cards' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the review');
await h.sleep(300);
await look('review question', '#review');
await h.key(' ');
await h.sleep(300);
await look('review answer', '#review');
h.check('what is asked is told to a screen reader', words('#rv-say').length > 0, words('#rv-say'));
await h.key('Escape');
await h.sleep(300);
ui.openReview({ kind: 'recall' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the recall');
await h.sleep(300);
await look('recall', '#review');
await h.type('A few words');
await h.key('Enter', { meta: true });
await h.sleep(400);
await look('recall cues', '#review');
await h.key('Escape');
