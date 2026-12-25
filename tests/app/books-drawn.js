// An EPUB whose cover is a drawing (SVG). One with a piece of a web page in it is shown by the browser but not given out to be read:
// that book comes in all the same, and its board is stamped with the title.
const { zip } = await import('/js/zip.js');
const store = await import('/js/store.js');
const para = 'Reading a book by lamplight is a quiet thing, and the words go on to the end of the line and round it.';
const page = (title, body, more = '') => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"${more}><head><title>${title}</title></head><body>${body}</body></html>`;
const drawing = (inside) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#1040c0"/><circle cx="300" cy="300" r="180" fill="#f0c020"/>${inside}</svg>`;
const epub = async (name, inside) => {
  const files = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/p.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/p.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${name}</dc:identifier><dc:title>A drawn ${name}</dc:title><dc:creator>I. Fixture</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="cov" href="cover.svg" media-type="image/svg+xml" properties="cover-image"/><item id="d" href="drawing.svg" media-type="image/svg+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
    'OEBPS/nav.xhtml': page('Contents', '<nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li></ol></nav>', ' xmlns:epub="http://www.idpf.org/2007/ops"'),
    'OEBPS/c1.xhtml': page('One', `<h1>One</h1>${`<p>${para} ${para}</p>`.repeat(12)}<p><img src="drawing.svg" alt="a drawing"/></p>${`<p>${para}</p>`.repeat(12)}`),
    'OEBPS/cover.svg': drawing(inside),
    'OEBPS/drawing.svg': drawing(inside),
  };
  const out = await zip(Object.entries(files).map(([n, text]) => ({ name: n, blob: new Blob([text]) })));
  return new File([out], `${name}.epub`, { type: 'application/epub+zip' });
};
/** The colour in the middle of a board's upper half, as it is kept. */
const middle = async (m) => {
  const pic = await createImageBitmap(await store.getCover(m.id));
  const c = document.createElement('canvas');
  c.width = pic.width;
  c.height = pic.height;
  const x = c.getContext('2d');
  x.drawImage(pic, 0, 0);
  return [...x.getImageData(Math.round(pic.width / 2), Math.round(pic.height * 0.375), 1, 1).data.slice(0, 3)];
};
for (const [name, inside, own] of [
  ['plain', '', true],
  ['mixed', '<foreignObject width="200" height="100"><p xmlns="http://www.w3.org/1999/xhtml">A piece of a page</p></foreignObject>', false],
]) {
  await app.addFiles([await epub(name, inside)]);
  await h.waitFor(() => !app.importing, 20000, 'the import to end');
  const m = app.metas.find((x) => x.fileName === `${name}.epub`);
  h.check(`${name}: the book is there`, !!m && m.title === `A drawn ${name}`, [m && m.title, words('#toast')]);
  if (!m) continue;
  const [r, g, b] = await middle(m);
  h.check(`${name}: its cover is ${own ? 'the drawing' : 'not a broken one'}`, own ? r > 200 && g > 150 && b < 90 : r + g + b > 60, [r, g, b, m.coverMode, m.coverStyle]);
  await read(`${name}.epub`, 3);
  h.check(`${name}: it can be read`, reader.isOpen && reader.meta.pages > 2, reader.meta.pages);
  await h.snap(name, { scale: 0.5 });
  await shut();
}
await h.sleep(400);
await h.snap('shelf', { scale: 0.6 });
