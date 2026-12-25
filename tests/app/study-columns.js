// timeout 170
// A text in two columns, and a Chinese one in upright columns, are set anew in another way: the cards, the notes and the
// parts added by hand go along with the line they were drawn round, not with another one that stood at the same height.
const s = app.study;
const NOUNS = 'river stone garden winter letter harbour candle mountain window forest silver market bridge orchard lantern meadow thunder village compass feather'.split(' ');
let latin = 'The Numbered Book\n\nby Nobody\n\n';
for (let c = 1, n = 0; c <= 8; c++) {
  latin += `\n\nCHAPTER ${c}\n\n`;
  for (let p = 0; p < 14; p++) {
    const said = [];
    for (let k = 0; k < 6; k++) said.push(`Mark${++n} tells of the ${NOUNS[(n * 7) % 20]} and the ${NOUNS[(n * 3 + 5) % 20]} beside the ${NOUNS[(n * 11 + 2) % 20]}.`);
    latin += `${said.join(' ')}\n\n`;
  }
}
const num = (x) => [...String(x)].map((d) => '〇一二三四五六七八九'[d]).join('');
const LINES = ['山高月小水落石出', '清風徐來水波不興', '白露橫江水光接天', '縱一葦之所如', '凌萬頃之茫然', '浩浩乎如馮虛御風', '飄飄乎如遺世獨立', '東望武昌山川相繆'];
let han = '記數之書\n\n無名氏\n\n';
for (let c = 1, n = 0; c <= 8; c++) {
  han += `\n\n第${num(c)}章 ${LINES[c % 8].slice(0, 4)}\n\n`;
  for (let p = 0; p < 14; p++) {
    for (let k = 0; k < 6; k++) (n++, (han += `第${num(1000 + n)}句，${LINES[(n * 5) % 8]}，${LINES[(n * 3 + 1) % 8]}。`));
    han += '\n\n';
  }
}
const one = async (file, all, from, to, MARK) => {
  await app.addFiles([new File([all], file, { type: 'text/plain' })]);
  await h.waitFor(() => app.metas.some((x) => x.fileName === file) && !app.importing, 60000, file);
  let m = await read(file, 3);
  const { id } = m;
  const gap = file === 'han.txt' ? '' : ' ';
  const marksOn = async (p) => (await textOf(p)).replace(/\s+/g, gap).match(new RegExp(MARK.source, 'g')) || [];
  const set = async (style) => {
    await app.resetText(id, { style });
    await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.meta.text.style === style, 40000, `${style} to lie open`);
    await still();
    reader.text.hurry();
    await h.waitFor(() => reader.text.ready, 30000, 'its text');
    m = reader.meta;
  };
  await set(from);
  await h.snap(from, { scale: 0.5 });
  // on each page the last line that a numbered sentence begins, or one in the middle, in turn
  const picks = [];
  for (let p = 3; p <= m.pages - 2 && picks.length < 30; p++) {
    const t = await h.waitFor(() => reader.text.words(p), 10000, `the words of page ${p}`);
    const begin = [];
    for (const l of t.lines) {
      const hit = MARK.exec(t.str.slice(l.a, l.b));
      if (!hit || hit.index > 1) continue;
      const a = l.a + hit.index;
      begin.push({ p, w: hit[0], box: l.down ? [l.x0, t.ys[a], l.x1, t.ye[a + hit[0].length - 1]] : [t.xs[a], l.y0, t.xe[l.b - 1], l.y1] });
    }
    if (begin.length) picks.push(picks.length % 2 ? begin[begin.length >> 1] : begin[begin.length - 1]);
  }
  for (const x of picks) {
    x.card = (await s.addCard({ book: id, page: x.p, box: x.box, front: { t: x.w }, back: { t: 'A' } })).id;
    const n = reader.addNote(x.p, (x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2);
    n.t = x.w;
  }
  reader.saveNotes();
  const parts = [];
  for (let p = 4; p + 1 <= m.pages - 3 && parts.length < 6; p += 2) {
    const [a, b] = [await marksOn(p), await marksOn(p + 1)];
    if (a.length && b.length) parts.push({ k: s.addOwn(m, { title: `Part ${p}`, from: p, to: p + 1 }), ends: [a[0], a.at(-1), b[0], b.at(-1)] });
  }
  await h.sleep(500);
  const before = m.pages;
  await set(to);
  const where = new Map();
  for (let p = 1; p <= m.pages; p++) for (const w of await marksOn(p)) if (!where.has(w)) where.set(w, p);
  h.log(`${file}: ${from} ${before} pages, ${to} ${m.pages} pages, ${picks.length} cards, ${parts.length} parts`);
  h.check(`${from} to ${to}: there was something to follow`, picks.length > 8 && parts.length > 2 && m.pages !== before, [picks.length, parts.length, before, m.pages]);
  same(`${from} to ${to}: every card is on its line's page`, picks.filter((x) => s.card(x.card).page !== where.get(x.w)).map((x) => [x.w, s.card(x.card).page, where.get(x.w)]), []);
  same(`${from} to ${to}: and every note`, picks.filter((x) => m.notes.find((n) => n.t === x.w).page !== where.get(x.w)).map((x) => x.w), []);
  const off = parts.filter((x) => {
    const o = s.rec(id).own.find((q) => q.k === x.k);
    const on = x.ends.map((w) => where.get(w));
    return o.from > Math.min(...on) || o.to < Math.max(...on) || Math.min(...on) - o.from > 1 || o.to - Math.max(...on) > 1;
  });
  same(`${from} to ${to}: every part added by hand reaches as far as its words do`, off.map((x) => x.ends), []);
  await shut();
};
await one('numbered.txt', latin, 'gutenberg', 'novel', /Mark\d+/);
await one('han.txt', han, 'song', 'shanghai', /第[〇一二三四五六七八九]{4}句/);
