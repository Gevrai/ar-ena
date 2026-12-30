// The slate with the score in the middle of the arena: how large it is and what is written on it. It lies flat, so nothing of
// a game changes, and covers the tracker. Each player has a field in their own colour with the number in it (lives or points,
// the same as beside the names), one's own with a white frame, and the time stands above. In the lobby it is the first letter of the name. Written again only when that changes.
import { HEAD, EACH, SLOTS, LOBBY, PLAY } from './game.js';
import { COLORS, css } from './skins.js';

const SIZE = 512;                        // of the picture, stretched over the slate
const CARD = [0.0855, 0.0555, 0.041];    // metres: the printed card, and the tracker's square on it (tracker.js)
const BORDER = 0.01;                     // around what it covers, all in all
const TURN = 0.15, FADE = 130;           // how much better another side has to be before the writing turns; ms to fade
const LONGER = 2.1;                      // a phone against its width
const EDGE = 0.044;                      // the wooden frame, in the game's unit (slate in look/themes/plain.blood)
const HILL = 1, PLACE = 80, CROWD = 3, STAYS = 1500; // things that stand in the middle; loose balls without an owner; ms

// What lies on the table, along its x and z: the card, or a phone whose screen is 8 of the tracker's 6 parts wide. How a phone
// is turned nobody knows: taken as upright.
export const covered = tag => {
  if (!(tag > 0) || Math.abs(tag - CARD[2]) < 0.002) return [CARD[0], CARD[1]];
  const wide = tag * 8 / 6 + 0.008;
  return [wide, wide * LONGER];
};

// Half the sides in metres along the table's x and z. short: the arena's shorter side at its full size: larger, since one looks from farther away.
// turn: of the arena against the table, in radians: the board turns with it, what it covers doesn't.
export const sizeOf = (tag, short, turn = 0) => {
  const [w, l] = covered(tag), c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn)), [x, z] = [w * c + l * s, w * s + l * c].map(v => v + BORDER), long = Math.max(x, z, 0.072 + 0.2 * short), less = Math.max(Math.min(x, z), long * 0.65);
  return x >= z ? [long / 2, less / 2] : [less / 2, long / 2];
};

// The fields for n players in a box: as many in a row as make the numbers largest.
export const grid = (n, w, h) => {
  let best = null;
  for (let c = 1; c <= n; c++) { const rows = Math.ceil(n / c), size = Math.min(w / c / 1.2, h / rows); if (!best || size > best.size + 1e-6) best = { c, rows, size }; }
  return best;
};

export class Slate {
  constructor(gl) { this.gl = gl; this.tex = null; this.side = [1, 0]; this.ink = 0; this.busyAt = -Infinity; this.key = ''; }

  // The thing for look.js, where it lies. half: its half sides in metres on the table; turned: the game lies across the table.
  thing(kind, tag, short, metres, turned, turn) {
    const [x, z] = sizeOf(tag, short, turn).map(v => v / metres), [hx, hz] = turned ? [z, x] : [x, z];
    return { kind, x: 0, y: 0, z: 0, hx, hy: 0, hz, corner: 0.05, turn: 0, grow: 1, dome: 0, owner: [1, 1, 1, -1] };
  }

  // Writes it if need be. right: the screen's x on the table. Returns the values for the shader.
  write(t, right, table, standing, loose, now, lives) {
    const { g } = table, gone = Math.min(100, now - (this.now ?? now)), want = [1, 0], [x, z] = this.side;
    this.now = now;
    if (Math.abs(right[2]) > Math.abs(right[0])) { want[0] = 0; want[1] = Math.sign(right[2]); } else want[0] = Math.sign(right[0]) || 1;
    const better = want[0] * right[0] + want[1] * right[2] > x * right[0] + z * right[2] + TURN;
    // The first writing doesn't fade in; another side does.
    if (!this.key) { this.side = want; this.ink = 1; } else if (better) { this.ink -= gone / FADE; if (this.ink <= 0) { this.ink = 0; this.side = want; } } else this.ink = Math.min(1, this.ink + gone / FADE);
    // Something stands in the middle: then the writing keeps to both ends.
    const over = b => Math.abs(b.x) < t.hx * 0.6 && Math.abs(b.z) < t.hz * 0.6;
    if (standing.some(b => (b.kind === HILL || b.kind === PLACE) && over(b)) || loose.filter(b => b.slot < 0 && over(b)).length >= CROWD) this.busyAt = now;
    const busy = now - this.busyAt < STAYS, [rx, rz] = this.side, hx = t.hx - EDGE, hz = t.hz - EDGE, hw = Math.abs(rx) * hx + Math.abs(rz) * hz, hh = Math.abs(rx) * hz + Math.abs(rz) * hx;
    const phase = g[1], left = phase === PLAY && g[12] > 0 ? Math.ceil(g[12]) : 0, all = [];
    for (let i = 0; i < SLOTS; i++) if (g[HEAD + i * EACH]) all.push([table.colors[i], phase === LOBBY ? [...(table.names[i] || '')][0] || '' : Math.max(0, table.badges[i]), i === table.me, lives && phase !== LOBBY && !table.badges[i]]);
    const wide = Math.round(hw / hh * 100) / 100, key = JSON.stringify([all, left, busy, wide]);
    if (key !== this.key) { this.key = key; this.paint(all, left, busy, wide); }
    return { slateT: this.tex, slab: [rx / (2 * hw), rz / (2 * hw), -rz / (2 * hh), rx / (2 * hh)] };
  }

  // Lengths here: the height is 100.
  paint(all, left, busy, wide) {
    const { gl } = this, c = this.ctx = this.ctx || Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d'), W = wide * 100, H = 100, m = Math.min(W, H) * 0.05;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, SIZE, SIZE); c.setTransform(SIZE / W, 0, 0, SIZE / H, 0, 0);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const time = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    const words = (text, x, y, w, h, style) => { c.font = '700 100px "Chalkboard SE", system-ui, "Noto Sans", sans-serif'; const s = Math.min(h * 1.25, 100 * w / c.measureText(text).width); c.font = c.font.replace('100px', `${s}px`); c.fillStyle = style; c.fillText(text, x, y + s * 0.05); };
    const field = ([color, number, own, gone], x, y, w, h) => {
      const gap = Math.min(w, h) * 0.07, r = Math.min(w, h) * 0.2, [X, Y, A, B] = [x + gap, y + gap, w - 2 * gap, h - 2 * gap], [cr, cg, cb] = COLORS[color];
      c.beginPath(); c.moveTo(X + r, Y); c.arcTo(X + A, Y, X + A, Y + B, r); c.arcTo(X + A, Y + B, X, Y + B, r); c.arcTo(X, Y + B, X, Y, r); c.arcTo(X, Y, X + A, Y, r); c.closePath();
      c.globalAlpha = gone ? 0.35 : 1;
      c.fillStyle = css(color); c.fill();
      if (own) { c.lineWidth = gap * 1.1; c.strokeStyle = '#fff'; c.stroke(); }
      if (number !== '') words(String(number), x + w / 2, y + h / 2, A * 0.8, B * 0.72, 0.3 * cr + 0.59 * cg + 0.11 * cb > 0.45 ? '#0b0d14' : '#fff');
      c.globalAlpha = 1;
    };
    const fill = (list, x, y, w, h) => {
      if (!list.length) return;
      const { c: columns, rows } = grid(list.length, w, h), a = w / columns, b = h / rows;
      list.forEach((p, i) => {
        const row = Math.floor(i / columns), many = row === rows - 1 ? list.length - row * columns : columns, X = x + (w - many * a) / 2 + (i % columns) * a, Y = y + row * b;
        if (p === time) words(time, X + a / 2, Y + b / 2, a * 0.92, b * 0.7, '#f4f1e6'); else field(p, X, Y, a, b);
      });
    };
    if (busy) {
      const list = time ? [time, ...all] : all, half = Math.ceil(list.length / 2), end = 0.29;
      if (W >= H) { fill(list.slice(0, half), m, m, W * end, H - 2 * m); fill(list.slice(half), W * (1 - end) - m, m, W * end, H - 2 * m); } else { fill(list.slice(0, half), m, m, W - 2 * m, H * end); fill(list.slice(half), m, H * (1 - end) - m, W - 2 * m, H * end); }
    } else {
      const top = time ? H * 0.27 : 0;
      if (time) words(time, W / 2, m + top / 2, W * 0.8, top * 0.9, '#f4f1e6');
      fill(all, m, m + top, W - 2 * m, H - 2 * m - top);
    }
    const first = !this.tex;
    if (first) this.tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    if (first) {
      gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.log2(SIZE), gl.RGBA8, SIZE, SIZE);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const e = gl.getExtension('EXT_texture_filter_anisotropic');
      if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 4); // it is seen at a slant
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}
