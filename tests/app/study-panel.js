// timeout 100
// An open book's panel with a long list: the tabs and the line that says how far you are stay in reach, nothing shines
// through them, and what the keyboard goes to does not stop under them. Dates can be set while a part is unticked.
const m = await read('fixture-textbook.pdf', 300);
await still();
ui.openBook('plan');
await h.sleep(700);
await h.snap('mid-book', { scale: 1 });
const top = $('#panel-body').getBoundingClientRect().top;
const seg = $('#f-rest > .seg').getBoundingClientRect();
const sum = $('#pl-sum').getBoundingClientRect();
h.check('the list is scrolled to where you are', $('#panel-body').scrollTop > 300, $('#panel-body').scrollTop);
h.check('the tabs are at the head of it', Math.abs(seg.top - top) < 6, [seg.top, top]);
h.check('and the line under them', sum.top >= seg.bottom - 1 && sum.top - seg.bottom < 12, [seg.bottom, sum.top]);
const under = (x, y) => document.elementFromPoint(x, y);
h.check('a press there is on the tabs, not on a row beneath', !!under(seg.left + 30, seg.top + 20).closest('.seg') && !under(sum.left + 40, sum.top + 10).closest('.pl-row'), under(sum.left + 40, sum.top + 10).className);
const here = $('.pl-list .here').getBoundingClientRect();
h.check('where you are is in sight below them', here.top > sum.bottom && here.bottom < innerHeight, [here.top, sum.bottom]);
await press('#f-rest [data-tab="contents"]');
await h.sleep(400);
await h.snap('contents', { scale: 1 });
h.check('the contents have them too', Math.abs($('#f-rest > .seg').getBoundingClientRect().top - top) < 6 && $('#panel-body').scrollTop > 300, $('#panel-body').scrollTop);
await press('#f-rest [data-tab="cards"]');
await h.sleep(300);
await h.snap('no-cards', { scale: 1 });
await press('#f-rest [data-tab="plan"]');
await h.sleep(400);
// everything seen, nothing ticked: there is still something to be read by a day
const s = app.study;
const rec = s.rec(m.id);
rec.dwell.fill(60);
s.tell('plan', m.id);
await h.sleep(100);
h.log($('#pl-sum').textContent);
$('#panel-body').scrollTop = 0;
$('#pl-dates').open = true;
$('#pl-end').value = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
$('#pl-end').dispatchEvent(new Event('change', { bubbles: true }));
await press('[data-act="pl-spread"]');
await h.sleep(300);
h.check('dates can be set for parts that are not ticked though their pages were seen', Object.keys(rec.due).length > 20, [Object.keys(rec.due).length, $('#pl-dates-say').textContent]);
await h.snap('head', { scale: 1 });
await shut();
await h.key('s');
await h.sleep(500);
await h.snap('to-read', { scale: 1 });
h.check('the Study panel lists what is to be read by a day within the week', $$('#sy-today .books li').length > 3 && /by |today/.test($('#sy-today .books .n').textContent), $('#sy-today .books') && $('#sy-today .books').textContent.slice(0, 200));
