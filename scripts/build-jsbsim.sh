#!/usr/bin/env bash
# Builds JSBSim to WebAssembly for eNIX Sim:
#
#   public/jsbsim/jsbsim.mjs   JavaScript loader (ES module)
#   public/jsbsim/jsbsim.wasm  JSBSim + our bridge (native/jsbsim/bridge.cpp)
#   public/jsbsim/jsbsim.data  aircraft data (c172p, its engine and propeller)
#
# The built files are committed, so you only need this to change JSBSim, the bridge or
# the aircraft data (including the c172p tuning in step 3b). Needs the Emscripten SDK (https://emscripten.org/docs/getting_started/),
# CMake, git and a shell (Linux, macOS or WSL):
#
#   source /path/to/emsdk/emsdk_env.sh
#   npm run jsbsim:build
#
# JSBSim is LGPL-2.1. Building from this script with a different JSBSim checkout
# (JSBSIM_DIR=/your/jsbsim) relinks eNIX Sim against your version.
set -euo pipefail

JSBSIM_VERSION="${JSBSIM_VERSION:-v1.3.3}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="$ROOT/.cache"
JSBSIM_DIR="${JSBSIM_DIR:-$CACHE/jsbsim-$JSBSIM_VERSION}"
BUILD="$CACHE/jsbsim-build"
DATA="$CACHE/jsbsim-data"
OUT="$ROOT/public/jsbsim"

command -v emcc >/dev/null || { echo "emcc not found: activate the Emscripten SDK first (source emsdk_env.sh)"; exit 1; }

# 1. Source
if [ ! -d "$JSBSIM_DIR" ]; then
  echo "Downloading JSBSim $JSBSIM_VERSION…"
  git clone --depth 1 --branch "$JSBSIM_VERSION" https://github.com/JSBSim-Team/jsbsim.git "$JSBSIM_DIR"
fi

# 2. JSBSim as a static WebAssembly library. Native wasm exceptions let JSBSim's
#    errors (bad trim, bad file) be caught instead of aborting.
FLAGS="-O3 -fwasm-exceptions"
emcmake cmake -S "$JSBSIM_DIR" -B "$BUILD" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_PYTHON_MODULE=OFF -DBUILD_DOCS=OFF \
  -DCMAKE_CXX_FLAGS="$FLAGS" -DCMAKE_C_FLAGS="-O3" >/dev/null
emmake make -C "$BUILD" -j"$(nproc 2>/dev/null || echo 4)" libJSBSim

# 3. Only the aircraft data the sim uses, to keep the download small.
rm -rf "$DATA"
mkdir -p "$DATA/aircraft/c172p" "$DATA/engine" "$DATA/systems"
cp "$JSBSIM_DIR/aircraft/c172p/c172p.xml" "$DATA/aircraft/c172p/"
cp "$JSBSIM_DIR/engine/eng_io320.xml" "$JSBSIM_DIR/engine/prop_75in2f.xml" "$DATA/engine/"

# 3b. eNIX Sim tuning of the c172p against the Cessna 172P Pilot's Operating Handbook
#     (2,400 lb, sea level, standard day). The stock model is too slick and its propeller
#     absorbs too little power: 2,540 static RPM, 870 fpm climb and 138 kt level at 2,936 RPM
#     (handbook: 2,300-2,420 RPM, about 700 fpm, 123 kt).
#     These copies are changed, never the JSBSim checkout. See docs/flight-model-tuning.md.
#
#     - Zero-lift drag CDo 0.027 → 0.052. This one number stands for all the drag the model
#       leaves out (struts, fixed gear, cooling air, antennas, rivets), so it sits above a
#       textbook clean-wing value.
#     - Propeller power coefficient ×1.16 and thrust coefficient ×1.20 (JSBSim's documented
#       cp_factor / ct_factor), so static RPM, takeoff roll and climb match the handbook.
tune() { # file, from, to: replace exactly once or stop the build
  grep -qF -- "$2" "$1" || { echo "tuning: '$2' not found in $1 (JSBSim data changed?)"; exit 1; }
  local tmp; tmp="$(mktemp)"
  awk -v from="$2" -v to="$3" 'BEGIN{done=0} { if (!done) { i = index($0, from); if (i) { $0 = substr($0, 1, i-1) to substr($0, i+length(from)); done=1 } } print }' "$1" > "$tmp"
  mv "$tmp" "$1"
}
tune "$DATA/aircraft/c172p/c172p.xml" "<value>0.027</value>" "<value>0.052</value> <!-- eNIX Sim: was 0.027 -->"
tune "$DATA/engine/prop_75in2f.xml" "<numblades> 2 </numblades>" \
  "<numblades> 2 </numblades> <cp_factor> 1.16 </cp_factor> <ct_factor> 1.20 </ct_factor> <!-- eNIX Sim tuning -->"

# 4. Link the bridge.
mkdir -p "$OUT"
em++ $FLAGS -std=c++17 \
  -I"$JSBSIM_DIR/src" -I"$BUILD/src" \
  "$ROOT/native/jsbsim/bridge.cpp" "$BUILD/src/libJSBSim.a" \
  -lembind \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createJSBSim \
  -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 \
  -sFILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS \
  --preload-file "$DATA@/jsbsim" \
  -o "$OUT/jsbsim.mjs"

cp "$JSBSIM_DIR/COPYING" "$OUT/JSBSIM-LICENSE.txt"
echo "JSBSim $JSBSIM_VERSION" > "$OUT/VERSION"
ls -la "$OUT"
