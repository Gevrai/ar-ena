#!/bin/sh
# Builds web/wasm/look.wasm.
set -eu
cd "$(dirname "$0")"
[ -f "$HOME/.local/ar-ena-env.sh" ] && . "$HOME/.local/ar-ena-env.sh"
# Safari 15 has no WebAssembly SIMD. Built for size: it runs for some milliseconds in a worker, and is loaded by phones.
export BLOOD_CPU=-mno-simd128
mkdir -p build ../web/wasm
nice blood build ./wasm --target wasm32-unknown-unknown --emit cdylib --opt z -o build/look.wasm
node check-wasm.mjs build/look.wasm
cp build/look.wasm ../web/wasm/look.wasm
