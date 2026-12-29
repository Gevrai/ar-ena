// How well the forecast of remote.js holds against a real server on bad lines, without a browser:
//   node web/test/lag.mjs [port of the server, 20032] [port for the line, 20033] [seconds]
// Three phones in one room roll about, turn, dash, jump and hit each other; a bot plays along.
//   node web/test/lag.mjs PORT PORT SECONDS goals
// Two phones play Goals and press Hit about when the ball touches: when the hit shows, and how far loose balls jump.
import { readFile } from 'node:fs/promises';
import { line, sleep, until } from './tools.mjs';
import { server as over } from '../js/link.js';
import { RemoteGame } from '../js/remote.js';
import { HEAD, EACH, HIT, PLAY, STRIKE, THINGS, THING, LOOSE } from '../js/game.js';

process.removeAllListeners('warning');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const [server, via, seconds] = [+process.argv[2] || 20032, +process.argv[3] || 20033, +process.argv[4] || 20];
const wasm = await readFile(new URL('../wasm/game.wasm', import.meta.url));
const game = async () => new RemoteGame((await WebAssembly.instantiate(wasm, {})).instance.exports);
const at = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const MM = 120; // of the radius of an arena of 24 cm

export const measure = async (delay, late) => {
  const l = await line(via, server, { delay, late }), url = `wss://localhost:${via}/api/play`;
  const phones = [];
  for (let i = 0; i < 3; i++) {
    const g = await game();
    let code = i ? phones[0].g.code : '';
    g.open(over(url), code, { name: 'Phone ' + i, color: i, pattern: i });
    await until('welcome', () => g.status === 'on' && g.room);
    phones.push({ g, wrong: [], own: [], first: [], old: [], steps: [], ms: [], x: 0, z: 0, jumps: [], hits: 0, late: 0, sent: 0 });
  }
  phones[0].g.wish({ bots: 1, bot_level: 1, lives: 9 });
  await until('all balls', () => phones.every(p => p.g.room.players.length === 4));
  const shown = [];
  const frame = (p, i, t) => {
    const { g } = p, a = performance.now();
    if (g.known && Math.random() < 0.05) { // a new direction, about three times a second: mostly towards the middle or somebody
      const v = g.out, s = HEAD + g.me * EACH, o = HEAD + Math.floor(Math.random() * 4) * EACH;
      const far = Math.hypot(v[s + 4], v[s + 6]), out = Math.random() < 0.3 && far < 0.5, tx = (far > 0.6 || !out ? 0 : v[o + 4]) - v[s + 4], tz = (far > 0.6 || !out ? 0 : v[o + 6]) - v[s + 6], l = Math.hypot(tx, tz) || 1, turn = Math.random() - 0.5;
      p.x = tx / l + tz / l * turn; p.z = tz / l - tx / l * turn;
    }
    // A thumb is never still.
    const w = 0.03 * Math.sin(t / 90 + i), c = Math.cos(w); [p.x, p.z] = [p.x * c + p.z * w, p.z * c - p.x * w];
    const press = Math.random();
    g.input(p.x, p.z, press < 0.005 ? 1 : press < 0.01 ? 2 : 0);
    const v = g.view(t), s = HEAD + g.me * EACH;
    for (const e of g.events()) if (e.kind === HIT) p.hits++;
    p.ms.push(performance.now() - a);
    // How far from their place in this forecast the others would be, shown as the last state has them.
    for (let k = HEAD; k < HEAD + 4 * EACH; k += EACH) if (k !== s && v[k + 3] === 1 && g.truth[k + 3] === 1) p.old.push(Math.hypot(v[k + 4] - g.truth[k + 4], v[k + 6] - g.truth[k + 6]));
    // How unevenly the own ball is drawn: the change of its speed from picture to picture.
    if (p.px !== undefined && v[s + 3] === 1 && p.ps === 1) p.steps.push(Math.hypot(v[s + 4] - 2 * p.px + p.ppx, v[s + 6] - 2 * p.pz + p.ppz));
    p.ppx = p.px; p.ppz = p.pz; p.px = v[s + 4]; p.pz = v[s + 6]; p.ps = v[s + 3];
  };
  let run = true;
  const timer = setInterval(() => { const t = performance.now(); phones.forEach((p, i) => frame(p, i, t)); }, 16);
  await sleep(1500);
  phones[0].g.wish({ start: true });
  await until('play', () => phones.every(p => p.g.truth[1] === PLAY), 10000);
  phones.forEach(p => { p.hits = p.told = 0; const h = p.g.hear; p.g.hear = (b, kind) => { h.call(p.g, b, kind); if (kind === 20) { const v = new Float32Array(b.slice(1)); for (let i = 0; i < v.length; i += 8) if (v[i] === HIT) p.told++; } }; });
  phones.forEach(p => { p.g.wrong = []; p.g.wrongOwn = []; p.g.trips = []; p.steps = []; p.lates = []; const m = p.g.measure; p.g.measure = b => { m.call(p.g, b); const d = new DataView(b), n = d.getUint32(1, true); p.lates.push(d.getUint32(9, true) - p.g.at[n & 255]); }; });
  const all = [], own = [];
  for (let i = 0; i < seconds * 2; i++) { await sleep(500); for (const p of phones) { all.push(...p.g.wrong.splice(0)); own.push(...p.g.wrongOwn.splice(0)); } }
  clearInterval(timer);
  const ms = phones.flatMap(p => p.ms), lates = phones.flatMap(p => p.lates), g = phones[0].g;
  const r = { delay, late, ping: at(g.trips, 0.5), ahead: g.lead / 60 * 1000, own50: at(own, 0.5) * MM, own95: at(own, 0.95) * MM, all50: at(all, 0.5) * MM, all95: at(all, 0.95) * MM, all99: at(all, 0.99) * MM,
    late50: at(phones.flatMap(p => p.old), 0.5) * MM, late95: at(phones.flatMap(p => p.old), 0.95) * MM, uneven95: at(phones.flatMap(p => p.steps), 0.95) * MM, intime: lates.filter(x => Math.abs(x) <= 1).length / lates.length, ms95: at(ms, 0.95), hits_shown: phones.reduce((n, p) => n + p.hits, 0), hits_true: phones.reduce((n, p) => n + p.told, 0), reconnects: g.reconnects, phase: g.truth[1] };
  phones.forEach(p => p.g.end());
  l.close();
  return r;
};

export const measureGoals = async (delay, late) => {
  const l = await line(via, server, { delay, late }), url = `wss://localhost:${via}/api/play`, phones = [];
  for (let i = 0; i < 2; i++) {
    const g = await game();
    g.open(over(url), i ? phones[0].g.code : '', { name: 'Phone ' + i, color: i, pattern: i });
    await until('welcome', () => g.status === 'on' && g.room);
    phones.push({ g, last: new Map(), jumps: [], strikes: [], told: [], waits: [], pressed: 0, tick: 0 });
  }
  const about = phones[0].g.modes.find(m => m.key === 'goals');
  phones[0].g.wish({ mode: about.mode, option: 1, lives: 9 });
  const frame = (p, t) => {
    const { g } = p, v = g.out, n = v[THINGS];
    let paddle = -1, first = null;
    for (let i = 0, s = THINGS + 1; i < n; i++, s += THING) if (v[s] === 10 && v[s + 8] === g.me) paddle = s;
    let x = 0, z = 0, press = 0;
    if (paddle >= 0) {
      const side = Math.sign(v[paddle + 4]), c = Math.cos(v[paddle + 11]), s_ = Math.sin(v[paddle + 11]);
      for (const [, b] of p.last) { const near = Math.abs(v[paddle + 4]) - b.z * side - b.r - 0.035, fast = b.vz * side; if (b.t === p.t && fast > 0.1 && near > -0.05 && (!first || near / fast < first.time)) first = { time: near / fast, x: b.x + b.vx * Math.min(1, near / fast) }; }
      if (first) { const push = Math.max(-1, Math.min(1, (first.x - v[paddle + 2]) * c * 4)); x = c * push; z = s_ * push; if (first.time < 0.03 && t - p.pressed > 700) { press = 1; p.pressed = t; } }
    }
    g.input(x, z, press);
    const w = g.view(t), dt = (t - p.t) / 1000, now = new Map();
    for (let i = 0, s = THINGS + 1; i < w[THINGS]; i++, s += THING) {
      if (w[s] !== LOOSE) continue;
      const o = p.last.get(w[s + 11]), b = { t, x: w[s + 2], z: w[s + 4], r: w[s + 5], vx: 0, vz: 0 };
      // A ball never moves faster than 3.6 a second: what is beyond that in a picture is a jump.
      if (o) { b.vx = (b.x - o.x) / dt; b.vz = (b.z - o.z) / dt; p.jumps.push(Math.max(0, Math.hypot(b.x - o.x, b.z - o.z) - 3.65 * dt - 0.01)); }
      now.set(w[s + 11], b);
    }
    p.last = now; p.t = t;
    for (const e of g.events()) if (e.kind === STRIKE && e.slot === g.me) { p.strikes.push(e); p.waits.push(performance.now() - p.pressed); }
  };
  const timer = setInterval(() => { const t = performance.now(); phones.forEach(p => frame(p, t)); }, 16);
  await until('both', () => phones.every(p => p.g.room.players.length === 2 && p.g.truth[10] === about.mode));
  await sleep(1500);
  phones[0].g.wish({ start: true });
  await until('play', () => phones.every(p => p.g.truth[1] === PLAY), 10000);
  phones.forEach(p => { p.jumps = []; p.g.trips = []; const h = p.g.hear; p.g.hear = (b, kind) => { h.call(p.g, b, kind); if (kind === 20) { const v = new Float32Array(b.slice(1)); for (let i = 0; i < v.length; i += 8) if (v[i] === STRIKE && v[i + 1] === p.g.me) p.told.push(v[i + 3]); } }; });
  for (let i = 0; i < seconds * 10 && phones[0].g.truth[1] === PLAY; i++) await sleep(100);
  await sleep(300);
  clearInterval(timer);
  const jumps = phones.flatMap(p => p.jumps), all = f => phones.flatMap(f);
  const r = { delay, late, ping: at(phones[0].g.trips, 0.5), jump99: at(jumps, 0.99) * MM, jumpMost: Math.max(...jumps) * MM, hits_shown: all(p => p.strikes).length, hits_true: all(p => p.told).length, shown_best: all(p => p.strikes).filter(e => e.strength > 0.99).length, true_best: all(p => p.told).filter(s => s > 0.99).length, wait50: at(all(p => p.waits), 0.5), wait95: at(all(p => p.waits), 0.95) };
  phones.forEach(p => p.g.end());
  l.close();
  return r;
};

if (process.argv[1].endsWith('lag.mjs')) {
  for (const [d, late] of [[5, 0], [5, 0.05], [30, 0], [30, 0.05], [60, 0], [60, 0.05]]) {
    const r = await (process.argv[5] === 'goals' ? measureGoals : measure)(d, late);
    console.log(Object.entries(r).map(([k, v]) => `${k} ${+v.toFixed(2)}`).join(', '));
  }
  process.exit(0);
}
