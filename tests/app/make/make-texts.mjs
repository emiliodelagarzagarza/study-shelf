// The files that are not PDFs: node make-texts.mjs DIR   → lecture-notes.md and chance.epub (needs /usr/bin/zip)
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const dir = process.argv[2];
await writeFile(`${dir}/lecture-notes.md`, `# Notes on Bread

A short set of notes in Markdown, made up for a test.

## Dough

Mix flour, water, salt and yeast, and leave it alone for an hour. mdmark001

- Fold it \`twice\` in that time
- Keep it \`covered\` in between

## Heat

A hot oven gives the crust its colour. mdmark002

### Why steam matters

Without it the crust sets before the loaf has risen. mdmark003

## Cooling

A loaf cut too early is wet inside. mdmark004
`);
const box = `${dir}/epub-parts`;
await rm(box, { recursive: true, force: true });
await mkdir(`${box}/META-INF`, { recursive: true });
await mkdir(`${box}/OEBPS`, { recursive: true });
const words = 'the coin falls heads with probability one half and so the expected number of heads in ten throws is five while the variance says how far a single run may stray from it'.split(' ');
let seed = 3;
const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const par = () => 'The ' + Array.from({ length: 70 }, () => words[Math.floor(next() * words.length)]).join(' ') + '.';
const chapters = ['Chance', 'Expectation', 'Variance', 'Independence'];
const html = (title, body, more = '') => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"${more}><head><title>${title}</title></head><body>${body}</body></html>`;
await writeFile(`${box}/mimetype`, 'application/epub+zip');
await writeFile(`${box}/META-INF/container.xml`, '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
for (const [i, c] of chapters.entries()) {
  await writeFile(`${box}/OEBPS/c${i + 1}.xhtml`, html(c, `<h1>${c}</h1>` + Array.from({ length: 9 }, (_, k) => `<p>${par()} epubmark0${i + 1}${k}</p>`).join('')));
}
const items = chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
await writeFile(`${box}/OEBPS/content.opf`, `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture-chance</dc:identifier><dc:title>A Little Book of Chance</dc:title><dc:creator>I. Fixture</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${items}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
await writeFile(`${box}/OEBPS/nav.xhtml`, html('Contents', `<nav epub:type="toc"><ol>${chapters.map((c, i) => `<li><a href="c${i + 1}.xhtml">${c}</a></li>`).join('')}</ol></nav>`, ' xmlns:epub="http://www.idpf.org/2007/ops"'));
await rm(`${dir}/chance.epub`, { force: true });
execFileSync('/usr/bin/zip', ['-q', '-X0', `${dir}/chance.epub`, 'mimetype'], { cwd: box });
execFileSync('/usr/bin/zip', ['-q', '-Xr9', `${dir}/chance.epub`, 'META-INF', 'OEBPS'], { cwd: box });
await rm(box, { recursive: true, force: true });
