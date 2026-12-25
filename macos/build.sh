#!/bin/bash
# Study Shelf for macOS: builds macos/build.noindex/Study Shelf.app from this checkout.
#
#   macos/build.sh            build (only what changed is made again); prints the app's path
#   macos/build.sh --clean    forget what was compiled before and make everything anew; anything else that lies in
#                             macos/build.noindex/ is left alone
#   macos/build.sh --install  build, then put the app into /Applications in place of the one there (which goes to
#                             macos/build.noindex/previous/, to go back to). Not while that one is open.
#
# Two kinds of app come out of this, from the same program:
#   the one in macos/build.noindex/ is for working on Folio. It is marked as such (FolioBuildKind in its
#     Info.plist), does not open the real library unless told to (--real-library), and says of no file that it can
#     open it, so the Finder never offers it under "Open With" and never starts it for a book;
#   the one --install puts into /Applications is the Folio for everyday use: unmarked, with the file types.
#
# Needs only what comes with Xcode's command line tools: swiftc, codesign, iconutil, plutil. Nothing is downloaded.
# (A folder whose name ends in .noindex is left out by Spotlight: a search for Folio finds the one in /Applications
# and no second one.) The web app is copied into the bundle as it is in the checkout at this moment: after changing
# js/ css/ index.html …, build again (it takes a second: the program itself is only compiled again when what is in
# macos/Sources changed), or run the app with --web-root <checkout>.
#
# The number in About Folio, 20261225.52f6471.3fa9c1, is the day, the commit, and the beginning of a checksum over all
# that went into the app: two apps with anything different in them never have the same one.
#
# FOLIO_INSTALL_DIR=<folder>  (for trying --install out) the folder to install into, instead of /Applications.

# The app was called Folio until 1.3. Its name is Study Shelf now, and everything a person sees says so. What the library
# hangs on is as it was: the bundle id (local.folio.reader), the page's address (folio://app), the folder in Application
# Support, and the name of the program inside the app, by which one copy knows another.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/.." && pwd -P)"
BUILD="$HERE/build.noindex"
CACHE="$BUILD/cache"
APP="$BUILD/Study Shelf.app"
SWIFT=(xcrun swiftc -swift-version 5 -O -target arm64-apple-macos14.0)
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
# what of the checkout is the web app (and nothing else: no .git, no macos/, no sw.js, no notes)
WEB_ITEMS=(index.html manifest.webmanifest css js fonts icons assets vendor)

say() { printf '%s\n' "$*" >&2; }
version_of() { plutil -extract CFBundleVersion raw "$1/Contents/Info.plist" 2>/dev/null || true; }

CLEAN=no
INSTALL=no
for option in "$@"; do
  case "$option" in
    --clean) CLEAN=yes ;;
    --install) INSTALL=yes ;;
    *) say "build.sh: $option? (there is --clean and --install)"; exit 64 ;;
  esac
done

# ---------------------------------------------------------------- one build at a time
mkdir -p "$BUILD"
STAGE=""
NEXT=""
REPLACED=no
finish() {
  # (ended between putting the new one in and putting the old one away: that is the old one if it is not the one made here)
  if [ "$REPLACED" = yes ] && [ -d "$NEXT/Study Shelf.app" ] && [ "$(version_of "$NEXT/Study Shelf.app")" != "$VERSION" ]; then put_away || true; fi
  if [ -n "$STAGE" ]; then rm -rf "$STAGE"; fi
  if [ -n "$NEXT" ]; then rm -rf "$NEXT"; fi
  return 0
}
trap finish EXIT
# Two builds of one checkout at once (two terminals, two helpers) would write the same files. The second waits. The
# system keeps the lock, for as long as this script or anything it started still runs, however it ends.
# (perl, which every Mac has: the lockf that takes an open file came with macOS 15)
lock() {
  perl -e 'use Fcntl ":flock"; my ($fd, $wait) = @ARGV; open(my $f, "<&=", $fd) or exit 2;
    exit 0 if flock($f, LOCK_EX | LOCK_NB); exit 75 unless $wait;
    $SIG{ALRM} = sub { exit 75 }; alarm $wait; exit(flock($f, LOCK_EX) ? 0 : 75)' "$1" "$2"
}
exec 9> "$BUILD/.lock"
if ! lock 9 0; then
  say "another build of this checkout is running: waiting for it …"
  lock 9 300 || { say "still waiting after five minutes. Nothing was built."; exit 75; }
fi
# (what a build that was killed left behind)
rm -rf "$BUILD"/.stage.*

if [ "$CLEAN" = yes ]; then rm -rf "$CACHE"; fi
mkdir -p "$CACHE"
# (put together here, beside its place, under a name no other build has)
STAGE="$(mktemp -d "$BUILD/.stage.XXXXXX")"

# What a set of files says, as one word: it changes when what is in them changes, not when they were written
# (files copied from elsewhere keep their old dates, and a date says nothing about what is in a file), nor where they lie.
sum_of() { shasum -a 256 "$@" | cut -d' ' -f1 | shasum -a 256 | cut -d' ' -f1; }
# true if what was made under the name $1 was made from something else than $2 says (or was never made)
changed() { [ ! -e "$CACHE/$1" ] || [ "$(cat "$CACHE/$1.sum" 2>/dev/null || true)" != "$2" ]; }
made() { printf '%s\n' "$2" > "$CACHE/$1.sum"; }

# the processes that run the program of the app at $1, by whatever path they were started, one id to a line
running_from() {
  local program="$1/Contents/MacOS/Folio" id
  [ -e "$program" ] || return 0
  for id in $(lsof -t -a -c Folio -d txt -- "$program" 2>/dev/null || true); do
    case "$(ps -o comm= -p "$id" 2>/dev/null || true)" in */Folio | Folio) echo "$id" ;; esac
  done
}

# ---------------------------------------------------------------- the program
SUM="$(sum_of "$HERE"/Sources/*.swift) ${SWIFT[*]}"
if changed Folio "$SUM"; then
  say "compiling macos/Sources …"
  "${SWIFT[@]}" -module-name Folio -o "$STAGE/Folio" "$HERE"/Sources/*.swift
  mv -f "$STAGE/Folio" "$CACHE/Folio"
  made Folio "$SUM"
fi

# ---------------------------------------------------------------- the icon
SUM="$(sum_of "$REPO/icons/icon-512.png" "$HERE/tools/make-icon.swift")"
if changed AppIcon.icns "$SUM"; then
  say "making the icon …"
  "${SWIFT[@]}" -o "$STAGE/make-icon" "$HERE/tools/make-icon.swift"
  rm -rf "$CACHE/AppIcon.iconset"
  "$STAGE/make-icon" "$REPO/icons/icon-512.png" "$CACHE/AppIcon.iconset" "$CACHE/AppIcon-1024.png" >&2
  iconutil -c icns "$CACHE/AppIcon.iconset" -o "$STAGE/AppIcon.icns"
  mv -f "$STAGE/AppIcon.icns" "$CACHE/AppIcon.icns"
  made AppIcon.icns "$SUM"
fi

# ---------------------------------------------------------------- the test files (made once, kept in the checkout)
if [ -f "$HERE/tests/make-fixtures.swift" ]; then
  SUM="$(sum_of "$HERE/tests/make-fixtures.swift")"
  KNOWN="$(cat "$CACHE/fixtures.sum" 2>/dev/null || true)"
  if [ ! -f "$HERE/tests/fixtures/fixtures.json" ] || { [ -n "$KNOWN" ] && [ "$KNOWN" != "$SUM" ]; } ||
     { [ -z "$KNOWN" ] && [ "$HERE/tests/make-fixtures.swift" -nt "$HERE/tests/fixtures/fixtures.json" ]; }; then
    say "making the test fixtures …"
    "${SWIFT[@]}" -o "$STAGE/make-fixtures" "$HERE/tests/make-fixtures.swift"
    "$STAGE/make-fixtures" "$HERE/tests/fixtures" >&2
  fi
  printf '%s\n' "$SUM" > "$CACHE/fixtures.sum"
fi

# ---------------------------------------------------------------- the bundle
for item in "${WEB_ITEMS[@]}"; do
  [ -e "$REPO/$item" ] || { say "missing from the checkout: $item"; exit 1; }
done
# all that goes into the app, as one word (see the top)
ALL="$({
  cat "$CACHE/Folio.sum" "$CACHE/AppIcon.icns.sum" "$HERE/build.sh"
  cd "$REPO"
  { find "${WEB_ITEMS[@]}" macos/Resources macos/tests/selftest.js macos/tests/fixtures -type f ! -name .DS_Store -print0 2>/dev/null || true; } |
    LC_ALL=C sort -z | xargs -0 shasum -a 256
} | shasum -a 256 | cut -c1-6)"
STAMP="$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo nogit).$ALL"
# (the day stays the same for as long as nothing else changes)
VERSION="$(version_of "$APP")"
if [ "${VERSION#*.}" != "$STAMP" ]; then VERSION="$(date +%Y%m%d).$STAMP"; fi

# assemble <folder> <kind>: a signed Study Shelf.app in <folder>; kind is development or release (see the top)
assemble() {
  local app="$1/Study Shelf.app" kind="$2"
  local C="$app/Contents"
  rm -rf "$app"
  mkdir -p "$C/MacOS" "$C/Resources/web" "$C/Resources/tests"
  cp "$CACHE/Folio" "$C/MacOS/Folio"
  cp "$CACHE/AppIcon.icns" "$C/Resources/AppIcon.icns"
  cp "$HERE/Resources/shim.js" "$HERE/Resources/driver.js" "$C/Resources/"
  local item
  for item in "${WEB_ITEMS[@]}"; do
    rsync -a --exclude .DS_Store "$REPO/$item" "$C/Resources/web/"
  done
  if [ -f "$HERE/tests/selftest.js" ]; then cp "$HERE/tests/selftest.js" "$C/Resources/tests/"; fi
  if [ -d "$HERE/tests/fixtures" ]; then rsync -a --exclude .DS_Store "$HERE/tests/fixtures" "$C/Resources/tests/"; fi

  cp "$HERE/Resources/Info.plist" "$C/Info.plist"
  plutil -replace CFBundleShortVersionString -string "1.4" "$C/Info.plist"
  plutil -replace CFBundleVersion -string "$VERSION" "$C/Info.plist"
  if [ "$kind" = development ]; then
    plutil -replace FolioBuildKind -string development "$C/Info.plist"
    plutil -remove CFBundleDocumentTypes "$C/Info.plist"
    plutil -remove UTImportedTypeDeclarations "$C/Info.plist" 2>/dev/null || true
  fi
  printf 'APPL????' > "$C/PkgInfo"

  # (the Finder's leftovers would spoil the signature)
  xattr -cr "$app"
  codesign --force --deep --sign - "$app" 2>&1 | sed 's/^/codesign: /' >&2
  codesign --verify --deep --strict "$app"
}

assemble "$STAGE" development
if [ -d "$APP" ] && diff -rq "$STAGE/Study Shelf.app" "$APP" >/dev/null 2>&1; then
  # nothing changed: the app that is there stays, also under a test that is running from it
  :
else
  USERS="$(running_from "$APP" | tr '\n' ' ')"
  if [ -n "$USERS" ]; then
    say "${APP#"$REPO"/} is running (process $USERS) and would be replaced under it. Wait for it or stop it, and build again."
    exit 1
  fi
  # (the old one is moved out of the way and the new one moved in: there is no moment with half an app)
  if [ -e "$APP" ]; then mv "$APP" "$STAGE/Folio-before.app"; fi
  mv "$STAGE/Study Shelf.app" "$APP"
fi
# This copy is not one for the Finder to know: not under "Open With", not as the Folio that a book is opened with.
"$LSREGISTER" -u "$APP" >/dev/null 2>&1 || true

say "built $(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist") ($(version_of "$APP")), $(du -sh "$APP" | cut -f1)"
if [ "$INSTALL" = no ]; then printf '%s\n' "$APP"; exit 0; fi

# ---------------------------------------------------------------- into /Applications
# The library is not in the app: nothing of it is touched here.
WHERE="${FOLIO_INSTALL_DIR:-/Applications}"
[ -d "$WHERE" ] || { say "no such folder to install into: $WHERE"; exit 1; }
WHERE="$(cd "$WHERE" && pwd -P)"
INSTALLED="$WHERE/Study Shelf.app"
# (this same app under the name it had until 1.3: it opens the same library, so the two are not to lie side by side)
OLD="$WHERE/Folio.app"
if [ "$(plutil -extract CFBundleIdentifier raw "$OLD/Contents/Info.plist" 2>/dev/null || true)" != local.folio.reader ]; then OLD=""; fi
open_now() { running_from "$INSTALLED"; if [ -n "$OLD" ]; then running_from "$OLD"; fi; }
named() { if [ -n "$OLD" ] && [ -n "$(running_from "$OLD")" ]; then echo "Folio (the old name of Study Shelf)"; else echo "Study Shelf"; fi; }
# It goes beside the one before, to go back to, whenever the new one is in place (also if an install before this one was
# ended before it came to that). One that was opened in this very moment gets its place back and is taken the next time.
retire_old() {
  [ -n "$OLD" ] || return 0
  local kept="$BUILD/previous/Folio.app"
  mkdir -p "$BUILD/previous"
  rm -rf "$kept"
  if ! mv "$OLD" "$kept"; then
    say "$OLD could not be moved away. It is this app under its old name and opens the same library: put it in the Trash."
    return 0
  fi
  if [ -n "$(running_from "$kept")" ] && mv "$kept" "$OLD"; then
    say "$OLD was opened just now, so it is still there. Quit it and run this again."
    return 0
  fi
  "$LSREGISTER" -u "$kept" >/dev/null 2>&1 || true
  say "the one from before, still called Folio, is in ${BUILD#"$REPO"/}/previous"
}
if [ -n "$(open_now)" ]; then
  say "$(named) is open, so nothing was replaced. Quit it (Command-Q) and run this again."
  exit 1
fi

# One install into this folder at a time, also from two checkouts (the lock is on the folder itself)
exec 8< "$WHERE"
if ! lock 8 0; then
  say "another install of Study Shelf is running: waiting for it …"
  lock 8 300 || { say "still waiting after five minutes. Nothing was replaced."; exit 75; }
fi

SUM="$(sum_of "$HERE/tools/swap.swift")"
if changed swap "$SUM"; then
  "${SWIFT[@]}" -o "$STAGE/swap" "$HERE/tools/swap.swift"
  mv -f "$STAGE/swap" "$CACHE/swap"
  made swap "$SUM"
fi
# (put together in the same folder. What an install that was killed left there goes first)
NEXT="$WHERE/.Folio-next.noindex"
rm -rf "$NEXT"
mkdir "$NEXT"
assemble "$NEXT" release
if [ -d "$INSTALLED" ] && diff -rq "$NEXT/Study Shelf.app" "$INSTALLED" >/dev/null 2>&1; then
  # (else the one to go back to would be the same one again)
  say "this very build is installed already: nothing was replaced"
  if [ -z "$(open_now)" ]; then retire_old; fi
  printf '%s\n' "$INSTALLED"
  exit 0
fi
# (it may have been opened again meanwhile)
if [ -n "$(open_now)" ]; then
  say "$(named) was opened just now, so nothing was replaced. Quit it (Command-Q) and run this again."
  exit 1
fi
# The one that was installed until now is kept, to go back to. The one from the time before goes once this one is there.
put_away() {
  rm -rf "$BUILD/.previous"
  mkdir "$BUILD/.previous"
  mv "$NEXT/Study Shelf.app" "$BUILD/.previous/Study Shelf.app" || return 1
  rm -rf "$BUILD/previous"
  mv "$BUILD/.previous" "$BUILD/previous"
  "$LSREGISTER" -u "$BUILD/previous/Study Shelf.app" >/dev/null 2>&1 || true
}
if [ -e "$INSTALLED" ]; then
  # The new one and the old one change places in one step: at every moment there is a whole Folio in the folder.
  REPLACED=yes
  if ! "$CACHE/swap" "$NEXT/Study Shelf.app" "$INSTALLED"; then
    REPLACED=no
    say "the Study Shelf in $WHERE cannot be replaced (is it locked? The Finder says so under Get Info). Nothing was changed."
    exit 1
  fi
  # (opened between the last look and the exchange: that is the old one, which runs on. It gets its place back)
  if [ -n "$(running_from "$NEXT/Study Shelf.app")" ] && "$CACHE/swap" "$NEXT/Study Shelf.app" "$INSTALLED"; then
    REPLACED=no
    say "Study Shelf was opened just now, so nothing was replaced. Quit it (Command-Q) and run this again."
    exit 1
  fi
  if put_away; then
    say "installed; the one before is in ${BUILD#"$REPO"/}/previous"
  else
    say "installed; the one before could not be kept"
  fi
  REPLACED=no
elif mv "$NEXT/Study Shelf.app" "$INSTALLED"; then
  say "installed"
else
  say "Study Shelf could not be put into $WHERE."
  exit 1
fi
retire_old
# (the Finder and the Dock look at it anew: its icon, the files it opens)
touch "$INSTALLED" 2>/dev/null || true # (one that was opened in this moment may refuse it)
if [ "$WHERE" = /Applications ]; then "$LSREGISTER" -f "$INSTALLED" || true; fi
printf '%s\n' "$INSTALLED"
