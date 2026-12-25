// timeout 100
// A real textbook's size: 640 pages, 324 entries in its outline. Nothing may take long enough to be felt.
const m = await read('fixture-textbook.pdf', 150);
const time = async (name, most, fn) => {
  const t = performance.now();
  const out = await fn();
  const ms = performance.now() - t;
  h.check(`${name} within ${most} ms`, ms <= most, `${ms.toFixed(1)} ms`);
  return out;
};
await time('the list the first time', 120, () => ui.openBook('plan'));
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await h.sleep(500);
h.log('rows shown', $$('.pl-row').length, 'head:', words('#pl-sum'));
await h.snap('list', { scale: 0.8 });
const v = await time('planOf', 12, () => app.study.planOf(m));
h.log('deep', v.deep, 'deepMax', v.deepMax, 'parts', v.parts);
await press('#pl-deep [data-deep="3"]');
await h.sleep(500);
h.log('all rows', $$('.pl-row').length);
await time('planOf with everything shown', 20, () => app.study.planOf(m));
await time('the list put right', 40, () => ui.planSync());
await time('counts', 10, () => app.study.counts());
const r = $$('.pl-row')[5];
await time('a tick', 60, async () => { r.querySelector('input').click(); });
await h.sleep(300);
await time('dates for the whole book', 120, () => app.study.planDates(m, app.study.today() + 100));
await h.sleep(600);
await h.snap('dated', { scale: 0.8 });
// turning pages with the list open: no frame may be lost to it
let worst = 0; let last = performance.now(); let on = true;
const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) requestAnimationFrame(tick); };
requestAnimationFrame(tick);
for (let i = 0; i < 4; i++) { await h.key('ArrowRight'); await h.sleep(500); }
await still();
on = false;
h.log('longest frame while turning with the list open', worst.toFixed(0), 'ms');
await h.sleep(500);
await press('#pl-deep [data-deep="0"]');
await h.sleep(400);
h.log('chapters only', $$('.pl-row').length, 'head:', words('#pl-sum'));
await h.snap('chapters', { scale: 0.8 });
