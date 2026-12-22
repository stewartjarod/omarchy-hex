#!/usr/bin/env bash
# bin/hex-fx with fake `hex` and `omarchy-shell` on PATH: each logs its arguments, and the fake hex
# reports the state in $FAKE_STATE.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd) || exit 1
T=$(mktemp -d) || exit 1
trap 'find "${T:?}" -mindepth 1 -delete; rmdir "$T"' EXIT
cat > "$T/hex" <<'FAKE'
#!/bin/sh
if [ "$1" = status ]; then
  [ -z "${FAKE_FLOOD:-}" ] || exec tr '\0' ' ' < /dev/zero
  # FAKE_SCHEMA=4 imitates a dev build: JSON only with --json, capture.recording while dictating.
  if [ "${FAKE_SCHEMA:-3}" = 4 ]; then
    [ "${2:-}" = --json ] || { echo "Hex 0.0.0-dev (plain text)"; exit 0; }
    rec=null; [ "${FAKE_STATE:-listening}" = dictating ] && rec='"dictation"'
    printf '{"version":4,"capture":{"state":"idle","recording":%s}}\n' "$rec"; exit 0
  fi
  [ "${2:-}" = --json ] && { echo "error: unexpected argument '--json'" >&2; exit 2; }
  printf '{"desktop":{"activity":{"state":"%s"}}}\n' "${FAKE_STATE:-listening}"; exit 0
fi
echo "hex $*" >> "$LOG"
exit "${FAKE_HEX_EXIT:-0}"
FAKE
cat > "$T/omarchy-shell" <<'FAKE'
#!/bin/sh
if [ "$1" != -q ] && [ "$2" = status ]; then printf '{"phase":"%s"}\n' "${FAKE_PHASE:-hidden}"; exit 0; fi
echo "omarchy-shell $*" >> "$LOG"
exit "${FAKE_SHELL_EXIT:-0}"
FAKE
chmod +x "$T/hex" "$T/omarchy-shell"
export PATH="$T:$PATH" LOG="$T/log" XDG_RUNTIME_DIR="$T"
fails=0
check() {  # check <name> <expected log> -- <hex-fx args>   (env set by the caller)
  local name=$1 want=$2; shift 3
  : > "$LOG"
  timeout -k 1 10 "$ROOT/bin/hex-fx" "$@" 2> "$T/err"; local code=$?
  local got; got=$(cat "$LOG")
  if [ "$got" = "$want" ]; then echo "PASS  $name"; else printf 'FAIL  %s\n  want: %s\n  got:  %s\n' "$name" "$want" "$got"; fails=$((fails + 1)); fi
  return $code
}
expect() {  # expect <name> <command...>: passes when the command succeeds
  local name=$1; shift
  if "$@"; then echo "PASS  $name"; else echo "FAIL  $name"; fails=$((fails + 1)); fi
}
check "start" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- start
check "stop" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- stop
check "cancel" $'hex dictation cancel\nomarchy-shell -q stewartjarod.hex cancel' -- cancel
FAKE_STATE=listening check "toggle while idle starts" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex start' -- toggle
FAKE_STATE=dictating check "toggle while dictating stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
FAKE_STATE=listening FAKE_PHASE=armed check "toggle right after a start (Hex not caught up) stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
FAKE_SCHEMA=4 FAKE_STATE=listening check "dev build: toggle while idle starts" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex start' -- toggle
FAKE_SCHEMA=4 FAKE_STATE=dictating check "dev build: toggle while dictating stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
FAKE_FLOOD=1 check "toggle with an endless hex status still reaches Hex" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex start' -- toggle
# press/release (CTRL+SPACE): hold stops on release, a tap locks, a press while dictating stops.
FAKE_STATE=listening check "press while idle starts" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- press
expect "press marks its start time" grep -qxE '[0-9]{13}' "$T/hex-fx.press"
echo $(( $(date +%s%3N) + 60000 )) > "$T/hex-fx.press"   # still a tap however slow this machine is
check "release after a tap keeps dictating" '' -- release
expect "release removes the marker" test ! -e "$T/hex-fx.press"
echo $(( $(date +%s%3N) - 1000 )) > "$T/hex-fx.press"
check "release after a hold stops" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- release
FAKE_STATE=dictating check "press while dictating stops" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- press
expect "a stopping press marks itself as stopped" grep -qx stopped "$T/hex-fx.press"
check "release after a stopping press does nothing" '' -- release

# Without a runtime directory the user owns there is no marker: press still starts and stops, a hold acts
# like a tap, and nothing is written elsewhere, least of all in /tmp.
tmp_marker() { stat -c '%i %y %s' /tmp/hex-fx.press 2>&1; }
tmp_before=$(tmp_marker)
no_marker() {  # no_marker <name>   (XDG_RUNTIME_DIR set by the caller)
  FAKE_STATE=listening check "$1: press starts" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- press
  expect "$1: press succeeds" test $? -eq 0
  expect "$1: press prints no error" test ! -s "$T/err"
  expect "$1: press writes nothing in /tmp" test "$(tmp_marker)" = "$tmp_before"
  sleep 0.6
  check "$1: release after a hold does nothing" '' -- release
  FAKE_STATE=dictating check "$1: the next press stops" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- press
  expect "$1: a stopping press writes nothing in /tmp" test "$(tmp_marker)" = "$tmp_before"
  check "$1: its release does nothing" '' -- release
}
unset XDG_RUNTIME_DIR
no_marker "runtime dir unset"
export XDG_RUNTIME_DIR="$T/missing"
no_marker "runtime dir missing"
expect "runtime dir missing: it is not created" test ! -e "$T/missing"
if [ "$(id -u)" -ne 0 ]; then
  XDG_RUNTIME_DIR=/ no_marker "runtime dir not the user's (/)"
  XDG_RUNTIME_DIR=/tmp no_marker "runtime dir not the user's but writable (/tmp)"
elif mkdir "$T/other" && chown 65534 "$T/other"; then   # root (CI) owns / and /tmp
  XDG_RUNTIME_DIR="$T/other" no_marker "runtime dir not the user's"
  expect "runtime dir not the user's: nothing written in it" test -z "$(ls -A "$T/other")"
else
  echo "SKIP  runtime dir not the user's: no such directory here"
fi
mkdir -p "$T/blocked/hex-fx.press"   # a directory in the marker's place: not even root can write it
export XDG_RUNTIME_DIR="$T/blocked"
FAKE_STATE=listening check "marker cannot be written: press starts" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- press
expect "marker cannot be written: press succeeds" test $? -eq 0
expect "marker cannot be written: press prints no error" test ! -s "$T/err"
check "marker cannot be written: release does nothing" '' -- release
export XDG_RUNTIME_DIR="$T"

FAKE_SHELL_EXIT=1 check "plugin missing: still dictates" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- start \
  || { echo "FAIL  plugin missing: exit status not 0"; fails=$((fails + 1)); }
FAKE_HEX_EXIT=3 check "hex refuses: no ring" 'hex dictation start' -- start
[ $? -eq 3 ] || { echo "FAIL  hex's exit status is not passed through"; fails=$((fails + 1)); }
if grep -q hyprctl "$ROOT/bin/hex-fx"; then echo "FAIL  hex-fx still calls hyprctl"; fails=$((fails + 1)); else echo "PASS  no hyprctl"; fi
check "unknown command" '' -- bogus
[ $? -eq 2 ] || { echo "FAIL  unknown command should exit 2"; fails=$((fails + 1)); }
[ $fails -eq 0 ] && echo "hex-fx: ok"
[ $fails -eq 0 ]
