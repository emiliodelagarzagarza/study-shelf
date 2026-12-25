// timeout 80
// A candle lit over the book burns on at its own pace behind the review, where nothing is drawn meanwhile.
const m = await read('fixture-outline.pdf', 8);
for (let i = 0; i < 3; i++) await app.study.addCard({ book: m.id, page: 3, front: { t: `Q${i}` }, back: { t: `A${i}` } });
app.lightCandle(10);
await h.sleep(2500);
const candle = app.lighting.candleLit;
h.check('the candle burns', !!candle);
let frames = 0;
const { frame } = app;
app.frame = function (t) {
  frames++;
  return frame.call(this, t);
};
/** → [seconds the candle burnt, seconds that went by, frames that were run] */
const measure = async (ms) => {
  const from = [candle.elapsed, performance.now(), frames];
  await h.sleep(ms);
  return [candle.elapsed - from[0], (performance.now() - from[1]) / 1000, frames - from[2]];
};
const [open, open1] = await measure(4000);
near('over the open book it keeps the time', open, open1, 0.6);
ui.openReview({ kind: 'cards', book: m.id, drill: true });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the review');
await h.sleep(1500);
const [still0, still1, ran] = await measure(12000);
near('behind the review, hands off, it keeps the time too', still0, still1, 1.2);
h.check('… while hardly a frame is run', ran / still1 < 15, `${ran} frames in ${still1.toFixed(1)} s`);
await h.key(' ');
const [a, b] = await measure(4000);
near('… and with keys pressed', a, b, 1.2);
ui.closeReview();
await h.sleep(1500);
const [c, d] = await measure(3000);
near('back at the book it goes on as before', c, d, 0.6);
h.check('it is still the same candle, about half a minute shorter', app.lighting.candleLit === candle && candle.remaining > 540 && candle.remaining < 590, candle.remaining);
