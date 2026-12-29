#!/bin/sh
# Builds web/wasm/room.wasm: the room for a host's phone.
set -eu
cd "$(dirname "$0")"
[ -f "$HOME/.local/ar-ena-env.sh" ] && . "$HOME/.local/ar-ena-env.sh"
# An iPhone 6s stops at iOS 15, which has no WebAssembly SIMD.
export BLOOD_CPU=-mno-simd128
mkdir -p build ../web/wasm
nice blood build ./wasm --target wasm32-unknown-unknown --emit cdylib -o build/room.wasm
node check.mjs build/room.wasm file same
cp build/room.wasm ../web/wasm/room.wasm
