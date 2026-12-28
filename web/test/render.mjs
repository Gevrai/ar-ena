// Pictures of the tracker lying on a table, from a known camera pose.

// Grey picture, first row on top. view: table to camera (contract). Also injected into pages, so it uses nothing else.
export function renderTag(view, k, w, h, bits, tag) {
  const g = new Uint8Array(w * h), inv = (v, c) => view[c] * v[0] + view[c + 1] * v[1] + view[c + 2] * v[2];
  const T = [view[12], view[13], view[14]], eye = [-inv(T, 0), -inv(T, 4), -inv(T, 8)], m = tag / 6, S = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let s = 0; s < S * S; s++) {
      const d = [(x + (s % S + 0.5) / S - k.cx) / k.fx, -(y + (Math.floor(s / S) + 0.5) / S - k.cy) / k.fy, -1];
      const dir = [inv(d, 0), inv(d, 4), inv(d, 8)], a = -eye[1] / dir[1];
      let v = 110;
      if (dir[1] < 0) {
        const c = Math.floor((eye[0] + a * dir[0]) / m + 3), r = Math.floor((eye[2] + a * dir[2]) / m + 3);
        if (c >= -1 && c <= 6 && r >= -1 && r <= 6) {
          v = c >= 1 && c <= 4 && r >= 1 && r <= 4 ? (bits >> (15 - (r - 1) * 4 - (c - 1)) & 1 ? 215 : 25) : c < 0 || c > 5 || r < 0 || r > 5 ? 215 : 25;
        }
      }
      sum += v;
    }
    g[y * w + x] = sum / (S * S);
  }
  return g;
}

export const y4m = (frames, w, h, fps = 30) => {
  const grey = Buffer.alloc((w / 2) * (h / 2) * 2, 128);
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F${fps}:1 Ip A1:1 C420jpeg XCOLORRANGE=FULL\n`), ...frames.flatMap(f => [Buffer.from('FRAME\n'), Buffer.from(f), grey])]);
};

// Camera that looks at `at` from a distance, with an elevation above the table, a heading and a roll. In radians.
export const lookAt = (at, dist, elevation, heading, roll = 0) => {
  const z = [Math.cos(elevation) * Math.sin(heading), Math.sin(elevation), Math.cos(elevation) * Math.cos(heading)];
  const l = Math.hypot(z[0], z[2]);
  let x = [z[2] / l, 0, -z[0] / l], y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const c = Math.cos(roll), s = Math.sin(roll);
  [x, y] = [x.map((v, i) => c * v + s * y[i]), x.map((v, i) => c * y[i] - s * v)];
  const eye = at.map((v, i) => v + dist * z[i]), t = a => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, t(x), t(y), t(z), 1];
};

// Pixel of a table point. Written out by itself, so it checks the page's matrices instead of using them.
export const pixel = (view, k, [x, y, z]) => {
  const c = [0, 1, 2].map(i => view[i] * x + view[4 + i] * y + view[8 + i] * z + view[12 + i]);
  return [k.cx + k.fx * c[0] / -c[2], k.cy - k.fy * c[1] / -c[2]];
};
