// Reads QR codes, for the tests only: a square upright picture without damage. Written on its own, after the standard, so
// that it doesn't share mistakes with js/qr.js: it reads the format, takes the mask off, sorts the blocks and checks each.
const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
// Check bytes, then blocks x data bytes, from table 9 of the standard, versions 1 to 15; by the two bits of the level.
const BLOCKS = {
  1: '7 1x19|10 1x34|15 1x55|20 1x80|26 1x108|18 2x68|20 2x78|24 2x97|30 2x116|18 2x68 2x69|20 4x81|24 2x92 2x93|26 4x107|30 3x115 1x116|22 5x87 1x88', // L
  0: '10 1x16|16 1x28|26 1x44|18 2x32|24 2x43|16 4x27|18 4x31|22 2x38 2x39|22 3x36 2x37|26 4x43 1x44|30 1x50 4x51|22 6x36 2x37|22 8x37 1x38|24 4x40 5x41|24 5x41 5x42', // M
};
const MIDDLES = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
const mul = (a, b) => { let r = 0; for (; b; b >>= 1, a = a << 1 ^ (a & 128 ? 0x11d : 0)) if (b & 1) r ^= a; return r; };

export const read = rows => {
  const n = rows.length, v = (n - 17) / 4;
  if (!Number.isInteger(v) || v < 1 || v > 15) throw new Error('no size of a QR code: ' + n);
  // Format, both copies: 15 bits, checked by the remainder.
  const one = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]], two = one.map((_, i) => (i < 7 ? [8, n - 1 - i] : [n - 15 + i, 8]));
  const bits = l => l.reduce((a, [x, y]) => a << 1 | rows[y][x], 0), f = bits(one);
  if (f !== bits(two)) throw new Error('the two formats differ');
  let r = f ^ 0x5412;
  for (let i = 14; i >= 10; i--) if (r >> i & 1) r ^= 0x537 << i - 10;
  if (r) throw new Error('format damaged');
  const level = (f ^ 0x5412) >> 13, mask = (f ^ 0x5412) >> 10 & 7;
  if (!BLOCKS[level]) throw new Error('another level: ' + level);
  if (v > 6) { let t = 0; for (let i = 17; i >= 0; i--) t = t << 1 | rows[Math.floor(i / 3)][n - 11 + i % 3]; if (t >> 12 !== v) throw new Error('version told: ' + (t >> 12)); }
  const m = MIDDLES[v - 1], last = m[m.length - 1];
  const fixed = (x, y) => x === 6 || y === 6 || x < 9 && y < 9 || x < 9 && y > n - 9 || x > n - 9 && y < 9 || v > 6 && (x < 6 && y > n - 12 || y < 6 && x > n - 12)
    || m.some(a => m.some(b => Math.abs(x - a) < 3 && Math.abs(y - b) < 3 && !(a === 6 && b === 6 || a === 6 && b === last || a === last && b === 6)));
  const flip = [(i, j) => (i + j) % 2, i => i % 2, (i, j) => j % 3, (i, j) => (i + j) % 3, (i, j) => ((i >> 1) + Math.floor(j / 3)) % 2, (i, j) => i * j % 2 + i * j % 3, (i, j) => (i * j % 2 + i * j % 3) % 2, (i, j) => ((i + j) % 2 + i * j % 3) % 2][mask];
  const stream = [];
  for (let x = n - 1, up = true; x > 0; x -= 2, up = !up) {
    if (x === 6) x--;
    for (let i = 0; i < n; i++) for (const c of [x, x - 1]) { const y = up ? n - 1 - i : i; if (!fixed(c, y)) stream.push(rows[y][c] ^ (flip(y, c) === 0 ? 1 : 0)); }
  }
  const bytes = [];
  for (let i = 0; i + 8 <= stream.length; i += 8) bytes.push(parseInt(stream.slice(i, i + 8).join(''), 2));
  const [check, ...groups] = BLOCKS[level].split('|')[v - 1].split(' '), sizes = groups.flatMap(g => { const [k, s] = g.split('x').map(Number); return new Array(k).fill(s); });
  const data = sizes.map(() => []), most = Math.max(...sizes);
  let at = 0;
  for (let i = 0; i < most; i++) sizes.forEach((s, b) => { if (i < s) data[b].push(bytes[at++]); });
  const whole = data.map(d => d.slice());
  for (let i = 0; i < +check; i++) whole.forEach(w => w.push(bytes[at++]));
  whole.forEach((w, b) => { for (let i = 0, a = 1; i < +check; i++, a = mul(a, 2)) if (w.reduce((s, c) => mul(s, a) ^ c, 0)) throw new Error(`block ${b} is damaged`); });
  const all = data.flat().map(b => b.toString(2).padStart(8, '0')).join('');
  let p = 0;
  const take = k => parseInt(all.slice(p, p += k), 2), kind = take(4);
  if (kind === 2) { let t = ''; for (let k = take(v < 10 ? 9 : 11); k > 0; k -= 2) if (k > 1) { const c = take(11); t += SIGNS[Math.floor(c / 45)] + SIGNS[c % 45]; } else t += SIGNS[take(6)]; return { text: t, version: v, level }; }
  if (kind === 4) return { text: Buffer.from(Array.from({ length: take(v < 10 ? 8 : 16) }, () => take(8))).toString(), version: v, level };
  throw new Error('another mode: ' + kind);
};

// From a screenshot (readPng) and the place of the white square on it. Checks the quiet zone as well.
export const fromPicture = (png, { x, y, w }) => {
  const dark = (a, b) => png.at(a, b).reduce((s, c) => s + c) < 384;
  let top = Math.round(y) + 8, left; // the corners of the white square are round
  const first = () => { for (let i = Math.round(x) + 2; i < x + w - 2; i++) if (dark(i, top)) return i; return -1; };
  while ((left = first()) < 0) if (++top > y + w) throw new Error('nothing but white');
  let seven = 0;
  while (dark(left + seven, top)) seven++;
  const cell = seven / 7, quiet = (left - x) / cell, n = Math.round(w / cell - 2 * quiet);
  if (quiet < 3.9 || (top - y) / cell < 3.9) throw new Error(`only ${quiet} squares of white around`);
  return { cell, ...read(Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (dark(left + (c + 0.5) * cell, top + (r + 0.5) * cell) ? 1 : 0)))) };
};
