await h.waitFor(() => app.study.loaded, 5000, 'the records');
const c = [...app.study.cards.values()];
same('the card is there, with what was typed', c.map((x) => x.front.t), ['Typed before the second snip']);
h.check('and with both its pictures', c.length === 1 && !!c[0].front.pic && !!c[0].back.pic, c.map((x) => [x.front.pic, x.back.pic]));
for (const s of ['f', 'b']) {
  const pic = c.length ? await app.study.pic(c[0].id, s) : null;
  h.check(`the picture of side ${s} can be read`, !!pic && (await pic.blob.arrayBuffer()).byteLength > 500, pic && pic.blob.size);
}
