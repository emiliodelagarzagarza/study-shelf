// timeout 80
// Upstream slips put right: the wrong book opened from Contents, an export without the last stroke or without a file,
// a hint about a Home Screen in a Mac app, right clicks that turned the page, books left out of the storage line.
const a = await book('fixture-plain.pdf');
await book('fixture-outline.pdf');
const toasts = [];
const say = ui.toast;
ui.toast = function (m, ...rest) {
  toasts.push(String(m));
  return say.call(this, m, ...rest);
};
ui.openDetails(a);
await h.sleep(700);
ui.closePanel();
await h.sleep(500);
const b = await read('fixture-outline.pdf', 3);
ui.openBook('contents');
await h.sleep(800);
await press($$('#panel-body [data-page]').find((x) => +x.dataset.page >= 9 && shown(x)));
await h.sleep(1200);
await still();
h.check('a chapter picked in the open book stays in it', reader.isOpen && reader.meta.id === b.id && reader.pageHere() >= 8, reader.isOpen ? `${reader.meta.title}, page ${reader.pageHere()}` : 'closed');
ui.closePanel();
await h.sleep(500);

const n = reader.pageHere();
reader.ink.marks.set(n, [...(reader.ink.marks.get(n) || []), { tool: 'pen', kind: 'pen', color: [20, 40, 160], size: 0.004, pts: [0.2, 0.2, 0.5, 0.3, 0.25, 0.5, 0.5, 0.35, 0.5], n: 3 }]);
reader.ink.save(n);
await app.exportBook(reader.meta);
h.check('an export has the stroke just drawn', toasts.some((t) => /with 1 mark/.test(t)), toasts.slice(-2));
h.check('and there is a file', (await h.native('savedFiles')).length === 1);

const turn = async (button, mods = {}) => {
  const from = reader.pageHere();
  const x = innerWidth * 0.72;
  const y = innerHeight * 0.5;
  await h.mouse('move', x, y);
  await h.mouse('down', x, y, { button, ...mods });
  await h.sleep(60);
  await h.mouse('up', x, y, { button, ...mods });
  await h.sleep(1300);
  await still();
  return reader.pageHere() - from;
};
same('a right click turns nothing', await turn(2), 0);
same('a middle click turns nothing', await turn(1), 0);
same('nor does a click with Control held', await turn(0, { ctrl: true }), 0);
for (const [how, button, mods] of [['a right click', 2, {}], ['a click with Control held', 0, { ctrl: true }]]) {
  ui.pokeChrome();
  await h.sleep(500);
  await press('#rb-pages');
  await h.waitFor(() => shown('#goto'), 3000, '“Go to a page”');
  const by = await turn(button, mods);
  h.check(`${how} beside “Go to a page” closes it, and turns nothing`, !shown('#goto') && by === 0, `${shown('#goto') ? 'open' : 'shut'}, ${by} pages on`);
  if (shown('#goto')) await h.key('Escape');
}
same('a left click turns a leaf', await turn(0), 2);
await shut();
ui.openSettings();
await h.sleep(800);
h.check('no Home Screen hint on a Mac', !shown('#st-keep'));
const size = /([\d.,]+)\s*(KB|MB|GB)/.exec(words('#st-storage'));
h.check('storage counts the books', size && Number(size[1].replace(',', '')) * { KB: 1, MB: 1024, GB: 1048576 }[size[2]] >= (a.size + b.size) / 1100, words('#st-storage'));
