#!/usr/bin/env bash
# Builds shaders/dotwave.frag into a temp dir and checks the compiled .qsb carries the uniforms
# DotRing.qml binds by name, plus a desktop GLSL variant. Skips when qsb is not installed.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd) || exit 1
QSB=${QSB:-/usr/lib/qt6/bin/qsb}
if [ ! -x "$QSB" ]; then echo "SKIP: qsb not installed (qt6-shadertools)"; exit 0; fi
TMP=$(mktemp -d) || exit 1
trap 'find "${TMP:?}" -mindepth 1 -delete; rmdir "$TMP"' EXIT
"$ROOT/scripts/build-shader.sh" "$TMP" || { echo "shader: build failed"; exit 1; }
out="$TMP/dotwave.frag.qsb"
[ -s "$out" ] || { echo "shader: $out missing"; exit 1; }
dump=$("$QSB" --dump "$out") || { echo "shader: qsb --dump failed"; exit 1; }
status=0
for u in time level fade mode pitch radius inset dpr size win accent idle qt_Opacity; do
  grep -qw "$u" <<<"$dump" || { echo "shader: uniform '$u' missing"; status=1; }
done
grep -q "GLSL.*150" <<<"$dump" || { echo "shader: no GLSL 150 variant"; status=1; }
# ShaderEffect hands colours over premultiplied: scaling rgb by alpha again darkens them.
if grep -q "col.rgb \* a" "$ROOT/shaders/dotwave.frag"; then echo "shader: colours premultiplied twice"; status=1; fi
# The committed .qsb must match the source it was built from.
cmp -s "$out" "$ROOT/shaders/dotwave.frag.qsb" || { echo "shader: shaders/dotwave.frag.qsb is stale; run scripts/build-shader.sh"; status=1; }
[ $status -eq 0 ] && echo "shader: ok"
exit $status
