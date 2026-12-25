// timeout 80
// Recall: a chapter that was ticked is asked back two days later, with its headings, marks and notes as the check.
const row = (t) => $$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith(t));
const m = await read('fixture-outline.pdf', 2);
await pickUp(2, 'The word that belongs');
await press('#picked [data-mark="yellow"]');
await h.sleep(300);
const n = reader.addNote(3, 0.3, 0.6);
n.t = 'Why is order ignored here?';
reader.saveNotes();
reader.showNotes();
await h.sleep(300);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await press(row('1. ').querySelector('.pl-tick'));
await h.sleep(600);
const rec = app.study.rec(m.id);
same('one recall for the chapter, not one for each section', Object.keys(rec.recall).length, 1);
same('in two days', Object.values(rec.recall).map((r) => r.due - app.study.today()), [2]);
