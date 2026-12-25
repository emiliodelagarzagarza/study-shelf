// A textbook as big as they come: node make-big.mjs REPO DIR   → big.pdf
// 1,500 pages, 30 chapters of 8 sections of 4 parts each: 1,230 entries in its outline. A line of words to a page.
import { writeFile } from 'node:fs/promises';
const [repo, dir] = process.argv.slice(2);
const { PDFDocument, PDFHexString, PDFName, StandardFonts } = await import(`file://${repo}/vendor/pdf-lib/pdf-lib.esm.min.js`);
const PAGES = 1500;
const doc = await PDFDocument.create();
doc.setTitle('A Very Long Course in Analysis');
doc.setAuthor('Folio Fixtures');
const font = await doc.embedFont(StandardFonts.TimesRoman);
const pages = [];
for (let n = 1; n <= PAGES; n++) {
  const page = doc.addPage([468, 666]);
  page.drawText(`This is page ${n} of the long book, and its word is bigmark${String(n).padStart(4, '0')}.`, { x: 48, y: 600, size: 11, font });
  if (n > 1) page.drawText(String(n), { x: 228, y: 30, size: 9, font });
  pages.push(page.ref);
}
const c = doc.context;
const N = PDFName.of;
let at = 0;
const total = 30 * (1 + 8 * (1 + 4));
const next = () => 2 + Math.floor((at++ / total) * (PAGES - 2));
/** The entries of one level under `up`: linked to one another, each with what is under it. */
const level = (up, list) => {
  const refs = list.map(() => c.nextRef());
  const under = list.map((x, i) => {
    const page = next();
    return { ...x, page, kids: x.kids ? level(refs[i], x.kids) : null };
  });
  under.forEach((x, i) => {
    const d = c.obj({ Title: PDFHexString.fromText(x.title), Parent: up, Dest: [pages[x.page - 1], N('Fit')] });
    if (i) d.set(N('Prev'), refs[i - 1]);
    if (i + 1 < refs.length) d.set(N('Next'), refs[i + 1]);
    if (x.kids) {
      d.set(N('First'), x.kids[0]);
      d.set(N('Last'), x.kids[x.kids.length - 1]);
      d.set(N('Count'), c.obj(-x.kids.length));
    }
    c.assign(refs[i], d);
  });
  return refs;
};
const upTo = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const root = c.nextRef();
const tops = level(root, upTo(30, (i) => ({ title: `${i} Chapter ${i}`, kids: upTo(8, (j) => ({ title: `${i}.${j} Section`, kids: upTo(4, (k) => ({ title: `${i}.${j}.${k} Part` })) })) })));
c.assign(root, c.obj({ Type: 'Outlines', First: tops[0], Last: tops[tops.length - 1], Count: tops.length }));
doc.catalog.set(N('Outlines'), root);
await writeFile(`${dir}/big.pdf`, await doc.save());
console.log('big.pdf', PAGES, 'pages,', at, 'entries');
