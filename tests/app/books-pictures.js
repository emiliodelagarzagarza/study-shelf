// timeout 170
// What is kept of a text's pages (small pictures, whole pages that took long, its words) belongs to the way it was set. On a slow
// Mac some of it is still under way when the type is changed: none of that stands in for a page of the text as it is now.
const { renderPageToCanvas, openPdf } = await import('/js/pdfdoc.js');
const store = await import('/js/store.js');
const pages = await import('/js/pagestore.js');
const texts = await import('/js/textstore.js');
const long = Array.from({ length: 700 }, (_, i) => `${i % 50 ? '' : `Chapter ${i / 50 + 1}\n\n`}Paragraph ${i}: ${'the heap keeps the smallest key at its root, and every parent is no larger than its children. '.repeat(1 + (i % 4))}`).join('\n\n');
await app.addFiles([new File([long], 'long.txt', { type: 'text/plain' })]);
const m = await h.waitFor(() => !app.importing && app.metas.find((x) => x.fileName === 'long.txt'), 60000, 'the text');

// ---------------------------------------------------------------- a slow Mac: drawing takes long, and so does packing a picture
let slow = false;
const fill = CanvasRenderingContext2D.prototype.fillText;
CanvasRenderingContext2D.prototype.fillText = function (...a) {
  if (slow) for (const until = performance.now() + 0.8; performance.now() < until; );
  return fill.apply(this, a);
};
let packed = 0;
const pack = HTMLCanvasElement.prototype.toBlob;
HTMLCanvasElement.prototype.toBlob = function (fn, ...a) {
  const wait = slow ? 150 * (1 + (packed++ % 12)) : 0;
  return pack.call(this, (b) => (wait ? setTimeout(() => fn(b), wait) : fn(b)), ...a);
};

/** 60 by 90 grey dots of a picture, and how far two of them are apart. */
const dots = async (what) => {
  const img = await createImageBitmap(what);
  const c = document.createElement('canvas');
  c.width = 60;
  c.height = 90;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 60, 90);
  x.drawImage(img, 0, 0, 60, 90);
  const d = x.getImageData(0, 0, 60, 90).data;
  const out = Array.from({ length: 5400 }, (_, i) => d[4 * i]);
  const mean = out.reduce((a, b) => a + b, 0) / out.length;
  return out.map((v) => v - mean); // (the paper's tone is not what is asked for)
};
const apart = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
const drawn = async (doc, n) => dots(await renderPageToCanvas(doc, n, 200, 300));

const wrong = [];
const seen = { small: 0, whole: 0 };
/** Every picture that would be taken for a page of the text as it is now: is it one? (before: the text as it was) */
const look = async (go, before) => {
  const now = await openPdf(await store.bytesOf(m.id));
  const press = reader.press ? reader.press.key : '';
  const list = [...(await texts.getThumbs(m.id, m.size))].map(([n, blob]) => ['small', n, blob]);
  for (const [n, high] of await pages.list(m.id, press, true, m.size)) list.push(['whole', n, (await pages.get(m.id, n, high, press, m.size)).blob]);
  for (const [kind, n, blob] of list) {
    seen[kind]++;
    if (n > now.numPages) {
      wrong.push([go, kind, n, 'there is no such page']);
      continue;
    }
    if (n > before.numPages) continue;
    const it = await dots(blob);
    const [a, b] = [apart(it, await drawn(now, n)), apart(it, await drawn(before, n))];
    if (b < a) wrong.push([go, kind, n, Number(a.toFixed(1)), Number(b.toFixed(1))]);
  }
  now.destroy();
};
let size = 2;
for (const go of [1, 3, 4, 5]) {
  slow = false;
  await read('long.txt', 20);
  await h.sleep(300);
  const before = await openPdf(await store.bytesOf(m.id));
  slow = true;
  packed = go * 2;
  reader.goToPage(30 + 4 * go);
  await h.sleep(500 + 130 * go);
  await app.resetText(m.id, { ...m.text.choice, size: (size = size === 2 ? 5 : 2) });
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc, 20000, 'the text as it is now');
  await h.sleep(2600);
  slow = false;
  await h.sleep(300);
  await look(go, before);
  before.destroy();
  await shut();
}
h.check('pictures were kept, small ones and whole pages', seen.small > 10 && seen.whole > 3, seen);
h.check('each of them is of the page as it is now', !wrong.length, `${wrong.length} of ${seen.small + seen.whole} are not: ${JSON.stringify(wrong.slice(0, 12))}`);

// ---------------------------------------------------------------- and its words
await texts.putText(m.id, Array(m.pages).fill('zebra '), m.size - 1); // (read out of the file it had before)
await read('long.txt', 20);
h.check('words that were read out of another file are not taken for its own', !reader.text.pages.some((t) => (t.t || t.str || String(t)).includes('zebra')), reader.text.pages[20]);
await h.sleep(400);
await shut();
const kept = await texts.getText(m.id, m.size);
h.check('… its own are kept, and need not be read again', !!kept && kept.length === m.pages && kept.some((t) => t.includes('smallest key')), kept && kept.length);
// a PDF stays the file it is: what is kept of it needs no such mark
const pdf = await read('pset.pdf', 1);
reader.moreHands();
await h.waitFor(() => reader.docs.length > 1, 8000, 'a second worker');
same('a second worker draws from the same file', reader.docs.map((d) => d.numPages), [pdf.pages, pdf.pages]);
await h.sleep(1500);
await shut();
h.check('of a PDF they are kept as ever', (await texts.getThumbs(pdf.id)).size > 0 && ((await texts.getText(pdf.id)) || []).length === pdf.pages, [(await texts.getThumbs(pdf.id)).size]);
await read('long.txt', 20);
reader.moreHands(); // (on a busy Mac it may be on its way already)
await h.waitFor(() => reader.docs.length > 1, 8000, 'a second worker');
same('of a text too', reader.docs.map((d) => d.numPages), [m.pages, m.pages]);
