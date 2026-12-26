#!/bin/bash
# Folio for macOS: the whole self-test, from two empty test libraries to two deleted ones.
#
#   macos/tests/run-selftest.sh [--show] [--web-root CHECKOUT] [OUT_DIR]
#
#   1. builds the app (macos/build.sh: only what changed is made again), unless FOLIO_APP names an app to test
#   2. first launch, on an empty library of the test's own: every check of macos/tests/selftest.js. It ends the
#      way the app ends for a person: its window is closed while a file is still being saved, the page is asked
#      to save, the app waits for the file and quits.
#   3. second launch, on the same library: is everything still there? (books, settings, the place in the book that
#      was only saved while quitting, the file that was on its way, the snapshot made at launch)
#   4. launches for one thing each, on the second library. Some of them must fail, and it is checked that they
#      fail in the right way: the status each launch has to end with is written beside it below, and what the
#      app said is checked as well.
#        storage, crashes, signal     the library's database is cut off; the page's process ends four times;
#                                     the app is told to stop while the page is busy
#        quit-key, quit-dock          Command-Q and the Dock's Quit: the app has to be gone, not only its window
#        rule-once, rule-always       the rule that keeps the page off the network is made to fail: once (it
#                                     has to be made anew before anything is loaded), always (nothing may be
#                                     loaded: status 78)
#        quit-cancel                  quitting while a file is being saved, without waiting for it
#        lockdown-quit, -locked       as on a Mac in Lockdown Mode: Folio says that it cannot run there and
#                                     does not open (status 78); and a page loaded in that mode all the same
#                                     is reported as not started (status 1), not shown as an empty window
#        slip                         a script that is not a program is not run, and its line is named
#        hang, swept                  a launch that is killed while it saves a file, and the launch after it
#   5. what the app says it would open (a development build never the real library), and what its command for
#      tidying up test libraries says it would do (asked with --dry-run: that command deletes nothing here)
#   6. both test libraries are deleted, each by its full name, and looked for.
#
# Exit status 0 only if every launch ended as it should, every check passed, nothing went wrong while the app was
# quitting (when the last things are saved) and nothing of the test is left. Stopped before its end (Ctrl-C), it stops
# the app it has running and deletes the two libraries all the same.
# Every launch and every check is printed, passed or failed; the app's own output is kept in the logs.
#
# The real library is never touched: the test has two libraries of its own (FOLIO_SELFTEST_PROFILE, default
# selftest-<pid>, and the same with -b at the end), and deletes those two and no other.
#
# So that it does not get in the way of whoever is working at this Mac, the app under test has no Dock icon,
# never becomes the active app, and its window is all but transparent and ignores the mouse. With --show it
# runs in ordinary windows with a Dock icon, and asks to come to the front.
#
# --web-root CHECKOUT serves the web app (and takes shim.js, driver.js, selftest.js and the fixtures) from that
# checkout instead of the copy inside the app: to test changes to js/ css/ index.html without building again.
#
# OUT_DIR (default macos/build.noindex/selftest) gets a folder for each launch (first/, again/, storage/, …) with
# result.json (every check, with detail), the pictures and saved/ (what the app "saved"), the app's output as
# first.log, again.log, …, and commands.log (what the commands of step 5 printed).

set -u
HERE="$(cd "$(dirname "$0")/.." && pwd -P)"
MORE=()
OUT="$HERE/build.noindex/selftest"
while [ $# -gt 0 ]; do
  case "$1" in
    --show) MORE+=(--show) ;;
    --web-root)
      [ $# -ge 2 ] || { echo "run-selftest.sh: --web-root needs a folder" >&2; exit 64; }
      MORE+=(--web-root "$2"); shift ;;
    -h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit 0 ;;
    -*) echo "run-selftest.sh: unknown option $1" >&2; exit 64 ;;
    *) OUT="$1" ;;
  esac
  shift
done

# The two libraries of the test. Their names are used as they stand, also where the app takes a pattern: so
# nothing but letters, digits, dot, underscore and hyphen may be in them.
P="${FOLIO_SELFTEST_PROFILE:-selftest-$$}"
Q="$P-b"
case "$P" in
  ''|*[!A-Za-z0-9._-]*) echo "run-selftest.sh: FOLIO_SELFTEST_PROFILE may have letters, digits, . _ and - in it, and nothing else" >&2; exit 64 ;;
esac

mkdir -p "$OUT" || exit 2
OUT="$(cd "$OUT" && pwd -P)"

# The app that is tested is the one made from the checkout as it is now, never one that happens to lie there
# from before. (FOLIO_APP="/path/to/Study Shelf.app" tests that app instead, as it is.)
BUILT=no
if [ -n "${FOLIO_APP:-}" ]; then
  APP="$FOLIO_APP"
else
  APP="$("$HERE/build.sh" 2> "$OUT/build.log")" || { cat "$OUT/build.log" >&2; echo "run-selftest.sh: the app could not be built" >&2; exit 2; }
  BUILT=yes
fi
BIN="$APP/Contents/MacOS/Folio"
[ -x "$BIN" ] || { echo "run-selftest.sh: no app at $APP" >&2; exit 2; }
KIND="$(plutil -extract FolioBuildKind raw -o - "$APP/Contents/Info.plist" 2>/dev/null || echo release)"
CACHES="$HOME/Library/Caches/local.folio.reader"
LOCKS="$HOME/Library/Application Support/Folio/Locks"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

# (what an earlier run of this test left in OUT_DIR would be taken for this one's)
for name in first again storage crashes signal quit-key quit-dock rule-once rule-always quit-cancel lockdown-quit lockdown-locked slip hang swept; do
  rm -rf "$OUT/$name" "$OUT/$name.log"
done
: > "$OUT/commands.log"
: > "$OUT/delete.log"

# Stopped before the end: nothing stays behind that this test started or made.
PIDS=""
WATCH=""
stopped() {
  trap '' INT TERM HUP
  [ -n "$WATCH" ] && kill -TERM "$WATCH" 2>/dev/null
  echo "stopped: the app and the two test libraries of this run are tidied away" >&2
  local pid
  for pid in $PIDS; do
    # (one of ours that still runs: a number can have been given to another program meanwhile)
    case "$(ps -o command= -p "$pid" 2>/dev/null)" in *"$P"*) kill -KILL "$pid" 2>/dev/null ;; esac
  done
  sleep 1
  "$BIN" --delete-profile "$P" > /dev/null 2>&1
  "$BIN" --delete-profile "$Q" > /dev/null 2>&1
  exit 130
}
trap stopped INT TERM HUP

PASSED=0
FAILED=0
WRONG=0

# run <seconds> <log> <arguments to Folio …>: the app, stopped if it is still there after that many seconds
run() {
  local limit="$1" log="$2"
  shift 2
  "$BIN" "$@" > "$log" 2>&1 &
  local pid=$!
  PIDS="$PIDS $pid"
  (
    sleep "$limit" &
    nap=$!
    trap 'kill $nap 2>/dev/null; exit 0' TERM
    wait $nap
    if kill -0 $pid 2>/dev/null; then
      echo "[watchdog] still running after ${limit} s: stopped" >> "$log"
      kill -TERM $pid 2>/dev/null
      sleep 5
      kill -KILL $pid 2>/dev/null
    fi
  ) &
  WATCH=$!
  wait $pid
  local status=$?
  kill -TERM $WATCH 2>/dev/null
  wait $WATCH 2>/dev/null
  WATCH=""
  return $status
}

# launch <name> <exit status it has to end with> <seconds> <arguments to Folio …>: one launch, and what it found.
# A launch that ends with another status than the one written here counts against the test, whatever its checks said.
launch() {
  local name="$1" want="$2" limit="$3"
  shift 3
  local log="$OUT/$name.log"
  run "$limit" "$log" "$@" --selftest "$OUT/$name" ${MORE[@]+"${MORE[@]}"}
  local status=$?
  local passed failed
  passed=$(grep -c '^\[test\] PASS  ' "$log" 2>/dev/null)
  failed=$(grep -c '^\[test\] FAIL  ' "$log" 2>/dev/null)
  PASSED=$((PASSED + ${passed:-0}))
  FAILED=$((FAILED + ${failed:-0}))
  local verdict="as it has to"
  if [ "$status" -ne "$want" ]; then
    verdict="IT HAS TO BE $want"
    WRONG=$((WRONG + 1))
  fi
  printf '%-16s %3d passed, %d failed   (exit status %d: %s)\n' "$name" "${passed:-0}" "${failed:-0}" "$status" "$verdict"
  grep '^\[test\] FAIL  ' "$log" 2>/dev/null | sed 's/^\[test\] /    /'
  # what went wrong after the script was done: the app was quitting, which is when the page saves the last things
  local late
  late="$(awk '/^\[test\] ok/ { over = 1; next } over && /^\[js\] (error|uncaught|unhandledrejection)/' "$log" 2>/dev/null)"
  if [ -n "$late" ]; then
    FAILED=$((FAILED + 1))
    echo "$late" | head -4 | sed 's/^/    FAIL  while quitting: /'
  fi
  # what the app itself said about a launch that did not end with status 0, expected or not
  if [ "$status" -ne 0 ] || [ "${failed:-0}" -gt 0 ]; then
    grep -E '^\[test\] FAILED|^\[watchdog\]|^Folio: ' "$log" 2>/dev/null | sed 's/^/    said: /'
  fi
}

# is <true or anything else> <what> [<detail>]: a check made here, from outside the app
is() {
  local word=FAIL
  if [ "$1" = true ]; then
    word=PASS
    PASSED=$((PASSED + 1))
  else
    FAILED=$((FAILED + 1))
  fi
  echo "    $word  $2${3:+:  $3}"
}
# has <text> <part>: is that part in the text?
has() {
  case "$1" in
    *"$2"*) return 0 ;;
  esac
  return 1
}
# value <launch> <key path>: a value out of that launch's result.json ("" if it is not there)
value() { plutil -extract "$2" raw -o - "$OUT/$1/result.json" 2>/dev/null || true; }
# ask <arguments to Folio …>: a command that opens no window. What it printed is in SAID then, its exit status in S.
# (stopped like any other launch if it does not come back)
ask() {
  run 60 "$OUT/asked.txt" "$@"
  S=$?
  SAID="$(cat "$OUT/asked.txt")"
}
# said <what was run> <exit status> <what it printed>: kept in commands.log
said() { printf '$ Folio %s\n%s\n(exit status %s)\n\n' "$1" "$3" "$2" >> "$OUT/commands.log"; }

echo "Folio self-test: $APP ($KIND build)"
echo "libraries: \"$P\" and \"$Q\" (the test's own; the real one is not touched)   results: $OUT"

# (should an earlier run with these two names have been cut short)
ask --delete-profile "$P"
ask --delete-profile "$Q"

# ---------------------------------------------------------------- the two launches on one library
launch first 0 660 --profile "$P" --accept-files --timeout 600
launch again 0 330 --profile "$P" --arg phase=again --test-snapshots "$OUT/again/launch-snapshots"

# ---------------------------------------------------------------- one thing each, on the other library
launch storage 0 180 --profile "$Q" --arg phase=storage
launch crashes 0 180 --profile "$Q" --arg phase=crashes
launch signal 0 120 --profile "$Q" --arg phase=signal
# (the two ways a person quits. An app that stays, with its window gone, is stopped after 40 seconds and has failed)
launch quit-key 0 40 --profile "$Q" --arg phase=quit-key
launch quit-dock 0 40 --profile "$Q" --arg phase=quit-dock

launch rule-once 0 120 --profile "$Q" --break-offline-rule once --arg phase=rule
launch rule-always 78 60 --profile "$Q" --break-offline-rule always --arg phase=rule
LOADED="$(value rule-always result.pageLoaded)"
WHY="$(grep -m1 'the offline rule could not be made' "$OUT/rule-always.log" | cut -c1-160)"
is "$([ "$LOADED" = false ] && [ -n "$WHY" ] && echo true)" \
  "offline rule: when it cannot be made at all, the page is not loaded, and the app says so" "page loaded: ${LOADED:-?}; ${WHY:-nothing was said}"

launch quit-cancel 0 120 --profile "$Q" --arg phase=quit-cancel
LEFT="$(ls -A "$OUT/quit-cancel/saved" 2>/dev/null | tr '\n' ' ')"
CANCELLED="$(value quit-cancel result.quit.savesCancelled.0)"
is "$([ -z "$LEFT" ] && [ "$CANCELLED" = given-up-while-quitting.bin ] && echo true)" \
  "quit: told not to wait for a file that is being saved, the app stops writing it and leaves nothing of it" "given up: ${CANCELLED:-nothing}; left where it was going: ${LEFT:-nothing}"

launch lockdown-quit 78 60 --profile "$Q" --pretend-lockdown quit --arg phase=never
WHY="$(grep -m1 'not opened: Lockdown Mode is on' "$OUT/lockdown-quit.log" | cut -c1-160)"
is "$([ -n "$WHY" ] && [ ! -e "$OUT/lockdown-quit/result.json" ] && echo true)" \
  "lockdown: in Lockdown Mode Folio says that it cannot run, and loads nothing (it does not take itself out of that mode)" "${WHY:-nothing was said}"
launch lockdown-locked 1 60 --profile "$Q" --pretend-lockdown locked --start-limit 4 --arg phase=never
WHY="$(value lockdown-locked error.message)"
is "$(has "$WHY" "did not start" && has "$WHY" "Lockdown Mode is on" && echo true)" \
  "start: a page that does not come up is reported with the reason (a person gets a sheet that says it, not an empty window)" "${WHY:-nothing was said}"

# A script that is not a program. The app finds that out itself before anything runs (the page is not asked: a
# page with a content security policy of its own may not make a function out of a text), and names the line.
mkdir -p "$OUT/slip"
printf 'const a = 1;\nawait h.sleep(10);\nconst b = (a + ;\nreturn { ok: true };\n' > "$OUT/slip/script.js"
run 60 "$OUT/slip.log" --profile "$Q" --run-js "$OUT/slip/script.js" --out "$OUT/slip" ${MORE[@]+"${MORE[@]}"}
S=$?
WHY="$(value slip error.message)"
LINE="$(value slip error.line)"
printf '%-16s exit status %d\n' slip "$S"
is "$([ $S -eq 1 ] && has "$WHY" "SyntaxError" && [ "$LINE" = 3 ] && echo true)" \
  "driver: a script with a slip of the pen in it is not run, and the app says on which line it is" "exit status $S; ${WHY:-nothing was said}; line ${LINE:-?} (it is on line 3)"

# A launch that is killed in the middle of saving a file, as a crash or a power cut would end it (the process
# killed is the one started here, by its process id); then the launch after it.
"$BIN" --profile "$Q" --arg phase=hang --selftest "$OUT/hang" ${MORE[@]+"${MORE[@]}"} > "$OUT/hang.log" 2>&1 &
HANG=$!
PIDS="$PIDS $HANG"
LINE=""
for _ in $(seq 1 240); do
  LINE="$(grep -m1 '^\[test\] HANG|' "$OUT/hang.log" 2>/dev/null)"
  [ -n "$LINE" ] && break
  kill -0 $HANG 2>/dev/null || break
  sleep 0.25
done
kill -KILL $HANG 2>/dev/null
wait $HANG 2>/dev/null
RUN_LEFT="$(echo "$LINE" | cut -d'|' -f2)"
PART_LEFT="$(echo "$LINE" | cut -d'|' -f3)"
printf '%-16s killed while it was saving a file\n' hang
is "$([ -n "$PART_LEFT" ] && [ -f "$PART_LEFT" ] && [ -d "$RUN_LEFT" ] && echo true)" \
  "sweep: a launch that is killed leaves its half-written file and its folder of files on their way" "${PART_LEFT:-no half-written file was named}"
launch swept 0 120 --profile "$Q" --arg phase=swept --arg "part=$PART_LEFT" --arg "run=$RUN_LEFT"

# where the two libraries are on disk, as the launches themselves said
DATA_P="$(value first result.facts.dataDirectory)"
[ -n "$DATA_P" ] || DATA_P="$(value again result.facts.dataDirectory)"
DATA_Q=""
for name in signal rule-once quit-cancel swept; do
  [ -n "$DATA_Q" ] || DATA_Q="$(value $name result.facts.dataDirectory)"
done

# ---------------------------------------------------------------- asked from outside: these open and delete nothing
echo "commands:"
if [ "$KIND" = development ] && [ "$BUILT" = yes ]; then
  # (--check-launch: the app says what it would open and leaves. Asked only of the app built just now, which is
  # known to have that option.)
  ask --check-launch
  said "--check-launch" $S "$SAID"
  is "$([ $S -eq 64 ] && has "$SAID" "would open: nothing" && echo true)" \
    "development build: started with no library named, it opens none (the real library only with --real-library)" "exit status $S"
  ask --check-launch --web-root "$HERE/.."
  said "--check-launch --web-root CHECKOUT" $S "$SAID"
  is "$([ $S -eq 64 ] && echo true)" "a checkout's code (--web-root) is not run on the real library unless told to (--real-library)" "exit status $S"
  ask --check-launch -profile "$Q"
  said "--check-launch -profile $Q" $S "$SAID"
  is "$([ $S -eq 64 ] && has "$SAID" "it has two dashes" && echo true)" "a slip of the pen in an option (-profile) is told, and opens nothing" "exit status $S"
fi
if [ "$KIND" = development ]; then
  TYPES="$(plutil -extract CFBundleDocumentTypes raw -o - "$APP/Contents/Info.plist" 2>/dev/null)"
  is "$([ -z "$TYPES" ] && echo true)" \
    "development build: it does not say that it opens any kind of file (the Finder does not offer it under Open With)" "document types in its Info.plist: ${TYPES:-none}"
else
  echo "    (a release build: started with no library named it opens the real library, as it is meant to; not started that way here)"
fi
SECOND="$(plutil -extract NSHumanReadableCopyright raw -o - "$APP/Contents/Info.plist" 2>/dev/null)"
is "$([ -z "$SECOND" ] && echo true)" "About Study Shelf: no line that says the version a second time" "NSHumanReadableCopyright: ${SECOND:-none}"

ask --list-profiles
LISTED="$SAID"
said "--list-profiles (the lines of this test, and the last three)" $S "$(echo "$LISTED" | grep -E "^($P|$Q) "; echo "$LISTED" | tail -3)"
is "$(echo "$LISTED" | grep -q "^$P " && echo "$LISTED" | grep -q "^$Q " && echo "$LISTED" | grep -q '^The real library is not one of these' && echo true)" \
  "--list-profiles names both test libraries, and says that the real library is not one of them"
# The command that tidies up test libraries, asked what it would do with the second library of this test (its
# full name, and --dry-run: nothing is deleted).
ask --delete-profiles "$Q" --dry-run
said "--delete-profiles $Q --dry-run" $S "$SAID"
is "$([ $S -eq 0 ] && echo "$SAID" | grep -q "^kept     $Q " && [ -n "$DATA_Q" ] && [ -d "$DATA_Q" ] && echo true)" \
  "--delete-profiles would keep a library that was opened within the last hour"
ask --delete-profiles "$Q" --older-than 0 --dry-run
said "--delete-profiles $Q --older-than 0 --dry-run" $S "$SAID"
is "$([ $S -eq 0 ] && echo "$SAID" | grep -q "^would delete  $Q\$" && [ -n "$DATA_Q" ] && [ -d "$DATA_Q" ] && echo true)" \
  "--delete-profiles --older-than 0 --dry-run says that it would delete it, and deletes nothing"

# ---------------------------------------------------------------- the two test libraries go, and are looked for
echo "afterwards:"
ask --delete-profile "$P"
S1=$S
echo "$SAID" >> "$OUT/delete.log"
ask --delete-profile "$Q"
S2=$S
echo "$SAID" >> "$OUT/delete.log"
rm -f "$OUT/asked.txt"
LOCKED="$(ls "$LOCKS" 2>/dev/null | grep -c -E "^profile-($P|$Q)\.")"
STILL=""
[ -n "$DATA_P" ] && [ -e "$DATA_P" ] && STILL="$STILL $DATA_P"
[ -n "$DATA_Q" ] && [ -e "$DATA_Q" ] && STILL="$STILL $DATA_Q"
is "$([ -n "$DATA_P" ] && [ -n "$DATA_Q" ] && [ -z "$STILL" ] && [ "$LOCKED" -eq 0 ] && [ $S1 -eq 0 ] && [ $S2 -eq 0 ] && echo true)" \
  "both test libraries are deleted" "exit status $S1 and $S2; folders left:${STILL:- none}; lock files left: $LOCKED"

LEFT=""
for pid in $PIDS; do
  [ -e "$CACHES/Test-$pid" ] && LEFT="$LEFT Test-$pid"
done
is "$([ -z "$LEFT" ] && echo true)" "no launch left its folder of files on their way" "${LEFT:-none in $CACHES}"
# (a test runs under the real app's name: nothing of it may stay in the real app's preferences)
NAMED="$(defaults export local.folio.reader - 2>/dev/null | plutil -p - 2>/dev/null | grep -F -c "$P")"
is "$([ "${NAMED:-0}" -eq 0 ] && echo true)" "nothing in the app's preferences names the test" "${NAMED:-0} keys"
RUNNING=""
for pid in $PIDS; do
  kill -0 "$pid" 2>/dev/null && RUNNING="$RUNNING $pid"
done
is "$([ -z "$RUNNING" ] && echo true)" "no process of the test is still running" "${RUNNING:-none}"
# This copy is not one for the Finder to know (macos/build.sh says the same after every build). The installed one is.
if [ "$(cd "$APP" && pwd -P)" != "/Applications/Study Shelf.app" ]; then "$LSREGISTER" -u "$APP" > /dev/null 2>&1; fi

echo "$PASSED checks passed, $FAILED failed; $WRONG launches ended otherwise than they have to"
if [ "$FAILED" -eq 0 ] && [ "$WRONG" -eq 0 ] && [ "$PASSED" -gt 0 ]; then
  echo "SELF-TEST PASSED"
  exit 0
fi
echo "SELF-TEST FAILED"
exit 1
