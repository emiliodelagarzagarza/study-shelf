// The textbook twice more, with the page labels a publisher puts in: node make-labels.mjs REPO DIR
// labels.pdf: i to xvi, then 1. named.pdf: “Inside Front Cover”, “Table of Contents”, “Chapter 1, page 14”.
import { readFile, writeFile } from 'node:fs/promises';
const [repo, dir] = process.argv.slice(2);
const { PDFDocument, PDFHexString, PDFName } = await import(`file://${repo}/vendor/pdf-lib/pdf-lib.esm.min.js`);
const doc = await PDFDocument.load(await readFile(`${dir}/fixture-textbook.pdf`));
const c = doc.context;
doc.catalog.set(PDFName.of('PageLabels'), c.obj({ Nums: [0, c.obj({ S: 'r' }), 16, c.obj({ S: 'D', St: 1 })] }));
doc.setTitle('A Labelled Course in Vector Calculus');
await writeFile(`${dir}/labels.pdf`, await doc.save());
console.log('labels.pdf', doc.getPageCount(), 'pages');
const P = (s) => PDFHexString.fromText(s);
const named = [0, { P: P('Inside Front Cover') }, 1, { P: P('Title Page') }, 2, { P: P('Table of Contents') }, 3, { S: 'r', St: 4 }, 16, { P: P('Chapter 1, page '), S: 'D', St: 1 }, 60, { P: P('2-'), S: 'D', St: 1 }];
doc.catalog.set(PDFName.of('PageLabels'), c.obj({ Nums: named.map((x) => (typeof x === 'number' ? x : c.obj(x))) }));
doc.setTitle('A Course with Named Pages');
await writeFile(`${dir}/named.pdf`, await doc.save());
console.log('named.pdf');
