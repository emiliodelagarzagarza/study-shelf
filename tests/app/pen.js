// timeout 90
// A tablet's pen, whose events reach the page as a mouse's: its pressure is told by the Mac app (WebHost.swift: tellPen).
await read('fixture-textbook.pdf', 6);
await h.key('p');
const { tablet } = await import('./js/gestures.js');
const W = innerWidth;
const H = innerHeight;
const line = async (y, opts) => {
  const n = reader.ink.undoStack.length;
  await h.drag(W * 0.56, H * y, W * 0.68, H * y, { steps: 14, pause: 12, ...opts });
  await h.waitFor(() => reader.ink.undoStack.length === n + 1, 3000, 'the stroke');
};
const heard = [];
const by = app.penBy;
app.penBy = function (...a) {
  heard.push(a);
  return by.apply(this, a);
};
await line(0.3, { pen: 0.08 });
h.check('a light stroke: its pressure is told', heard.length > 10 && heard.every((a) => Math.abs(a[0] - 0.08) < 0.01), JSON.stringify(heard.slice(0, 3)));
heard.length = 0;
await line(0.36, { pen: 0.9, tilt: 0.5 });
h.check('a firm one, held at a slant', heard.length > 10 && heard.some((a) => Math.abs(a[0] - 0.9) < 0.01 && Math.abs(a[1] - Math.PI / 4) < 0.01), JSON.stringify(heard.slice(0, 3)));
await line(0.42, {});
h.check('the mouse after it is a mouse again', tablet.now === null, JSON.stringify(tablet.now));
await h.snap('weights');
// turned round to its eraser
app.penBy = by;
app.penBy(0.5, null, true);
const at = { pointerId: 1, pointerType: 'mouse', clientX: W * 0.6, clientY: H * 0.36 };
const n = reader.ink.undoStack.length;
reader.pointerDown({ ...at, timeStamp: performance.now() });
const mode = reader.drawing && reader.drawing.mode;
reader.pointerUp({ ...at, timeStamp: performance.now() });
app.penBy(null);
await h.sleep(200);
h.check('its eraser end rubs out', mode === 'erase' && reader.ink.undoStack.length === n + 1, `${mode}, ${n} then ${reader.ink.undoStack.length}`);
