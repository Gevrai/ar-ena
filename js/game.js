// The game core (wasm/game.wasm, contract in docs/plan.md) running on this phone. No rules here: this file moves
// bytes, keeps the clock and draws nothing.
//
// What the screen (play.js) needs from any source of the game, be it this one, a server or a host phone:
//   me                  own slot
//   canPause            false where others play on
//   input(x, z, bits)   what the player wants, in table axes, length up to 1; bits: DASH_BIT (or hit), JUMP_BIT, on the press, and
//                       CHARGE_BIT as long as the button is held
//   place(p)            where this phone is and looks, six numbers in the arena's unit; not called while that isn't sure. For
//                       who throws four more: how the phone is held (gm_hold)
//   hand(p)             the ball in hand of a phone at these ten numbers, or null: {x, y, z, r (0: nothing is in the hand, the ball at x, y, z is struck instead), power, falls, missed, dots}
//   release(g, ms, hand) moves the loose balls of a view a little, so that a thrown one starts where it was seen
//   view(t)             what to draw at the moment t (ms, any even clock): 272 numbers as gm_view gives them, then from THINGS on their number
//                       and 12 for each as gm_things gives them. Reused.
//   arena               at its full size, as gm_arena gives it: cm of a unit, does its length lie along the table's x, half its
//                       width, half its length, its corners' radius
//   fit(sides)          how the minigame (mode) lies in such a play area (sides.js): {x, y: its sides in cm, the shorter one first,
//                       corners, quarter: is it turned by a right angle}
//   quarter             the same of the arena that the core has now
//   fits(sides)         the scale that is used there
//   scores, phones      17 and 96 numbers, as gm_scores and gm_phones give them; kept up by view()
//   modes, about        what every minigame says about itself, in the order of the list, and the present one with its option (gm_about)
//   told                the present one's own numbers for its module (gm_told)
//   events()            [{kind, slot, other, strength, x, y, z, tick}] since the last call
//   knows(what, value): has this core that number for gm_tune?
// Only from the one on this phone: start(bots, level), pause(on), tune(what, value), choose(what). For the others see remote.js.

export const HEAD = 16, EACH = 16, SLOTS = 16, VIEW = HEAD + SLOTS * EACH;
export const THINGS = VIEW, THING = 12, MOST_THINGS = 48, SIZE = VIEW + 1 + MOST_THINGS * THING;
export const PLACE = 6, HELD = 10; // numbers for a phone, and with how it is held
export const HILL = 1, LOOSE = 2, RING = 3, MARK = 4, LINE = 5, BOARDS = 6, DOME = 7, WALL = 8, PIECE = 11; // kinds of things
export const LOBBY = 0, COUNTDOWN = 1, PLAY = 2, OVER = 3;
export const OUT = 0, PLAYING = 1, FALLING = 2, WAITING = 3, PROTECTED = 4;
export const HIT = 1, DASH = 2, FALL = 3, BACK = 4, GONE = 5, WON = 6, START = 7, JUMP = 8, LAND = 9, THROWN = 30, TURN = 31, ROUND = 32, STRIKE = 33, MISS = 34;
export const DASH_BIT = 1 /* the hit button, too */, JUMP_BIT = 2, CHARGE_BIT = 4, PRESSES = DASH_BIT | JUMP_BIT, JUMP_SPEED = 18; // the last one is a number for gm_tune

import { bitsOf } from './extras.js';

const URL_WASM = new URL('../wasm/game.wasm', import.meta.url);
export const STEP = 1 / 60;
const LONGEST = 0.25; // seconds made up for at most; after a longer gap the game simply goes on from where it was
const MOST_EVENTS = 128;
const MOST_HAND = 6 + 12 * 3; // numbers of gm_hand
const SLIDE = 70; // ms in which a thrown ball gets from where it was seen to its true place, to 37 %
const NEAR = 1.5; // further away it isn't the ball from the hand

// Between two views: k = 0 is a, 1 is b. Balls that appear, vanish or jump to another place aren't moved smoothly.
export const blend = (a, b, k, out) => {
  out.set(b);
  for (let s = HEAD; s < VIEW; s += EACH) {
    if (!a[s] || !b[s] || Math.abs(a[s + 4] - b[s + 4]) + Math.abs(a[s + 5] - b[s + 5]) + Math.abs(a[s + 6] - b[s + 6]) > 0.4) continue;
    for (let i = s + 4; i < s + 7; i++) out[i] = a[i] + (b[i] - a[i]) * k;
    let dot = 0, len = 0;
    for (let i = s + 10; i < s + 14; i++) dot += a[i] * b[i];
    for (let i = s + 10; i < s + 14; i++) { out[i] = (dot < 0 ? -a[i] : a[i]) * (1 - k) + b[i] * k; len += out[i] * out[i]; }
    len = Math.sqrt(len) || 1;
    for (let i = s + 10; i < s + 14; i++) out[i] /= len;
  }
  // A thing that stays where it is may rise or sink; one that is elsewhere is drawn there at once.
  // Loose balls change places in the list, but keep their number (11).
  for (let s = THINGS + 1, n = 0; n < b[THINGS]; n++, s += THING) {
    let o = s;
    if (b[s] === LOOSE) for (let i = 0, p = THINGS + 1; i < a[THINGS]; i++, p += THING) if (a[p] === LOOSE && a[p + 11] === b[s + 11]) { o = p; break; }
    if (n >= a[THINGS] && o === s || a[o] !== b[s] || a[o + 11] !== b[s + 11] || Math.abs(a[o + 2] - b[s + 2]) + Math.abs(a[o + 4] - b[s + 4]) > 0.4) continue;
    for (const i of [2, 3, 4, 6]) out[s + i] = a[o + i] + (b[s + i] - a[o + i]) * k;
  }
  return out;
};

// How far inside a rounded rectangle a place is, seen from its middle: above 0 inside. hx, hz: half its sides.
export const inside = (x, z, hx, hz, corner) => {
  const r = Math.min(corner, hx, hz), dx = Math.abs(x) - hx + r, dz = Math.abs(z) - hz + r;
  return r - Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - Math.min(Math.max(dx, dz), 0);
};
// The height of a floor that is a roof, `high` in its middle: as in the core (Block.roof in game/sim/shape.blood).
export const roof = (x, z, hx, hz, high) => high / hz * (Math.max(0, hz - Math.abs(z)) + 1.25 * hx * Math.min(1, Math.max(0, (Math.abs(x) / hx - 0.25) / 0.75)) ** 2);
// The height on which a ball at this place would lie: 0 for the platform, more on something raised.
export const floorAt = (g, x, z) => {
  let y = 0;
  for (let s = THINGS + 1, n = g[THINGS]; n > 0; n--, s += THING) {
    if (g[s] !== HILL && g[s] !== DOME && g[s] !== WALL && g[s] !== PIECE || !(g[s + 6] > 0)) continue;
    const deep = inside(x - g[s + 2], z - g[s + 4], g[s + 5], g[s + 7], g[s + 10]);
    if (deep > 0) y = Math.max(y, g[s] !== DOME ? g[s + 3] + g[s + 6] : g[s + 1] === 1 ? roof(x, z, g[s + 5], g[s + 7], 2 * g[s + 6]) : 2 * g[s + 6] * (1 - (1 - deep / g[s + 5]) ** 2));
  }
  return y;
};

// A minigame as one of its options has it, where those are games of their own (`variants` in gm_about); always the same object.
const forms = new WeakMap();
export const formOf = (about, option) => {
  if (!about || !about.variants || !about.variants[option - 1]) return about;
  if (!forms.has(about)) forms.set(about, about.variants.map(v => ({ ...about, ...v })));
  return forms.get(about)[option - 1];
};

const MOST_TOLD = 24;
const TEXT = 4096; // bytes; the longest description of a minigame

// A copy of the core and the places in its memory where it writes.
export class CoreGame {
  static async load() {
    const r = await fetch(URL_WASM).catch(() => { throw new Error('The game could not be loaded. Is this phone still connected?'); });
    if (!r.ok) throw new Error('The game part (game.wasm) is missing on this server.');
    return new this((await WebAssembly.instantiate(await r.arrayBuffer(), {})).instance.exports);
  }

  constructor(x) {
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    this.x = x;
    this.viewPtr = x.blood_alloc(VIEW * 4, 16) >>> 0;
    this.textPtr = x.blood_alloc(TEXT, 16) >>> 0; // things, scores, phones and descriptions, one after the other
    this.eventPtr = x.blood_alloc(MOST_EVENTS * 32, 16) >>> 0;
    if (!this.viewPtr || !this.eventPtr || !this.textPtr) throw new Error('Out of memory in the game part.');
    [this.old, this.new, this.out] = [0, 0, 0].map(() => new Float32Array(SIZE));
    this.arena = new Float32Array([12, 0, 1, 1, 1]);
    this.quarter = false;
    this.scores = new Float32Array(SLOTS + 1); this.phones = new Float32Array(SLOTS * PLACE);
    this.slides = new Map(); // a loose ball's number: how far from its place it is drawn
    this.h = 0n;
    this.modes = this.describe();
  }

  describe() {
    const { x, textPtr: p } = this, list = [];
    for (const mode of new Uint32Array(x.memory.buffer, p, x.gm_modes(p, TEXT / 4)).slice()) {
      const n = x.gm_about(mode, p, TEXT);
      if (n && n <= TEXT) list.push(JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, p, n).slice())));
    }
    return list;
  }

  get about() { return formOf(this.modes.find(m => m.mode === this.new[10]) || this.modes[0], this.new[11]); }

  // The minigame's own numbers for its module (gm_told).
  get told() { const n = this.x.gm_told(this.h, this.textPtr, MOST_TOLD); return new Float32Array(this.x.memory.buffer, this.textPtr, n).slice(); }

  // Numbers that a call of the core writes: gm_scores, gm_phones.
  fetch(call, into) { if (call(this.h, this.textPtr, into.length)) into.set(new Float32Array(this.x.memory.buffer, this.textPtr, into.length)); }

  // In a round as in the lobby; whether there is a ball to throw says the view.
  hand(p) {
    const { x, textPtr: at } = this, memory = () => new Float32Array(x.memory.buffer, at, MOST_HAND);
    memory().set(p);
    const n = x.gm_hand(this.h, this.me, at, p.length, at + 64, MOST_HAND);
    if (!n) return null;
    const v = new Float32Array(x.memory.buffer, at + 64, n).slice();
    return { x: v[0], y: v[1], z: v[2], r: v[3], power: v[4], falls: v[5] === 1, missed: v[5] === 2, dots: v.subarray(6) };
  }

  // hand: the ball in hand as it would be drawn now, if it was still charging in the picture before, otherwise null.
  release(g, ms, hand) {
    const { slides } = this, keep = Math.exp(-ms / SLIDE);
    for (const o of slides.values()) o.there = false;
    for (let s = THINGS + 1, n = g[THINGS]; n > 0; n--, s += THING) {
      if (g[s] !== LOOSE) continue;
      let o = slides.get(g[s + 11]);
      if (o) { o.x *= keep; o.y *= keep; o.z *= keep; } else {
        slides.set(g[s + 11], o = { x: 0, y: 0, z: 0 });
        if (hand && g[s + 8] === this.me) {
          const x = hand.x - g[s + 2], y = hand.y - g[s + 3], z = hand.z - g[s + 4];
          if (Math.hypot(x, y, z) < NEAR) { o.x = x; o.y = y; o.z = z; }
        }
      }
      o.there = true;
      g[s + 2] += o.x; g[s + 3] += o.y; g[s + 4] += o.z;
    }
    for (const [id, o] of slides) if (!o.there) slides.delete(id);
  }

  // The team of every slot, 0 for none, in a minigame that has teams; otherwise null.
  get teams() { return this.about.teams && this.x.gm_teams(this.h, this.textPtr, SLOTS) ? new Uint32Array(this.x.memory.buffer, this.textPtr, SLOTS).slice() : null; }

  // Are all in one team, so that no round can start?
  get oneSided() {
    const { teams } = this, sides = new Set();
    if (!teams) return false;
    for (let i = 0; i < SLOTS; i++) if (this.new[HEAD + i * EACH]) sides.add(teams[i] || 3 + i);
    return sides.size === 1;
  }

  knows(what, value) {
    const h = this.x.gm_open(1), yes = this.x.gm_tune(h, what, value) === 1;
    this.x.gm_close(h);
    return yes;
  }

  fit(a) {
    if (!this.x.gm_fit(a.mode, a.fill || 0, a.own_size ? 0 : a.x_cm, a.own_size ? 0 : a.y_cm, this.textPtr, 4)) return null;
    const [x, y, corners, quarter] = new Float32Array(this.x.memory.buffer, this.textPtr, 4);
    return { x, y, corners, quarter: !!quarter };
  }
  fits(a) { const f = this.fit(a); return f ? this.x.gm_scale(f.x, f.y, a.scale) : 0; }

  // Tells the core where this phone is.
  put(p) { this.x.gm_phone(this.h, this.me, ...p.slice(0, PLACE)); if (p.length > PLACE) this.x.gm_hold(this.h, this.me, ...p.slice(PLACE)); }

  // Views of the memory are made anew each time: it may have grown.
  read(into, h = this.h) {
    if (this.x.gm_view(h, this.viewPtr, VIEW) !== VIEW) throw new Error('The game part gives no view.');
    into.set(new Float32Array(this.x.memory.buffer, this.viewPtr, VIEW));
    const n = into[THINGS] = Math.min(MOST_THINGS, this.x.gm_things(h, this.textPtr, MOST_THINGS * THING));
    if (n) into.set(new Float32Array(this.x.memory.buffer, this.textPtr, n * THING), THINGS + 1);
    if (this.x.gm_arena(h, this.textPtr, 5)) this.arena.set(new Float32Array(this.x.memory.buffer, this.textPtr, 5));
  }

  // What happened in the core since the last call; `list` gets it.
  drain(list) {
    const n = this.x.gm_events(this.h, this.eventPtr, MOST_EVENTS * 8);
    if (n && list) readEvents(new Float32Array(this.x.memory.buffer, this.eventPtr, n * 8), list);
  }
}

export const readEvents = (v, list) => {
  for (let i = 0; i + 8 <= v.length; i += 8) list.push({ kind: v[i], slot: v[i + 1], other: v[i + 2], strength: v[i + 3], x: v[i + 4], y: v[i + 5], z: v[i + 6], tick: v[i + 7] });
};

export class LocalGame extends CoreGame {
  constructor(x) {
    super(x);
    this.canPause = true;
    this.tunes = new Map();
    this.team = 0; // the own one, 1 or 2; a new game forgets it, so it is set again
    this.chosen = { mode: this.modes[0].mode, option: 0, size: [24, 24, 1, 1], quarter: false, extras: {} };
    this.open(0);
  }

  // A fresh game with everybody on their places, still in the lobby.
  open(bots, level = 1, seed = Math.random() * 2 ** 32 >>> 0) {
    const { x } = this;
    x.gm_close(this.h);
    this.h = x.gm_open(seed);
    if (!this.h) throw new Error('The game part could not start.');
    this.tunes.forEach((v, what) => x.gm_tune(this.h, what, v));
    this.set();
    this.me = x.gm_join(this.h, 0) - 1;
    this.bots = []; // their slots
    this.crowd(bots, level);
    this.rest = 0;
    this.paused = false;
    this.read(this.new);
    this.old.set(this.new);
  }

  // The minigame, its option and the arena, as far as the core takes them now: in the lobby.
  set() {
    const { mode, option, size, extras } = this.chosen;
    this.x.gm_mode(this.h, mode, option);
    this.x.gm_size(this.h, ...size);
    this.quarter = !!this.chosen.quarter;
    this.x.gm_extras(this.h, bitsOf(extras));
  }

  // Counts at once in the lobby, otherwise from the next start on. what: any of {mode, option, size: as gm_size takes it, quarter, extras (extras.js)}.
  choose(what) {
    Object.assign(this.chosen, what);
    if (this.new[1] !== LOBBY) return;
    this.set();
    this.read(this.new);
    this.old.set(this.new);
  }

  // Changes the bots in the lobby; those who stay go on. level: 1 easy, 2 medium, 3 hard.
  crowd(bots, level) {
    if (level !== this.level) while (this.bots.length) this.x.gm_leave(this.h, this.bots.pop());
    this.level = level;
    while (this.bots.length > bots) this.x.gm_leave(this.h, this.bots.pop());
    while (this.bots.length < bots) { const slot = this.x.gm_join(this.h, level) - 1; if (slot < 0) break; this.bots.push(slot); }
    this.side();
  }

  // As in a room: with a team of one's own the bots fill the smaller side, without one nobody has a team. In the lobby only.
  side() {
    const { x, h, team } = this, sides = [0, team === 1 ? 1 : 0, team === 2 ? 1 : 0];
    x.gm_team(h, this.me, team);
    for (const slot of this.bots) { const t = !team ? 0 : sides[1] <= sides[2] ? 1 : 2; sides[t]++; x.gm_team(h, slot, t); }
  }

  // 0 none, 1 or 2; counts in the minigames with teams.
  join(team) {
    this.team = team;
    if (this.new[1] !== LOBBY) return;
    this.side();
    this.read(this.new);
    this.old.set(this.new);
  }

  // The new game knows at once where the phone is: a minigame may deal the places by it.
  start(bots, level) { this.open(bots, level); if (this.spot && performance.now() - this.spotAt < 1000) this.place(this.spot); return this.x.gm_start(this.h) === 1; }
  pause(on) { this.paused = on; }
  input(x, z, bits) { this.x.gm_input(this.h, this.me, x, z, bits); }
  place(p) { this.spot = p; this.spotAt = performance.now(); this.put(p); }

  // null: back to the normal number, from the next start on.
  tune(what, value) {
    if (value === null) this.tunes.delete(what);
    else if (this.x.gm_tune(this.h, what, value)) this.tunes.set(what, value);
  }

  view(t) {
    const passed = Math.min(LONGEST, Math.max(0, (t - this.last) / 1000 || 0));
    this.last = t;
    if (!this.paused) {
      this.rest += passed;
      const n = Math.floor(this.rest / STEP);
      this.rest -= n * STEP;
      if (n > 1) { this.x.gm_step(this.h, n - 1); this.read(this.new); }
      if (n > 0) {
        [this.old, this.new] = [this.new, this.old];
        this.x.gm_step(this.h, 1);
        this.read(this.new);
      }
    }
    this.fetch(this.x.gm_scores, this.scores);
    this.fetch(this.x.gm_phones, this.phones);
    return blend(this.old, this.new, Math.min(1, this.rest / STEP), this.out);
  }

  events() { const list = []; this.drain(list); return list; }
}
