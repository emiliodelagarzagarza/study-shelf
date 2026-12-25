// timeout 80
// Every kind of PDF a student has: it comes in, opens, and can be read (books-other.js has the rest).
const files = { 'fixture-textbook.pdf': [640, 324], 'slides.pdf': [45, 0], 'pset.pdf': [5, 0], 'scan.pdf': [12, 0] };
for (const [f, [pages, outline]] of Object.entries(files)) {
  const m = await read(f, 3);
  h.check(`${f} opens`, reader.isOpen && m.pages === pages, `${m.pages} pages`);
  same(`${f} has its contents`, (m.outline || []).length, outline);
  await shut();
}
