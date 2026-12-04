#!/usr/bin/env bash
# Builds JSBSim to WebAssembly for eNIX Sim:
#
#   public/jsbsim/jsbsim.mjs   JavaScript loader (ES module)
#   public/jsbsim/jsbsim.wasm  JSBSim + our bridge (native/jsbsim/bridge.cpp)
#   public/jsbsim/jsbsim.data  aircraft data (c172p, its engine and propeller)
#
# The built files are committed, so you only need this to change JSBSim, the bridge or
# the aircraft data. Needs the Emscripten SDK (https://emscripten.org/docs/getting_started/),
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

# 4. Link the bridge.
mkdir -p "$OUT"
em++ $FLAGS -std=c++17 \
  -I"$JSBSIM_DIR/src" -I"$BUILD/src" \
  "$ROOT/native/jsbsim/bridge.cpp" "$BUILD/src/libJSBSim.a" \
  -lembind \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createJSBSim \
  -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 \
  -sFILESYSTEM=1 \
  --preload-file "$DATA@/jsbsim" \
  -o "$OUT/jsbsim.mjs"

cp "$JSBSIM_DIR/COPYING" "$OUT/JSBSIM-LICENSE.txt"
echo "JSBSim $JSBSIM_VERSION" > "$OUT/VERSION"
ls -la "$OUT"
