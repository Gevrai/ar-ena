// Hides the tracker in a recording for a while and compares where it is shown with where it is.
//   node track/hide.mjs recording.arr web/wasm/track.wasm [other.wasm ...]
// The recordings are pictures of somebody's home: they stay out of the repository.
// Where it is comes from the first build, from a fresh search in each picture: only pictures with a sharp tracker count.
import { readFileSync } from 'node:fs';

const [, , file, ...builds] = process.argv;
const b = readFileSync(file), head = JSON.parse(b.toString('utf8', 8, 8 + b.readUInt32LE(4))), list = [];
for (let at = 8 + b.readUInt32LE(4); at + 13 <= b.length;) {
  const n = b.readUInt32LE(at + 9);
  list.push({ kind: b[at], t: b.readDoubleLE(at + 1), data: b.subarray(at + 13, at + 13 + n) });
  at += 13 + n;
}
const { width: w, height: h, fx, cx, cy, tag_m } = head, pictures = list.filter(r => r.kind === 1);
const at = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))].toFixed(1).padStart(6) : '     -';

function load(path) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path)), {}).exports;
  e.__wasm_call_ctors?.();
  const gray = e.blood_alloc(w * h, 16) >>> 0, out = e.blood_alloc(128, 16) >>> 0, pose = e.blood_alloc(64, 16) >>> 0;
  return {
    open() { const k = e.trk_open(); e.trk_hint?.(k, 1, 1); return k; },
    close: k => e.trk_close(k),
    feel: (k, r) => e.trk_imu(k, r.t, ...[0, 4, 8, 12, 16, 20].map(i => r.data.readFloatLE(i))),
    // The middle of the tracker in the picture, or null.
    see(k, r) {
      new Uint8Array(e.memory.buffer, gray, w * h).set(r.data.subarray(4));
      if (!e.trk_frame(k, gray, w * h, w, h, fx, fx, cx, cy, tag_m, r.t, out, 32)) return null;
      const o = new Float32Array(e.memory.buffer, out, 32);
      return [(o[1] + o[3] + o[5] + o[7]) / 4, (o[2] + o[4] + o[6] + o[8]) / 4];
    },
    shown(k, t) {
      if (!e.trk_pose(k, t, pose, 16)) return null;
      const m = new Float32Array(e.memory.buffer, pose, 16), s = tag_m / 2, c = [0, 0];
      for (const [x, z] of [[-s, -s], [s, -s], [s, s], [-s, s]]) {
        const p = [0, 1, 2].map(j => m[j] * x + m[8 + j] * z + m[12 + j]);
        if (p[2] > -0.03) return null;
        c[0] += (cx - fx * p[0] / p[2]) / 4;
        c[1] += (cy + fx * p[1] / p[2]) / 4;
      }
      return c;
    },
  };
}

const first = load(builds[0]);
const truth = pictures.map(r => { const k = first.open(), c = first.see(k, r); first.close(k); return c; });
console.log(`${pictures.length} pictures, ${truth.filter(Boolean).length} with a sharp tracker; errors in pixels, median and 95%`);
for (const path of builds) {
  const core = load(path);
  let line = '';
  for (const hide of [0, 3, 6, 12]) {
    const errors = [[], []];
    let found = 0;
    for (let phase = 0; phase < (hide ? hide + 6 : 1); phase++) {
      const k = core.open();
      let i = -1;
      for (const r of list) {
        if (r.kind === 2) core.feel(k, r);
        if (r.kind !== 1) continue;
        const n = (++i + phase) % (hide + 6) - 6, hidden = hide > 0 && n >= 0;
        if (!hidden && core.see(k, r)) found++;
        // Only where the last picture before hiding showed it.
        if (!hidden || !truth[i] || !truth[i - n - 1]) continue;
        const c = core.shown(k, r.t);
        for (const a of [0, 1]) errors[a].push(c ? Math.abs(c[a] - truth[i][a]) : w);
      }
      core.close(k);
    }
    line += hide ? ` | ${hide} hidden: sideways ${at(errors[0], 0.5)}${at(errors[0], 0.95)} up/down ${at(errors[1], 0.5)}${at(errors[1], 0.95)}` : `found ${found}`;
  }
  console.log(`${path}\n  ${line}`);
}
