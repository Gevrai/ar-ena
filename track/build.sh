#!/bin/sh
# Builds web/wasm/track.wasm, and track/build/sim.wasm for bench.mjs.
set -eu
cd "$(dirname "$0")"
[ -f "$HOME/.local/ar-ena-env.sh" ] && . "$HOME/.local/ar-ena-env.sh"
# An iPhone 6s stops at iOS 15, which has no WebAssembly SIMD.
export BLOOD_CPU=-mno-simd128
mkdir -p build ../web/wasm
nice blood build track --target wasm32-unknown-unknown --emit cdylib -o build/track.wasm
nice blood build sim --target wasm32-unknown-unknown --emit cdylib -o build/sim.wasm
cp build/track.wasm ../web/wasm/track.wasm
node check-wasm.mjs ../web/wasm/track.wasm
