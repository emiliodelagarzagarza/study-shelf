# Study Shelf

A Mac app for studying from your own books. Your PDF, EPUB, TXT and Markdown files stand on a 3D bookshelf and open as books with pages that turn. Chapters, reading time, flashcards and review are built in. Everything stays on your computer: no account, no server, no network access.

![A textbook open in Study Shelf, with its list of chapters](docs/study-shelf.jpg)

Study Shelf is built on [Folio](https://github.com/proclus381/folio) by proclus381. The bookshelf, the books, the page turning, the typesetting and the look are Folio's. This fork adds what is listed below and the Mac app around it. It also contains two pull requests to Folio by [ailuckly](https://github.com/ailuckly) ([8](https://github.com/proclus381/folio/pull/8) and [9](https://github.com/proclus381/folio/pull/9)). It is not made or endorsed by Folio's author.

## Licence: read this before you reuse anything

Folio has no licence yet ([it has been asked for](https://github.com/proclus381/folio/issues/5)). So this repository as a whole is not open source, and there is no app to download, only source to read.

- The files written for Study Shelf are under the MIT licence, apart from a few functions in them that are adapted from Folio.
- Everything else belongs to Folio's authors, or to the makers of the libraries and typefaces it uses.

[LICENSING.md](LICENSING.md) says which file is which.

## What was added

| What | Where |
| --- | --- |
| Chapters: tick what you have read, see pages left and time left, set "read by" dates, add parts of your own. "Set the dates" spreads the rest over the days you have; a day you set by hand stays as it is. Pages are typed as they are printed in the book | In an open book: the list button at the top left, second tab. On the shelf: the book's details |
| Reading time, by book, chapter and day. It pauses when nothing is touched for 5 minutes (Settings) | Study panel, and the Chapters list |
| Cards from marked words or from a picture of part of a page, asked again just before you would forget them | Mark words and press the card button, or press X and drag a box. Review them from the Study panel |
| Chapter recall: 2, 7 and 21 days after you tick a chapter you are asked to write down what was in it, then you see its headings, your highlights and your notes | Study panel |
| Questions: a sticky note can be marked as a question. All open questions are listed by course and copied in one go for office hours | The question mark on a note, then Study panel, third tab |
| To take elsewhere, to a tutor say: a chapter's pages as a PDF, a picture of part of a page, a recall attempt, a list of questions, each on the clipboard | Chapters list, snip, recall, questions |
| Study panel: what is due today, per book and per course (a shelf is a course). The number is also on the Dock icon | The mortarboard on the shelf, or S |
| Without a mouse: words, highlights, notes, cards and snips by keyboard. VoiceOver reads the open pages | W, then the arrow keys and Return. N or X, then Return |

The keys are listed in Settings, second tab.

## Put books in

Drop files on the window, use the + button, or open them with Study Shelf from the Finder (Control-click a file, Open With). A file opened from the Finder is added if it is new and shown at once, whatever was in front. Study Shelf keeps its own copy, so the file can go afterwards.

A PDF that asks for a password is not taken. Save a copy without the password (Preview does that when you export it) and add the copy.

## Make and install the app

```
macos/build.sh --install
```

builds the app and puts it into `/Applications` in place of the old one, which it keeps in `macos/build.noindex/previous`. Quit Study Shelf first: it does not replace an app that is open. The library is not in the app, so this never touches it. Without `--install` the app stays in `macos/build.noindex`. Needs macOS 14 on Apple silicon and Xcode's command line tools. More in [macos/README.md](macos/README.md).

After a change to anything under `js` or `css`, also run `node tools/build-sw.mjs`. It only matters if the page is ever served to a browser.

## Where things are

| | |
| --- | --- |
| The library: books, marks, cards, reading time | `~/Library/WebKit/local.folio.reader/WebsiteData` |
| A copy of it from each day the app was opened, and from before a new version first opened it, the last seven | `~/Library/Application Support/Folio/Snapshots`, with a README on how to go back to one |
| A backup you can keep somewhere else | File > Back Up Library. It opens again with Settings > Backup |

The app was called Folio at first, and some names on the inside still say so: the bundle id `local.folio.reader`, the address `folio://app`, the folders above, and the program in the app. The library belongs to the first two. If either is changed, the app starts with an empty shelf.

## How it is made

The app is Folio's web page in a window of its own (`macos/`, Swift and WebKit). There is no build step for the page.

What was added is in files of its own: `js/study/*.js` (no interface), `js/ui-plan.js`, `js/ui-cards.js`, `js/ui-review.js`, `js/ui-study.js`, `js/ui-voice.js`, and `css/plan.css`, `css/cards.css`, `css/review.css`, `css/study.css`. Lines added to the original files for it carry the word `study` in a comment.

A few more lines there mend Folio itself:

- When WebKit's database process ends under the running app, everything goes on being saved (`js/idb.js`), and texts and PDFs can still be opened (`js/hire.js`). Before, nothing was saved from then until the next start, and nothing said so.
- What cannot be saved, on a full disk say, is said, kept and tried again until it is saved. Most of it was lost before without a word. A book that cannot be removed then stays, and that is said too.
- A message too long for one line goes on in the next. Its end used to be cut off.
- A book is one record for as long as the app runs. A second one, made whenever a file came in or a book was removed, could undo a title, a note or a bookmark at the next save. A book that was removed does not come back.
- Changing the type of a text or an EPUB cannot lose the book any more. WebKit could, when a stored file was written back. A text whose pages no longer fit its file, which the first version of this app could leave behind, is set right when it is opened, exported or backed up, and also in a backup made before, and its highlights stay on their words. One that is opened while its type is being changed is the one its record tells of. The pictures and words Folio keeps of its pages go with the type they were made in: a page could show, or be searched for, what stood there before the change.
- A text can be shut while its type is being changed: it is put away as soon as it is ready. A still picture of it used to stay over everything, and the app looked frozen. A title or a shelf changed meanwhile is kept.
- A backup holds everything that was there when it began, also when something changes meanwhile or WebKit's database process ends. If a file cannot be read, the backup is made without it and names it. If a backup that is brought back can no longer be read halfway through, the app says so, and choosing it once more brings the rest.
- Nothing written in a book is run as code. Page names and titles inside a PDF could be, before.
- What you type right after a new note goes into its field. The first letters used to be taken for keys.
- What you type stays in its field: a click beside a note's words or on its colours, a brush or a slight pinch on the trackpad, or a book's outline that arrives meanwhile no longer takes the cursor out of it. A name half typed is kept when the app is quit.
- Undo and Redo in a note take back what was typed in that note. They could bring in the words of the note before.
- Esc in a search field empties it and lists everything again. The field used to go empty while the list stayed as it was. On a slider or a tick Esc did nothing; now it shuts what they are in.
- "Go to page" has the cursor as soon as it is up. The first digit used to get lost.
- A letter key held down counts once (arrows and Space go on turning), a right click turns no page, and the second click of a double click does not press whatever has just appeared under it.
- Space and Return press the button the Tab key went to, and the letter keys work with Caps Lock on.
- Two fingers turn one leaf for every swipe, a light one too, and one slow notch of a mouse's wheel turns one. A flick used to turn several, and a slow notch none. In the bookcase it is one shelf in the same way.
- A bookmark taken out and put in again at once has its name and colour back.
- The outer edge of a page rises under the mouse. A press there was taken for the page below it: words picked up there were another page's, and a note in the margin did not open. Now it is the page you see.
- Search for a common word no longer stands still.
- The outline of a very long book is read whole, and so is one with untitled entries.
- The graphics rest while a page is read.

`git diff 52f6471 -- js css index.html` shows them, together with the lines added for studying. The study data is in a database of its own, `folio-study`, so the original's is as it was.

## Check it

The first two need [Node](https://nodejs.org) 22 or later, and so does `tools/build-sw.mjs`. The app itself, and building it, do not.

```
node --test "tests/study/*.test.mjs"
```

runs the logic without the app: schedule, chapters, time, cards, storage.

```
node tests/app/run.mjs
```

builds the app if anything of it changed, then runs scenarios in it, with real clicks and keys, in windows you do not see and on libraries of their own. A few words after it run only the scenarios with one of them in their name.

```
macos/tests/run-selftest.sh
```

checks the window itself: files, clipboard, menus, quitting, offline.

## Take over what is new in Folio

```
git remote add upstream https://github.com/proclus381/folio.git
```

```
git fetch upstream
```

```
git merge upstream/main
```

Commit your own changes first. Conflicts can only come in Folio's own files where a line was added (see above), or in `sw.js` (there: take either side, then run `node tools/build-sw.mjs`).

## Something is wrong

Open an issue and say what you did, what happened, and the version in Study Shelf > About Study Shelf. Do not attach books you may not share. If it touches security, say only that much in the issue and leave the details for a private answer.
