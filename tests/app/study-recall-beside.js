// timeout 90
// A recall: while it is being written a click beside its field leaves the cursor in it. Once it is shown what the chapter held,
// a click beside the field leaves it, 1, 2 and 3 are the answers, and a heading can be marked with the mouse.
await read('fixture-outline.pdf', 6);
const who = () => (document.activeElement ? document.activeElement.id || document.activeElement.tagName : 'null');
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length > 0, 4000, 'the list');
const row = $$('.pl-row').find((x) => x.querySelector('b').textContent.startsWith('1. '));
await press(row.querySelector('.pl-tick'));
await h.sleep(200);
ui.closePanel();
await shut();
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(500);
ui.openReview({ kind: 'recall' });
await h.waitFor(() => who() === 'rv-told', 4000, 'the cursor');
await h.type('What I know');
await h.click(12, innerHeight / 2);
await h.sleep(100);
await h.type(' of it');
same('while it is being written a click beside the field leaves the cursor there', [$('#rv-told').value, who(), ui.review.shown], ['What I know of it', 'rv-told', false]);
await press('[data-act="rv-show"]');
await h.sleep(700);
const field = () => {
  const b = $('#rv-told').getBoundingClientRect();
  return h.click(b.left + b.width / 2, b.top + 40);
};
await field();
await h.sleep(100);
await h.type(' and more');
same('something can still be added when it is shown', [$('#rv-told').value.includes(' and more'), who()], [true, 'rv-told']);
const cue = $$('#rv-cues .w').find(shown) || $$('#rv-cues li, #rv-cues p').find(shown);
const r = document.createRange();
r.selectNodeContents(cue);
const b = r.getClientRects()[0];
await h.drag(b.left + 1, b.top + b.height / 2, b.right - 2, b.top + b.height / 2, { steps: 8 });
await h.sleep(150);
h.check('a heading can be marked, with the cursor in the field before', String(getSelection()).trim().length > 5, `“${String(getSelection()).trim()}”`);
await field();
await h.sleep(100);
await h.click(12, innerHeight / 2);
await h.sleep(100);
const told = $('#rv-told').value;
await h.key('2');
await h.sleep(300);
h.check('a click beside it, and then 2: that is the answer, not a letter', !!ui.review.said && $('#rv-told').value === told, [ui.review.said, who()]);
