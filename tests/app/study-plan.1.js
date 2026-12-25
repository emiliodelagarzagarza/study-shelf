// timeout 80
// Chapters: a tick takes what is under it, dates are spread, a part of your own is added; all of it is kept.
const row = (t) => $$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith(t));
const ticked = (t) => row(t).querySelector('input').checked;
const m = await read('fixture-outline.pdf', 12);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await h.sleep(500);
same('the line over the list', words('#pl-sum').replace(/ · about .*/, ''), '0 of 13 read · 40 pages left');
h.check('you are in 2.1', row('2.1').matches('.here, :has(.here), :has([aria-current])'), row('2.1').outerHTML.slice(0, 120));
await press(row('1. ').querySelector('.pl-tick'));
await h.sleep(300);
same('a chapter ticked ticks its sections', ['1. ', '1.1', '1.2', '1.3', '2. '].map(ticked), [true, true, true, true, false]);
same('and the line says so', words('#pl-sum').replace(/ · about .*/, ''), '3 of 13 read · 32 pages left');
await press(row('2.1').querySelector('.pl-tick'));
await press(row('2.2').querySelector('.pl-tick'));
await h.sleep(300);
h.check('all sections ticked: so is the chapter', ticked('2. '));
await press(row('2.2').querySelector('.pl-tick'));
await h.sleep(300);
same('one taken away: the chapter goes too, its sister stays', ['2. ', '2.1', '2.2'].map(ticked), [false, true, false]);
await h.snap('ticked', { scale: 1 });

// dates: spread over what is not read
$('#pl-dates').open = true;
const end = $('#pl-end');
const today = app.study.today();
end.value = new Date((today + 9) * 86400000).toISOString().slice(0, 10);
end.dispatchEvent(new Event('change', { bubbles: true }));
await press('[data-act="pl-spread"]');
await h.sleep(400);
const due = app.study.rec(m.id).due;
h.log('dated', Object.keys(due).length, 'rows');
h.check('the last one is the day picked', Math.max(...Object.values(due)) === today + 9, Math.max(...Object.values(due)) - today);
h.log('dates say:', words('#pl-dates-say'));
h.log('rows:', $$('.pl-row').map((li) => words(li)).join(' | '));
await h.snap('dates', { scale: 1 });

// a part of your own, by the pages as they are printed
$('#pl-own').open = true;
$('#pl-own-title').value = 'Week 3 reading';
$('#pl-own-from').value = '9999';
$('#pl-own-to').value = '20';
await press('[data-act="pl-own-add"]');
await h.sleep(300);
h.check('a page there is not is refused', !app.study.rec(m.id).own.length, words('#pl-own-say'));
$('#pl-own-from').value = '14';
await press('[data-act="pl-own-add"]');
await h.sleep(400);
same('the part is there', app.study.rec(m.id).own.map((o) => [o.title, o.from, o.to]), [['Week 3 reading', 14, 20]]);
h.check('and in the list', !!row('Week 3'));
await h.snap('own', { scale: 1 });
await h.sleep(600);
const [rec] = await stored('folio-study', 'books');
same('kept on disk', [Object.keys(rec.done).length, rec.own.length, rec.dwell && rec.dwell.constructor.name, rec.dwell.length], [5, 1, 'Uint16Array', 40]);
h.log('asked back in (days)', Object.values(rec.recall).map((r) => r.due - today));
h.check('the ticked rows will be asked back', Object.keys(rec.recall).length >= 2);
