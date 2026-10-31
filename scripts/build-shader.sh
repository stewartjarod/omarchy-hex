#!/usr/bin/env bash
# Compiles shaders/*.frag to .qsb (the format ShaderEffect loads), so users need no qt6-shadertools.
#   scripts/build-shader.sh [OUT_DIR]     OUT_DIR defaults to shaders/. QSB overrides the qsb path.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-shaders}
for shader in dotwave; do
  "${QSB:-/usr/lib/qt6/bin/qsb}" --glsl '100 es,120,150' --hlsl 50 --msl 12 \
    -o "$out/$shader.frag.qsb" "shaders/$shader.frag"
done
