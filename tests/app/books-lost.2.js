// The next start: what was there is there, and every book can be opened.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const was = JSON.parse(localStorage.getItem('test.lost') || '{}');
same('the same books', app.metas.map((x) => x.fileName).sort(), was.now);
const c = s.card(was.card);
same('the card, its picture on the other side', c && [c.front.t, c.back.t, c.front.pic, c.back.pic], ['Answer', 'Question', false, true]);
const pic = await s.pic(was.card, 'b');
h.check('the picture can be read', !!pic && (await createImageBitmap(pic.blob)).width === was.w, pic && [pic.w, pic.h]);
for (const file of was.now) {
  const got = await read(file).then(() => true, (e) => String(e));
  h.check(`${file} opens`, got === true && reader.doc.numPages > 0, got);
  await shut();
}
