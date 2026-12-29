// Names over the balls and over the players' figures, with a number in front: the lives they have left, or their score. The names come from other people: they are only painted on a
// canvas, never put into the page. One draw call; a label is painted again only when its text changes.
import { program } from './gpu.js';
import { SLOTS } from './game.js';
import { COLORS, css } from './skins.js';

const ALL = SLOTS * 2; // a label for each ball and each figure
const W = 384, H = 64, COLUMNS = 2, ROWS = SLOTS / COLUMNS; // one label in the texture
const FONT = 40, LONGEST = 262; // of a name, in texture pixels: about 12 letters
const LEAST = 17, MOST = 25;    // height on the screen, CSS pixels: readable from everywhere, never larger than needed
const GAP = 5;
const SMALL = 0.72, FEW = 5;    // the height shrinks to this share the more labels there are beyond a few
// Where a label may go when others are in the way: aside in its widths, up in its heights, and what that costs. The last
// ones leave the name out: the number in its colour still tells whose ball it is.
const PLACES = [[0, 0, 0], [0, 1.05, 0.12], [-0.55, 0.3, 0.16], [0.55, 0.3, 0.16], [0, 2.1, 0.3], [-0.75, 1.2, 0.34], [0.75, 1.2, 0.34], [0, 3.15, 0.5], [0, 0, 0.55, 1], [0, 1.05, 0.7, 1]];
const STAY = 0.08, BADGE = 62 / 64; // what a better place has to gain; width of a label without its name, by its height

const VS = `layout(location=0) in vec2 corner; layout(location=1) in vec4 at; layout(location=2) in vec4 part; layout(location=3) in float seen; out vec2 uv; flat out float s;
  void main() { uv = part.xy + vec2(corner.x * .5 + .5, .5 - corner.y * .5) * part.zw; s = seen; gl_Position = vec4(at.xy + corner * at.zw, 0., 1.); }`;
const FS = 'uniform sampler2D tex; in vec2 uv; flat in float s; out vec4 o; void main() { o = texture(tex, uv) * s; }';

// The signs a reader sees as one, so that no accent, flag or family is cut in two.
const signs = name => (typeof Intl === 'object' && Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(name), s => s.segment) : Array.from(name));
export const cut = (name, fits) => {
  if (fits(name)) return name;
  const list = signs(name);
  while (list.length > 1 && !fits(list.join('').trim() + '…')) list.pop();
  return list.join('').trim() + '…';
};
// Written from right to left when its first letter is: Hebrew, Arabic and their neighbours.
const rightToLeft = name => { const m = /[A-Za-z\u00c0-\u02af\u0370-\u058f\u0900-\u1fff\u3040-\uabff\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.exec(name); return !!m && /[\u0590-\u08ff\ufb1d-\ufefc]/.test(m[0]); };

export class Labels {
  constructor(gl) {
    this.gl = gl;
    this.prog = program(gl, VS, FS, ['tex']);
    this.vao = gl.createVertexArray();
    const buffer = (data, use) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); return b; };
    gl.bindVertexArray(this.vao);
    buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.data = new Float32Array(ALL * 9);
    this.buf = buffer(this.data, gl.DYNAMIC_DRAW);
    [[4, 0], [4, 16], [1, 32]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, 36, at); gl.vertexAttribDivisor(i + 1, 1); });
    gl.bindVertexArray(null);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W * COLUMNS, H * ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    this.ctx = c.getContext('2d');
    this.names = new Array(SLOTS).fill(''); this.badges = new Array(SLOTS).fill(-1); this.colors = new Int32Array(SLOTS);
    this.wide = new Float32Array(SLOTS);   // width of each label by its height, 0 for one to paint
    this.lift = new Float32Array(ALL); this.side = new Float32Array(ALL); // how far each one is moved, in its heights and widths
    this.place = new Uint8Array(ALL); this.w = new Float32Array(ALL);
    this.balls = new Float32Array(ALL * 3); // on the screen: middle and half size
    this.order = new Int32Array(ALL); this.here = new Uint8Array(ALL); this.shown = new Uint8Array(ALL); this.count = 0;
    [this.far, this.x, this.y, this.h] = [0, 0, 0, 0].map(() => new Float32Array(ALL));
    this.pool = Array.from({ length: ALL }, () => ({})); this.items = [];
    this.dirty = false;
  }

  paint(i) {
    const { gl, ctx } = this, name = this.names[i], number = String(Math.max(0, this.badges[i])), color = this.colors[i], [r, g, b] = COLORS[color];
    ctx.clearRect(0, 0, W, H);
    ctx.font = `600 ${FONT}px system-ui, -apple-system, "Noto Sans", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.direction = rightToLeft(name) ? 'rtl' : 'ltr';
    const shown = cut(name, t => ctx.measureText(t).width <= LONGEST), text = Math.min(LONGEST, ctx.measureText(shown).width), badge = 46, w = Math.ceil(8 + badge + 9 + text + 16);
    const pill = (x, y, wide, high, style) => { const k = high / 2; ctx.fillStyle = style; ctx.beginPath(); ctx.arc(x + k, y + k, k, Math.PI / 2, Math.PI * 1.5); ctx.arc(x + wide - k, y + k, k, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill(); };
    pill(1, 2, w - 2, H - 4, 'rgba(4, 6, 20, .74)');
    pill(8, 9, badge, badge, css(color));
    ctx.fillStyle = 0.3 * r + 0.59 * g + 0.11 * b > 0.45 ? '#04061a' : '#fff';
    ctx.textAlign = 'center';
    if (number.length > 1) ctx.font = ctx.font.replace(`${FONT}px`, `${number.length > 2 ? 22 : 30}px`);
    ctx.fillText(number, 8 + badge / 2, H / 2 + 2);
    ctx.font = `600 ${FONT}px system-ui, -apple-system, "Noto Sans", sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.save(); // some scripts draw outside their measured width
    ctx.beginPath(); ctx.rect(8 + badge + 4, 0, w - badge - 20, H); ctx.clip();
    ctx.fillText(shown, 8 + badge + 9, H / 2 + 2);
    ctx.restore();
    this.wide[i] = w / H;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % COLUMNS) * W, (i / COLUMNS | 0) * H, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.dirty = true;
  }

  // What is said this time: names and colours by slot, and the number in front of each name (lives, seconds, points).
  begin(names, colors, badges) {
    this.items.length = 0;
    for (let i = 0; i < SLOTS; i++) if (this.names[i] !== names[i] || this.colors[i] !== colors[i] || this.badges[i] !== badges[i]) { this.names[i] = names[i]; this.colors[i] = colors[i]; this.badges[i] = badges[i]; this.wide[i] = 0; }
  }

  // A label over a ball at a place. id: 0 to 31, the same one next time; seen: 0 to 1; arrow: height of what stands on top of the ball.
  add(id, slot, x, y, z, r, seen, arrow) { const e = this.pool[id]; Object.assign(e, { id, slot, x, y, z, r, seen, arrow }); this.items.push(e); }

  // How much of a label at a place would be covered, or cover: by those that have their place, and over balls. As a share of it.
  crowded(X, Y, w, h, n, own) {
    const { order, x, y, h: high, w: wide, lift, side, balls } = this;
    let sum = 0;
    const over = (cx, cy, hw, hh) => Math.max(0, w / 2 + hw - Math.abs(X - cx)) * Math.max(0, h / 2 + hh - Math.abs(Y - cy));
    for (let b = 0; b < n; b++) { const j = order[b]; sum += Math.min(w * h, 2 * over(x[j] + side[j] * wide[j], y[j] + lift[j] * high[j], wide[j] / 2 + 1, high[j] / 2 + 1)); }
    for (let b = 0; b < this.count; b++) if (this.order[b] !== own) { const j = order[b] * 3; sum += 0.6 * over(balls[j], balls[j + 1], balls[j + 2] * 0.8, balls[j + 2] * 0.8); }
    return sum / (w * h);
  }

  // v: the view with the game's unit in it; metres: the size of that unit. sw, sh: the screen in CSS pixels.
  draw(proj, v, metres, strength, sw, sh) {
    const { gl, order, far, x, y, h, w, wide, lift, side, place, balls, data } = this, small = Math.max(SMALL, 1 - 0.035 * Math.max(0, this.items.length - FEW));
    let n = 0;
    this.here.fill(0);
    for (const e of this.items) {
      const { id: i, slot, x: X, y: Y, z: Z, r } = e;
      if (!this.names[slot] || !e.seen) continue;
      // The middle of the ball on the screen, and the height of its picture. What stands on top of it counts too.
      const cx = v[0] * X + v[4] * Y + v[8] * Z + v[12], cy = v[1] * X + v[5] * Y + v[9] * Z + v[13], cz = v[2] * X + v[6] * Y + v[10] * Z + v[14];
      if (cz > -0.03) continue; // beside or behind the eye
      const px = proj[5] / -cz * sh / 2, ball = r * metres * px, mid = (proj[5] * cy + proj[9] * cz) / -cz * sh / 2;
      let top = mid + ball;
      if (e.arrow) { const up = e.arrow, ty = cy + v[5] * up, tz = cz + v[6] * up; if (tz < -0.03) top = Math.max(top, (proj[5] * ty + proj[9] * tz) / -tz * sh / 2 + ball * 0.3); }
      if (!wide[slot]) this.paint(slot);
      if (!this.shown[i]) { place[i] = 0; lift[i] = side[i] = 0; }
      this.here[i] = 1;
      h[i] = Math.min(MOST, Math.max(LEAST, ball * 0.9)) * small;
      x[i] = (proj[0] * cx + proj[8] * cz) / -cz * sw / 2;
      y[i] = top + GAP + h[i] / 2;
      balls[i * 3] = x[i]; balls[i * 3 + 1] = mid; balls[i * 3 + 2] = ball;
      far[i] = -cz;
      let k = n++;
      for (; k > 0 && far[order[k - 1]] > far[i]; k--) order[k] = order[k - 1];
      order[k] = i;
    }
    this.shown.set(this.here);
    this.count = n;
    // The near ones choose first. Each keeps its place until another one is clearly better, and glides there.
    for (let a = 0; a < n; a++) {
      const i = order[a], full = h[i] * wide[i % SLOTS];
      let best = place[i], least = Infinity;
      for (let k = 0; k < PLACES.length; k++) {
        const [dx, dy, cost, bare] = PLACES[k], width = bare ? h[i] * BADGE : full;
        const c = cost - (k === place[i] ? STAY : 0) + this.crowded(x[i] + dx * width, y[i] + dy * h[i], width, h[i], a, i);
        if (c < least) { least = c; best = k; }
        if (k === place[i] && c <= cost - STAY + 0.01 && !cost) break; // free over its own ball
      }
      place[i] = best;
      const [dx, dy,, bare] = PLACES[best];
      w[i] = bare ? h[i] * BADGE : full;
      side[i] += (dx - side[i]) * 0.2; lift[i] += (dy - lift[i]) * 0.2;
    }
    if (!n) return 0;
    if (this.dirty) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.generateMipmap(gl.TEXTURE_2D); this.dirty = false; }
    for (let k = 0; k < n; k++) { // the farthest first
      const i = order[n - 1 - k], slot = i % SLOTS, o = k * 9;
      data[o] = (x[i] + side[i] * w[i]) * 2 / sw; data[o + 1] = (y[i] + lift[i] * h[i]) * 2 / sh; data[o + 2] = w[i] / sw; data[o + 3] = h[i] / sh;
      data[o + 4] = (slot % COLUMNS) / COLUMNS; data[o + 5] = (slot / COLUMNS | 0) / ROWS; data[o + 6] = w[i] / h[i] * H / (W * COLUMNS); data[o + 7] = 1 / ROWS;
      data[o + 8] = this.pool[i].seen * strength;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 9);
    gl.useProgram(this.prog.p);
    gl.uniform1i(this.prog.u.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    gl.bindVertexArray(null);
    return n;
  }
}
