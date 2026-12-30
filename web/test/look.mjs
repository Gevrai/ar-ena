// The looks: the models from Blood against the shape of the core, and every theme drawn in several shapes without an
// error of the graphics chip. `node web/test/look.mjs`; with --models only the first part, without a browser, with --drawn
// only the second.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Models, CORNER } from '../js/look-build.js';

const here = p => fileURLToPath(new URL(p, import.meta.url));
let failed = 0;
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + more}`); };
const models = await Models.load(await readFile(here('../wasm/look.wasm'))), themes = models.themes();
const SHAPES = [[1, 1, 1], [1, 1, 0.1], [1, 1.6, 0.5], [1, 3, 0.1], [1, 3, 1], [0.6, 0.6, 0.6], [0.6, 7.5, 0.06], [0.6, 7.5, 0.6], [7.5, 7.5, 7.5], [7.5, 7.5, 0.75], [2, 2.5, 1]], LOW = 0.05, HELD = 32, STANDS = 64;
const beyond = (x, z, { hx, hz, c }) => { const a = Math.abs(x) - hx + c, b = Math.abs(z) - hz + c; return (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b)) - c; };

// The corners as the shader places them.
const place = (m, box) => {
  const v = new DataView(m.corners.buffer, m.corners.byteOffset, m.corners.byteLength), list = [];
  for (let o = 0; o < v.byteLength; o += CORNER) {
    const f = i => v.getInt16(o + i * 2, true) / 32767, mat = v.getUint8(o + 19);
    const over = mat & 128 ? Math.max(0, -(f(4) * f(2) + f(6) * f(3)) * 9 - box.c) : 0;
    list.push({ x: f(0) * 2 * (box.hx - box.c - over) + f(2) * (box.c + over) + f(4) * 9, y: f(5) * 9 + f(7) * box.hy, z: f(1) * 2 * (box.hz - box.c - over) + f(3) * (box.c + over) + f(6) * 9, n: [16, 17, 18].map(i => v.getInt8(o + i) / 127), mat, free: !f(0) && !f(1) && !f(2) && !f(3) });
  }
  return list;
};
const triangles = (m, part) => { const from = m.parts.slice(0, part).reduce((a, b) => a + b, 0), out = []; for (let i = from; i < from + m.parts[part]; i += 3) out.push([m.indices[i], m.indices[i + 1], m.indices[i + 2]]); return out; };
// Triangles that face another way than their corners say, or that point nowhere. `folds`: in a bend that is tighter than
// a bevel is wide, the bevel laps over itself; that can't be seen, as it stays in its own plane. Specks smaller than the
// grid of the offsets are left out.
const wrong = (m, at, folds) => {
  let bad = 0;
  for (const part of [0, 1]) for (const t of triangles(m, part)) {
    if (folds && !t.every(i => at[i].free)) continue;
    const [a, b, c] = t.map(i => at[i]);
    if (!c) { bad++; continue; }
    const u = [b.x - a.x, b.y - a.y, b.z - a.z], w = [c.x - a.x, c.y - a.y, c.z - a.z], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...n) > 2e-5 && n.reduce((s, v, i) => s + v * (a.n[i] + b.n[i] + c.n[i]), 0) <= 0) bad++;
  }
  return bad;
};

// Sizes of the platform out of the core itself, at full size and while it shrinks.
const core = async () => {
  const x = (await WebAssembly.instantiate(await readFile(here('../wasm/game.wasm')), {})).instance.exports, p = x.blood_alloc(272 * 4, 16) >>> 0, out = [];
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  for (const [wide, long, corner] of SHAPES) {
    const h = x.gm_open(1), read = () => { x.gm_view(h, p, 272); const g = new Float32Array(x.memory.buffer, p, 272); return { hx: g[4], hy: 0, hz: g[8], c: g[9] }; };
    x.gm_join(h, 1); x.gm_join(h, 1); if (wide === 1) x.gm_shape(h, long, corner); else x.gm_size(h, wide * 20, long * 20, 10 / 12, corner / wide); // 10 cm to a unit
    const boxes = [read()];
    x.gm_tune(h, 14, 0); x.gm_tune(h, 15, 0.05); x.gm_start(h);
    for (let i = 0; i < 3; i++) { x.gm_step(h, 240); boxes.push(read()); }
    out.push({ wide, long, corner, boxes });
    x.gm_close(h);
  }
  return out;
};

const shapes = await core();
check('the core shrinks its platform here', shapes.every(s => s.boxes[3].hx < s.boxes[0].hx), JSON.stringify(shapes[0]));
for (const t of process.argv.includes('--drawn') ? [] : themes) {
  const bare = models.about(t.number).numbers[36] > 0; // no platform: what lies around may be as high above the table as elsewhere
  let off = 0, holes = 0, bad = 0, high = 0, wide = 0, corners = 0, all = 0, room = 0;
  for (const detail of [0, 1, 2]) for (const { wide: half, long, corner, boxes } of shapes) for (const free of [0.08, 0.27]) {
    const m = models.arena(t.number, half, long, corner, detail, free);
    corners = Math.max(corners, m.corners.length / CORNER); all = Math.max(all, m.parts.reduce((a, b) => a + b, 0) / 3);
    for (const box of boxes) {
      const at = place(m, box), top = triangles(m, 1).map(i => i.map(k => at[k])).filter(q => q.every(p => p.y > -0.03));
      bad += wrong(m, at, box.c < 0.2);
      // What is seen of the platform's top ends at the core's edge: the farthest point in every direction, chords included.
      const N = 48;
      for (let k = 0; k < N; k++) {
        const a = (k + 0.5) / N * 2 * Math.PI, dx = Math.cos(a), dz = Math.sin(a) * box.hz / box.hx;
        let far = -9;
        for (const q of top) if (q.every(p => beyond(p.x, p.z, box) < 0.02)) for (let i = 0; i < 3; i++) {
          const p = q[i], r = q[(i + 1) % 3], sp = p.x * dz - p.z * dx, sr = r.x * dz - r.z * dx;
          if (sp * sr <= 0 && sp !== sr) { const s = sp / (sp - sr), x = p.x + (r.x - p.x) * s, z = p.z + (r.z - p.z) * s; if (x * dx + z * dz > 0) far = Math.max(far, beyond(x, z, box)); }
        }
        off = Math.max(off, Math.abs(far));
      }
      // Seen from above there is something solid everywhere inside.
      for (let k = 0; k < 60; k++) {
        const x = Math.sin(k * 7.3) * box.hx * 0.98, z = Math.cos(k * 3.1) * box.hz * 0.98;
        if (beyond(x, z, box) > -0.02) continue;
        const side = (a, b) => (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
        if (!top.some(([a, b, c]) => { const s = [side(a, b), side(b, c), side(c, a)]; return s.every(v => v <= 1e-7) || s.every(v => v >= -1e-7); })) holes++;
      }
    }
    // Around the arena at full size: low, and within the free table.
    const at = place(m, boxes[0]);
    for (const part of [1, 2]) for (const p of triangles(m, part).flat().map(i => at[i])) {
      room = Math.max(room, Math.abs(p.x) - half - Math.max(free, 0.095), Math.abs(p.z) - long - Math.max(free, 0.095));
      if (part === 1 && beyond(p.x, p.z, boxes[0]) > 0.01) high = Math.max(high, p.y);
    }
  }
  check(`${t.key}: the edge is the core's, within a millimetre at 30 cm (${(off * 150).toFixed(2)} mm)`, off < 1 / 150);
  check(`${t.key}: no holes, no triangle turned around`, !holes && !bad, `${holes} holes, ${bad} wrong`);
  check(`${t.key}: decoration is low (${high.toFixed(3)}) and inside the free table`, high <= LOW + (bare ? 0.16 : 0) && room < 1e-3, `${high} ${room}`);
  check(`${t.key}: at most ${corners} corners, ${all} triangles`, corners < 30000 && all < 30000);
  let things = 0;
  for (const kind of [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 30, 64, 65, 66, 67, 68, 69, 80, 81, 82, 83, 84, 85, 86, 87]) for (const detail of [0, 1, 2]) for (const box of kind === 14 ? [{ hx: 0.02, hy: 0.1, hz: 1, c: 0 }] : kind === 13 ? [{ hx: 0.23, hy: 0.045, hz: 0.15, c: 0.12 }] : [{ hx: 0.3, hy: 0.1, hz: 0.3, c: 0.3 }, { hx: 0.5, hy: 0.05, hz: 0.1, c: 0.02 }]) { const m = models.thing(t.number, kind, detail); things += wrong(m, place(m, box), box.c < 0.2); }
  check(`${t.key}: every kind of thing, known or not`, things === 0, `${things} wrong`);
}
{
  const x = models.x, no = [[99, 1, 1, 1], [1, 0.5, 1, 1], [1, 8, 1, 1], [1, NaN, 1, 1], [1, 1, NaN, 1], [1, 1, 0, 1], [1, 1, Infinity, 1]].every(a => !x.lk_build(...a));
  const p = x.blood_alloc(64, 16) >>> 0, junk = [0n, 1n, 12345678901234567890n].every(h => !x.lk_sizes(h, p, 5) && !x.lk_corners(h, p, 8) && !x.lk_indices(h, p, 8) && !x.lk_effects(h, p, 8) && (x.lk_close(h), true));
  const h = x.lk_build(1, 1, 1, 77), small = h && !x.lk_corners(h, p, 8) && !x.lk_indices(h, p, 8) && !x.lk_sizes(h, p, 1);
  x.lk_close(h);
  check('junk gives nothing and no trap', no && junk && small && !x.lk_sizes(h, p, 5) && !x.lk_text(99, 0, p, 9) && !x.lk_numbers(1, p, 3) && !x.lk_picture(1, 5000, 0, p, 64) && !x.lk_picture(1, 4, 9, p, 64) && models.arena(1, 1, 1, 1, 1, NaN) === null);
}

{
  const { names, numbers } = models.marbles(), x = models.x, p = x.blood_alloc(256, 16) >>> 0;
  check('16 kinds of marble with names and numbers', names.length === 16 && new Set(names).size === 16 && numbers.length === 256 && numbers.every(Number.isFinite), names.join());
  check('junk marbles give nothing', !x.lk_marble_name(16, p, 64) && !x.lk_marble_numbers(99, p, 64) && !x.lk_marble_numbers(1, p, 15) && !x.lk_marble(16, 8, p, 256) && !x.lk_marble(1, 128, p, 256) && !x.lk_marble(1, 4, p, 256) && x.lk_marble(1, 8, p, 256) === 8);
}

{
  const { sizeOf, covered, grid } = await import('../js/slate.js'), bad = [];
  for (const tag of [undefined, 0.02, 0.0405, 0.041, 0.045, 0.052, 0.12, 0.2]) for (let cm = 12; cm <= 150; cm += 6) { const [x, z] = sizeOf(tag, cm / 100), [a, b] = covered(tag); if (!(2 * x >= a + 0.009 && 2 * z >= b + 0.009)) bad.push([tag, cm]); }
  for (const tag of [undefined, 0.05]) for (let deg = 0; deg < 360; deg += 15) { // turned: the card's corners lie on it
    const a = deg * Math.PI / 180, [x, z] = sizeOf(tag, 0.24, a), [w, l] = covered(tag);
    for (const k of [-1, 1]) if (Math.abs(w / 2 * Math.cos(a) + k * l / 2 * Math.sin(a)) > x || Math.abs(w / 2 * Math.sin(a) - k * l / 2 * Math.cos(a)) > z) bad.push([tag, deg]);
  }
  check('the slate covers the tracker card or the phone, on every arena', !bad.length && covered(0.041)[0] >= 0.085 && covered(0.041)[1] >= 0.055, JSON.stringify(bad));
  check('a field for each of 16 players', Array.from({ length: 16 }, (_, i) => i + 1).every(n => [[150, 73], [70, 95], [43, 90]].every(([w, h]) => { const { c, rows, size } = grid(n, w, h); return c * rows >= n && size * rows <= h + 1e-6 && size * c * 1.2 <= w + 1e-6; })));
}

if (!process.argv.includes('--models')) {
  const { Browser, serve, until, sleep } = await import('./tools.mjs'), port = +process.env.PORT || 20038;
  const site = await serve(here('../'), port), b = await Browser.open([]);
  try {
    const p = await b.page(`http://localhost:${port}/a/look.html#still=1&level=0&theme=${themes[0].key}`, { width: 200, height: 260 });
    const run = async hash => { // the same page, other settings
      await p.eval(`(() => { const f = document.getElementById('f').elements; for (const [k, v] of new URLSearchParams(${JSON.stringify(hash)})) { if (f[k].type === 'checkbox') f[k].checked = v === '1'; else f[k].value = v; } window.again(); })()`);
      await until(hash, () => p.eval('window.done === true'), 40000);
      return p.eval(`(() => { const gl = look.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 200) n++; return { error: gl.getError(), seen: n / (w * h) }; })()`);
    };
    for (const t of themes) {
      const seen = [];
      let errors = 0;
      const jobs = ['level=0&long=1&corner=1&things=hill held&walls=1', 'level=1&long=3&corner=0.1&things=goals&shrink=0.3&walls=0', 'level=2&long=1.6&corner=0.5&things=rings&dark=1&shrink=0', 'level=1&long=1.6&corner=0.5&things=dome', 'level=2&long=1&corner=1&things=bomb&strength=0.6&dark=0'];
      for (const j of jobs) { const r = await run(`theme=${t.key}&strength=1&${j}`); errors += r.error ? 1 : 0; seen.push(r.seen); }
      check(`${t.key}: drawn at every level without errors`, !errors && seen.slice(0, 4).every(s => s > 0.05), JSON.stringify({ errors, seen }));
    }
    // Another size or corners may bring materials that the mesh before didn't have: their programs have to be there first.
    {
      const q = await b.page(`http://localhost:${port}/a/look.html#still=1&level=0&theme=garden&width=120`, { width: 200, height: 260 });
      const drawn = () => until('the garden', () => q.errors.length || q.eval('window.done === true'), 40000);
      await drawn();
      await q.eval(`(() => { const f = document.getElementById('f').elements; f.width.value = 30; f.corner.value = 0.1; window.again(); })()`);
      await drawn();
      check('another shape with other materials is drawn', !q.errors.length, q.errors.join('\n').slice(0, 400));
    }
    // Boards of the core are the wall: with `walls` and in the lobby they still stand once, where the core has them.
    await run('theme=garden&level=1&long=3&corner=0.1&size=0.06&things=boules&walls=1&shrink=0&strength=1&dark=0');
    const once = await p.eval('[look.standing.map(s => [s.kind, s.hy]), look.loose.length, look.balls.n + look.bladed.n]');
    check('boards are drawn once, a wall of state 1 as a line, loose balls like the others', once[0].length === 2 && once[0][0][0] === 81 && once[0][1][0] === 6 && Math.abs(once[0][1][1] - 0.045) < 1e-6 && once[1] === 10 && once[2] === 16, JSON.stringify(once));
    const rolled = await p.eval(`(() => { const q0 = [...look.roll(99, 0, 0, 0, 0.1)], q1 = [...look.roll(99, 0.1 * 2 * Math.PI, 0, 0, 0.1)], half = [...look.roll(99, 0.3 * Math.PI, 0, 0, 0.1)], dot = (a, b) => Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)); return [dot(q0, q1), dot(q0, half)]; })()`);
    check('a loose ball is turned by its way: once around after its girth', rolled[0] > 0.9999 && rolled[1] < 0.5, JSON.stringify(rolled));
    await run('theme=wood&level=1&long=1&corner=1&size=0.1&things=crown&walls=0');
    const worn = await p.eval('look.standing.map(s => [s.kind, s.slot, s.hx])');
    check('a crown on its ball and one on the ground', worn.length === 2 && worn[0][1] === 1 && worn[1][1] == null && worn.every(w => w[0] === 66), JSON.stringify(worn));
    await run('theme=billiard&level=1&long=2&corner=0.1&size=0.063&balls=1&things=billiard&walls=0');
    const table = await p.eval('[look.loose.length, look.holes.length, look.standing.find(s => s.kind === 87).cut, look.standing.find(s => s.kind === 14).hy > 0.1, look.gl.getError()]');
    check('a billiard table: a set of balls, gaps in the boards at the pockets, a cue above them', JSON.stringify(table) === '[11,6,true,true,0]', JSON.stringify(table));
    // A round can shrink until the corners are sharp: 0 is a radius too, not a missing one.
    await run('theme=wood&level=0&long=2.5&corner=0.2&shrink=0.25&strength=1&dark=0&things=&walls=0');
    check('sharp corners stay sharp', await p.eval('look.values.arena[2] === 0 && look.values.arena[0] === 0.75'));
    const strip = await p.eval('(() => { const i = look.pictures(3, 32); let n = 0; for (let k = 3; k < i.data.length; k += 4) n += i.data[k] > 0; return [i.width, i.height, n / (i.width * i.height), look.gl.getError()]; })()');
    check('pictures of the skins', strip[0] === 512 && strip[1] === 32 && strip[2] > 0.5 && strip[2] < 0.75 && !strip[3], JSON.stringify(strip));
    const kinds = await p.eval("(() => { const n = new Set(), i = look.pictures(3, 32), sum = k => { let s = 0; for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) s = (s * 31 + i.data[(y * 512 + k * 32 + x) * 4 + 1]) % 1000003; return s; }; for (let k = 0; k < 16; k++) n.add(sum(k)); return n.size; })()");
    check('16 marbles that differ', kinds === 16, String(kinds));
    const alone = await p.eval("(async () => { const { Builder } = await import('./js/look-build.js'), W = window.Worker; window.Worker = undefined; try { const b = new Builder(); return [!b.worker, (await b.ask('themes')).length, (await b.ask('arena', 1, 1, 1, 1, 0, 0.2)).parts[1] > 0]; } finally { window.Worker = W; } })()");
    check('works without a worker too', alone[0] && alone[1] === themes.length && alone[2], JSON.stringify(alone));
    check('nothing in the browser\'s log', !p.errors.length, p.errors.join('\n').slice(0, 800));
    await sleep(10);
  } finally { await b.close(); site.close(); }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
