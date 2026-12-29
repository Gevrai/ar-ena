// Draws the icons of the installed page: `node web/test/icons.mjs`. A neon ball over a neon arena, by distances and glow.
import { writeFile } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
const png = (n, at) => {
  const raw = Buffer.alloc(n * (n * 3 + 1)), head = Buffer.alloc(13);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sum = [0, 0, 0];
    for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) at((x + a) / n * 2 - 1, (y + b) / n * 2 - 1).forEach((v, i) => { sum[i] += Math.min(1, v) / 4; });
    sum.forEach((v, i) => { raw[y * (n * 3 + 1) + 1 + x * 3 + i] = Math.round(v * 255); });
  }
  head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
};
const CYAN = [0.17, 0.91, 1], PINK = [1, 0.15, 0.7], DARK = [0.027, 0.027, 0.078], TILT = 0.42;
// scale: smaller for the round and other shapes that phones cut out of a "maskable" one.
const picture = scale => (px, py) => {
  const x = px / scale, y = py / scale, c = [...DARK], add = (k, v) => k.forEach((a, i) => { c[i] += a * v; });
  const ring = Math.hypot(x, (y - 0.33) / TILT), off = Math.abs(ring - 0.8) * (ring > 0.01 ? Math.hypot(x, (y - 0.33) / TILT) / Math.hypot(x, (y - 0.33) / TILT / TILT) : 1);
  if (ring < 0.8) add([0.03, 0.09, 0.16], 1);
  const ball = Math.hypot(x, y + 0.2), R = 0.4;
  if (ring < 0.8) add(PINK, 0.5 * Math.exp(-((x / 0.3) ** 2 + ((y - 0.36) / 0.12) ** 2))); // its light on the ground
  add(CYAN, Math.min(1, Math.max(0, (0.035 - off) * 60)) + 0.5 * Math.exp(-off * 14));
  if (ball > R) { add(PINK, 0.55 * Math.exp(-(ball - R) * 9)); return c; }
  const z = Math.sqrt(1 - (ball / R) ** 2), light = Math.max(0, (-x * 0.5 - (y + 0.2) * 0.7) / R + z * 0.55), edge = (1 - z) ** 2;
  return PINK.map((k, i) => k * (0.28 + 0.5 * light) + 0.75 * edge * k + Math.max(0, light - 0.86) * 5 + (i === 2 ? 0.08 : 0));
};
const dir = fileURLToPath(new URL('../icons/', import.meta.url));
for (const [name, n, scale] of [['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-180', 180, 1], ['icon-maskable-512', 512, 0.74]]) await writeFile(`${dir}${name}.png`, png(n, picture(scale)));
