// Small things every part of the interface uses.
import { ICON } from './icons.js';

export const $ = (id) => document.getElementById(id);
/** How much of the window's top lies under something, in px: a tablet's status bar, the title bar of the Mac app (css: --t).
 *  A press there never reaches the page. */
export const overTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 0;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Which key it was. With Caps Lock on a letter comes as a capital, and it is the same key: the shortcuts are small letters. */
export const keyOf = (e) => (e.key.length === 1 && !e.shiftKey ? e.key.toLowerCase() : e.key);

/** A slider's track fills up to its value. */
export const fill = (r) => r.style.setProperty('--v', ((r.value - r.min) / (r.max - r.min || 1)).toFixed(4));

/** A slider: the names of its ends (icons), its range, what it sets. */
export const slider = ({ k, min, max, step, value, name, from = '', to = '', cls = '', style = '' }) =>
  `<div class="sl">${ICON[from] || from}<span class="tk ${cls}"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${esc(value)}" aria-label="${esc(name)}" title="${esc(name)}" style="--v:${((value - min) / (max - min || 1)).toFixed(4)};${style}"></span>${ICON[to] || to}</div>`;

/** Writes something anew (go) without losing the keyboard's place in it: what had the focus has it again; where that has
 *  gone (a question that was ticked), what stands in its place, or else the last one of its kind. */
export function anew(box, go) {
  const was = document.activeElement;
  const name = (el) => `${el.tagName} ${el.type} ${JSON.stringify(el.dataset)}`;
  const kind = was && was.dataset && box.contains(was) ? (was.dataset.note ? `${was.tagName.toLowerCase()}[data-note]` : 'button, input') : null;
  const all = () => [...box.querySelectorAll(kind)].filter((x) => !x.disabled);
  const at = kind ? all().indexOf(was) : -1;
  go();
  if (at < 0 || was.isConnected) return;
  const now = all();
  const el = now.find((x) => name(x) === name(was)) || now[Math.min(at, now.length - 1)] || box.querySelector('button, input');
  if (el) el.focus({ preventScroll: true });
}
/** Tick one of a set. */
export const choose = (box, attr, key, state = 'aria-checked') => box.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute(state, String(b.dataset[attr] === String(key))));

/** Keys typed into a field are the field's; Enter leaves it (or does `enter`). */
export function typing(field, enter = () => field.blur()) {
  field.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return; // (Enter and Esc belong to the accent or the Chinese character being typed just now)
    if (e.key === 'Enter') enter();
    if (e.key !== 'Escape') return;
    e.preventDefault(); // (the field is left, not full screen: main.js, onKey)
    if (field.type === 'search' && field.value) {
      // (study: Safari and the Mac app empty the field by themselves, but tell nobody, and the list would stay sifted)
      e.preventDefault();
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    field.blur();
  });
}

/** The cursor into a field that has just come up, as long as `stands` says that it is still wanted. At once: a letter typed
 *  before it stood there would be taken for one of the keys of the book behind. And once more, should the press that
 *  brought the field up have taken it away again. */
export function cursorIn(field, stands) {
  const go = () => stands() && field.focus({ preventScroll: true });
  go();
  setTimeout(() => (!document.activeElement || document.activeElement === document.body) && go(), 40);
}

/** A field to search with, as it stands in a panel's head. */
export const field = (id, name, value = '') => `<label class="find">${ICON.loupe}<input type="search" id="${id}" value="${esc(value)}" aria-label="${name}" placeholder="" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><span class="n" aria-live="polite"></span></label>`;

/** A bin that asks before it acts: ✓ does it, × doesn't. */
export const binRow = (act, name, sure) => `<div class="confirm" data-ask="${act}">
  <button type="button" class="btn" data-act="${act}" aria-label="${name}" title="${name}">${ICON.trash}</button>
  <button type="button" class="btn red" data-act="${act}-yes" aria-label="${sure}" title="${sure}" hidden>${ICON.trash}${ICON.check}</button>
  <button type="button" class="btn" data-act="${act}-no" aria-label="Keep it" hidden>${ICON.close}</button></div>`;
export function ask(body, act, go) {
  const row = body.querySelector(`[data-ask="${act}"]`);
  const [bin, yes, no] = row.children;
  const open = (on) => {
    const had = row.contains(document.activeElement); // (study: pressed from the keyboard, that stays with the question)
    bin.hidden = on;
    yes.hidden = no.hidden = !on;
    if (had) (on ? no : bin).focus({ preventScroll: true });
  };
  bin.addEventListener('click', () => open(true));
  no.addEventListener('click', () => open(false));
  yes.addEventListener('click', go);
}
