// The Blood tracker (wasm/track.wasm). Contract: docs/plan.md. This file only moves bytes.

const URL_WASM = new URL('../wasm/track.wasm', import.meta.url);

// Numbers for trk_hint and trk_value. SMEARED as a hint: 1 to follow a tracker blurred by fast moves.
export const DELAY = 0, SMEARED = 1;
const DELAY_ERROR = 1;
const READINGS = 7 * 40; // values of the compass that go in at once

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
    this.readingsPtr = this.alloc(READINGS * 4);
    this.grayPtr = 0;
    this.graySize = 0;
    this.hints = {};
    this.open();
  }

  open() {
    this.h = this.x.trk_open();
    if (!this.h) throw new Error('The tracking part could not start.');
    for (const what in this.hints) this.hint(+what, this.hints[what]);
  }

  // Starts afresh; what was hinted stays, and so does a delay found meanwhile.
  reset() {
    const late = this.delay();
    if (SMEARED in this.hints && late !== null) this.hints[DELAY] = late;
    this.x.trk_close(this.h);
    this.open();
  }

  hint(what, value) {
    this.hints[what] = value;
    if (this.x.trk_hint) this.x.trk_hint(this.h, what, value);
  }

  // How much earlier than its time a picture was taken, in ms, or null while that isn't known to 4 ms.
  delay() {
    const x = this.x;
    return x.trk_value && x.trk_value(this.h, DELAY_ERROR) < 4 ? x.trk_value(this.h, DELAY) : null;
  }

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

  // The heading of the table's far side. readings: 7 values each, oldest first (compass.js); angle: of the screen.
  bearing(readings, view, angle) {
    const list = readings.slice(-READINGS);
    this.floats(this.readingsPtr, list.length).set(list);
    this.floats(this.viewPtr, 16).set(view);
    const sure = !!this.x.trk_bearing && this.x.trk_bearing(this.readingsPtr, list.length, this.viewPtr, 16, angle, this.outPtr, 3) === 1, [heading, spread, used] = this.floats(this.outPtr, 3);
    return { sure, heading, spread, used };
  }

  tagBits(id) { return this.x.trk_tag_bits(id) >>> 0; }
}
