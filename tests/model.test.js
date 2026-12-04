"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const path = require("path")

// `.pragma library` is not valid JavaScript for node; strip that line before evaluating.
function load(file) {
  const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/^\.pragma library\s*$/m, "")
  const mod = { exports: {} }
  new Function("module", src)(mod)
  return mod.exports
}

const M = load("DotwaveModel.js")

function run(events) {
  let s = M.initial()
  for (const [event, now] of events) s = M.step(s, event, now)
  return s
}

const start = { type: "start" }
const stop = { type: "stop" }
const cancel = { type: "cancel" }
const tick = { type: "tick" }
const status = (state) => ({ type: "status", state })

test("start → dictating → listening → hidden after the fade", () => {
  let s = M.step(M.initial(), start, 0)
  assert.equal(s.phase, "armed")
  assert.equal(M.visible(s), true)
  s = M.step(s, status("dictating"), 600)
  assert.equal(s.phase, "dictating")
  s = M.step(s, status("listening"), 5000)
  assert.equal(s.phase, "finishing")
  assert.equal(M.visible(s), true)
  s = M.step(s, tick, 5199)
  assert.equal(s.phase, "finishing")
  s = M.step(s, tick, 5200)
  assert.equal(s.phase, "hidden")
  assert.equal(M.visible(s), false)
})

test("cancel finishes at once, hidden 200 ms later", () => {
  let s = run([[start, 0], [cancel, 100]])
  assert.equal(s.phase, "finishing")
  s = M.step(s, tick, 300)
  assert.equal(s.phase, "hidden")
})

test("armed without dictating hides after 4 s", () => {
  let s = run([[start, 0], [status("listening"), 150], [tick, 3999]])
  assert.equal(s.phase, "armed")
  s = M.step(s, tick, 4000)
  assert.equal(s.phase, "finishing")
})

test("listening while armed does not end it (Hex is slow to report)", () => {
  const s = run([[start, 0], [status("listening"), 1500]])
  assert.equal(s.phase, "armed")
})

test("dictating is capped at 15 minutes", () => {
  let s = run([[start, 0], [status("dictating"), 500]])
  s = M.step(s, tick, 500 + 899999)
  assert.equal(s.phase, "dictating")
  s = M.step(s, tick, 500 + 900000)
  assert.equal(s.phase, "finishing")
})

test("a status error in any visible phase finishes", () => {
  assert.equal(run([[start, 0], [status(null), 150]]).phase, "finishing")
  assert.equal(run([[start, 0], [status("dictating"), 150], [status(null), 300]]).phase, "finishing")
})

test("a repeated start keeps the phase and its clock", () => {
  const a = run([[start, 0], [status("dictating"), 500]])
  const b = M.step(a, start, 800)
  assert.equal(b.phase, "dictating")
  assert.equal(b.since, a.since)
  const c = M.step(run([[start, 0]]), start, 300)
  assert.equal(c.phase, "armed")
  assert.equal(c.since, 0)
})

test("events while hidden do nothing except start", () => {
  const s = M.initial()
  assert.equal(M.step(s, status("dictating"), 10).phase, "hidden")
  assert.equal(M.step(s, cancel, 10).phase, "hidden")
  assert.equal(M.step(s, stop, 10).phase, "hidden")
  assert.equal(M.step(s, tick, 10).phase, "hidden")
})

test("stop switches to the transcribing pulse until hidden; a new start resets it", () => {
  let s = run([[start, 0], [status("dictating"), 500]])
  assert.equal(M.mode(s), 0)
  s = M.step(s, stop, 2000)
  assert.equal(M.mode(s), 1)
  assert.equal(s.phase, "dictating")
  s = M.step(s, status("listening"), 2300)
  assert.equal(M.mode(s), 1)
  s = M.step(s, tick, 2500)
  assert.equal(s.phase, "hidden")
  s = M.step(s, start, 3000)
  assert.equal(M.mode(s), 0)
})

test("stop before Hex reports dictating ends a short tap", () => {
  let s = run([[start, 0], [stop, 150]])
  // Hex may still report dictating while it discards the short take: keep the ring until it settles.
  s = M.step(s, status("listening"), 300)
  assert.equal(s.phase, "finishing")
})

test("a start during the fade-out brings the ring back", () => {
  let s = run([[start, 0], [cancel, 100]])
  s = M.step(s, start, 150)
  assert.equal(s.phase, "armed")
  assert.equal(s.since, 150)
  assert.equal(M.mode(s), 0)
})

test("envelope: fast attack, 250 ms exponential release, fallback level", () => {
  assert.ok(M.envelope(0, 0.8, 16) > 0.4)
  assert.ok(M.envelope(0, 0.8, 30) > 0.79)
  const released = M.envelope(1, 0, 250)
  assert.ok(Math.abs(released - Math.exp(-1)) < 0.05, `released ${released}`)
  assert.equal(M.envelope(0.7, null, 16), 0.25)
  assert.equal(M.envelope(0.7, NaN, 16), 0.25)
  assert.ok(M.envelope(0, 5, 100) <= 1)
})

const DP3 = { name: "DP-3", x: 0, y: 0, w: 3072, h: 1728 }
const HDMI = { name: "HDMI-A-1", x: 3072, y: 0, w: 1920, h: 1080 }

test("ringRect: the window itself, monitor-local, band drawn inside", () => {
  assert.deepEqual(M.ringRect({ x: 100, y: 50, w: 800, h: 600, fullscreen: false }, DP3),
    { x: 100, y: 50, w: 800, h: 600 })
})

test("ringRect: clamped to the monitor", () => {
  assert.deepEqual(M.ringRect({ x: -40, y: 1700, w: 400, h: 300, fullscreen: false }, DP3),
    { x: 0, y: 1700, w: 360, h: 28 })
})

test("ringRect: fullscreen fills the monitor", () => {
  assert.deepEqual(M.ringRect({ x: 0, y: 0, w: 3072, h: 1728, fullscreen: true }, DP3),
    { x: 0, y: 0, w: 3072, h: 1728 })
})

test("ringRect: coordinates are local to a monitor with offsets", () => {
  const hdmi = { name: "HDMI-A-1", x: 3072, y: 1098, w: 1920, h: 1080 }
  assert.deepEqual(M.ringRect({ x: 3200, y: 1198, w: 600, h: 400, fullscreen: false }, hdmi),
    { x: 128, y: 100, w: 600, h: 400 })
})

test("winInRing: the window's rect inside the ring, even when clamped", () => {
  const w = { x: -40, y: 1700, w: 400, h: 300, fullscreen: false }
  const r = M.ringRect(w, DP3)
  assert.deepEqual(M.winInRing(w, DP3, r), { x: -40, y: 0, w: 400, h: 300 })
  const v = { x: 100, y: 50, w: 800, h: 600, fullscreen: false }
  assert.deepEqual(M.winInRing(v, DP3, M.ringRect(v, DP3)), { x: 0, y: 0, w: 800, h: 600 })
})

test("pickMonitor: the monitor holding the window centre", () => {
  assert.equal(M.pickMonitor({ x: 3200, y: 100, w: 600, h: 400 }, [DP3, HDMI]), "HDMI-A-1")
  assert.equal(M.pickMonitor({ x: 2900, y: 100, w: 300, h: 400 }, [DP3, HDMI]), "DP-3")
  assert.equal(M.pickMonitor({ x: 9000, y: 9000, w: 10, h: 10 }, [DP3, HDMI]), "")
})

test("isFullscreen: only real fullscreen (2), not maximized (1)", () => {
  assert.equal(M.isFullscreen({ fullscreen: 0 }), false)
  assert.equal(M.isFullscreen({ fullscreen: 1 }), false)
  assert.equal(M.isFullscreen({ fullscreen: 2 }), true)
  assert.equal(M.isFullscreen({ fullscreen: 3 }), true)
  assert.equal(M.isFullscreen({}), false)
})

test("focusedClient: the active toplevel when known, else history 0 on a visible workspace", () => {
  const a = { at: [0, 0], size: [10, 10], focusHistoryID: 3, workspace: { id: 101 } }
  const b = { at: [5, 5], size: [10, 10], focusHistoryID: 0, workspace: { id: 202 } }
  const c = { at: [5, 5], size: [10, 10], focusHistoryID: 0, workspace: { id: 101 } }
  assert.equal(M.focusedClient(a, [b], [101]), a)
  assert.equal(M.focusedClient(null, [a, c], [101, 201]), c)
  // History 0 sits on a hidden workspace (focus moved to an empty one): no ring.
  assert.equal(M.focusedClient(null, [a, b], [101, 201]), null)
  assert.equal(M.focusedClient({}, [], [101]), null)
})

test("statusState reads both hex status schemas", () => {
  assert.equal(M.statusState('{"desktop":{"activity":{"state":"dictating"}}}'), "dictating")
  assert.equal(M.statusState('{"desktop":{"activity":{"state":"listening"}}}'), "listening")
  assert.equal(M.statusState('{"version":4,"capture":{"state":"recording","recording":"dictation"}}'), "dictating")
  assert.equal(M.statusState('{"version":4,"capture":{"state":"idle","recording":null}}'), "listening")
  assert.equal(M.statusState('{"version":4,"capture":{"state":"recording","recording":"annotate"}}'), "listening")
  assert.equal(M.statusState("Hex 0.0.0-dev-377 (pid 1)"), null)
  assert.equal(M.statusState(""), null)
  assert.equal(M.statusState("{}"), null)
})
