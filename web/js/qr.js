// QR codes, written after ISO/IEC 18004: versions 1 to 15, levels L and M, digits with capitals or bytes. Enough for
// links, a wifi's name and password, and the texts of invite.js, which use only the signs that pack tightly.
//   encode(text)         rows of 0 and 1 (1 is dark), without the quiet zone
//   paint(canvas, rows)  on a canvas, with whole pixels for every square
//   wifi(name, password) the text that phones understand as a wifi
const MOST = 15, SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
// For each version: check bytes of a block, and number of blocks.
const LEVELS = {
  L: { bits: 1, check: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22], blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6] },
  M: { bits: 0, check: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24], blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10] },
};
export const QUIET = 4; // squares of white around, as the standard wants

// ---- Bytes that find and mend errors: Reed-Solomon over 256 values
const EXP = [], LOG = [];
for (let i = 0, v = 1; i < 255; i++) { EXP[i] = v; LOG[v] = i; v = v << 1 ^ (v & 128 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
const checkOf = (data, n) => {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((v, k) => v ^ (k ? times(gen[k - 1], EXP[i]) : 0));
  const rest = new Array(n).fill(0);
  for (const d of data) { const f = d ^ rest.shift(); rest.push(0); for (let k = 0; k < n; k++) rest[k] ^= times(gen[k + 1], f); }
  return rest;
};

// ---- Sizes
const align = v => { // the middles of the small squares
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, at = [6];
  for (let i = n - 2; i >= 0; i--) at.push(v * 4 + 10 - i * step);
  return at;
};
const room = v => { // bytes of a version, check bytes included
  const n = v > 1 ? Math.floor(v / 7) + 2 : 0;
  return ((16 * v + 128) * v + 64 - (n ? (25 * n - 10) * n - 55 : 0) - (v > 6 ? 36 : 0)) >> 3;
};
const space = (v, l) => room(v) - LEVELS[l].check[v - 1] * LEVELS[l].blocks[v - 1];

const bitsOf = (text, v) => {
  const bits = [], put = (value, n) => { while (n--) bits.push(value >> n & 1); };
  if ([...text].every(s => SIGNS.includes(s))) {
    put(2, 4); put(text.length, v < 10 ? 9 : 11);
    for (let i = 0; i < text.length; i += 2) if (i + 1 < text.length) put(SIGNS.indexOf(text[i]) * 45 + SIGNS.indexOf(text[i + 1]), 11); else put(SIGNS.indexOf(text[i]), 6);
  } else {
    const bytes = new TextEncoder().encode(text);
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(b => put(b, 8));
  }
  return bits;
};

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

// How hard a picture is to read: long runs, blocks, things that look like a corner, too much of one colour.
const penalty = rows => {
  const n = rows.length;
  let sum = 0, dark = 0;
  for (const get of [(a, b) => rows[a][b], (a, b) => rows[b][a]]) for (let a = 0; a < n; a++) {
    let run = 0, last = 0; // the last 11 squares as bits
    for (let b = 0; b < n; b++) {
      const v = get(a, b);
      run = b && v === get(a, b - 1) ? run + 1 : 1;
      if (run === 5) sum += 3; else if (run > 5) sum++;
      last = (last << 1 | v) & 0x7ff;
      if (b > 9 && (last === 0x5d0 || last === 0x05d)) sum += 40;
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    dark += rows[y][x];
    if (x && y && rows[y][x] === rows[y - 1][x] && rows[y][x] === rows[y][x - 1] && rows[y][x] === rows[y - 1][x - 1]) sum += 3;
  }
  return sum + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
};

// level and mask only for tests; otherwise M where that needs no larger a version than L, and the best mask.
export const encode = (text, { level, mask } = {}) => {
  let v = 0, l;
  const fits = k => { for (let i = 1; i <= MOST; i++) if (bitsOf(text, i).length <= space(i, k) * 8) return i; return 0; };
  if (level) v = fits(l = level); else { const [a, b] = [fits('L'), fits('M')]; l = b && (b === a || b <= 6) ? 'M' : 'L'; v = l === 'M' ? b : a; }
  if (!v) throw new Error('This is too long for a QR code.');

  // The data, in blocks with their check bytes, then mixed so that a spot damages a little of each.
  const bits = bitsOf(text, v), size = space(v, l), n = LEVELS[l].blocks[v - 1], check = LEVELS[l].check[v - 1];
  bits.push(...new Array(Math.min(4, size * 8 - bits.length)).fill(0));
  while (bits.length % 8) bits.push(0);
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; bytes.length < size; i++) bytes.push(i % 2 ? 0x11 : 0xec);
  const short = Math.floor(size / n), blocks = [];
  for (let i = 0, at = 0; i < n; i++) { const len = short + (i >= n - size % n ? 1 : 0); blocks.push(bytes.slice(at, at += len)); }
  const checks = blocks.map(b => checkOf(b, check)), all = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) all.push(b[i]);
  for (let i = 0; i < check; i++) for (const c of checks) all.push(c[i]);

  // The fixed parts.
  const w = v * 4 + 17, rows = Array.from({ length: w }, () => new Array(w).fill(0)), fixed = rows.map(r => r.slice());
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < w && y < w) { rows[y][x] = on ? 1 : 0; fixed[y][x] = 1; } };
  for (let i = 0; i < w; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [w - 4, 3], [3, w - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const mids = align(v), end = mids.length - 1;
  mids.forEach((cy, i) => mids.forEach((cx, j) => {
    if (!i && !j || !i && j === end || i === end && !j) return; // the corners are there
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));
  const form = m => {
    const d = LEVELS[l].bits << 3 | m;
    let r = d;
    for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537;
    const f = (d << 10 | r) ^ 0x5412, on = i => f >> i & 1;
    for (let i = 0; i < 6; i++) set(8, i, on(i));
    set(8, 7, on(6)); set(8, 8, on(7)); set(7, 8, on(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, on(i));
    for (let i = 0; i < 8; i++) set(w - 1 - i, 8, on(i));
    for (let i = 8; i < 15; i++) set(8, w - 15 + i, on(i));
    set(8, w - 8, 1);
  };
  form(0);
  if (v > 6) {
    let r = v;
    for (let i = 0; i < 12; i++) r = r << 1 ^ (r >> 11) * 0x1f25;
    for (let i = 0; i < 18; i++) { const on = (v << 12 | r) >> i & 1, a = w - 11 + i % 3, b = Math.floor(i / 3); set(a, b, on); set(b, a, on); }
  }

  // The bytes, in columns of two, up and down in turn.
  let at = 0;
  for (let right = w - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < w; i++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = (right + 1 & 2) === 0 ? w - 1 - i : i;
      if (!fixed[y][x] && at < all.length * 8) { rows[y][x] = all[at >> 3] >> 7 - (at & 7) & 1; at++; }
    }
  }
  const flip = m => { for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (!fixed[y][x] && !MASKS[m](x, y)) rows[y][x] ^= 1; };
  if (mask === undefined) {
    let least = Infinity;
    for (let m = 0; m < 8; m++) { flip(m); form(m); const p = penalty(rows); if (p < least) { least = p; mask = m; } flip(m); }
  }
  flip(mask); form(mask);
  return rows;
};

// Black on white whatever the page looks like: not every reader takes light on dark. width: in CSS pixels, at most.
export const paint = (canvas, rows, width, dpr = window.devicePixelRatio || 1) => {
  const n = rows.length + 2 * QUIET, cell = Math.max(1, Math.floor(width * dpr / n)), c = canvas.getContext('2d');
  canvas.width = canvas.height = n * cell;
  canvas.style.width = canvas.style.height = n * cell / dpr + 'px';
  c.fillStyle = '#fff';
  c.fillRect(0, 0, n * cell, n * cell);
  c.fillStyle = '#000';
  rows.forEach((r, y) => r.forEach((on, x) => { if (on) c.fillRect((x + QUIET) * cell, (y + QUIET) * cell, cell, cell); }));
};

const escape = t => t.replace(/[\\;,:"]/g, '\\$&');
export const wifi = (name, password) => `WIFI:T:${password ? 'WPA' : 'nopass'};S:${escape(name)};${password ? `P:${escape(password)};` : ''};`;
