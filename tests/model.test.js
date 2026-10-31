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

test("ringRect: window plus margin, monitor-local", () => {
  assert.deepEqual(M.ringRect({ x: 100, y: 50, w: 800, h: 600, fullscreen: false }, DP3, 14),
    { x: 86, y: 36, w: 828, h: 628, inset: false })
})

test("ringRect: clamped to the monitor", () => {
  const r = M.ringRect({ x: -40, y: 1700, w: 400, h: 300, fullscreen: false }, DP3, 14)
  assert.equal(r.x, 0)
  assert.equal(r.y, 1686)
  assert.equal(r.x + r.w, 374)
  assert.equal(r.y + r.h, 1728)
  assert.equal(r.inset, false)
})

test("ringRect: a window filling the monitor is drawn inset", () => {
  assert.deepEqual(M.ringRect({ x: 0, y: 0, w: 3072, h: 1728, fullscreen: true }, DP3, 14),
    { x: 0, y: 0, w: 3072, h: 1728, inset: true })
  assert.deepEqual(M.ringRect({ x: 3072, y: 0, w: 1920, h: 1080, fullscreen: false }, HDMI, 14),
    { x: 0, y: 0, w: 1920, h: 1080, inset: true })
})

test("ringRect: coordinates are local to the second monitor", () => {
  assert.deepEqual(M.ringRect({ x: 3200, y: 100, w: 600, h: 400, fullscreen: false }, HDMI, 14),
    { x: 114, y: 86, w: 628, h: 428, inset: false })
})

test("pickMonitor: the monitor holding the window centre", () => {
  assert.equal(M.pickMonitor({ x: 3200, y: 100, w: 600, h: 400 }, [DP3, HDMI]), "HDMI-A-1")
  assert.equal(M.pickMonitor({ x: 2900, y: 100, w: 300, h: 400 }, [DP3, HDMI]), "DP-3")
  assert.equal(M.pickMonitor({ x: 9000, y: 9000, w: 10, h: 10 }, [DP3, HDMI]), "")
})
