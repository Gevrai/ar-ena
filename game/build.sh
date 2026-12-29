#!/bin/sh
# Builds web/wasm/game.wasm.
set -eu
cd "$(dirname "$0")"
[ -f "$HOME/.local/ar-ena-env.sh" ] && . "$HOME/.local/ar-ena-env.sh"
# An iPhone 6s stops at iOS 15, which has no WebAssembly SIMD.
export BLOOD_CPU=-mno-simd128
mkdir -p build ../web/wasm
node check-modes.mjs
nice blood build wasm --target wasm32-unknown-unknown --emit cdylib -o build/game.wasm
node check-wasm.mjs build/game.wasm
cp build/game.wasm ../web/wasm/game.wasm
