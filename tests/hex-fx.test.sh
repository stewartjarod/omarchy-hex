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
export PATH="$T:$PATH" LOG="$T/log"
fails=0
check() {  # check <name> <expected log> -- <hex-fx args>   (env set by the caller)
  local name=$1 want=$2; shift 3
  : > "$LOG"
  "$ROOT/bin/hex-fx" "$@"; local code=$?
  local got; got=$(cat "$LOG")
  if [ "$got" = "$want" ]; then echo "PASS  $name"; else printf 'FAIL  %s\n  want: %s\n  got:  %s\n' "$name" "$want" "$got"; fails=$((fails + 1)); fi
  return $code
}
check "start" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- start
check "stop" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- stop
check "cancel" $'hex dictation cancel\nomarchy-shell -q stewartjarod.hex cancel' -- cancel
FAKE_STATE=listening check "toggle while idle starts" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex start' -- toggle
FAKE_STATE=dictating check "toggle while dictating stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
FAKE_STATE=listening FAKE_PHASE=armed check "toggle right after a start (Hex not caught up) stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
FAKE_SCHEMA=4 FAKE_STATE=listening check "dev build: toggle while idle starts" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex start' -- toggle
FAKE_SCHEMA=4 FAKE_STATE=dictating check "dev build: toggle while dictating stops" $'hex dictation toggle\nomarchy-shell -q stewartjarod.hex stop' -- toggle
# press/release (CTRL+SPACE): hold stops on release, a tap locks, a press while dictating stops.
export XDG_RUNTIME_DIR="$T"
FAKE_STATE=listening check "press while idle starts" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- press
check "release after a tap keeps dictating" '' -- release
echo $(( $(date +%s%3N) - 1000 )) > "$T/hex-fx.press"
check "release after a hold stops" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- release
FAKE_STATE=dictating check "press while dictating stops" $'hex dictation stop\nomarchy-shell -q stewartjarod.hex stop' -- press
check "release after a stopping press does nothing" '' -- release
FAKE_SHELL_EXIT=1 check "plugin missing: still dictates" $'hex dictation start\nomarchy-shell -q stewartjarod.hex start' -- start \
  || { echo "FAIL  plugin missing: exit status not 0"; fails=$((fails + 1)); }
FAKE_HEX_EXIT=3 check "hex refuses: no ring" 'hex dictation start' -- start
[ $? -eq 3 ] || { echo "FAIL  hex's exit status is not passed through"; fails=$((fails + 1)); }
if grep -q hyprctl "$ROOT/bin/hex-fx"; then echo "FAIL  hex-fx still calls hyprctl"; fails=$((fails + 1)); else echo "PASS  no hyprctl"; fi
check "unknown command" '' -- bogus
[ $? -eq 2 ] || { echo "FAIL  unknown command should exit 2"; fails=$((fails + 1)); }
[ $fails -eq 0 ] && echo "hex-fx: ok"
[ $fails -eq 0 ]
