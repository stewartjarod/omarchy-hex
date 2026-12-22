.pragma library

// Pure logic for the dot-wave ring: no QML, no Quickshell, no I/O, so `node --test` covers it
// (tests/model.test.js). Service.qml feeds it events and reads the results.

var ARMED_TIMEOUT_MS = 4000     // a start that never turns into "dictating" (refused, or a short tap)
var DICTATING_CAP_MS = 900000   // never show the ring longer than 15 minutes
var FADE_OUT_MS = 200
var ATTACK_MS = 30
var RELEASE_MS = 250
var FALLBACK_LEVEL = 0.25       // no microphone level: still show where the text will land

// Phases: hidden → armed (start sent; Hex reports "dictating" 0.4-1.5 s+ later) → dictating
// (until the paste) → finishing (fade-out) → hidden.
function initial() {
  return { phase: "hidden", since: 0, seen: false, stopped: false }
}

function finish(now) {
  return { phase: "finishing", since: now, seen: false, stopped: true }
}

function step(s, event, now) {
  var type = event && event.type
  if (type === "start") {
    if (s.phase === "armed" || s.phase === "dictating") return s
    return { phase: "armed", since: now, seen: false, stopped: false }
  }
  if (s.phase === "hidden") return s
  if (s.phase === "finishing") {
    if (now - s.since >= FADE_OUT_MS) return initial()
    return s
  }
  // armed or dictating
  if (type === "cancel") return finish(now)
  if (type === "stop") return { phase: s.phase, since: s.since, seen: s.seen, stopped: true }
  if (type === "status") {
    if (event.state === null || event.state === undefined) return finish(now)
    if (event.state === "dictating") {
      if (s.phase === "dictating") return s
      return { phase: "dictating", since: now, seen: true, stopped: s.stopped }
    }
    // Not dictating: done once Hex had been dictating, or once a stop was sent (a short tap);
    // before either, Hex just has not caught up yet.
    if (s.phase === "dictating" || s.stopped) return finish(now)
    return s
  }
  if (type === "tick") {
    if (s.phase === "armed" && now - s.since >= ARMED_TIMEOUT_MS) return finish(now)
    if (s.phase === "dictating" && now - s.since >= DICTATING_CAP_MS) return finish(now)
  }
  return s
}

function visible(s) {
  return s.phase !== "hidden"
}

// 0 = live wave, 1 = transcribing pulse (after a stop).
function mode(s) {
  return s.stopped ? 1 : 0
}

// Smooths the microphone peak: fast rise, exponential fall. A missing peak gives the fallback level.
function envelope(prev, peak, dtMs) {
  if (peak === null || peak === undefined || isNaN(peak)) return FALLBACK_LEVEL
  var p = Math.max(0, Math.min(1, peak))
  var prior = isNaN(prev) ? 0 : prev
  if (p > prior) return prior + (p - prior) * Math.min(1, dtMs / ATTACK_MS)
  return Math.max(p, prior * Math.exp(-dtMs / RELEASE_MS))
}

// The ring's rectangle in monitor-local logical px: the window itself, clamped to the monitor (the
// dots grow inward from the window's edges). A fullscreen window fills the monitor.
function ringRect(win, mon) {
  if (win.fullscreen) return { x: 0, y: 0, w: mon.w, h: mon.h }
  var lx = win.x - mon.x
  var ly = win.y - mon.y
  var x0 = Math.max(0, lx)
  var y0 = Math.max(0, ly)
  var x1 = Math.min(mon.w, lx + win.w)
  var y1 = Math.min(mon.h, ly + win.h)
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
}

// The window's own rect inside the ring rect: equal to it unless the ring was clamped, so a window
// partly off-screen keeps its real edges (the off-screen part of the band is simply not drawn).
function winInRing(win, mon, ring) {
  if (win.fullscreen) return { x: 0, y: 0, w: ring.w, h: ring.h }
  return { x: win.x - mon.x - ring.x, y: win.y - mon.y - ring.y, w: win.w, h: win.h }
}

// Hyprland's fullscreen field: 0 none, 1 maximized, 2 fullscreen. A maximized window keeps the bar, so
// only real fullscreen fills the monitor.
function isFullscreen(ipc) {
  return (ipc && ipc.fullscreen || 0) >= 2
}

// The focused window's Hyprland data. `active` is Quickshell's activeToplevel data, which stays empty
// after a shell restart until focus changes; then use the client first in focus history, but only if
// its workspace is showing (focus may have moved to an empty workspace).
function focusedClient(active, clients, visibleWorkspaceIds) {
  if (active && active.at && active.size) return active
  for (var i = 0; i < clients.length; i++) {
    var c = clients[i]
    if (c && c.focusHistoryID === 0 && c.at && c.size && c.workspace
        && visibleWorkspaceIds.indexOf(c.workspace.id) !== -1) return c
  }
  return null
}

// The monitor holding the window's centre, or "" when none does.
function pickMonitor(win, monitors) {
  var cx = win.x + win.w / 2
  var cy = win.y + win.h / 2
  for (var i = 0; i < monitors.length; i++) {
    var m = monitors[i]
    if (cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.h) return m.name
  }
  return ""
}

// The command that asks Hex for its state: always `hex` from the shell's PATH, never a program named by
// a caller. Dev builds print JSON only with --json; 3.0.0 rejects the flag and prints JSON by default.
// Bounded in time (each attempt gets 1 s, then a kill 0.2 s later for a hex that ignores SIGTERM) and in
// size (one byte over the limit, so statusState can tell a reply that was cut). pipefail: `head` must not
// hide a failed hex.
var STATUS_MAX_BYTES = 65536    // a real reply is about 2 KB
function statusCommand() {
  return ["bash", "-o", "pipefail", "-c",
    "{ timeout -k 0.2 1 hex status --json || timeout -k 0.2 1 hex status; } 2>/dev/null | head -c " + (STATUS_MAX_BYTES + 1)]
}

// `hex status` JSON → "dictating" | "listening" | null. Hex 3.0.0 (stable) prints
// desktop.activity.state. Dev builds print a versioned reply (`hex status --json`, version 4) whose
// capture.recording is "dictation" while a dictation records. A reply over the
// limit is no state, even when what arrived of it parses.
function statusState(text) {
  if (text.length > STATUS_MAX_BYTES) return null
  var p
  try { p = JSON.parse(text) } catch (e) { return null }
  if (!p || typeof p !== "object") return null
  if (p.desktop && p.desktop.activity && typeof p.desktop.activity.state === "string") return p.desktop.activity.state
  if (p.capture && typeof p.capture === "object") return p.capture.recording === "dictation" ? "dictating" : "listening"
  return null
}

if (typeof module !== "undefined") {
  module.exports = { initial, step, visible, mode, envelope, ringRect, winInRing, isFullscreen, focusedClient, pickMonitor, statusCommand, statusState, FADE_OUT_MS }
}
