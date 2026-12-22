"use strict"
// The status poller: the command Service.qml runs, against a fake `hex` on PATH, read the way
// Service.qml reads it (a non-zero exit is no state). Nothing here can reach the real Hex.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

const ROOT = path.join(__dirname, "..")
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8")
const M = (() => {
  const mod = { exports: {} }
  new Function("module", read("DotwaveModel.js").replace(/^\.pragma library\s*$/m, ""))(mod)
  return mod.exports
})()

const LIMIT = 64 * 1024
const V3 = '{"desktop":{"activity":{"state":"dictating"}}}'
const V4 = '{"version":4,"capture":{"state":"recording","recording":"dictation"}}'

// Runs the poller's command with `body` as the fake hex (a sh script; $DIR is its own directory).
function poll(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hex-poller-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  if (body !== null) fs.writeFileSync(path.join(dir, "hex"), "#!/bin/sh\n" + body + "\n", { mode: 0o755 })
  const [cmd, ...args] = M.statusCommand()
  const began = Date.now()
  const r = spawnSync(cmd, args, {
    env: { PATH: dir + ":/usr/bin:/bin", DIR: dir }, timeout: 8000, killSignal: "SIGKILL", maxBuffer: 1 << 20,
  })
  return {
    dir, ms: Date.now() - began, bytes: r.stdout.length,
    state: r.status === 0 ? M.statusState(r.stdout.toString()) : null,
  }
}

// A killed process stays as a zombie (Z) until its parent reaps it, which PID 1 in a CI container may not do.
function alive(pid) {
  try { return !/^\d+ \(.*\) Z/s.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8")) } catch (e) { return false }
}

test("poller: reads a Hex that needs --json", (t) => {
  assert.equal(poll(t, `[ "$2" = --json ] || { echo "Hex (plain text)"; exit 0; }\necho '${V4}'`).state, "dictating")
})

test("poller: reads a Hex that rejects --json", (t) => {
  assert.equal(poll(t, `[ $# -eq 1 ] || { echo "unexpected argument" >&2; exit 2; }\necho '${V3}'`).state, "dictating")
})

test("poller: a missing or failing hex is no state, whatever it printed", (t) => {
  assert.equal(poll(t, null).state, null)
  assert.equal(poll(t, "exit 1").state, null)
  assert.equal(poll(t, `[ $# -eq 1 ] || echo '${V3}'\nexit 1`).state, null)
})

test("poller: an endless reply is cut at 64 KiB and is no state", (t) => {
  const r = poll(t, `printf '%s' '${V3}'\nexec tr '\\0' ' ' < /dev/zero`)
  assert.ok(r.bytes <= LIMIT + 1, `read ${r.bytes} bytes`)
  assert.equal(r.state, null)
})

test("poller: a reply over 64 KiB is no state, even when its start is valid", (t) => {
  assert.equal(poll(t, `printf '%s%70000s' '${V3}' ''`).state, null)
})

test("poller: a reply just under 64 KiB is still read", (t) => {
  assert.equal(poll(t, `printf '%s%65000s' '${V3}' ''`).state, "dictating")
})

test("poller: a hung hex is no state within 5 s", (t) => {
  const r = poll(t, "exec sleep 10")
  assert.equal(r.state, null)
  assert.ok(r.ms < 5000, `took ${r.ms} ms`)
})

test("poller: a hung hex that ignores SIGTERM is killed within 5 s", (t) => {
  const r = poll(t, `trap '' TERM\necho $$ >> "$DIR/pids"\nsleep 10`)
  assert.equal(r.state, null)
  assert.ok(r.ms < 5000, `took ${r.ms} ms`)
  const pids = fs.readFileSync(path.join(r.dir, "pids"), "utf8").trim().split("\n").map(Number)
  assert.equal(pids.length, 2, "both forms were tried")
  assert.deepEqual(pids.filter(alive), [])
})

test("statusState: a reply over the limit is no state, even when it parses", () => {
  assert.equal(M.statusState(V3 + " ".repeat(LIMIT)), null)
})

test("statusState: a reply cut short is no state", () => {
  assert.equal(M.statusState(V4.slice(0, -1)), null)
})

// Any program running as the user can call the IPC target, so it must not choose what gets executed.
test("IPC: no function takes an argument, and nothing but the model chooses the program", () => {
  const qml = read("Service.qml")
  const handler = qml.match(/^  IpcHandler \{\n([\s\S]*?)^  \}/m)[1]
  const functions = [...handler.matchAll(/function\s+(\w+)\s*\(([^)]*)\)/g)]
  assert.ok(functions.some((f) => f[1] === "start"), "found the IPC functions")
  assert.deepEqual(functions.filter((f) => f[2].trim() !== "").map((f) => f[0]), [])

  assert.deepEqual([...qml.matchAll(/\bcommand\s*[:=]\s*(.*)/g)].map((m) => m[1]), ["Model.statusCommand()"])
  assert.doesNotMatch(qml, /\b(execDetached|startDetached|exec)\s*\(/)
  assert.deepEqual(M.statusCommand("/elsewhere/hex"), M.statusCommand())
})
