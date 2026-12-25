// What every scenario has at hand (run.mjs puts this in front of each). `h` is the driver's helper, see macos/README.md.
const app = window.folio;
const { reader, ui } = app;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
/** Really on the screen: not hidden, not of no size, not see-through. */
const shown = (what) => {
  const el = typeof what === 'string' ? $(what) : what;
  if (!el || !el.isConnected || el.closest('[hidden]')) return false;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
};
/** An element's text on one line, blanks as single spaces. */
const words = (what) => {
  const el = typeof what === 'string' ? $(what) : what;
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
};
const same = (name, got, want) => h.check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
const near = (name, got, want, by) => h.check(name, Math.abs(got - want) <= by, `got ${got}, wanted ${want} give or take ${by}`);
/** A click where a person would click, after bringing the element into view. */
const press = async (what, opts) => {
  const el = typeof what === 'string' ? await h.waitFor(() => $$(what).find(shown), 5000, what) : what;
  el.scrollIntoView({ block: 'nearest' });
  await h.frames(2);
  const c = h.center(el);
  const hit = document.elementFromPoint(c.x, c.y);
  if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) throw new Error(`${typeof what === 'string' ? what : el.outerHTML.slice(0, 80)} is covered by ${hit ? hit.outerHTML.slice(0, 80) : 'nothing'}`);
  await h.click(c.x, c.y, opts);
  await h.frames(3);
};
const still = () => h.waitFor(() => !reader.flights.length && !reader.fan, 12000, 'the pages to lie still');
/** A book in the library, by file name (added the first time). */
const book = async (file) => app.metas.find((m) => m.fileName === file) || (await h.importFixture(file), app.metas.find((m) => m.fileName === file));
/** Open it and wait until it can be read; → the reader's own record of it. */
const read = async (file, page) => {
  const m = await book(file);
  if (reader.isOpen && reader.meta.id !== m.id) await shut();
  if (!reader.isOpen) app.openBookById(m.id, page);
  else if (page) reader.goToPage(page);
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc && reader.meta.id === m.id, 25000, `${file} to open`);
  await still();
  reader.text.hurry();
  await h.waitFor(() => reader.text.ready, 20000, 'its text');
  await h.sleep(250);
  return reader.meta;
};
const shut = async () => {
  if (reader.isOpen) reader.close();
  await h.waitFor(() => !reader.isOpen, 12000, 'the book to close');
  await h.sleep(300);
};
/** Days (and hours) later, for everything in the page that asks what time it is. */
const RealDate = Date;
let ahead = 0;
window.Date = class Date extends RealDate {
  constructor(...a) {
    if (a.length) super(...a);
    else super(RealDate.now() + ahead);
  }
  static now() {
    return RealDate.now() + ahead;
  }
};
const later = (days, hours = 0) => (ahead += (days * 24 + hours) * 3600000);
/** Everything in one store of a database, straight from the disk's side of it. */
const stored = (name, store) =>
  new Promise((ok, no) => {
    const q = indexedDB.open(name);
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const db = q.result;
      if (!db.objectStoreNames.contains(store)) return db.close(), ok([]);
      const all = db.transaction(store).objectStore(store).getAll();
      all.onsuccess = () => (db.close(), ok(all.result));
      all.onerror = () => (db.close(), no(all.error));
    };
  });
/** The text on the (test) clipboard. */
const clip = async () => ((await h.native('pasteboard')) || {}).string || '';
/** Where a spot of a page that lies open is on the screen: u across it from its left edge, v down from its head (0 … 1). */
const onPage = (page, u, v) => {
  const q = reader.pagePx(page, u, v);
  if (!q) throw new Error(`page ${page} does not lie open`);
  return { x: q[0], y: q[1] };
};
/** A page's words on one line, once they are there. */
const textOf = async (page) => (await h.waitFor(() => reader.text.words(page), 10000, `the words of page ${page}`)).str.replace(/\s+/g, ' ').trim();
const came = []; // the last things the pointer, the keyboard and the window did
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'keydown', 'blur', 'focus'])
  window.addEventListener(type, (e) => (came.push([Math.round(performance.now()), type, Math.round(e.clientX || 0), Math.round(e.clientY || 0), e.buttons]), came.length > 60 && came.shift()), true);
/** Words picked up with the mouse, held on the first and drawn out to the last, as they stand on that page. → what is picked. */
const pickUp = async (page, text) => {
  const t = await h.waitFor(() => reader.text.words(page), 8000, `the words of page ${page}`);
  const a = t.str.replace(/\n/g, ' ').indexOf(text);
  if (a < 0) throw new Error(`“${text}” is not on page ${page}`);
  const b = a + text.length - 1;
  const mid = (i) => {
    const l = t.lines.find((x) => i >= x.a && i < x.b);
    return onPage(page, (t.xs[i] + t.xe[i]) / 2, (l.y0 + l.y1) / 2);
  };
  const p = mid(a);
  const q = mid(b);
  for (let go = 1; ; go++) {
    const from = performance.now();
    await h.mouse('move', p.x, p.y);
    await h.mouse('down', p.x, p.y);
    if (await h.waitFor(() => reader.picked, 2500, 'a word to be picked up').then(() => true, () => false)) break;
    // (seen once in some seventy goes, the first press after a book was opened: what came is written down, and it is tried again)
    const g = reader.gesture;
    h.log(`the hold picked nothing up (go ${go}): gesture ${g && g.mode}, pointers ${reader.pointers.size}, phase ${reader.phase}, popped ${ui.popped && ui.popped.id}, came: ${JSON.stringify(came.filter((x) => x[0] >= from - 1500))}`);
    await h.mouse('up', p.x, p.y);
    if (go > 1) throw new Error('a held word is not picked up');
    await h.sleep(300);
  }
  for (let i = 1; i <= 8; i++) await h.mouse('drag', p.x + ((q.x - p.x) * i) / 8, p.y + ((q.y - p.y) * i) / 8);
  await h.mouse('up', q.x, q.y);
  await h.sleep(250);
  await h.waitFor(() => shown('#picked'), 3000, 'the bar of the words picked up'); // (held near the edge, it comes when the page lies again)
  return reader.pickedText();
};
