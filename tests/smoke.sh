#!/usr/bin/env bash
# Live smoke test for stewartjarod.hex.
#
# Run by hand in the desktop session, AFTER the shell has loaded the plugin (`omarchy restart shell`,
# once; a second quick restart races and can leave you with no bar). It asks the running shell over
# IPC whether the plugin is registered and reads the shell log for QML warnings that mention it.
# It changes nothing.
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

for tool in qs jq timeout; do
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

# ---- dot-wave state, driven by a fake `hex` (useHex swaps the binary at runtime; "" restores it)
call() { timeout 40 quickshell ipc -p "$SHELL_DIR" call "$ID" "$@" 2>/dev/null; }
phase() { call status | jq -r '.phase' 2>/dev/null; }
wait_phase() {  # wait_phase <phase> <ms>
  local want=$1 deadline=$(( $(date +%s%3N) + $2 ))
  while [ "$(date +%s%3N)" -lt "$deadline" ]; do [ "$(phase)" = "$want" ] && return 0; sleep 0.05; done
  return 1
}
FAKE=$(mktemp -d) || exit 1
trap 'call useHex "" >/dev/null; find "${FAKE:?}" -mindepth 1 -delete; rmdir "$FAKE"' EXIT
cat > "$FAKE/hex" <<'FAKEHEX'
#!/bin/sh
echo '{"desktop":{"activity":{"state":"dictating"}}}'
FAKEHEX
chmod +x "$FAKE/hex"
call useHex "$FAKE/hex" >/dev/null
call start >/dev/null
if wait_phase dictating 500; then pass "start shows the ring and follows hex status to dictating"; else fail "start did not reach dictating (phase: $(phase))"; fi
layers() { hyprctl layers -j | jq '[.. | objects | select(.namespace? == "hex-dotwave")] | length'; }
wait_for() {  # wait_for <ms> <command...>: poll until the command succeeds
  local deadline=$(( $(date +%s%3N) + $1 )); shift
  while [ "$(date +%s%3N)" -lt "$deadline" ]; do "$@" && return 0; sleep 0.05; done
  return 1
}
has_monitor() { [ -n "$(call status | jq -r '.monitor // empty')" ]; }
layer_mapped() { [ "$(layers)" -ge 1 ]; }
layer_gone() { [ "$(layers)" -eq 0 ]; }
if wait_for 1000 has_monitor; then pass "the ring is placed on a monitor"; else fail "no monitor for the ring (is a window focused?)"; fi
if wait_for 1000 layer_mapped; then
  pass "the hex-dotwave layer is mapped"
else
  fail "no hex-dotwave layer while showing"
fi
call cancel >/dev/null
if wait_phase hidden 400; then pass "cancel hides the ring within 400 ms"; else fail "cancel did not hide the ring (phase: $(phase))"; fi
if wait_for 600 layer_gone; then
  pass "the hex-dotwave layer is unmapped after hiding"
else
  fail "hex-dotwave layer still mapped after hiding"
fi
# A hung `hex status` must not wedge the poller: the ring gives up on it and later starts still work.
cat > "$FAKE/hang" <<'FAKEHEX'
#!/bin/sh
sleep 30
FAKEHEX
chmod +x "$FAKE/hang"
call useHex "$FAKE/hang" >/dev/null
call start >/dev/null
if wait_phase hidden 2500; then pass "a hung hex status ends the ring"; else fail "a hung hex status kept the ring (phase: $(phase))"; fi
call useHex "$FAKE/hex" >/dev/null
call start >/dev/null
if wait_phase dictating 800; then pass "the next start works after a hung status"; else fail "the poller is wedged after a hung status (phase: $(phase))"; fi
call cancel >/dev/null
wait_phase hidden 400
call useHex "" >/dev/null

# Theme: the plugin must not be the source of colour/font warnings.
if journalctl --user -b --no-pager 2>/dev/null | grep -i "$ID" | grep -Ei 'is not a type|ReferenceError|TypeError|Unable to assign|undefined' | head -n 5 | grep -q .; then
  fail "shell log has QML errors mentioning $ID (journalctl --user -b | grep $ID)"
else
  pass "no QML errors for $ID in the shell log"
fi

echo
[ "$fails" -eq 0 ] && echo "smoke: passed" || echo "smoke: FAILED ($fails)"
[ "$fails" -eq 0 ]
