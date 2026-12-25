// Snipping: a part of a page taken as a picture, for a card (ui-cards.js) or for the clipboard. The mode is modelled on
// placing a sticky note (notes.js): one press of the tray's button or of the key x, and the next drag on a page draws a
// box (a plain tap takes the whole page); then the mode is over. The picture is drawn afresh from the PDF, never from
// the page's canvas: as sharp as the file is, on white paper, with no ink and no highlighter on it.
// Mixed into Reader (reader.js).
import { AnnotationMode } from '../../vendor/pdfjs/pdf.min.mjs';
import { clamp } from '../anim.js';
import { canvasToBlob, renderQueue } from '../pdfdoc.js';
import { snipFrame } from './cards.js';

const FAR = { mouse: 4, pen: 6, touch: 10 }; // px: moved no further, it's a tap (and the whole page)
const SMALL = 0.3; // cm of the page, as book3d.js counts them: a box narrower or lower than this is no box
const SIDE = 1600; // px of a picture's longer side
const PNG_MOST = 400000; // bytes: a PNG larger than this is a photograph or a scan, and may be a JPEG
const WASH = 'rgba(134, 178, 232, 0.3)'; // the box while it is drawn: the blue of picked-up words (ink.js), thinner
const EDGE = 'rgba(34, 92, 176, 0.96)';

/** The box of a snip while it is drawn, on its page's canvas (ink.js: drawOver). s: { x0, y0, x1, y1 }, page fractions. */
export function drawSnip(ctx, s, W, H) {
  const x = s.x0 * W;
  const y = s.y0 * H;
  const w = (s.x1 - s.x0) * W;
  const h = (s.y1 - s.y0) * H;
  const t = Math.min(Math.max(2, W / 500), w / 2, h / 2); // (the line lies inside the box: nothing is drawn beyond it)
  ctx.save();
  ctx.fillStyle = WASH;
  ctx.fillRect(x, y, w, h);
  if (t > 0) {
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = t;
    ctx.lineJoin = 'miter';
    ctx.strokeRect(x + t / 2, y + t / 2, w - t, h - t);
  }
  ctx.restore();
}

export class Snip {
  // =============================================================== the mode
  /** A book opens: nothing is being snipped. (reader.js: open) */
  openSnip() {
    this.closeSnip(); // (a mode the book before left on ends here: reader.js, reopen, which closes nothing)
    this.snipping = false;
    this.snipThen = null;
  }

  /** The book is closing: the mode ends with it, and whoever waited for a box is told. A reading glass that was put
   *  away for the mode stays away (the app puts it away with the book: main.js, onReaderClosed). (reader.js: close) */
  closeSnip() {
    this.snipGlass = false;
    this.startSnip(false);
  }

  /**
   * Begin snipping, or stop. The next drag on a page draws a box, a plain tap takes the whole page; then it is over.
   * then: who gets it, in place of a new card: then({ page, box: [u0, v0, u1, v1] }), or then(null) where the mode ended
   * with nothing taken (or with the picture copied: Alt).
   */
  startSnip(on = !this.snipping, then = null) {
    if (on && (this.phase !== 'reading' || !this.ink)) return;
    if (!on && !this.snipping) return;
    if (on) {
      if (this.snipping) this.startSnip(false); // (asked for by another while it was on: the first is told it got nothing)
      // everything else in your hand is put down first
      if (this.tool) this.setTool(this.tool);
      this.startNote(false);
      this.dropPicked();
      this.app.ui.closePopovers(); // (an open one would swallow the first press: main.js, onPointerDown)
      if (this.app.ui.panelMode) this.app.ui.closePanel(); // (the page is wanted, all of it)
      const glass = this.app.magnifier.enabled;
      if (glass) this.app.toggleMagnifier(); // (it takes every touch for itself; it comes back when this is over)
      this.hover.target = 0; // (a page's edge raised under the mouse lies down again)
      this.snipping = true;
      this.snipThen = then;
      this.snipGlass = glass;
      this.app.ui.syncSnipping(true);
      if (document.activeElement && document.activeElement.id === 'rb-snip') document.activeElement.blur(); // (Return is the page's now: bykey.js)
      this.app.canvas.style.cursor = 'crosshair';
      this.snipHint();
      return;
    }
    const g = this.gesture;
    if (g && g.mode === 'snip') {
      // a box half drawn is given up (the pointer that drew it does nothing more)
      this.gesture = this.pointers.size ? { mode: 'none' } : null;
      if (g.moved && this.ink) this.ink.setOver(null);
      this.app.invalidate();
    }
    const back = this.snipThen;
    const glass = this.snipGlass;
    this.snipping = false;
    this.snipThen = null;
    this.snipGlass = false;
    this.app.ui.syncSnipping(false);
    this.app.canvas.style.cursor = 'default';
    this.app.ui.hideToast();
    if (glass && this.phase === 'reading' && !this.app.magnifier.enabled) this.app.toggleMagnifier();
    if (back) back(null);
  }

  /** Esc while a snip is wanted ends the mode, and nothing else. True if it did. (reader.js: key) */
  snipEscape() {
    if (!this.snipping) return false;
    this.startSnip(false);
    return true;
  }

  snipHint() {
    this.app.ui.toast('Drag a box on the page, or tap (Return) for the whole page', 3200);
  }

  /** The page under the pointer and the spot on it, while the book lies still: { page, u, v }. Null with a leaf in the
   *  air, and beside the book. */
  snipSpot(x, y) {
    if (this.flights.length || this.fan) return null;
    const { left, right } = this.spreadPages();
    const hit = this.hitPage(x, y);
    if (hit && (hit.page === left || hit.page === right)) return hit;
    const bp = this.bookPoint(x, y);
    if (!bp || Math.abs(bp.x) > this.d.Wp || Math.abs(bp.y) > this.d.Hp / 2) return null;
    const page = bp.x < 0 ? left : right;
    return page ? { page, u: bp.x < 0 ? 1 + bp.x / this.d.Wp : bp.x / this.d.Wp, v: 0.5 - bp.y / this.d.Hp } : null;
  }

  /** Something came down while a snip is wanted: the gesture is the snip's, whatever it is. (gestures.js: pointerDown) */
  takeSnip(x, y, type) {
    if (!this.snipping) return false;
    const at = this.snipSpot(x, y);
    if (!at) {
      // no page there, or one in the air: the press does nothing, and the mode waits
      this.gesture = { mode: 'none' };
      this.snipHint();
      return true;
    }
    const u = clamp(at.u, 0, 1);
    const v = clamp(at.v, 0, 1);
    this.gesture = { mode: 'snip', page: at.page, u0: u, v0: v, u1: u, v1: v, moved: false, far: FAR[type] || 10 };
    return true;
  }

  /** (gestures.js: pointerMove) */
  dragSnip(g, p) {
    if (!g.moved) {
      if (Math.hypot(p.x - p.x0, p.y - p.y0) < g.far) return;
      g.moved = true;
    }
    const at = this.spotOn(g.page, p.x, p.y); // (beside the page too: the box ends at the page's edge)
    if (!at) return;
    g.u1 = clamp(at[0], 0, 1);
    g.v1 = clamp(at[1], 0, 1);
    this.ink.setOver({ page: g.page, snip: { x0: Math.min(g.u0, g.u1), y0: Math.min(g.v0, g.v1), x1: Math.max(g.u0, g.u1), y1: Math.max(g.v0, g.v1) } });
    this.app.invalidate();
  }

  /** Let go. e: the pointer's last event (its Alt key copies the picture and makes no card); null: a second finger came
   *  down. Not moved: the whole page. (gestures.js: pointerUp, pointerDown) */
  dropSnip(g, e) {
    this.gesture = null;
    if (g.moved) {
      this.ink.setOver(null);
      this.app.invalidate();
    }
    if (!e || e.type === 'pointercancel') return; // given up: the mode stays, for another try
    let box = [0, 0, 1, 1];
    if (g.moved) {
      box = [Math.min(g.u0, g.u1), Math.min(g.v0, g.v1), Math.max(g.u0, g.u1), Math.max(g.v0, g.v1)];
      if ((box[2] - box[0]) * this.d.Wp < SMALL || (box[3] - box[1]) * this.d.Hp < SMALL) {
        // (a drag pulled back to nothing is how a box is taken back: the mode stays)
        this.app.ui.toast('Too small. Drag a larger box', 2600);
        return;
      }
    }
    const then = this.snipThen;
    this.snipThen = null; // (it is told below, not by the mode's end)
    this.startSnip(false);
    const got = { page: g.page, box };
    if (!g.moved && this.app.onePress) this.app.onePress(e); // (the second tap of two would shut the composer)
    if (e.altKey) {
      this.snipCopy(got);
      if (then) then(null);
    } else if (then) then(got);
    else this.app.ui.cardFromSnip(got);
  }

  /** The mouse over the book while a snip is wanted: a cross, and no page's edge comes up. (gestures.js: mouseHover) */
  snipHover(h) {
    h.target = 0;
    this.app.canvas.title = '';
    this.app.canvas.style.cursor = 'crosshair';
  }

  /** A snip's picture straight onto the clipboard: no card. */
  snipCopy({ page, box }) {
    const { ui } = this.app;
    const blob = this.snipPicture(page, box, { png: true }).then((p) => p.blob);
    if (ui.studyCopyPicture) return ui.studyCopyPicture(blob);
    blob.catch(() => {});
    ui.toast('Could not copy', 2400);
  }

  // =============================================================== the picture
  /**
   * A part of a page as a picture, drawn afresh from the PDF: Promise<{ blob, bytes (what is in it), w, h, type }>.
   * box: [u0, v0, u1, v1] in the book's page box (u across from the page's left edge, v down from its head). side: px
   * of its longer side; of a small part less, as the whole page is drawn no larger than the reader's own largest pages
   * (cards.js: snipFrame). png: a PNG whatever its size (a clipboard takes nothing else).
   * Rejects with Error 'stale' or 'cancelled' (the book was closed meanwhile), 'empty' (nothing of the page lies in the
   * box), 'not ready' (the book's file is not read yet), 'no picture' (the canvas gave none), or with what pdf.js threw.
   */
  snipPicture(page, box, { side = SIDE, png = false } = {}) {
    const { visit, meta } = this;
    if (!visit) return Promise.reject(new Error('stale'));
    const aspect = this.d.Wp / this.d.Hp;
    const draw = async (lane) => {
      if (!this.doc) throw new Error('not ready');
      const pg = await (this.docs[lane] || this.doc).getPage(page);
      const vp1 = pg.getViewport({ scale: 1 }); // (turned as the page is shown: its /Rotate is in it)
      const f = snipFrame(vp1.width, vp1.height, aspect, box, side);
      if (!f) throw new Error('empty');
      const canvas = document.createElement('canvas');
      canvas.width = f.w;
      canvas.height = f.h;
      const ctx = canvas.getContext('2d'); // (not `alpha: false`: letters would get a flat screen's coloured fringes)
      // white paper, as the file has it (dark pages are a matter of showing it: css/cards.css). pdf.js whitens the
      // canvas too, but from where the context stands, and below that is not the canvas's corner
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, f.w, f.h);
      ctx.save();
      // the page begins at (ox, oy) of the whole picture (pdfdoc.js: renderPageToCanvas); this canvas begins at (x, y) of it.
      // No clip, and no path left in the context: pdf.js begins no new path before a page's first one, so a rectangle of
      // ours would be joined to the page's own clip and the picture come out blank. The box is cut to the page instead
      // (cards.js: snipFrame)
      ctx.translate(f.ox - f.x, f.oy - f.y);
      try {
        await pg.render({ canvasContext: ctx, viewport: pg.getViewport({ scale: f.scale }), intent: 'display', annotationMode: AnnotationMode.ENABLE }).promise;
      } finally {
        ctx.restore();
        pg.cleanup();
      }
      let blob = null;
      let type = 'image/png';
      if (this.visit === visit) {
        blob = await canvasToBlob(canvas, 'image/png');
        if (blob && !png && blob.size > PNG_MOST) {
          // (print and line drawings are small and exact as PNG; a photograph or a scan is a fraction of it as JPEG)
          const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.9);
          if (jpeg && jpeg.size < 0.6 * blob.size) [blob, type] = [jpeg, 'image/jpeg'];
        }
      }
      canvas.width = canvas.height = 0; // (its memory back at once, not when the canvas is collected)
      if (!blob) throw new Error('no picture');
      return { blob, bytes: await blob.arrayBuffer(), w: f.w, h: f.h, type };
    };
    return renderQueue.push({
      // (begins with the book's id, so closing the book takes it out of the queue: reader.js, finishClose; no `page` and
      // no `ahead`, so turning the pages does not: pages.js, prefetchSpread)
      key: `${meta.id}:snip:${page}:${box.map((n) => n.toFixed(4)).join(',')}:${side}:${png ? 1 : 0}`,
      priority: 0,
      run: async (lane) => {
        if (this.visit !== visit) throw new Error('stale');
        try {
          const got = await draw(lane);
          if (this.visit !== visit) throw new Error('stale');
          return got;
        } catch (err) {
          throw this.visit === visit ? err : new Error('stale'); // (whatever went wrong, the book was closed under it)
        }
      },
    });
  }
}
