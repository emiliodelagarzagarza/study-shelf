// A common word looked for in a book must not freeze it (upstream asked for every page once per find on it).
await read('fixture-outline.pdf', 12);
let calls = 0;
let braked = false;
const was = reader.markFinds;
reader.markFinds = function () {
  if (++calls > 20000) return void (braked = true);
  return was.call(this);
};
let longest = 0;
let last = performance.now();
const tick = setInterval(() => {
  const n = performance.now();
  longest = Math.max(longest, n - last);
  last = n;
}, 5);
ui.openSearch('the');
await h.sleep(3000);
clearInterval(tick);
h.check('the finds are marked in a few goes', !braked && calls < 50, `${calls} calls`);
h.check('nothing stands still for long', longest < 400, `${Math.round(longest)} ms at the longest`);
h.check('there are finds', reader.search && reader.search.hits.length > 100, reader.search && reader.search.hits.length);
h.check('the open pages have marks', (reader.ink.finds || new Map()).size > 0);
ui.closePanel();
reader.goToFind(reader.findHere());
await h.sleep(1800);
reader.nextFind(1);
await h.sleep(700);
const strong = [...reader.ink.finds.values()].flat().filter((b) => b.on).length;
h.check('the one you are at stands out', strong > 0, strong);
await h.snap('found', { scale: 0.7 });
