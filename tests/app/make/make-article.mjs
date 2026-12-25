// Lecture notes as LaTeX's article class sets them, their headings anywhere on a page: node make-article.mjs REPO DIR
// So the last page of one section is often the first of the next; and one entry of the outline has no title.
import { writeFile } from 'node:fs/promises';
const [repo, dir] = process.argv.slice(2);
const { PDFDocument, PDFName, PDFHexString, PDFNumber, StandardFonts } = await import(`file://${repo}/vendor/pdf-lib/pdf-lib.esm.min.js`);
const doc = await PDFDocument.create();
doc.setTitle('Notes on Graphs');
doc.setAuthor('T. Teacher');
const font = await doc.embedFont(StandardFonts.TimesRoman);
const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
// [title, depth, page, the line it stands on]
const heads = [
  ['1 Introduction', 0, 1, 2],
  ['1.1 Graphs', 1, 1, 8],
  ['1.2 Trees', 1, 2, 12],
  ['2 Traversal', 0, 2, 22],
  ['2.1 Breadth first', 1, 3, 9],
  ['2.2 Depth first', 1, 4, 15],
  ['3 Shortest paths', 0, 5, 12],
  ['3.1 Dijkstra', 1, 5, 20],
  ['3.2 Proof of correctness', 1, 7, 10],
  ['4 Spanning trees', 0, 7, 21],
  ['', 0, 8, 6],
  ['Solutions', 1, 8, 8],
];
const pages = [];
let now = 'the title';
for (let p = 1; p <= 8; p++) {
  const page = doc.addPage([612, 792]);
  pages.push(page);
  for (let l = 0; l < 30; l++) {
    const y = 730 - l * 22;
    const head = heads.find((x) => x[2] === p && x[3] === l);
    if (head) {
      now = head[0] || now;
      if (head[0]) page.drawText(head[0], { x: 90, y, size: 15, font: bold });
    } else page.drawText(`Line ${l + 1} of sheet ${p} belongs to ${now} and says something about it.`, { x: 90, y, size: 11, font });
  }
}
// ---- its outline
const c = doc.context;
const root = c.obj({ Type: 'Outlines' });
const rootRef = c.register(root);
const tops = [];
for (const [title, depth, page] of heads) (depth ? tops[tops.length - 1].under : tops).push({ title, page, under: [] });
const link = (of, refs) => {
  of.set(PDFName.of('First'), refs[0]);
  of.set(PDFName.of('Last'), refs[refs.length - 1]);
  of.set(PDFName.of('Count'), PDFNumber.of(refs.length));
};
const put = (items, parent) => {
  const refs = items.map(() => c.nextRef());
  items.forEach((it, i) => {
    const o = c.obj({});
    o.set(PDFName.of('Title'), PDFHexString.fromText(it.title));
    o.set(PDFName.of('Parent'), parent);
    if (i) o.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < items.length - 1) o.set(PDFName.of('Next'), refs[i + 1]);
    o.set(PDFName.of('Dest'), c.obj([pages[it.page - 1].ref, PDFName.of('Fit')]));
    if (it.under.length) link(o, put(it.under, refs[i]));
    c.assign(refs[i], o);
  });
  return refs;
};
link(root, put(tops, rootRef));
doc.catalog.set(PDFName.of('Outlines'), rootRef);
await writeFile(`${dir}/article.pdf`, await doc.save());
console.log('article.pdf', doc.getPageCount(), 'pages');
