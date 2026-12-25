// timeout 80
// At rest the app hardly looks at the clock; whatever you do wakes it at once; a candle keeps burning.
let evT = 0;
let first = -1;
for (const t of ['keydown', 'wheel', 'pointermove', 'pointerdown']) window.addEventListener(t, () => evT || (evT = performance.now()), true);
let frames = 0;
const frame = app.frame;
app.frame = function (t) {
  frames++;
  if (evT && first < 0) first = performance.now() - evT;
  return frame.call(this, t);
};
const wakes = async (name, act, done) => {
  await h.sleep(2300);
  const dozing = !!app.nap;
  evT = 0;
  first = -1;
  await act();
  const ok = await h.waitFor(done, 4000, name).then(() => true, () => false);
  await h.sleep(60);
  h.check(name, dozing && ok && first >= 0 && first < 60, `${dozing ? 'was dozing' : 'WAS AWAKE'}, first frame after ${first.toFixed(1)} ms, ${ok ? 'done' : 'NOT DONE'}`);
  await h.sleep(900);
};
await read('fixture-outline.pdf', 12);
await h.sleep(2600);
frames = 0;
await h.sleep(3000);
h.check('a page being read costs a few looks a second', frames <= 36, `${frames} frames in 3 s`);
await h.mouse('move', innerWidth * 0.5, innerHeight * 0.95);
await wakes('a key turns the page', () => h.key('ArrowRight'), () => reader.pageHere() === 14);
await wakes('the wheel turns the page', () => $('#stage').dispatchEvent(new WheelEvent('wheel', { deltaY: 160, clientX: 640, clientY: 430, bubbles: true, cancelable: true })), () => reader.pageHere() === 16);
// (sent inside the page: the driver's own mouse moves do not reach it while no button is down)
await wakes('a hand passing over wakes it', () => $('#stage').dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, isPrimary: true, clientX: innerWidth * 0.86, clientY: innerHeight * 0.55, bubbles: true })), () => first >= 0);
await h.sleep(2300);
reader.goToPage(25);
h.check('a turn nobody asked for by hand starts too', await h.waitFor(() => reader.flights.length || reader.fan || reader.pageHere() !== 16, 400, 'a leaf in the air').then(() => true, () => false));
await still();
app.lightCandle(5);
await h.sleep(2500);
let n = 0;
let seen = app.lastRenderT;
const t0 = performance.now();
while (performance.now() - t0 < 2000) {
  await h.sleep(5);
  if (app.lastRenderT !== seen) {
    n++;
    seen = app.lastRenderT;
  }
}
h.check('a candle goes on flickering', n >= 24, `${n / 2} frames a second`);
