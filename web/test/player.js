// Runs in the pages of p2p-lag.mjs: plays without drawing, as the phones in lag.mjs do, and measures.
import { RemoteGame } from '../js/remote.js';
import { HostRoom } from '../js/host.js';
import { HostWay } from '../js/guest.js';
import { Wire } from '../js/rtc.js';
import { HEAD, EACH, HIT } from '../js/game.js';

const MM = 120; // of the radius of an arena of 24 cm
const at = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const players = [], wires = [];
let room = null, text = null;

export const host = async () => { room = await HostRoom.load(); window.room = room; await enter(room, 0); };
export const invite = offer => new Promise(ok => { const w = new Wire({ more: false, send: ok }); w.hear(offer); room.join(w); });
export const call = () => new Promise(ok => { const w = new Wire({ more: false, send: ok }); wires.push(w); w.call(); });
export const connect = async (answer, i) => { const w = wires[wires.length - 1]; await new Promise(ok => { w.onopen = ok; w.hear(answer); }); await enter(new HostWay(w), i); };

const enter = async (way, i) => {
  const g = await RemoteGame.load(), p = { g, x: 0, z: 0, all: [], own: [], sent: new Map(), trips: [], gaps: [], hits: 0 };
  const send = g.sendInput, hear = g.hear;
  g.sendInput = function () { const k = send.call(this); p.sent.set(this.number, performance.now()); p.sent.delete(this.number - 300); return k; };
  g.hear = function (b) {
    if (new Uint8Array(b, 0, 1)[0] === 19) { const n = new DataView(b).getUint32(1, true), t = performance.now(); if (p.sent.has(n)) { p.trips.push(t - p.sent.get(n)); p.sent.delete(n); } if (p.last) p.gaps.push(t - p.last); p.last = t; }
    hear.call(this, b);
  };
  players.push(p);
  await new Promise(ok => { g.onStatus = s => { if (s === 'on') ok(); }; g.open(way, '', { name: 'Phone ' + i, color: i, pattern: i }); });
};

const frame = (p, i, t) => {
  const { g } = p;
  if (g.known && Math.random() < 0.05) {
    const v = g.out, s = HEAD + g.me * EACH, o = HEAD + Math.floor(Math.random() * 4) * EACH;
    const far = Math.hypot(v[s + 4], v[s + 6]), out = Math.random() < 0.3 && far < 0.5, tx = (far > 0.6 || !out ? 0 : v[o + 4]) - v[s + 4], tz = (far > 0.6 || !out ? 0 : v[o + 6]) - v[s + 6], l = Math.hypot(tx, tz) || 1, turn = Math.random() - 0.5;
    p.x = tx / l + tz / l * turn; p.z = tz / l - tx / l * turn;
  }
  const w = 0.03 * Math.sin(t / 90 + i), c = Math.cos(w), press = Math.random();
  [p.x, p.z] = [p.x * c + p.z * w, p.z * c - p.x * w];
  g.input(p.x, p.z, press < 0.005 ? 1 : press < 0.01 ? 2 : 0);
  g.view(t);
  for (const e of g.events()) if (e.kind === HIT) p.hits++;
};
setInterval(() => { const t = performance.now(); players.forEach((p, i) => frame(p, i, t)); }, 16);

export const wish = w => players[0].g.wish(w);
export const phase = () => players[0].g.truth[1];
export const balls = () => players[0].g.room.players.length;
export const clear = () => { for (const p of players) { p.all = []; p.own = []; p.trips = []; p.gaps = []; p.hits = 0; p.g.wrong = []; p.g.wrongOwn = []; } if (room) room.metrics(); };
setInterval(() => { for (const p of players) { p.all.push(...p.g.wrong.splice(0)); p.own.push(...p.g.wrongOwn.splice(0)); } }, 500);
export const report = () => {
  const of = k => players.flatMap(p => p[k]), [all, own, trips, gaps] = [of('all'), of('own'), of('trips'), of('gaps')], g = players[0].g;
  return { ping: at(g.trips.slice(-30), 0.5), own95: at(own, 0.95) * MM, all50: at(all, 0.5) * MM, all95: at(all, 0.95) * MM, all99: at(all, 0.99) * MM, input_to_state50: at(trips, 0.5), input_to_state95: at(trips, 0.95), state_gap95: at(gaps, 0.95), reconnects: g.reconnects, hits: players.reduce((n, p) => n + p.hits, 0) };
};
export const load = () => room.metrics();
