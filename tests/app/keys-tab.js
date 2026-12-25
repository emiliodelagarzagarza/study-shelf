// timeout 90
// The Tab key goes to buttons, Space and Enter press the one it went to, and a click on the page gives the keys back to the book.
await book('fixture-outline.pdf');
const at = () => document.activeElement;
const tabTo = async (sel) => {
  for (let i = 0; i < 40; i++) {
    await h.key('Tab');
    await h.sleep(30);
    if (at() && at().matches && at().matches(sel)) return true;
  }
  return false;
};
h.check('Tab reaches the Study button', await tabTo('#study-btn'));
await h.key('Enter');
await h.sleep(400);
h.check('Enter presses it: the panel is open, and no book', shown('#sy-today') && !reader.isOpen, `panel ${shown('#sy-today')}, book ${reader.isOpen}`);
await h.key('Escape');
await h.sleep(400);
h.check('Esc closes it', !shown('#sy-today'));
await read('fixture-outline.pdf', 2);
const where = () => String(reader.pageHere());
const w0 = where();
await h.key(' ');
await h.sleep(300);
await still();
const w1 = where();
h.check('in the book Space turns a leaf', w0 !== w1, `${w0} then ${w1}`);
ui.pokeChrome();
await h.sleep(400);
let got = '';
for (let i = 0; i < 20; i++) {
  await h.key('Tab');
  await h.sleep(30);
  const el = at();
  if (el && el.tagName === 'BUTTON') { got = `${el.id} ${el.getAttribute('aria-label') || el.textContent.trim()}`; break; }
}
h.check('in the book Tab reaches a button too', !!got, got);
// the bars fade while the button has the keys: it lets go of them with that, and they are the book's again
ui.restChrome();
await h.waitFor(() => ui.chromeHidden, 4000, 'the bars to fade');
await h.sleep(500);
h.check('a button on a bar that has faded has no hold on the keys', !at() || at() === document.body, at() ? at().tagName + '#' + at().id : 'none');
const f0 = where();
await h.key(' ');
await h.sleep(300);
await still();
h.check('… Space turns a leaf', where() !== f0, `${f0} then ${where()}`);
ui.pokeChrome();
await h.sleep(400);
await h.key('Tab');
await h.sleep(60);
h.check('… and Tab finds the buttons again once the bars are back', at() && at().tagName === 'BUTTON', at() ? at().tagName + '#' + at().id : 'none');
await h.click(innerWidth * 0.5, innerHeight * 0.02 + 90);
await h.sleep(200);
h.log('after a click on the table: ' + (at() ? at().tagName + '#' + at().id : 'none'), 'visible focus', !!document.querySelector('button:focus-visible'));
const p = { x: innerWidth * 0.62, y: innerHeight * 0.5 };
await h.click(p.x, p.y);
await h.sleep(600);
await still();
h.check('a click on the page takes the focus off the button', !document.querySelector('button:focus-visible'), at() ? at().tagName + '#' + at().id : 'none');
const w2 = where();
await h.key(' ');
await h.sleep(300);
await still();
h.check('… and Space turns a leaf again', where() !== w2, `${w2} then ${where()}`);
