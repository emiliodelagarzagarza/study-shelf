// Two books made by somebody who means harm: node make-crafted.mjs REPO DIR → crafted.pdf and crafted.md
// Everything in them that Folio shows anywhere (title, author, the outline, the names of the pages, the words on them) is
// HTML which would put an element with data-crafted into the app, and count up window.crafted. It does nothing else.
import { writeFile } from 'node:fs/promises';
const [repo, dir] = process.argv.slice(2);
const { PDFDocument, PDFName, PDFHexString, PDFNumber, StandardFonts } = await import(`file://${repo}/vendor/pdf-lib/pdf-lib.esm.min.js`);
const evil = (word) => `${word}" data-crafted="1" x='><img data-crafted src="none" onerror="window.crafted = (window.crafted || 0) + 1">`;
const doc = await PDFDocument.create();
doc.setTitle(evil('Title'));
doc.setAuthor(evil('Author'));
const font = await doc.embedFont(StandardFonts.TimesRoman);
const pages = [];
const PAGES = 24;
for (let p = 1; p <= PAGES; p++) {
  const page = doc.addPage([612, 792]);
  pages.push(page);
  page.drawText(evil(`Heading${p}`), { x: 60, y: 730, size: 9, font });
  for (let l = 1; l < 28; l++) page.drawText(`Line ${l} of sheet ${p} is craftedword${p} and <b data-crafted>says</b> nothing more.`, { x: 90, y: 730 - l * 22, size: 11, font });
}
const c = doc.context;
// ---- what the pages are called: a prefix that is HTML, then their number
doc.catalog.set(PDFName.of('PageLabels'), c.obj({ Nums: [0, c.obj({ S: 'D', P: PDFHexString.fromText(evil('A-')) })] }));
// ---- the outline: a part on every fourth page
const root = c.obj({ Type: 'Outlines' });
const rootRef = c.register(root);
const at = [1, 5, 9, 13, 17, 21];
const refs = at.map(() => c.nextRef());
at.forEach((p, i) => {
  const o = c.obj({});
  o.set(PDFName.of('Title'), PDFHexString.fromText(evil(`Part ${i + 1} `)));
  o.set(PDFName.of('Parent'), rootRef);
  if (i) o.set(PDFName.of('Prev'), refs[i - 1]);
  if (i < at.length - 1) o.set(PDFName.of('Next'), refs[i + 1]);
  o.set(PDFName.of('Dest'), c.obj([pages[p - 1].ref, PDFName.of('Fit')]));
  c.assign(refs[i], o);
});
root.set(PDFName.of('First'), refs[0]);
root.set(PDFName.of('Last'), refs[refs.length - 1]);
root.set(PDFName.of('Count'), PDFNumber.of(refs.length));
doc.catalog.set(PDFName.of('Outlines'), rootRef);
await writeFile(`${dir}/crafted.pdf`, await doc.save());
await writeFile(
  `${dir}/crafted.md`,
  `# ${evil('Notes')}\n\n<img data-crafted src="none" onerror="window.crafted = 1">\n\n<script>window.crafted = 1</script>\n\n[a link](javascript:window.crafted=1)\n\n${[1, 2, 3, 4].map((n) => `## ${evil(`Section ${n}`)}\n\nThe words of section ${n}, mdcrafted${n}. ${'They go on for a while. '.repeat(60)}\n`).join('\n')}`,
);
console.log('crafted.pdf', doc.getPageCount(), 'pages, crafted.md');
