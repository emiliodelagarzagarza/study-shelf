// timeout 80
// A locked PDF, one with page labels, Markdown and an EPUB: each comes in, opens, and can be read.
const files = { 'locked.pdf': [9, 3], 'lecture-notes.md': [0, 4], 'chance.epub': [0, 4], 'labels.pdf': [640, 324] };
for (const [f, [pages, outline]] of Object.entries(files)) {
  const m = await read(f, 3);
  h.check(`${f} opens`, reader.isOpen && (!pages || m.pages === pages), `${m.pages} pages`);
  same(`${f} has its contents`, (m.outline || []).length, outline);
  if (f === 'labels.pdf') same('its own page numbers are used', [reader.pageName(3), reader.pageName(150)], ['iii', '134']);
  await shut();
}
await h.snap('shelf', { scale: 0.6 });
