// timeout 90
// What a screen reader is told: the book and pages that lie open, their words, the book in front; nothing without one.
await book('fixture-outline.pdf');
h.check('nothing is written for a screen reader when there is none', !$('#voice'));
ui.voice(true);
const m = await read('fixture-textbook.pdf', 6);
const say = () => words('#voice-say');
await h.waitFor(() => $$('#voice-pages article p').length > 1, 6000, 'the words of the pages');
const name = $('#stage').getAttribute('aria-label');
h.check('the picture is named after the book and its pages', name.includes(m.title) && /Page .* and /.test(name), name);
const t = reader.text.words(reader.openPages()[0]);
const got = words($('#voice-pages article'));
h.check('the open page can be read', !!t && got.length > 200 && got.includes(t.str.split('\n')[0].trim().slice(0, 12)), `${got.length} letters: ${got.slice(0, 120)}`);
h.check('it is out of sight and takes no room', $('#voice').getBoundingClientRect().width <= 1 && document.documentElement.scrollHeight <= innerHeight);
const was = say();
await h.key('ArrowRight');
await still();
await h.sleep(600);
h.check('a turned page is told', say() !== was && say().startsWith('Page '), `${was} then ${say()}`);
h.check('… and its words are the new ones', words($('#voice-pages article')) !== got);
await shut();
h.check('the book shut: a shelf again', $('#stage').getAttribute('aria-label') === 'Bookshelf' && $('#voice-pages').hidden && !$('#voice-pages article'));
await h.key('ArrowLeft');
await h.sleep(900);
await h.key('ArrowRight');
await h.sleep(900);
h.check('the book in front is told', app.currentMeta() && say().startsWith(app.currentMeta().title), say());
ui.voice(false);
h.check('the screen reader is off: all of it goes', !$('#voice') && $('#stage').getAttribute('aria-label') === 'Bookshelf');
