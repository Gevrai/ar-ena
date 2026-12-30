// Measurements for the overlay and the test server, and the ARR1 recorder.
import { median, quatOf } from './mat.js';

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// Jitter: how much the drawn arena trembles while the phone is nearly still. Over one second of drawn poses we take
// the table's position and rotation as the camera sees it, subtract the straight line through them (slow drift of the
// hand), and give the root mean square of what remains. Only when the phone turned less than 3 degrees per second on
// average and the table moved less than 3 cm in that second; otherwise there is no value.
// A hand still trembles a little: for clean numbers lean the phone on something.
export const jitter = (poses, turnRate) => {
  if (poses.length < 5 || turnRate > 3 * Math.PI / 180) return null;
  const q0 = quatOf(poses[0].view);
  const rows = poses.map(({ t, view }) => {
    const q = quatOf(view), s = q0[0] * q[0] + q0[1] * q[1] + q0[2] * q[2] + q0[3] * q[3] < 0 ? -1 : 1;
    // Small rotation from the first pose, as a vector: twice the vector part of q * conjugate(q0).
    const [x, y, z, w] = q, [a, b, c, d] = [-q0[0], -q0[1], -q0[2], q0[3]];
    return [t, view[12], view[13], view[14], 2 * s * (w * a + x * d + y * c - z * b),
      2 * s * (w * b - x * c + y * d + z * a), 2 * s * (w * c + x * b - y * a + z * d)];
  });
  const n = rows.length, mean = i => rows.reduce((m, r) => m + r[i], 0) / n;
  const tm = mean(0), tt = rows.reduce((m, r) => m + (r[0] - tm) ** 2, 0) || 1;
  const rest = [0, 0];
  let moved = 0;
  for (let i = 1; i < 7; i++) {
    const m = mean(i), slope = rows.reduce((v, r) => v + (r[0] - tm) * (r[i] - m), 0) / tt;
    for (const r of rows) rest[i < 4 ? 0 : 1] += (r[i] - m - slope * (r[0] - tm)) ** 2 / n;
    if (i < 4) moved += (slope * (rows[n - 1][0] - rows[0][0])) ** 2;
  }
  if (Math.sqrt(moved) > 0.03) return null;
  return { mm: Math.sqrt(rest[0]) * 1000, deg: Math.sqrt(rest[1]) * 180 / Math.PI };
};

export class Stats {
  constructor() { this.lastFound = performance.now(); this.clear(); }

  clear() {
    this.since = performance.now();
    this.frames = 0; this.ms = []; this.reads = []; this.found = 0; this.reproj = []; this.poses = []; this.turn = 0; this.imus = 0;
    this.lostMax = 0;
  }

  imu(s) { this.imus++; this.turn += Math.hypot(s[0], s[1], s[2]); }

  // ms: time in the tracking part; read: time to get the grey picture for it.
  detected(found, out, ms, read, w, h) {
    const now = performance.now();
    this.ms.push(ms);
    this.reads.push(read);
    this.lostMax = Math.max(this.lostMax, now - this.lastFound);
    if (found) { this.found++; this.id = out[0]; this.lastFound = now; this.reproj.push(out[9]); }
    this.out = out; this.w = w; this.h = h;
  }

  drawn(t, state, view) {
    this.frames++;
    this.state = state;
    this.view = view;
    if (view && state === 1) this.poses.push({ t, view }); else this.poses = [];
  }

  // The metrics since the last call, under the names of the contract. Missing ones are left out.
  take(extra) {
    const now = performance.now(), s = (now - this.since) / 1000, m = { ...extra };
    m.fps = this.frames / s;
    m.imu_hz = this.imus / s;
    m.pose_state = this.state || 0;
    m.lost_ms_max = Math.max(this.lostMax, now - this.lastFound);
    if (this.ms.length) {
      m.detect_ms_p50 = median(this.ms); m.detect_ms_p95 = pct(this.ms, 0.95); m.read_ms_p50 = median(this.reads);
      m.found_ratio = this.found / this.ms.length;
      m.brightness = this.out[10]; m.saturated = this.out[11];
      m.frame_w = this.w; m.frame_h = this.h;
    }
    if (this.reproj.length) { m.reproj_px = median(this.reproj); m.contrast = this.out[12]; m.tag_seen_id = this.id; }
    if (this.view && this.state) m.distance_m = Math.hypot(this.view[12], this.view[13], this.view[14]);
    const j = jitter(this.poses, this.imus ? this.turn / this.imus : 0);
    if (j) { m.jitter_mm = j.mm; m.jitter_deg = j.deg; }
    this.clear();
    return m;
  }
}

const LIMIT = 60e6; // the server takes 64 MB

// 10 seconds of grey frames and motion data. Full pictures at 30 fps would not fit, so every n-th frame is kept.
export class Recorder {
  constructor(seconds = 10) { this.parts = []; this.bytes = 0; this.until = performance.now() + seconds * 1000; this.seconds = seconds; this.seen = 0; }

  record(kind, t, payload) {
    const head = new DataView(new ArrayBuffer(13));
    head.setUint8(0, kind); head.setFloat64(1, t, true); head.setUint32(9, payload.byteLength, true);
    this.parts.push(head.buffer, payload);
    this.bytes += 13 + payload.byteLength;
  }

  // Returns whether this frame was kept.
  frame(t, gray, w, h, fps) {
    const every = Math.max(1, Math.ceil(w * h * fps * this.seconds / LIMIT));
    if (this.seen++ % every || this.bytes + w * h > LIMIT) return false;
    const p = new Uint8Array(4 + w * h);
    new DataView(p.buffer).setUint16(0, w, true);
    new DataView(p.buffer).setUint16(2, h, true);
    p.set(gray, 4);
    this.record(1, t, p.buffer);
    return true;
  }

  // WebXR: where the camera was in XR space when it took the frame with the same time.
  pose(t, m) {
    const v = new DataView(new ArrayBuffer(64));
    m.forEach((x, i) => v.setFloat32(i * 4, x, true));
    this.record(3, t, v.buffer);
  }

  imu(t, s) {
    const v = new DataView(new ArrayBuffer(24));
    s.forEach((x, i) => v.setFloat32(i * 4, x, true));
    this.record(2, t, v.buffer);
  }

  blob(header) {
    const json = new TextEncoder().encode(JSON.stringify(header)), len = new DataView(new ArrayBuffer(4));
    len.setUint32(0, json.length, true);
    return new Blob(['ARR1', len.buffer, json, ...this.parts], { type: 'application/octet-stream' });
  }
}
