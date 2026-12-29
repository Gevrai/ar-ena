// Stand-in for wasm/track.wasm with the same exports, for the tests. Runs in the page before its own scripts and
// answers WebAssembly.instantiate. A plain detector: the dark blob with a border, its corners, a homography.
// It has no smoothing and no gyroscope: trk_pose gives the last sighting, and state 2 when that is older than 0.3 s.
(() => {
  const BITS = window.__bits; // the true patterns, so that recordings can be replayed with the real tracker
  const mem = new WebAssembly.Memory({ initial: 200 });
  let top = 1024, view = null, seen = -1e9, hand = false;
  const log = window.__fake = { imu: [], frames: 0, places: 0, last: null, poses: [] };
  const f32 = (p, n) => new Float32Array(mem.buffer, p, n);

  const solve = (A, b) => { // Gauss with pivots
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
    return b;
  };
  // Homography from points (x, z) of the table to pixels.
  const homography = (from, to) => {
    const A = [], b = [];
    from.forEach(([x, y], i) => {
      const [u, v] = to[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(u, v);
    });
    return [...solve(A, b), 1];
  };
  const map = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };

  // Finer corners: where each side's edge crosses the middle grey, a straight line through that, and the crossings.
  const refine = (g, w, q, mid) => {
    const px = (x, y) => { x -= 0.5; y -= 0.5; const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, o = j * w + i;
      return (g[o] * (1 - a) + g[o + 1] * a) * (1 - b) + (g[o + w] * (1 - a) + g[o + w + 1] * a) * b; };
    const lines = q.map((p, i) => {
      const r = q[(i + 1) % 4], l = Math.hypot(r[0] - p[0], r[1] - p[1]), d = [(r[0] - p[0]) / l, (r[1] - p[1]) / l], n = [d[1], -d[0]]; // n: outwards
      let k = 0, s = 0, e = 0, ss = 0, se = 0;
      for (let f = 0.15; f < 0.86; f += 0.02) for (let m = -3; m < 3; m += 0.05) {
        const at = v => px(p[0] + d[0] * f * l + n[0] * v, p[1] + d[1] * f * l + n[1] * v);
        if (at(m) < mid && at(m + 0.05) >= mid) { const S = f * l, E = m + 0.025; k++; s += S; e += E; ss += S * S; se += S * E; break; }
      }
      const b = (k * se - s * e) / (k * ss - s * s) || 0, c = (e - b * s) / (k || 1);
      return [[p[0] + n[0] * c, p[1] + n[1] * c], [d[0] + n[0] * b, d[1] + n[1] * b]];
    });
    return lines.map(([p, d], i) => {
      const [o, e] = lines[(i + 3) % 4], t = ((o[0] - p[0]) * e[1] - (o[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]);
      return [p[0] + d[0] * t, p[1] + d[1] * t];
    });
  };

  const detect = (g, w, h, fx, fy, cx, cy, tag) => {
    let lo = 255, hi = 0;
    for (let i = 0; i < g.length; i += 7) { if (g[i] < lo) lo = g[i]; if (g[i] > hi) hi = g[i]; }
    if (hi - lo < 60) return null;
    const cut = lo + (hi - lo) * 0.25, mark = new Uint8Array(w * h), stack = [];
    for (let s = 0; s < g.length; s++) {
      if (mark[s] || g[s] >= cut) continue;
      const blob = [];
      mark[s] = 1; stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % w;
        blob.push(i);
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < g.length && !mark[j] && g[j] < cut) { mark[j] = 1; stack.push(j); }
      }
      if (blob.length < 200) continue;
      // Corners: farthest from the middle, farthest from that one, then farthest to each side of the diagonal.
      const pts = blob.map(i => [i % w + 0.5, Math.floor(i / w) + 0.5]);
      const far = f => pts.reduce((b, p) => (f(p) > f(b) ? p : b));
      const m = [0, 1].map(k => pts.reduce((n, p) => n + p[k], 0) / pts.length);
      const a = far(p => Math.hypot(p[0] - m[0], p[1] - m[1])), c = far(p => Math.hypot(p[0] - a[0], p[1] - a[1]));
      const side = p => (c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]);
      const q = refine(g, w, [a, far(p => -side(p)), c, far(side)], (lo + hi) / 2); // clockwise as seen in a picture that is not mirrored
      const e = tag / 2, table = [[-e, -e], [e, -e], [e, e], [-e, e]];
      for (let turn = 0; turn < 4; turn++) {
        const img = table.map((_, i) => q[(i + turn) % 4]), H = homography(table, img);
        let bits = 0;
        for (let i = 0; i < 16; i++) {
          const [u, v] = map(H, ((i % 4) - 1.5) * tag / 6, ((i >> 2) - 1.5) * tag / 6);
          bits = bits * 2 + (g[Math.floor(v) * w + Math.floor(u)] > (lo + hi) / 2 ? 1 : 0);
        }
        const id = BITS.indexOf(bits);
        if (id < 0) continue;
        // Table axes x and z in the camera, from the homography. The picture's y goes down, the camera's up.
        const col = k => [(H[k] - cx * H[6 + k]) / fx, -(H[3 + k] - cy * H[6 + k]) / fy, -H[6 + k]];
        let X = col(0), Z = col(1), T = col(2), s = 2 / (Math.hypot(...X) + Math.hypot(...Z));
        if (T[2] * s > 0) s = -s;
        [X, Z, T] = [X, Z, T].map(v => v.map(n => n * s));
        const cross = (p, r) => [p[1] * r[2] - p[2] * r[1], p[2] * r[0] - p[0] * r[2], p[0] * r[1] - p[1] * r[0]];
        const unit = v => v.map(n => n / Math.hypot(...v));
        X = unit(X);
        const Y = unit(cross(Z, X));
        Z = cross(X, Y);
        return { id, img, view: [...X, 0, ...Y, 0, ...Z, 0, ...T, 1] };
      }
    }
    return null;
  };

  const exports = {
    memory: mem,
    blood_alloc: n => { const p = top; top += (n + 31) & ~15; return p; },
    blood_free: () => {},
    trk_open: () => { view = null; seen = -1e9; hand = false; return 7n; },
    trk_close: h => { if (h !== 7n) throw new Error('wrong handle'); },
    trk_tag_bits: id => BITS[id] || 0,
    trk_imu: (h, t, ...s) => { if (h !== 7n || s.length !== 6) throw new Error('trk_imu'); log.imu.push([t, ...s]); if (log.imu.length > 200) log.imu.shift(); },
    trk_frame: (h, p, len, w, hh, fx, fy, cx, cy, tag, t, out, n) => {
      if (h !== 7n || len !== w * hh || n !== 32) throw new Error('trk_frame');
      log.frames++;
      log.last = { w, h: hh, fx, fy, cx, cy, tag, t };
      const g = new Uint8Array(mem.buffer, p, len), o = f32(out, 32), r = detect(g, w, hh, fx, fy, cx, cy, tag);
      o.fill(0);
      o[10] = g.reduce((a, b) => a + b, 0) / len;
      if (!r) return 0;
      o[0] = r.id; r.img.forEach(([u, v], i) => { o[1 + 2 * i] = u; o[2 + 2 * i] = v; });
      o[9] = 0.4; o[12] = 150; o[13] = 1;
      o.set(r.view, 16);
      view = r.view; seen = t; hand = false;
      return 1;
    },
    trk_pose: (h, t, out, n) => {
      if (h !== 7n || n !== 16) throw new Error('trk_pose');
      if (!view || (!hand && t - seen > 5000)) return 0;
      f32(out, 16).set(view);
      log.poses.push({ w: log.last && log.last.w, view: Array.from(view) });
      if (log.poses.length > 500) log.poses.shift();
      return t - seen < 300 ? 1 : 2;
    },
    trk_place: (h, p, n) => { if (h !== 7n || n !== 16) throw new Error('trk_place'); view = Array.from(f32(p, 16)); hand = true; log.places++; },
  };
  log.view = () => view;
  WebAssembly.instantiate = async () => ({ instance: { exports } });
})();
