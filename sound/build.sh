#!/bin/sh
# Builds web/wasm/sound.wasm.
set -eu
cd "$(dirname "$0")"
[ -f "$HOME/.local/ar-ena-env.sh" ] && . "$HOME/.local/ar-ena-env.sh"
# Safari 15 has no WebAssembly SIMD. Built for size: it runs for some milliseconds in a worker, and is loaded by phones.
export BLOOD_CPU=-mno-simd128
mkdir -p build ../web/wasm
nice blood build ./wasm --target wasm32-unknown-unknown --emit cdylib --opt z -o build/sound.wasm
node check-wasm.mjs build/sound.wasm
cp build/sound.wasm ../web/wasm/sound.wasm
