import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Services.Pipewire
import "DotwaveModel.js" as Model

// stewartjarod.hex service: shows the dot-wave ring around the focused window while Hex dictates.
// `hex-fx` (bin/hex-fx) sends start / stop / cancel over IPC; from there the service follows
// `hex status` until Hex is done, reads the microphone level from PipeWire and tracks the focused
// window through Hyprland. DotRing.qml draws; DotwaveModel.js decides.
Item {
  id: root

  // ---- outputs read by DotRing.qml -----------------------------------------
  property var state: Model.initial()
  readonly property bool shown: Model.visible(state) && state.phase !== "finishing"
  readonly property bool loaded: Model.visible(state)   // keeps the overlay through the fade-out
  readonly property int mode: Model.mode(state)
  property real level: 0
  property var rect: null          // monitor-local {x, y, w, h} or null (the focused window, clamped)
  property var win: null           // the window inside rect: {x, y, w, h}
  property string monitorName: ""

  // ---- hex binary: `useHex(path)` swaps it for tests ------------------------
  property string hexOverride: ""
  readonly property string hexBin: hexOverride !== "" ? hexOverride : "hex"

  function now() { return Date.now() }
  function send(event) { state = Model.step(state, event, now()) }

  // ---- IPC --------------------------------------------------------------------
  IpcHandler {
    target: "stewartjarod.hex"
    function ping(): string { return "ok" }
    function start(): string { root.send({ type: "start" }); root.updateGeometry(); return root.state.phase }
    function stop(): string { root.send({ type: "stop" }); return root.state.phase }
    function cancel(): string { root.send({ type: "cancel" }); return root.state.phase }
    function status(): string {
      return JSON.stringify({ phase: root.state.phase, mode: root.mode, level: root.level,
                              monitor: root.monitorName, rect: root.rect })
    }
    function useHex(path: string): string { root.hexOverride = path; return root.hexBin }
  }

  // ---- follow `hex status` while visible -----------------------------------------
  Timer {
    interval: 150
    repeat: true
    running: root.loaded
    triggeredOnStart: true
    onTriggered: {
      root.send({ type: "tick" })
      if (root.state.phase !== "hidden" && root.state.phase !== "finishing" && !statusProc.running)
        statusProc.running = true
    }
  }

  Process {
    id: statusProc
    // `timeout`: a hung `hex status` must not keep the poller busy forever.
    command: ["timeout", "1", root.hexBin, "status"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var s = null
        try {
          var parsed = JSON.parse(text)
          s = parsed && parsed.desktop && parsed.desktop.activity ? parsed.desktop.activity.state : null
          if (s === undefined) s = null
        } catch (e) {
          s = null
        }
        root.send({ type: "status", state: s })
      }
    }
    onExited: (code) => { if (code !== 0) root.send({ type: "status", state: null }) }
  }

  // ---- microphone level ---------------------------------------------------------
  readonly property var source: Pipewire.defaultAudioSource
  PwObjectTracker { objects: root.source ? [root.source] : [] }
  PwNodePeakMonitor {
    id: peaks
    node: root.source
    enabled: root.loaded && !!root.source
  }
  Timer {
    interval: 16
    repeat: true
    running: root.loaded
    property real last: 0
    onTriggered: {
      var t = root.now()
      var dt = last > 0 ? t - last : interval
      last = t
      var list = peaks.peaks
      var peak = null
      if (root.source && list && list.length > 0) {
        peak = 0
        for (var i = 0; i < list.length; i++) peak = Math.max(peak, list[i])
      }
      root.level = Model.envelope(root.level, peak, dt)
    }
    onRunningChanged: if (!running) last = 0
  }

  // ---- focused window geometry ------------------------------------------------------
  function monitorList() {
    var out = []
    var values = Hyprland.monitors.values
    for (var i = 0; i < values.length; i++) {
      var m = values[i].lastIpcObject
      if (!m || m.name === undefined) continue
      var scale = m.scale || 1
      var rotated = m.transform % 2 === 1
      var w = (rotated ? m.height : m.width) / scale
      var h = (rotated ? m.width : m.height) / scale
      out.push({ name: m.name, x: m.x, y: m.y, w: Math.round(w), h: Math.round(h) })
    }
    return out
  }

  function focusedIpc() {
    var top = Hyprland.activeToplevel
    var clients = []
    var tops = Hyprland.toplevels.values
    for (var i = 0; i < tops.length; i++) clients.push(tops[i].lastIpcObject)
    var visible = []
    var mons = Hyprland.monitors.values
    for (var j = 0; j < mons.length; j++) {
      var m = mons[j].lastIpcObject
      if (m && m.activeWorkspace) visible.push(m.activeWorkspace.id)
    }
    return Model.focusedClient(top ? top.lastIpcObject : null, clients, visible)
  }

  function updateGeometry() {
    var o = focusedIpc()
    if (!o || !o.at || !o.size) { rect = null; win = null; monitorName = ""; return }
    var w = { x: o.at[0], y: o.at[1], w: o.size[0], h: o.size[1], fullscreen: Model.isFullscreen(o) }
    var mons = monitorList()
    var name = Model.pickMonitor(w, mons)
    var mon = null
    for (var i = 0; i < mons.length; i++) if (mons[i].name === name) mon = mons[i]
    if (!mon) { rect = null; win = null; monitorName = ""; return }
    var r = Model.ringRect(w, mon)
    rect = r
    win = Model.winInRing(w, mon, r)
    monitorName = name
  }

  Connections {
    target: Hyprland
    enabled: root.loaded
    function onActiveToplevelChanged() { root.updateGeometry() }
    function onRawEvent(event) {
      var n = event.name
      if (n === "activewindowv2" || n === "movewindowv2" || n === "fullscreen" || n === "changefloatingmode"
          || n === "windowtitlev2" || n === "focusedmonv2" || n === "workspacev2")
        Hyprland.refreshToplevels()
    }
  }
  Connections {
    target: Hyprland.activeToplevel
    enabled: root.loaded
    function onLastIpcObjectChanged() { root.updateGeometry() }
  }
  // Resizes have no Hyprland event; refresh while the ring shows.
  Timer {
    interval: 250
    repeat: true
    running: root.loaded
    onTriggered: { Hyprland.refreshToplevels(); root.updateGeometry() }
  }
  onLoadedChanged: if (loaded) { Hyprland.refreshMonitors(); Hyprland.refreshToplevels(); updateGeometry() }

  // ---- the ring, one window per screen (only the focused window's monitor shows) -----
  LazyLoader {
    active: root.loaded
    Variants {
      model: Quickshell.screens
      DotRing {
        required property var modelData
        screen: modelData
        service: root
      }
    }
  }
}
