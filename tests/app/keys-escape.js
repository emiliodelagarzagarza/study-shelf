// Small things: Esc puts the reading glass away before it leaves the book, a bookmark's label with a very long name still shows
// its page, and there is nothing to back up while there are no books.
const said = [];
const say = ui.toast.bind(ui);
ui.toast = (t, ...x) => (said.push(String(t)), say(t, ...x));
await app.backUp();
same('without books there is no backup, and it says so', [said, (await h.native('list', { path: h.env.saved })).length], [['There are no books to back up yet'], 0]);

await read('fixture-outline.pdf', 12);
app.toggleMagnifier();
await h.sleep(300);
await h.key('Escape');
await h.sleep(400);
same('Esc puts the reading glass away, and the book stays open', [app.magnifier.enabled, reader.isOpen, reader.phase], [false, true, 'reading']);

const name = 'The proof that every bounded sequence has a convergent subsequence, with the picture of the halved intervals';
ui.showFlagTip({ name, label: '12–13' }, () => {});
ui.placeFlagTip({ l: 300, r: 320, t: 300, b: 330 });
await h.sleep(300);
const tip = $('#flag-tip').getBoundingClientRect();
const [cut, page, arrow] = ['.name', '.n', 'svg'].map((q) => $(`#flag-tip ${q}`));
h.check('a long name is cut with dots', cut.scrollWidth > cut.clientWidth && getComputedStyle(cut).textOverflow === 'ellipsis', `${cut.scrollWidth} ${cut.clientWidth}`);
h.check('and the page and the arrow are still on the label', [page, arrow].every((x) => x.getBoundingClientRect().right <= tip.right && x.getBoundingClientRect().width > 8), `${tip.right} ${page.getBoundingClientRect().right} ${arrow.getBoundingClientRect().right}`);
await h.snap('label');
ui.hideFlagTip();

await h.key('Escape');
await h.waitFor(() => !reader.isOpen, 6000, 'the book to be put back');
h.check('the next Esc leaves the book', !reader.isOpen);
