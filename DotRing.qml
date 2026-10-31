import QtQuick
import Quickshell
import Quickshell.Wayland
import qs.Commons

// The dot-wave ring on one screen. Visible only on the screen holding the focused window, sized to
// that window plus a margin (or the whole screen for a fullscreen window). It never takes focus or
// clicks. The dots come from shaders/dotwave.frag; if that fails to load, a plain accent outline
// still shows where the text will land.
PanelWindow {
  id: ring

  required property var service

  readonly property var r: service.rect
  readonly property var w: service.win
  readonly property bool here: !!r && !!w && !!screen && service.monitorName === screen.name

  visible: here
  color: "transparent"
  anchors.top: true
  anchors.left: true
  margins.top: here ? r.y : 0
  margins.left: here ? r.x : 0
  implicitWidth: here ? Math.max(1, r.w) : 1
  implicitHeight: here ? Math.max(1, r.h) : 1
  exclusionMode: ExclusionMode.Ignore
  mask: Region {}

  WlrLayershell.namespace: "hex-dotwave"
  WlrLayershell.layer: WlrLayer.Overlay
  WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

  // 0 → 1 while shown, back to 0 during the fade-out.
  property real fadeValue: service.shown ? 1 : 0
  Behavior on fadeValue {
    NumberAnimation { duration: ring.service.shown ? 120 : 200; easing.type: Easing.OutCubic }
  }

  property real clock: 0
  FrameAnimation {
    running: ring.here
    onTriggered: ring.clock += frameTime
  }

  ShaderEffect {
    id: dots
    anchors.fill: parent
    visible: status !== ShaderEffect.Error
    fragmentShader: "shaders/dotwave.frag.qsb"

    property real time: ring.clock
    property real level: ring.service.level
    property real fade: ring.fadeValue
    property real mode: ring.service.mode
    property real pitch: 4
    property real radius: Style.cornerRadius
    property real inset: ring.here && ring.r.inset ? 1 : 0
    property real dpr: ring.screen ? ring.screen.devicePixelRatio : 1
    property vector2d size: Qt.vector2d(width, height)
    property vector4d win: ring.here ? Qt.vector4d(ring.w.x, ring.w.y, ring.w.w, ring.w.h) : Qt.vector4d(0, 0, 0, 0)
    property color accent: Color.accent
    property color idle: Util.alpha(Color.foreground, 0.35)
  }

  // Fallback when the shader cannot load: an accent outline around the window.
  Rectangle {
    visible: dots.status === ShaderEffect.Error && ring.here
    x: ring.here ? ring.w.x : 0
    y: ring.here ? ring.w.y : 0
    width: ring.here ? ring.w.w : 0
    height: ring.here ? ring.w.h : 0
    color: "transparent"
    border.width: 2
    border.color: Color.accent
    radius: Style.cornerRadius
    opacity: ring.fadeValue * (0.4 + 0.6 * ring.service.level)
  }
}
