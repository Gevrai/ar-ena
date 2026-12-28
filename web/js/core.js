// The Blood tracker (wasm/track.wasm). Contract: docs/plan.md. This file only moves bytes.

const URL_WASM = new URL('../wasm/track.wasm', import.meta.url);

export class Core {
  static async load() {
    const r = await fetch(URL_WASM);
    if (!r.ok) throw new Error('The tracking part (track.wasm) is missing on this server.');
    const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
    return new Core(instance.exports);
  }

  constructor(x) {
    this.x = x;
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    this.outPtr = this.alloc(32 * 4);
    this.viewPtr = this.alloc(16 * 4);
    this.grayPtr = 0;
    this.graySize = 0;
    this.open();
  }

  open() {
    this.h = this.x.trk_open();
    if (!this.h) throw new Error('The tracking part could not start.');
  }

  reset() { this.x.trk_close(this.h); this.open(); }

  alloc(n) {
    const p = this.x.blood_alloc(n, 16) >>> 0;
    if (!p) throw new Error('Out of memory in the tracking part.');
    return p;
  }

  // Views are made anew on each use: the memory may have grown, which makes old views invalid.
  floats(ptr, n) { return new Float32Array(this.x.memory.buffer, ptr, n); }

  // Where to write the grey picture before frame().
  gray(size) {
    if (size > this.graySize) {
      if (this.grayPtr) this.x.blood_free(this.grayPtr, this.graySize);
      this.grayPtr = this.alloc(size);
      this.graySize = size;
    }
    return new Uint8Array(this.x.memory.buffer, this.grayPtr, size);
  }

  // Returns {found, out}; out is a copy of the 32 values.
  frame(w, h, k, tag, t) {
    const found = this.x.trk_frame(this.h, this.grayPtr, w * h, w, h, k.fx, k.fy, k.cx, k.cy, tag, t, this.outPtr, 32);
    return { found: found === 1, out: this.floats(this.outPtr, 32).slice() };
  }

  imu(t, s) { this.x.trk_imu(this.h, t, s[0], s[1], s[2], s[3], s[4], s[5]); }

  // Returns {state, view}; view is null when state is 0.
  pose(t) {
    const state = this.x.trk_pose(this.h, t, this.viewPtr, 16);
    return { state, view: state ? this.floats(this.viewPtr, 16).slice() : null };
  }

  place(view, t) {
    this.floats(this.viewPtr, 16).set(view);
    this.x.trk_place(this.h, this.viewPtr, 16, t);
  }

  tagBits(id) { return this.x.trk_tag_bits(id) >>> 0; }
}
