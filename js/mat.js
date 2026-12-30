// Matrices are 4x4, column-major, as in the contract. Poses are rigid (rotation and position only).
// Pure functions, tested with numbers in test/run.mjs.

export const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
};

export const invertRigid = m => {
  const [x, y, z] = [m[12], m[13], m[14]];
  return new Float32Array([
    m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0,
    -(m[0] * x + m[1] * y + m[2] * z), -(m[4] * x + m[5] * y + m[6] * z), -(m[8] * x + m[9] * y + m[10] * z), 1]);
};

export const rotY = a => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
};

export const rotZ = a => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

// Projection for a camera image (pixels, origin top left) of which the window {x, y, w, h} fills the screen.
export const projection = (k, win, near = 0.02, far = 20) => new Float32Array([
  2 * k.fx / win.w, 0, 0, 0,
  0, 2 * k.fy / win.h, 0, 0,
  1 - 2 * (k.cx - win.x) / win.w, 2 * (k.cy - win.y) / win.h - 1, (far + near) / (near - far), -1,
  0, 0, 2 * far * near / (near - far), 0]);

// The inverse: intrinsics in pixels of a w x h image that covers the whole view of projection p (WebXR).
export const intrinsics = (p, w, h) => ({
  fx: p[0] * w / 2, fy: p[5] * h / 2, cx: (1 - p[8]) * w / 2, cy: (1 + p[9]) * h / 2,
});

// The part of a w x h image that is visible when it covers a screen of sw x sh without gaps.
export const coverWindow = (w, h, sw, sh) => {
  const s = Math.max(sw / w, sh / h);
  return { x: (w - sw / s) / 2, y: (h - sh / s) / 2, w: sw / s, h: sh / s };
};

// Direction in camera axes of a point on the screen, given in -1..1 with y up.
export const rayOf = (p, x, y) => unit([(x + p[8]) / p[0], (y + p[9]) / p[5], -1]);

// View for an arena placed by hand: at `dist` metres along `dir`, level with gravity, front edge to the player.
export const handView = (dir, dist, up) => {
  const y = unit(up), o = dir.map(v => v * dist), d = dot(o, y);
  let z = o.map((v, i) => -(v - d * y[i]));
  if (Math.hypot(...z) < 0.05 * dist) z = [0, -1, 0].map((v, i) => v + y[1] * y[i]); // looking straight down
  z = unit(z);
  const x = cross(y, z);
  return new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o, 1]);
};

export const quatOf = m => {
  const t = m[0] + m[5] + m[10];
  let q;
  if (t > 0) q = [m[6] - m[9], m[8] - m[2], m[1] - m[4], 1 + t];
  else if (m[0] > m[5] && m[0] > m[10]) q = [1 + m[0] - m[5] - m[10], m[1] + m[4], m[8] + m[2], m[6] - m[9]];
  else if (m[5] > m[10]) q = [m[1] + m[4], 1 + m[5] - m[0] - m[10], m[6] + m[9], m[8] - m[2]];
  else q = [m[8] + m[2], m[6] + m[9], 1 + m[10] - m[0] - m[5], m[1] - m[4]];
  return unit(q);
};

export const poseOf = (q, p) => {
  const [x, y, z, w] = q;
  return new Float32Array([
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p[0], p[1], p[2], 1]);
};

export const median = a => {
  const s = [...a].sort((x, y) => x - y), n = s.length >> 1;
  return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2;
};

const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const angleBetween = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(qdot(a, b))));

// The value in the middle of the weight: half of it lies on each side.
const weightedMedian = (a, w) => {
  const s = a.map((v, i) => [v, w[i]]).sort((x, y) => x[0] - y[0]), half = s.reduce((n, x) => n + x[1], 0) / 2;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    sum += s[i][1];
    if (sum > half * (1 + 1e-9) || i === s.length - 1) return s[i][0];
    if (sum > half * (1 - 1e-9)) return (s[i][0] + s[i + 1][0]) / 2;
  }
};

// Robust weighted mean of several sightings of the same table. Sightings far from the middle one are left out: further
// than 5 mm and 3 times the usual distance, or 2 degrees and 3 times the usual angle. No sighting weighs more than 4
// times the usual one. Returns {pose, used, share}: how many were used, and their part of the weight.
export const averagePoses = (poses, weights = poses.map(() => 1)) => {
  const cap = 4 * median(weights);
  const all = poses.map((m, i) => ({ p: [m[12], m[13], m[14]], q: quatOf(m), w: Math.min(cap, weights[i]) }));
  const middle = (list, of) => weightedMedian(list.map(of), list.map(s => s.w));
  const mid = [0, 1, 2].map(i => middle(all, s => s.p[i]));
  for (const s of all) s.far = Math.hypot(...s.p.map((v, i) => v - mid[i]));
  const maxFar = Math.max(0.005, 3 * middle(all, s => s.far));
  let keep = all.filter(s => s.far <= maxFar);
  if (!keep.length) keep = all;
  let best = null, bestSum = Infinity;
  for (const s of keep) {
    const sum = keep.reduce((n, o) => n + o.w * angleBetween(s.q, o.q), 0);
    if (sum < bestSum) { bestSum = sum; best = s; }
  }
  for (const s of keep) s.turn = angleBetween(s.q, best.q);
  const maxTurn = Math.max(2 * Math.PI / 180, 3 * middle(keep, s => s.turn));
  keep = keep.filter(s => s.turn <= maxTurn);
  const p = [0, 0, 0], q = [0, 0, 0, 0], total = keep.reduce((n, s) => n + s.w, 0);
  for (const s of keep) {
    const sign = qdot(s.q, best.q) < 0 ? -1 : 1;
    s.p.forEach((v, i) => { p[i] += v * s.w / total; });
    s.q.forEach((v, i) => { q[i] += v * s.w * sign; });
  }
  return { pose: poseOf(unit(q), p), used: keep.length, share: total / all.reduce((n, s) => n + s.w, 0) };
};

// How far two poses are apart: metres and radians.
export const apart = (a, b) => ({ far: Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]), turn: angleBetween(quatOf(a), quatOf(b)) });

// The pose the part `s` (0 to 1) of the way from a to b.
export const blend = (a, b, s) => {
  const p = quatOf(a), q = quatOf(b), sign = qdot(p, q) < 0 ? -1 : 1;
  return poseOf(unit(p.map((v, i) => v * (1 - s) + q[i] * s * sign)), [12, 13, 14].map(i => a[i] + (b[i] - a[i]) * s));
};
