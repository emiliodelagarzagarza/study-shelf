# Study Shelf for macOS

(The app was called Folio at first. Its name is Study Shelf now; the program inside it, its options and its folders are
still called Folio, because the library hangs on some of these names and one copy knows another by them. So where this
file says Folio, it means this app.)

A native Mac app around the Folio web app. The web app (index.html, js/, css/, vendor/ and so on) is copied into
the app bundle and shown in a WKWebView under the address `folio://app/`. No server, no network, no Electron, no
npm, no third-party code. Only Apple frameworks, compiled with plain `swiftc` from one shell script.

Nothing outside `macos/` is changed by the shell. Where the web app needs to behave differently inside the app,
that is done from the native side or from `macos/Resources/shim.js`, which WebKit runs in the page before the
page's own scripts.

## Build

    macos/build.sh             # builds macos/build.noindex/Study Shelf.app and prints its path
    macos/build.sh --clean     # forgets what was compiled before and makes everything anew
    macos/build.sh --install   # builds, then puts the Folio for everyday use into /Applications

Needs Xcode's command line tools (swiftc, codesign, iconutil, plutil) and what every Mac has (rsync, shasum,
xattr). Nothing is downloaded. A clean build takes about 15 seconds, a build with nothing changed about one.

Two kinds of app come out of the same program:

| kind | where | what it is for |
| --- | --- | --- |
| development | `macos/build.noindex/Study Shelf.app` | working on Folio. Marked `FolioBuildKind = development` in its Info.plist. It does not open the real library unless told to (`--real-library`); started without a library it exits with status 64, and double-clicked in the Finder it shows a panel that says so. It claims no file types, so the Finder never offers it under Open With and never starts it for a book. |
| release | `/Applications/Study Shelf.app` (what `--install` makes) | everyday use. Unmarked, with the file types (PDF, EPUB, plain text, Markdown). Started plainly it opens the real library. |

`--install` refuses while the installed Folio is open, by whatever path it was started. One install at a time, also
from two checkouts: the second one waits. The new app is put together in the same folder and changes places with the
old one in one step (`tools/swap.swift`), so there is a whole Folio in the folder at every moment, whatever ends the
script. The one that was there before goes to `macos/build.noindex/previous/`, to go back to; a build that is installed
already is not installed again, so that this stays the one from before. The library is not in the app, so nothing of it
is touched.
`FOLIO_INSTALL_DIR=<folder> macos/build.sh --install` installs into that folder instead, to try the step out.

How the script keeps out of trouble:

- One build of a checkout at a time. A second one waits for the first (a lock on `build.noindex/.lock`: the system
  keeps the lock, and it ends with the build, also with one that is killed). What a killed build left behind goes at
  the next one.
- What is made again is decided by what is in the files (SHA-256 of the sources and the compiler's flags), not
  by their dates: the program only when `macos/Sources` changed, the icon only when `icons/icon-512.png` or its
  tool changed, the fixtures only when their generator changed.
- The bundle is put together beside its place and moved in with one rename. If it would be the same as the one
  that is there, that one stays. A copy that is running, by whatever path it was started, is never replaced under the
  running program: the build stops and says so.
- After every build the development copy is taken off Launch Services' list (`lsregister -u`).
- The folder is called `build.noindex` so that Spotlight leaves it out.

What goes into the bundle: the program (`Sources/*.swift`, `-swift-version 5 -O -target arm64-apple-macos14.0`),
the icon (`tools/make-icon.swift`: the web icon in an 824 px squircle on a 1024 canvas with a soft shadow, all
iconset sizes, `iconutil`), `Resources/shim.js` and `driver.js`, the self-test and its fixtures, and of the
repository index.html, manifest.webmanifest, css/, js/, fonts/, icons/, assets/, vendor/ and nothing else. The bundle
is signed ad hoc and the signature verified.

The number in About Study Shelf, as in 1.1 (20261225.52f6471.3fa9c1), is the version, the day, the commit, and the beginning of
a checksum over all that went into the app. Two apps with anything different in them never have the same one, and the
day stays for as long as nothing else changes.

The web app is copied as it is at build time. After changing web files either build again or run with
`--web-root <checkout>`.

## Run

    open "/Applications/Study Shelf.app"
    "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --profile NAME [options] [file ...]

Below, and in the comments of the tests, `Folio` in a command stands for that program:
`"macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio"`.

| option | what it does |
| --- | --- |
| `--profile NAME` | a library of its own, kept apart from the real one (letters, digits, `. _ -`) |
| `--real-library` | in a development build, or with `--web-root`: yes, the real library is meant |
| `--web-root PATH` | serve the web app from PATH (a checkout) instead of the copy in the bundle; shim.js, driver.js, selftest.js and the fixtures are then also read from `PATH/macos/` if they are there. Needs `--profile` or `--real-library` |
| `--delete-profile NAME` | delete that library and exit (refused while a Folio has it open) |
| `--list-profiles` | list the separate libraries (name, size, last opened) and exit |
| `--delete-profiles PATTERN` | delete every separate library whose name fits PATTERN and exit, see Tidying up |
| `--delete-unnamed-profiles` | the same for separate libraries whose name is not on record |
| `--older-than HOURS`, `--dry-run` | with the two above |
| `--inspect` | Safari's Web Inspector may attach (Develop menu) |
| `--verbose` | the page's console, uncaught errors and unhandled rejections go to stdout as `[js] level: text`; also what was swept at launch |
| `--run-js FILE --out DIR` | scripted driver, see below |
| `--selftest DIR` | the self-test, see below |
| `--show` | with a test: an ordinary visible window with a Dock icon instead of the unseen one |
| `--timeout SECONDS` | with a test: give up after this long (default 300) |
| `--arg KEY=VALUE` | with a test: `h.args.KEY` in the script (repeatable) |
| `--fixtures DIR` | with a test: where `h.importFixture` looks (default `macos/tests/fixtures`) |
| `--version`, `--help` | |

Files named on the command line are added like files opened from the Finder.

For tests only, each needs `--profile`:

| option | what it does |
| --- | --- |
| `--test-snapshots DIR` | run the launch snapshot against that library, into DIR |
| `--accept-files` | a test run takes files that a second Folio hands over |
| `--hand-over` | a second Folio on a named library hands its files to the first, as one on the real library does |
| `--hand-over-wait SECONDS` | how long such a second Folio waits for files to be asked of it (default 0.4) |
| `--break-offline-rule once\|always` | the offline rule fails to be made, the first time or every time |
| `--pretend-lockdown quit\|locked` | the web view is made as on a Mac in Lockdown Mode. quit: Folio says it cannot run and does not open. locked: the page is loaded in that mode all the same |
| `--start-limit SECONDS` | how long a loaded page has to come up (default 30) |
| `--check-launch` | print which library these arguments would open (`would open: ...`, then `its folder: ...`) and exit 0, or the errors and exit 64. Opens nothing. Works without `--profile` |

Exit status: 0; 1 a test failed, or a library could not be deleted; 64 bad arguments, or no library was named
where one must be; 70 the bundle is not whole (shim.js or driver.js is missing); 75 the library is open in
another Folio; 76 the other Folio did not take the files; 78 in a test: the page was not loaded (offline rule,
Lockdown Mode).

`FOLIO_TRACE=1` in the environment logs every request to `folio://app/` and the page's state after a load.

## Test

    macos/tests/run-selftest.sh [--show] [--web-root CHECKOUT] [OUT_DIR]

Builds (always, so a stale program is never tested; `FOLIO_APP="/path/Study Shelf.app"` tests that app instead), then
launches the app thirteen times on two test libraries of its own (`selftest-<pid>` and `selftest-<pid>-b`, or
`FOLIO_SELFTEST_PROFILE`), deletes both by name, and exits non-zero if a check failed, a launch ended with
another status than it has to, the page reported an error while the app was quitting (when the last things are saved),
or anything of the test is left. Stopped with Ctrl-C it stops the app it has running and deletes both libraries all the
same. About two minutes. 118 checks on a development
build, 114 on a release build (four are about development builds).

Output goes to OUT_DIR (default `macos/build.noindex/selftest`): a folder for each launch with `result.json`
(every check with its detail, and facts such as the user agent and the WebGL renderer), pictures, `saved/` (what
the app "saved"), the app's output as `<launch>.log`, and `commands.log`.

| launch | has to end with | what it is |
| --- | --- | --- |
| first | 0 | 83 checks on an empty library, listed below. Ends with the window closed while a file is being saved |
| again | 0 | 9 checks: the same library at the next launch |
| storage | 0 | WebKit's networking process, which holds the databases, is ended. The page stays as it is, and what is written afterwards (a bookmark, the place in the book) is in the database |
| crashes | 0 | the page's process is ended four times in a row. After the fourth the app stops starting it and tries once more by itself later |
| signal | 0 | `kill` while the page is busy for nine seconds: the app leaves when its three seconds are over |
| rule-once | 0 | the offline rule fails to be made once: it is made again in a new folder, only then is the page loaded |
| rule-always | 78 | it fails both times: nothing is loaded, and the app says so |
| quit-cancel | 0 | Quit while a file is being saved, without waiting: the writing stops and nothing of the file is left |
| lockdown-quit | 78 | as in Lockdown Mode: Folio says it cannot run there and loads nothing |
| lockdown-locked | 1 | a page loaded in that mode does not come up: reported after the start limit with the reason |
| slip | 1 | a script with a syntax error: it is not run, and the app names the line |
| hang | killed | killed with SIGKILL in the middle of saving a file |
| swept | 0 | the launch after it: the half-written file and the killed run's folder are gone |

Then, from outside: a development build started without a library opens none; `--web-root` alone is refused; so is an
option with one dash too few;
the development bundle claims no file types; no second line in About; `--list-profiles` names both test
libraries; `--delete-profiles NAME --dry-run` would keep a library opened within the hour and, with
`--older-than 0`, would delete it, and deletes nothing either way; both libraries are gone afterwards with
their lock files; no run folder is left; no preference names the test; no process of the test is running.

The checks are in `macos/tests/selftest.js`. It is an ordinary driver script; read it for how to do things.

First launch: the unseen window's state; the window (the page fills it, 1280 x 892 with a 32 pt title bar, and
keeps its own bar clear of the title bar); the strip beside the three buttons is the title bar's, not the
page's; the menu bar; environment (user agent, secure context, crypto.subtle, IndexedDB with a Blob, storage
persist and estimate, tracking prevention off, WebGL2, import map, module worker, no WebRTC and no
WebTransport, requestIdleCallback, prompt/confirm/alert, devicePixelRatio, no service worker, the bridge's
shape); the page starts without console errors and draws; a real mouse reaches the page; books come in through
five doors (the page's addFiles; Command-O and the file chooser; a text through the typesetting worker; a file
"opened from the Finder", which then lies open; a file dropped on the page); a file that is in the library
already is opened; a second Folio hands its file over; the shelf is drawn; wheel and two-finger swipes move
along the shelf and nothing else moves; Tab reaches the page's buttons; Return and Space press the focused
button; no advice about a Home Screen; Settings… and Command-comma; Control keys are not the page's; typed
text stays as typed and Command-Z works in a field; Return opens a book; the spread shows its text; arrow keys,
a swipe, a hard flick (one leaf) and a slow notch of a mouse's wheel turn pages; Command-F, Command-G; picking up a word and Command-C; undo and redo, by key and from the menu; the menu bar's
keys; Command-O; pinch and Control-wheel zoom; export, also cancelled and failing; backup, also cancelled; a
plain download link; saveFile (saved, cancelled, failed, a name too long), copyText, copyImage, copyFile,
setBadge; 64 MB to the app and back with SHA-256 on both sides; abandoned requests; no network (a local
listener hears nothing, also for link rel=preconnect and an iframe); navigation stays put; links out; content
types, 404s and addresses that are not exactly `folio://app`; the title bar follows the page's colour, with a
lamp lit too; where the library is on disk; snapshots, also when another build of Folio starts and with a
folder dated in the future; a preference planted by the test; no console errors in the whole run; a file still
being saved and a reading place still unsaved when the window is closed.

Second launch: localStorage and the five books are there; the place saved only by the quit is there; book bytes
are whole; a typeset book opens; the snapshot made at launch holds the library; the file that was being saved
is whole (the app waited for it); the planted preference and the first launch's run folder are gone; no
console errors.

A check that needs eyes writes a picture: `shelf-empty.png`, `shelf-with-books.png`, `open-spread.png`,
`search.png`, `picked.png`, `highlight.png`, `window-dark.png`, `window-light.png`, `window-lamp.png`,
`again-open-spread.png`.

With `--show` the same checks pass in an ordinary window. Whether that window becomes the active one is up to
macOS (not while the screen is locked); the tests do not depend on it.

The scenarios of the web app's own features are in `tests/app/` (a file for each; `run.mjs` there says how they are
written):

    node tests/app/run.mjs [WORD ...] [--jobs N] [--app PATH] [--out DIR] [--log] [--keep]

It builds the app first unless one is given with `--app`, runs every scenario on a library of its own against the
checkout as it is, and deletes that library afterwards, also when it is stopped.

## How it is put together

    macos/
      build.sh                 the one build script
      Resources/Info.plist     bundle id local.folio.reader, name Study Shelf, program Folio, macOS 14.0+, education; opens PDF, EPUB,
                               plain text and Markdown as an alternate viewer (release builds only)
      Resources/shim.js        runs in the page first: window.folioNative and the glue below
      Resources/driver.js      the test helper `h` (test modes only)
      Sources/main.swift       arguments, tidying up, the lock, handing files to a running Folio, the snapshot
      Sources/Options.swift    the arguments
      Sources/Paths.swift      where things live; libraries ("profiles"); the lock
      Sources/Housekeeping.swift    what killed runs left behind; listing and deleting test libraries
      Sources/Snapshots.swift  the copies of the library: one a day, one when another build starts
      Sources/SchemeHandler.swift   folio://app/
      Sources/WebHost.swift    the web view: the offline rule, navigation, downloads, file choosers, crashes
      Sources/Bridge.swift     the native half of window.folioNative; files on their way to their place
      Sources/AppDelegate.swift     the window, the menu bar, files from the Finder, quitting
      Sources/TestDriver.swift      --run-js and --selftest
      tools/make-icon.swift    the icon
      tools/swap.swift         two folders change places in one step (--install)
      tests/make-fixtures.swift, tests/fixtures/   test files and how they are made
      tests/selftest.js, tests/run-selftest.sh, tests/examples/

Serving. `folio://app/` is a WKURLSchemeHandler. `/` and `/index.html` are the page. Only index.html,
manifest.webmanifest, css/, js/, fonts/, icons/, assets/ and vendor/ are served, from the bundle or from
`--web-root`; anything else, and any path that leaves the folder, is 404 (also `.git`, `macos/`, `sw.js` when
the root is a checkout). The address must be exactly `folio://app`: with a port, a user or another host
nothing is served, because that would be another origin with an empty library. `folio://app/again-<number>/js/…`
is the same file as `folio://app/js/…` (so with vendor/ and assets/; why: "The database", below). Content-Type by extension,
Content-Length, `Cache-Control: no-cache`. Files are read off the main thread in pieces of 2 MB and a request
that WebKit has stopped is never touched again. `folio://app/__native/` is reserved: `open/<token>` (a file
handed to the page, once), `upload/<id>` (POST, a file from the page), and in tests `echo`. The origin
`folio://app` is a secure context, so crypto.subtle, IndexedDB, module workers and import maps work.

Offline. A WKContentRuleList blocks `http`, `https`, `ws` and `wss` for the page and its workers. Nothing is
loaded before it is in place. If it cannot be made, it is made once more in a new folder; if that fails too,
the page stays unloaded and a panel says why (Try Again, Quit). WebRTC, WebTransport, DNS prefetch and
preconnect are switched off in WebKit (private feature switches, used only where they exist), and the shim
deletes the WebRTC and WebTransport constructors from the page. Navigation is allowed to `folio://app/` only,
and nothing is opened from a navigation. A link to http(s) or mailto goes to the default browser or mail
program only if a person clicked it: the shim takes the click before WebKit starts a navigation, so WebKit
never connects to the link's host. A click made by a script goes nowhere.

Window. 1280 x 860 below the title bar, at least 900 x 600, centred the first time, then where it was left
(frame autosave, per library), native full screen. The page fills the whole window, title bar included
(`fullSizeContentView`), so the room's wall and light run on behind the three buttons. The shim sets the page's
own top inset `--t` (css/app.css) to the title bar's height, 32 pt here, and to 0 in full screen, so the page's
bar stays clear. The strip beside the buttons belongs to the title bar: a press there moves the window, a
double click does what the Mac is set to (zoom or minimize). The window's background is the page's colour,
which the shim reads from `<meta name="theme-color">` and `body[data-theme]`; the last colour is kept per
library and used before the page has drawn. Pinch-zoom and swipe-back of the web view are off; the page's own
pinch works. Tab goes to every button of the page (`tabFocusesLinks`).

Menus. Study Shelf (About, Settings… Command-comma, Hide, Hide Others, Show All, Quit), File (Add Books… Command-O,
Back Up Library…, Show Library Snapshots in Finder, Close Window Command-W), Edit (Undo, Redo, Cut, Copy,
Paste, Select All, and what macOS adds), View (Reload Command-R, which
lets the page save first, Enter Full Screen Control-Command-F), Window
(Minimize Command-M, Zoom). Settings… opens the page's own settings panel, Add Books calls `folio.pickFiles()`,
Back Up Library `folio.backUp()`. Undo and Redo ask the page first, as Command-Z does (a stroke, a mark, a review's
last answer); what the page does not take is the system's undo of what was typed.

Wheel. What moves the wheel is not in the page's own events, so the app says it whenever it changes
(`FolioWebView.scrollWheel`, js/main.js `wheelBy`): two fingers, what glides on after they have let go, a notch of a
mouse's wheel. A flick turns one leaf however hard it was, and the slowest notch turns one too.

Keys. WebKit shows the page every key first and gives the menu bar and the system what the page leaves. The
page takes single letters, arrows, Space and Return without looking at the modifier keys, so the shim hides
from the page: the menu bar's keys it has no use for (Command-Q, W, H, M, R, comma, Option-Command-H); anything
with Control and Command (full screen, the system's Emoji & Symbols); anything with Control alone outside a
text field (those are the system's on a Mac). Command-O, F, G, Z, Y, C stay the page's. Return and Space
press the button that has the keyboard focus (js/main.js, `onKey`). Smart
quotes and dashes are off: what is typed stays as typed.

Files out. `folio.giveFile` in js/main.js (Export, Back Up Library) calls `folioNative.saveFile`: the page says
"saved" when the file stands in its place, nothing when the save panel was cancelled, and that it failed when
it failed. A plain `<a download>` on a blob URL becomes a WKDownload with the same save panel. Either way the
bytes first go to this run's folder. From there the file is moved beside its destination under a hidden name
(`.folio-<8 hex>.part`; onto another disk it is copied there piece by piece) and only a whole file gets the
real name. Names longer than 200 UTF-16 units, accents counted by themselves as
a disk counts them, are shortened, keeping the ending. A disk that is pulled out in the middle keeps such a hidden file;
the next copy into that folder removes it once it is a day old. `<input type=file>` opens an NSOpenPanel.
Files dropped from the Finder reach the page's own drop handler.

Files in. `application(_:open:)` keeps the URLs until the page is up, then the shim fetches each from a
one-time `folio://app/__native/open/<token>` and passes the File to the page's own `folio.addFiles` (a folder
goes to `folio.addFolder`). Then the file is shown: one file is opened, also when it was in the library
already; of several the last is selected on the shelf.

One Folio per library. A lock file (`flock`) in `~/Library/Application Support/Folio/Locks/` lasts as long as
the process. A second Folio on the real library passes its files to the running one (a distributed
notification named after the running process, answered within 2.5 seconds) and exits. A second Folio on a
named library exits with status 75, unless started with `--hand-over`.

Quitting. Closing the window quits. Before the app ends, the shim calls the page's `folio.saveNow()`, sends a
`pagehide` event, and waits until IndexedDB has finished what was started, three seconds at most (measured in
tests: 3 to 6 ms). The wait uses no timers on the page's side, because WebKit may hold back the timers of a
page whose window is gone. Then files still on their way to their place are waited for. After a second and a
half a sheet says which file is still being saved (Wait, Quit Now); Quit Now stops the writing and removes
what was written. The red button does not close the window while a file is being saved; it starts the same
quit. The page can be used while a file is waited for, so it is asked to save once more when the file is there.
A second Command-Q while the app is already leaving changes nothing (`FolioApp` in `Sources/main.swift`; AppKit
would end the app at once). `kill` (SIGTERM, SIGINT) takes the same path, and told so while a file is waited for, the app
no longer waits for it.

Crash. If the page's process dies the page is loaded again, at most three times a minute. After the fourth a
sheet says so (Try Again, Quit) and the app tries once more by itself after a minute.

The database. WebKit keeps IndexedDB in its networking process. If that process dies, every connection the page
holds is dead for good, and what is written over it is lost, while a new connection works. The page's own code
sees to that (`js/idb.js`): it opens its databases anew and does again what had failed. WebKit also stops every
load of the app's own files that is under way just then. The page's workers are fetched whenever they are needed,
so one that does not start is replaced by another, fetched from another address (`js/hire.js`). The page is not loaded
anew, so nothing that is just being typed or drawn is lost. Before the app quits it is asked whether everything
is in the database, also over a new connection.

A page that does not start. A loaded page has 30 seconds to come up. If it does not, the app asks it what it
lacks and shows a sheet with the reason (no WebGL, the page's own code did not start, and so on; Try Again,
Quit) instead of an empty window.

Lockdown Mode. In Lockdown Mode WebKit gives a page no WebGL, no WebAssembly and no IndexedDB, so Folio's page
cannot run. Folio does not take itself out of that mode. At launch it says so, points to System Settings >
Privacy & Security > Lockdown Mode, where an app can be excluded, and quits.

## Where the data is

All of the web app's data (IndexedDB `folio-library` with the books' bytes, localStorage `folio.*`) is in
WebKit's website data store for this app. Found by looking, on macOS 26:

| library | folder |
| --- | --- |
| the real one (no `--profile`) | `~/Library/WebKit/local.folio.reader/WebsiteData/` |
| `--profile NAME` | `~/Library/WebKit/local.folio.reader/WebsiteDataStore/<uuid>/` |

The uuid comes from the name (SHA-256 of `"local.folio.reader.profile\0" + NAME`, first 16 bytes, version 5),
in small letters; `h.env.dataDirectory` and `--check-launch` give the path. Inside, the origin's data is under
`Default/<hash>/<hash>/` (real) or `Origins/<hash>/<hash>/` (named): `IndexedDB/<hash>/IndexedDB.sqlite3` with
the book bytes as `N.blob` files beside it, and `LocalStorage/`.

The folder depends on the bundle id, not on where the app is. Every copy of Study Shelf.app would share the real
library, which is why development builds refuse it.

Other places:

| what | where |
| --- | --- |
| snapshots | `~/Library/Application Support/Folio/Snapshots/<yyyy-MM-dd HHmm>/` |
| locks | `~/Library/Application Support/Folio/Locks/` (`library.lock`, `profile-NAME.lock`) |
| files on their way (uploads, downloads) | `~/Library/Caches/local.folio.reader/Run-<pid>/`, in a test `Test-<pid>/` |
| files put on the clipboard | `~/Library/Caches/local.folio.reader/Clipboard/` |
| compiled offline rule | `~/Library/Caches/local.folio.reader/ContentRuleLists/` |
| window frame, last page colour | defaults domain `local.folio.reader` |

Snapshots. At launch, before WebKit opens anything, if the newest snapshot is older than 20 hours, or if another
build of Folio made it (`.made-by` in that folder says which one did), the whole
data folder is copied to the Snapshots folder as APFS clones (no bytes are copied; measured about 20 ms for a
small library). The newest 7 are kept. A folder dated in the future (the clock was wrong once) is left alone,
does not count as the newest, and is named on stderr. It can never stop the app from starting. Only the real
library gets snapshots. `README.txt` in that folder says how to bring one back: quit Folio, replace the data
folder with the snapshot.

Tracking prevention. WebKit's rule "seven days of use without a click or key press deletes the site's stored
data" is meant for web sites and could only cost a library here, so it is switched off for the app's data
store (private interface, used only if it exists; read back as `h.env.trackingPreventionOff`; the rule itself
was not tested). With it off, `navigator.storage.persist()` and `persisted()` answer false. That is by design
and costs nothing: the store holds one site and cannot be evicted in favour of another. The page's advice "Add
Study Shelf to the Home Screen to keep your books safe", which it shows when `persisted()` is false, is left
out where there is a `folioNative` (js/ui-panel.js).

Run folders. Each run has a folder of its own for files on their way, removed when the app quits. A run that
crashed or was killed could not do that: at the next launch of any Folio, the folders of runs whose process is
gone are removed, and with them the half-written `.part` files those runs had listed in `writing.txt`.

Tests and the preferences. A test runs under the real app's bundle id, so what AppKit or WebKit note in the
preferences during a test would land in the real app's. Keys that were not there when the test began are
removed when it ends.

### Tidying up test libraries

Every `--profile NAME` ever used is a folder under `WebsiteDataStore/`. Tests that do not delete theirs leave
them there.

    Folio --list-profiles
    Folio --delete-profiles 'selftest-*' --dry-run
    Folio --delete-profiles 'selftest-*'
    Folio --delete-unnamed-profiles --dry-run

`--delete-profiles PATTERN` takes `*` and `?` as a shell does. The pattern must begin with two characters of
the names themselves, so it cannot mean every library. A library that is open, or was opened within the last
hour (`--older-than HOURS` changes that, 0 for none), is kept. `--dry-run` says what would go and deletes
nothing. The real library is never among these. These commands stand alone on the command line.

## window.folioNative

Defined before the page's scripts run. Frozen.

    folioNative.isApp      true
    folioNative.platform   'mac'
    folioNative.version    '1.4'              (CFBundleShortVersionString)
    folioNative.build      '20261225.52f6471.3fa9c1' (CFBundleVersion)

    await folioNative.saveFile(blob, suggestedName)
        -> { saved: true, path }   written where the save panel said
        -> { saved: false }        cancelled
        -> { saved: false, error, name } failed; name is the error's, NotReadableError for a file that can no longer be read
    await folioNative.copyFile(blob, name)   -> true | false
        the file itself on the clipboard (paste into Mail, Messages, Finder); it is kept in the caches folder
        and thrown away at a later launch once the clipboard has moved on
    await folioNative.copyImage(blob)        -> true | false
        a picture on the clipboard as PNG and TIFF (a PNG's bytes are kept as they are; false if not a picture)
    await folioNative.copyText(text)         -> true | false
    await folioNative.setBadge(text | null)  -> true     the Dock icon's label; null or '' removes it
    folioNative.log(...args)                 a line "[page] ..." on the app's stdout

None of them throws; none needs a click first. In names, `/` and `:` become `-`.

Also changed for the page:

- `navigator.clipboard.writeText` (and `.write` for `image/png` or `text/plain`) go through the same native
  path, so the page's own Copy works without a user gesture.
- `navigator.serviceWorker` is removed.
- `requestIdleCallback` and `cancelIdleCallback` are supplied (WebKit has none): the callback runs after the
  current turn with up to 50 ms it may say it has left.
- `RTCPeerConnection`, `webkitRTCPeerConnection`, `RTCDataChannel` and `WebTransport` are deleted.
- `confirm()`, `alert()` and `prompt()` show a sheet.
- `--t` is set on the root element.

Binary data goes from the page to the app as POSTs of 8 MB pieces to `folio://app/__native/upload/<id>`.
This WebKit does not deliver a Blob as a request body to a scheme handler, but it does deliver an ArrayBuffer,
so pieces are sent as ArrayBuffers from the start (base64 in messages is the fallback). 64 MB arrives with
the same SHA-256 in about 50 ms. A piece that has not arrived after fifteen
seconds is given up, and the page is told.

### For code in js/

- Save unsaved state in `folio.saveNow()` or on `pagehide`, synchronously (localStorage) or by starting the
  IndexedDB transactions right there. What starts a write later (after a timer, or after more than two reads
  in a row) can be cut off by quitting.
- To hand a file to the person, call `folio.giveFile(file)` or `folioNative.saveFile`. Both answer only when
  the file is saved or the panel was cancelled.
- Not there in this WebKit: element fullscreen (`requestFullscreen`; the window's own full screen is
  Control-Command-F), `showSaveFilePicker`, `scheduler.postTask`, WebRTC, service workers. `Notification`
  is defined (permission `default`) and was not tried. Workers have no `requestIdleCallback`.
- Nothing reaches the network: no fetch to http(s), no web sockets, no remote fonts or images.

## The scripted driver

    Folio --profile NAME --run-js script.js --out DIR [--arg k=v] [--timeout 300] [--show] [--web-root PATH]

Starts the app, waits until the page is up and has drawn, then runs the file inside the page as the body of an
async function with a helper `h`. Top-level `await` and `return` work. Exit status 0 or 1.

`DIR/result.json`:

    { "ok": true, "result": <what the script returned>, "error": null,
      "console": [{ "level", "text", "t" }], "seconds", "script", "profile",
      "app": { "version", "build", "kind" }, "args", "nativeChecks": [{ "check", "pass", "detail" }] }

`ok` is false if the script threw (`error: { message, stack, line, column }`, the line is the script's own),
has a syntax error (found before it runs, with its line: the app reads the script with JavaScriptCore and asks
the page nothing), timed out, returned an object with `ok: false`, or the page never came up. Stdout has `[test] ...` lines from `h.log` and `h.check`, `[js] level: text` for the
page's console, `[folio] ...` for what the app notes, and at the end `[test] ok: <path>` or
`[test] failed: <path>`.

A test run is unseen: no Dock icon, never the active app, never the key window, a window at alpha 0.01 that
ignores the mouse and takes no part in the real mouse's movements. This is so that it does not get in the way
of whoever is working at the Mac; everything it does is in its log and its result. No panel ever opens: a save
lands in `DIR/saved/`, a file chooser is answered from a queue (or cancelled), `confirm()` answers yes,
`prompt()` answers with its default text, the clipboard is a pasteboard of the test's own, a link out is noted
and not opened, and Copy, Cut and Paste by key do nothing to the real clipboard. Of the app's own menu
commands only Settings…, Add Books, Back Up Library, Undo and Redo do their work in a test. The others only write their
name to a log, which `h.native('menuLog')` returns. To end a run the way a person ends the app, use `h.quit`.

### h

    h.args                     --arg values
    h.env                      out, saved, fixtures, webRoot, profile, dataDirectory, defaultDataDirectory,
                               profileIdentifier, runFolder, stealth, topInset, buildKind, offlineRule,
                               offlineRuleTries, features, trackingPreventionOff, storageMarked, smartQuotes,
                               smartDashes, acceptsFiles, lockdown { system, pretended }, startLimit,
                               occlusionIgnored, displayAsleep, screenLocked, version, build, bundle, bundleID,
                               os, pid, launchSnapshot (with --test-snapshots)
    h.checks                   what h.check has noted
    h.log(...args)             "[test] ..." on stdout
    await h.sleep(ms)
    await h.frames(n)          n animation frames
    await h.waitFor(fn, timeoutMs = 10000, label)   until fn() (may be async) is truthy; returns it; throws on timeout
    h.check(name, pass, detail)   notes a check, prints PASS or FAIL; returns pass
    h.assert(cond, message)    throws if not cond
    await h.snap(name, opts)   PNG of the page as WebKit paints it, WebGL included -> DIR/name.png, returns the path
                               opts: { scale: 1 } one pixel per CSS pixel (default: the screen's, 2 on Retina),
                                     { rect: { x, y, width, height } }
    await h.look(name, opts)   the same, returns { path, width, height, colors, brightness, darkest, lightest }
    await h.windowShot(name)   the whole window with its title bar -> DIR/name.png
    await h.importFixture(fileName)   a file from the fixtures folder through folio.addFiles; returns its entry
    h.fixturePath(fileName)
    await h.openBook(book, page)   folio.openBookById, then waits until the book is open and at rest; book is an
                               entry of folio.metas, an id or a file name; returns the live entry. Waits first
                               for a book that is still closing
    await h.atRest()           no leaf of the open book is in the air
    await h.closeBook()
    await h.key(key, mods)     a real key press. key: one character, or ArrowLeft ArrowRight ArrowUp ArrowDown
                               Escape Enter Tab Space Backspace Delete Home End PageUp PageDown F1..F12
                               mods: { meta, ctrl, shift, alt, caps, held }. Returns { route }
                               (caps: Caps Lock is on; held: 8, the key comes 8 times more while it is held down)
    await h.type(text)         key by key
    await h.mouse(type, x, y, opts)   real mouse event at a point of the page in CSS pixels
                               type: 'down' 'up' 'move' 'drag' 'click'; opts: { button: 0 | 2, clickCount, meta, ctrl, shift, alt }
    await h.click(x, y, opts)
    await h.drag(x1, y1, x2, y2, { steps: 12, pause })
    h.center(selectorOrElement)   { x, y, width, height }
    await h.clickOn(selectorOrElement, opts)
    await h.pinch(x, y, scale, steps = 8)   two fingers on the trackpad (real magnify events)
    await h.wheel(x, y, dx, dy, opts)   a real scroll event; dx, dy as the page reads deltaX, deltaY, in points
                               opts: { lines: true } notches of a mouse wheel; { phase: 'began' | 'changed' | 'ended' }
                               two fingers on the trackpad; { momentum: ... } the gliding on afterwards;
                               { meta, ctrl, shift, alt }
    await h.swipe(x, y, dx, dy, steps = 6)   two fingers swiping by (dx, dy) in all: began, the moves, ended
    await h.drop(paths, x, y)  files or folders dragged in from the Finder; returns { entered, updated, performed }
    await h.native(op, args)   the operations below
    await h.console()          what the page wrote to its console since launch: [{ level, text, t }]
                               level: log info warn error debug uncaught unhandledrejection
    await h.quit(value, by = 'close', more)   ends the run the way the app ends for a person ('close': the window
                               is closed; 'terminate': Quit; 'signal': kill). more: { busy: ms }
                               the page is kept busy that long first; { again: ms } it is asked for once more
                               that long after the first time. value becomes the result, with .quit = { by,
                               savedInMilliseconds, flushed, waitedForSaves, waitedForSavesMilliseconds,
                               savesCancelled }. Never returns.
    await h.savedFile(match, timeoutMs = 30000)   waits for a saved file whose name matches (RegExp, name or
                               ending); returns its path

Keys with Command or Control are offered the way AppKit offers them: to the window (the web view lets the page
have them first), then to the menu bar. `route` says which way one went. Plain keys go to the web view. In a
test the Edit menu's commands are sent straight to the page and the window, because a test's window need not
be the key window.

Mouse points are in the page's CSS pixels from its top left corner, which is the window's top left corner: the
first `h.env.topInset` points lie under the title bar and belong to the window, not the page (`h.mouse` there
is not delivered; use `pressWindow`).

### h.native(op, args)

    env                         what h.env has
    window                      frame, content, titleBarHeight, fullSizeContentView, backgroundColor, appearance,
                                titlebarAppearsTransparent, titleHidden, alpha, ignoresMouseEvents, level, visible,
                                key (really the key window), actsKey, appActive, accessory, fullScreen,
                                minContentSize, backingScale, allowsMagnification,
                                allowsBackForwardNavigationGestures, inspectable, webViewIsFirstResponder
    resize { width, height }    sets the content size; returns window
    hitTest { x, y }            whose a point of the window is, as AppKit sees it: { page, view, chain }
    pressWindow { x, y, clickCount }   a mouse press handed to the window; returns { strip }: what the title
                                bar's strip made of its presses ('move', 'double click: ...'); nothing moves in a test
    menuItems                   [{ menu, title, key, action }]
    menu { title }              chooses one of the app's own commands by its title ("Back Up Library…"); not Edit
    menuLog                     names of the commands chosen so far: about settings hide hideOthers showAll quit undo redo
                                addBooks backUpLibrary showSnapshots close reload toggleFullScreen minimize zoom
    queueOpenPanel { paths }    what the next file chooser answers with
    choosers                    { asked, queued }
    saveOptions { answers, forceCopy, pieceDelay, pieceSize, quit }   how the next saves go. answers: ['cancel' |
                                'fail', ...] for the next save panels in turn; forceCopy, pieceDelay (seconds),
                                pieceSize (bytes): write as onto another disk, slowly; quit: 'wait' | 'quit', the
                                answer to "still being saved" when the app is told to quit.
                                Returns { inFlight, queuedAnswers, uploads }
    cancelSaves                 calls off every file on its way
    savedFiles                  paths saved so far in this run
    flush                       what the app asks of the page before quitting, without quitting; true if all is saved
    counters                    { requestsRefused, navigationsRefused, externalAsked, uploads, savesInFlight }
    pasteboard                  { name, isGeneral, changeCount, types, string, files, png, tiff } of the test's pasteboard
    badge                       { badge, dockTile }
    defaults { plant }          the names of the app's preferences on disk; plant: write one first
    fixture { name }            a fixture as an item with a one-time token
    fileItems { paths }         the same for any files; folders are walked
    openFiles { paths }         as if opened with Folio from the Finder
    secondFolio { paths, plain }   starts a second Folio on this test's library with files; it must hand them
                                over and leave (plain: without --hand-over, it must be refused with status 75).
                                Returns { status, stdout, stderr, milliseconds }. The run needs --accept-files
    sha256 { path }             { sha256, size }
    stat { path }               { exists, isDirectory, size, mayShareFileContent, modified, head, headHex }
    list { path, deep }         names in a folder (deep: every path below it)
    readText { path, max }
    write { name, text }        a text file in DIR
    remove { path }             deletes a file or folder inside DIR (nothing outside it)
    snapshot { root, hoursFromNow, seed, build }   the library snapshot against the test library, inside DIR; seed:
                                folder names to make first; build: the build of Folio that is said to be starting
                                (left out, only the age of the newest one counts). Returns { source, root, ran,
                                created, skipped, kept, removed, ahead, files, bytes, milliseconds, error }
    netProbe { knock }          a listener on 127.0.0.1 that counts connections -> { port, connections }
    console                     as h.console()
    settle { times }            round trips to the page's process, to let events through
    quit { by, value, busy, again }   as h.quit
    reload { byPage }           what View > Reload does; the run ends as after crashPage. byPage: the page is about to
                                load itself anew, nothing is done here
    crashPage { times, retryAfter }   kills the page's process, times in a row (default once); when the app has
                                the page up again the run ends ok with { recovered, seconds, page, crashes, gaveUp }
    loseStorage                 ends WebKit's networking process and says which one it was; the page goes on

### Example

    // macos/tests/examples/import-and-open.js, shortened
    const app = window.folio;
    const book = await h.importFixture('fixture-outline.pdf');
    await h.openBook(book, 1);
    const before = JSON.stringify(app.reader.spreadPages());
    await h.key('ArrowRight');
    await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== before, 5000, 'the page to turn');
    await h.atRest();
    const picture = await h.snap('spread', { scale: 1 });
    return { ok: app.reader.spreadPages().left === 2, picture };

    F="macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio"
    "$F" --profile example --run-js macos/tests/examples/import-and-open.js --out "$TMPDIR/folio-example"
    "$F" --delete-profile example

More in `macos/tests/examples/`: `bridge.js`, `keys-and-menus.js`, `quit-and-reopen.js`, `crash.js`,
`big-file.js`, `wheel-and-saves.js`.

Fixtures (`macos/tests/fixtures/`, made by `tests/make-fixtures.swift`, described in `fixtures.json`):
`fixture-outline.pdf` (40 pages, 18 outline entries in two levels, the word `markerNNN` on page NNN),
`fixture-plain.pdf` (12 pages, no outline, `plainNNN`), `fixture-book.txt` (six chapters, `bookmark001` to
`bookmark006`), `fixture-note.md`, `fixture-drop.txt`, `fixture-image.png` (96 x 64).

### Things that bite when writing a script

- Wait for what a key is meant to do, not for a fixed time. Two arrow presses 400 ms apart can be one turn.
- A book opens with its last three leaves still flying in (0.8 s). Until then `reader.spreadPages()` is three
  spreads short. Use `h.openBook` or `h.atRest`.
- `folio.openBookById` does nothing while a book is still closing. `h.openBook` waits for that.
- `folio.openBookById(id, page)` with a page is "a look elsewhere": the page keeps the old place and saves that
  one. To move the place, open without a page and turn.
- The page saves the reading place 0.6 s after a turn, or when the app asks it to on quitting.
- Escape in the reader with nothing else to close closes the book.
- Space and Return with nothing focused act on the shelf or the book, also while a panel is open. Pressing a
  paper choice in Settings re-makes those buttons: query them again.
- A script that ends its own launch (`crashPage`, `loseStorage`) or waits to be killed must hold its last
  promise somewhere (`window.x = resolve`), or WebKit reports it as a wait that nothing can end.
- localStorage keys beginning `folio.test` are left out of the page's own backup.
- A library is locked while a Folio has it open: do not run two tests on one profile at the same time.
- Delete test profiles when done (`--delete-profile`).

## Findings (WebKit on macOS 26, by experiment)

- A Blob request body does not reach a WKURLSchemeHandler; an ArrayBuffer does. Hence uploads in pieces.
- With the display asleep or the screen locked every window counts as covered and the page stops drawing.
  In test modes only, `_setWindowOcclusionDetectionEnabled:` (private) switches that off.
- WebKit lets a page see the mouse move with no button held only in the key window. In test modes only, the
  window answers "yes" to isKeyWindow without taking the keyboard.
- A made-up `mouseMoved` NSEvent never reaches the page. A `leftMouseDragged` event with no button held arrives
  as a trusted `mousemove` with `buttons: 0`. `h.mouse('move')` uses that.
- WebKit asks NSEvent which buttons are down, not the event. In test modes `NSEvent.pressedMouseButtons` answers
  with what the script holds.
- A pinch arrives as `gesturechange` and also, on this macOS, as wheel events with Control, which is what the
  page zooms on. The shim translates gesture events itself only if WebKit sends no such wheel event.
- A scroll event in lines arrives in the page as pixels (three lines are 120, `deltaMode` 0).
- A web view keeps every click on itself for its page. For the title bar's strip to move the window, the web
  view's `hitTest` returns nil there and the view behind it handles the press.
- `WKWebsiteDataStore.remove(forIdentifier:)` crashes on completion if nothing of WebKit was created before.
- `navigator.storage.persist()` answers false. WebKit honours an app's mark for persistent storage
  (`_setPersistedSites:`) only while tracking prevention is on. `estimate()` gives a quota of 20.6 GB.
- When WebKit's networking process ends, an open IndexedDB connection gets a `close` event and nothing else.
- Every request to the scheme handler that is under way then is stopped, though the handler does not need that
  process. The page is told nothing: the load neither fails nor ends. A worker asked for at the same address
  afterwards joins the dead load and never starts, and the handler is not asked. `fetch` asks anew.
- `window.open` to an http address without a click returns null and asks the app nothing.
- An `odoc` Apple event from one Folio process to another needs the person's consent (error -1744). Hence the
  hand-over by distributed notification.
- In Lockdown Mode (a web view made with `isLockdownModeEnabled`): no WebGL, no WebAssembly, no IndexedDB, no
  FileReader; Worker and OffscreenCanvas stay. An app can switch that off for its own page on macOS without an
  entitlement; Folio does not.
- A content security policy of the page (`script-src` without `unsafe-eval`, as the newer index.html has) does
  not apply to what the app hands the page to run (the shim, the driver, a test script). It does forbid making
  a function out of a text inside the page (`new Function`, `eval`), so nothing in the shim or the driver does
  that. A form the page's policy forbids (`form-action 'none'`) is stopped by the page before the app is asked.
- A promise in a script that nothing can resolve is reported by WebKit as "Completion handler ... no longer
  reachable" once it is collected. `h.quit` holds on to its own.
- A localStorage write made just before the app leaves is there at the next launch (9 of 9 tries, three ways
  of leaving).

## Limits, and what was not verified

- The app was run by its tests, on test libraries, almost always unseen, and twice with `--show` while the screen
  was locked (the window was ordinary and visible but macOS did not make it the active one). Once it was started
  plainly, not as a test, on a throwaway library for eight seconds, also behind the locked screen: the window was
  made 1280 x 892 in the middle of the screen, the page came up and reported its colour, and told to quit
  (SIGTERM) it left with status 0 in 0.04 s. So these were never watched while they worked: the
  real open and save panels, the sheets (still being saved, the page keeps stopping, the page did not start, the
  offline rule), the Lockdown Mode panel, About, Hide, Minimize, Zoom, full screen and the inset going to 0 in
  it, dragging the window by the title bar's strip and double-clicking it, Show Library Snapshots in Finder, the
  window frame coming back at the next launch, the colour of the first frame at launch, Open With from the Finder
  through Launch Services, the launch snapshot of the real library, the real clipboard, a link really opening in
  the browser. Their code runs in the tests up to the panel or the AppKit call, or with a test's stand-in.
- A second Folio handing its files over is tested between two test runs on a test library. On the real
  library it takes the same path.
- Lockdown Mode was only pretended (a web view made with that mode on). This Mac is not in it. Whether
  excluding Folio in System Settings makes it work again was not tried.
- The context menu (right mouse button) is pared down in code and not tested: an unseen test shows no menus.
- A click with the middle mouse button on a link could not be made by the driver.
- The self-test sends 64 MB through the bridge (pieces of 8 MB, one in flight at a time). 320 MB was sent once
  by hand (`tests/examples/big-file.js`): 335,556,665 bytes to the app in 0.3 s and back in 0.05 s, the same
  SHA-256 on both sides. Nothing larger was tried.
- The storage quota of 20.6 GB per library was not pushed against.
- `--delete-profiles` and `--delete-unnamed-profiles` without `--dry-run` are not run by the self-test (it
  deletes its two libraries by name). They were tried by hand on two test libraries.
- The app is signed ad hoc and not notarized. It runs on the Mac it was built on; a copy downloaded to another Mac is stopped by Gatekeeper.
- Text is typed with an American key layout (`h.type`).
- Private WebKit interfaces, each asked for only if present: `_setDrawsBackground:` and
  `_setDeveloperExtrasEnabled:` (through key-value coding), `_setResourceLoadStatisticsEnabled:`,
  `_setPersistedSites:`, `_features` with `_setEnabled:forFeature:`; in test modes also
  `_setWindowOcclusionDetectionEnabled:` and `_webProcessIdentifier`.

### A full disk, a damaged library, a covered window

- On a full disk an open library goes on being read, and what could not be saved is written once there is room. A closed
  one cannot be opened: at start the app waits, says so, and goes on by itself. Settings go through `js/prefs.js`, which
  remembers what was set, because `localStorage` never reports a failed write.
- A library that is damaged is never replaced by an empty one: the app names the error and offers the snapshots.
  (The exception is a database file of zero length, which WebKit makes anew.)
- Esc that shuts something in the page is marked as used, or AppKit would also leave full screen by it.
- pdf.js draws in steps from frame to frame, and a covered window gets none: `js/pdfdoc.js` steps by a timer then.

### Keyboard, VoiceOver, tablets

- `js/study/bykey.js`: W picks up a word, arrows and Shift move and extend it, Return goes to its buttons, or gives a waiting
  note or snip the open page.
- `js/ui-voice.js`: while VoiceOver is on (the app watches `NSWorkspace.isVoiceOverEnabled`) the open pages' words, the page
  numbers and the front book are written beside the picture, out of sight.
- WebKit gives a tablet's pen to the page as a mouse. `FolioWebView.tellPen` tells pressure, tilt and eraser end before each
  event (`js/main.js`: penBy). Tested with made-up tablet events only.
