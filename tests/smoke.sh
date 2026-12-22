#!/usr/bin/env bash
# Live smoke test for stewartjarod.hex.
#
# Run by hand in the desktop session, AFTER the shell has loaded the plugin (`omarchy restart shell`,
# once; a second quick restart races and can leave you with no bar). It asks the running shell over
# IPC whether the plugin is registered, shows and hides the ring over an idle Hex, and reads the shell log
# for QML warnings that mention it. It never starts a dictation, and stops when Hex is dictating.
#
# Exit status: 0 when every check passes, 1 when any check fails.
# Usage:  tests/smoke.sh            (OMARCHY_PATH defaults to /usr/share/omarchy)

set -u

OMARCHY_PATH="${OMARCHY_PATH:-/usr/share/omarchy}"
SHELL_DIR="$OMARCHY_PATH/shell"
ID="stewartjarod.hex"
fails=0

pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; fails=$((fails + 1)); }

for tool in qs quickshell hex hyprctl jq timeout; do
  command -v "$tool" >/dev/null 2>&1 || { printf 'FAIL  required command not found: %s\n' "$tool"; exit 1; }
done
[ -f "$SHELL_DIR/shell.qml" ] || { printf 'FAIL  omarchy shell not found at %s\n' "$SHELL_DIR"; exit 1; }

# IPC calls can hang for ~25 s while the shell starts; always wrap them in timeout.
plugins=$(timeout 40 quickshell ipc -p "$SHELL_DIR" call shell listPlugins 2>&1) || { fail "shell did not answer listPlugins"; exit 1; }
if printf '%s' "$plugins" | jq -e --arg id "$ID" '.. | objects | select(.id? == $id)' >/dev/null 2>&1; then
  pass "plugin $ID is registered with the shell"
else
  fail "plugin $ID is not registered (enable it: omarchy plugin enable $ID)"
fi

# Plugin-specific IPC target (see Service.qml). Remove this block if the plugin has no service.
if grep -q '"service"' "$(dirname "$0")/../manifest.json"; then
  if [ "$(timeout 40 quickshell ipc -p "$SHELL_DIR" call "$ID" ping 2>/dev/null)" = "ok" ]; then
    pass "service answers ping"
  else
    fail "service did not answer ping"
  fi
fi

# ---- the ring, over the real idle Hex. Only the plugin's IPC is called, never `hex dictation`, so nothing
# is recorded or typed. The poller against a hung, endless or failing hex: tests/poller.test.js.
call() { timeout 40 quickshell ipc -p "$SHELL_DIR" call "$ID" "$@" 2>/dev/null; }
phase() { call status | jq -r '.phase' 2>/dev/null; }
hex_state() {  # "dictating" | "listening" | "" (no answer)
  { timeout -k 0.2 1 hex status --json || timeout -k 0.2 1 hex status; } 2>/dev/null | head -c 65536 | jq -r '
    if .desktop.activity.state then .desktop.activity.state
    elif .capture then (if .capture.recording == "dictation" then "dictating" else "listening" end)
    else "" end' 2>/dev/null
}
require_idle() {  # a ring that is up may be a dictation Hex does not report yet
  local hex ring
  hex=$(hex_state); ring=$(phase)
  if [ "$hex" = dictating ] || [ "$ring" != hidden ]; then
    echo "STOP  Hex is dictating or about to (hex: ${hex:-no answer}, ring: ${ring:-no answer}). Finish it, then run this again."
    exit 1
  fi
  [ -n "$hex" ] || { echo "STOP  hex status gives no state. The ring needs a running Hex; start it, then run this again."; exit 1; }
}
wait_for() {  # wait_for <ms> <command...>: poll until the command succeeds
  local deadline=$(( $(date +%s%3N) + $1 )); shift
  while [ "$(date +%s%3N)" -lt "$deadline" ]; do "$@" && return 0; sleep 0.05; done
  return 1
}
in_phase() { [ "$(phase)" = "$1" ]; }
layers() { hyprctl layers -j | jq '[.. | objects | select(.namespace? == "hex-dotwave")] | length'; }
has_monitor() { [ -n "$(call status | jq -r '.monitor // empty')" ]; }
layer_mapped() { [ "$(layers)" -ge 1 ]; }
layer_gone() { [ "$(layers)" -eq 0 ]; }

# The running service must not let a caller choose the program it runs.
functions=$(timeout 40 quickshell ipc -p "$SHELL_DIR" show 2>/dev/null | awk -v id="$ID" '$1 == "target" { on = ($2 == id); next } on')
if ! printf '%s\n' "$functions" | grep -q 'function start('; then
  fail "could not list the service's IPC functions"
elif printf '%s\n' "$functions" | grep -q useHex; then
  fail "the running service still has useHex (old version loaded? omarchy restart shell, once)"
else
  pass "the running service has no useHex"
fi

require_idle
call start >/dev/null
if in_phase armed; then pass "start arms the ring"; else fail "start did not arm the ring (phase: $(phase))"; fi
if wait_for 1000 has_monitor; then pass "the ring is placed on a monitor"; else fail "no monitor for the ring (is a window focused?)"; fi
if wait_for 1000 layer_mapped; then
  pass "the hex-dotwave layer is mapped"
else
  fail "no hex-dotwave layer while showing"
fi
call cancel >/dev/null
if wait_for 1000 in_phase hidden; then pass "cancel hides the ring"; else fail "cancel did not hide the ring (phase: $(phase))"; fi
if wait_for 600 layer_gone; then
  pass "the hex-dotwave layer is unmapped after hiding"
else
  fail "hex-dotwave layer still mapped after hiding"
fi

# A start Hex never follows (a refused dictation) must not leave the ring up: ARMED_TIMEOUT_MS is 4 s.
require_idle
call start >/dev/null
sleep 3
if in_phase armed; then pass "the ring waits for Hex to start dictating"; else fail "the ring did not stay armed for 3 s (phase: $(phase))"; fi
if wait_for 3000 in_phase hidden; then pass "an armed ring that never dictates hides by itself"; else fail "the armed ring is still up (phase: $(phase))"; fi

# Theme: the plugin must not be the source of colour/font warnings.
if journalctl --user -b --no-pager 2>/dev/null | grep -i "$ID" | grep -Ei 'is not a type|ReferenceError|TypeError|Unable to assign|undefined' | head -n 5 | grep -q .; then
  fail "shell log has QML errors mentioning $ID (journalctl --user -b | grep $ID)"
else
  pass "no QML errors for $ID in the shell log"
fi

echo
[ "$fails" -eq 0 ] && echo "smoke: passed" || echo "smoke: FAILED ($fails)"
[ "$fails" -eq 0 ]
