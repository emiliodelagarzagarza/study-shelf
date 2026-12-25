// timeout 170
// WebKit's storage process ends just as a worker is being fetched: the typesetter for a text, pdf.js for a book that is opened.
// That worker never started, nothing said so, and as whoever asked for it afterwards was made to wait for the same dead load, no
// text could be brought in any more, or no book opened, until the app was started again. Now another one is taken, from another
// address (js/hire.js). (How often it comes to that here is a matter of a few thousandths of a second: so it is played as well.)
const { abandon } = await import('/js/textbook.js');
const { importFiles } = await import('/js/library.js');
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
await read('fixture-outline.pdf', 4);
await shut();

const Real = window.Worker;
const asked = []; // { url, over, silent }
let onAsked = null;
window.Worker = class extends Real {
  constructor(url, o) {
    const mine = { url: String(url), over: false, silent: false };
    const other = onAsked && onAsked(mine);
    super(other || url, o);
    asked.push(mine);
    this.mine = mine;
  }
  terminate() {
    this.mine.over = true;
    super.terminate();
  }
};
const within = (p, ms = 25000) => Promise.race([p.then((v) => ({ v }), (e) => ({ error: `${e.name}: ${e.message}` })), h.sleep(ms).then(() => ({ error: 'it hangs' }))]);
const text = (n) => `# Text ${n}\n\n` + Array.from({ length: 120 }, (_, i) => `Paragraph ${i + 1} of text ${n}: the tide came in over the flats and the gulls walked before it, slow and unafraid.`).join('\n\n');
let count = 0;
/** A text brought in, by a typesetter that has to be fetched first. (Its bytes are at hand: the file itself is not what is lost.) */
const bring = async () => {
  abandon();
  await h.sleep(60);
  asked.length = 0;
  const buf = new TextEncoder().encode(text(++count)).buffer;
  const t0 = performance.now();
  const r = await within(importFiles([{ name: `start-${count}.txt`, type: '', size: buf.byteLength, lastModified: 0, arrayBuffer: async () => buf }], app.metas));
  return { ok: !!r.v && r.v.added.length === 1 && !r.v.failed.length, error: r.error || (r.v && r.v.failed), ms: Math.round(performance.now() - t0) };
};
/** A book opened, up to its words. */
const open = async () => {
  asked.length = 0;
  const t0 = performance.now();
  app.openBookById(app.metas.find((m) => m.fileName === 'fixture-outline.pdf').id, 6);
  const ok = await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && !!reader.doc, 25000, 'the book to open').then(() => true, () => false);
  const ms = Math.round(performance.now() - t0);
  if (ok) await shut();
  return { ok, ms };
};

// ---------------------------------------------------------------- the process really ends, in the moment the worker is asked for
let again = 0;
for (const [what, file, go, moments] of [
  ['a text', 'type/worker.js', bring, [0, 1, 2, 4, 7, 11, 16, 24]],
  ['a book', 'pdf.worker.min.mjs', open, [0, 1, 2, 5, 12]],
])
  for (const d of moments) {
    let ended = null;
    onAsked = (w) => {
      if (ended || !w.url.includes(file)) return;
      ended = d ? h.sleep(d).then(() => h.native('loseStorage')) : h.native('loseStorage');
    };
    const r = await go();
    onAsked = null;
    await ended;
    const tries = asked.filter((w) => w.url.includes(file)).length;
    if (tries > 1) again++;
    h.check(`${what}, the process gone ${d} ms after its worker was asked for: it is there`, r.ok && !!ended, { ...r, tries });
  }
h.log(`another worker had to be taken ${again} times`);

// ---------------------------------------------------------------- the same, played: a worker that never says a word
const silent = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }));
for (const [what, file, go] of [['a text', 'type/worker.js', bring], ['a book', 'pdf.worker.min.mjs', open]]) {
  let first = true;
  onAsked = (w) => {
    if (!first || !w.url.includes(file)) return null;
    first = false;
    w.silent = true;
    return silent;
  };
  const r = await go();
  onAsked = null;
  // (a page that is slow to draw, on a busy computer, brings a book a second hand: there may be one more at the end)
  const those = asked.filter((w) => w.url.includes(file));
  h.check(`${what}, its first worker silent: it is there all the same`, r.ok && r.ms > 2500 && r.ms < 12000, r);
  h.check(`${what}: by a second one from another address, and the first was let go`, those.length > 1 && those[0].silent && those[0].over && /^folio:\/\/app\/again-\d+\/(js|vendor)\//.test(those[1].url) && those[0].url !== those[1].url && those.slice(1).every((w) => w.url === those[1].url), those);
  const next = await go();
  h.check(`${what}, the next one: at once`, next.ok && next.ms < 2500 && asked.filter((w) => w.url.includes(file)).every((w) => w.url === those[1].url), [next, asked]);
}
const all = await stored('folio-library', 'books');
same('and all of it is in the library', all.filter((m) => /^start-\d+\.txt$/.test(m.fileName)).length, count);
