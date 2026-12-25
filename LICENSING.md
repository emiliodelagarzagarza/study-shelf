# What is under which licence

This repository has no single licence. It is a fork of [Folio](https://github.com/proclus381/folio), which has none yet.

## Written for Study Shelf: MIT

Under [the MIT licence](LICENSES/MIT-study-shelf.txt):

- `macos/`, except the icon it makes from `icons/icon-512.png`
- `tests/` and `tools/`
- `js/study/`, `js/hire.js`, `js/idb.js`, `js/prefs.js`, `js/ui-cards.js`, `js/ui-plan.js`, `js/ui-review.js`, `js/ui-study.js`, `js/ui-voice.js`
- `css/cards.css`, `css/plan.css`, `css/review.css`, `css/study.css`
- `README.md` and this file. Not the picture in `docs/`, which shows Folio's artwork

A few functions in these files are copied or adapted from Folio. They are not under the MIT licence and belong to Folio's authors, as below:

- `js/study/cues.js`: `litGroups`, `joinLines` and the patterns `WIDE`, `AFTER_WIDE`, `BEFORE_WIDE`
- `js/study/cards.js`: `flat` and the same patterns
- `js/study/snip.js`: `snipSpot`, `startSnip`, `dragSnip`
- `js/ui-cards.js`: `placeCard`, `cardSpot`, the keys of a card's fields and its row for deleting
- `js/idb.js`: how the database is opened
- `css/study.css` (`.sy-q .w small`) and `css/cards.css` (`#tray`): a few rules of `css/app.css`

These files work together with Folio's and do nothing useful alone. Permission to use them is not permission to use Folio.

## Folio: no licence

Everything else that is not listed below, among it `index.html`, `sw.js`, the other files in `js/` and `css/`, the pictures in `assets/` and the icons. The copyright is with proclus381; with ailuckly for pull requests 8 and 9 to Folio, which are not merged into Folio yet but are in this fork; and with industrialricefarmingllc for pull requests 2 and 3, of which 2 was taken back. They have not given permission to use, change or pass it on beyond what GitHub's terms allow. Study Shelf changed some of these files; those changes are offered under the MIT licence too, as far as they can be taken by themselves. Ask Folio's authors for the rest.

If Folio gets a licence, this file will say so.

## Libraries and typefaces

| What | Licence | Text |
| --- | --- | --- |
| three.js (`vendor/three`) | MIT | `vendor/three/LICENSE` |
| PDF.js (`vendor/pdfjs`) | Apache 2.0; it contains OpenJPEG (2-clause BSD); its fonts and character maps have their own | `vendor/pdfjs/LICENSE`, `vendor/pdfjs/LICENSE_OPENJPEG`, `vendor/pdfjs/standard_fonts/`, `vendor/pdfjs/cmaps/LICENSE` |
| pdf-lib (`vendor/pdf-lib`) | MIT; it contains pako (MIT and Zlib) and helpers by Microsoft (Apache 2.0) | `vendor/pdf-lib/LICENSE.md`, `vendor/pdf-lib/LICENSE_PAKO`, `vendor/pdfjs/LICENSE` |
| Folio Serif, Folio Display, Folio Caps (`fonts/`) | See the texts | `fonts/LICENSE-FolioSerif.txt`, `fonts/LICENSE-FolioDisplay.txt` |
| Typefaces and word division for typeset books (`assets/type/`) | SIL Open Font License and others; the word division mostly MIT | `assets/type/LICENSES.txt`, `assets/type/LICENSES-hyphenation.txt` |
