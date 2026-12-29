// The game core (wasm/game.wasm, contract in docs/plan.md) running on this phone. No rules here: this file moves
// bytes, keeps the clock and draws nothing.
//
// What the screen (play.js) needs from any source of the game, be it this one, a server or a host phone:
//   me                  own slot
//   canPause            false where others play on
//   input(x, z, bits)   what the player wants, in table axes, length up to 1; bits: DASH_BIT, JUMP_BIT, on the press
//   view(t)             what to draw at the moment t (ms, any even clock): 272 numbers as gm_view gives them. Reused.
//   events()            [{kind, slot, other, strength, x, y, z, tick}] since the last call
//   knows(what, value): has this core that number for gm_tune?
// Only from the one on this phone: start(bots, level), pause(on), tune(what, value). For the others see remote.js.

export const HEAD = 16, EACH = 16, SLOTS = 16, SIZE = HEAD + SLOTS * EACH;
export const LOBBY = 0, COUNTDOWN = 1, PLAY = 2, OVER = 3;
export const OUT = 0, PLAYING = 1, FALLING = 2, WAITING = 3, PROTECTED = 4;
export const HIT = 1, DASH = 2, FALL = 3, BACK = 4, GONE = 5, WON = 6, START = 7, JUMP = 8, LAND = 9;
export const DASH_BIT = 1, JUMP_BIT = 2, JUMP_SPEED = 18; // the last one is a number for gm_tune

const URL_WASM = new URL('../wasm/game.wasm', import.meta.url);
export const STEP = 1 / 60;
const LONGEST = 0.25; // seconds made up for at most; after a longer gap the game simply goes on from where it was
const MOST_EVENTS = 128;

// Between two views: k = 0 is a, 1 is b. Balls that appear, vanish or jump to another place aren't moved smoothly.
export const blend = (a, b, k, out) => {
  out.set(b);
  for (let s = HEAD; s < SIZE; s += EACH) {
    if (!a[s] || !b[s] || Math.abs(a[s + 4] - b[s + 4]) + Math.abs(a[s + 5] - b[s + 5]) + Math.abs(a[s + 6] - b[s + 6]) > 0.4) continue;
    for (let i = s + 4; i < s + 7; i++) out[i] = a[i] + (b[i] - a[i]) * k;
    let dot = 0, len = 0;
    for (let i = s + 10; i < s + 14; i++) dot += a[i] * b[i];
    for (let i = s + 10; i < s + 14; i++) { out[i] = (dot < 0 ? -a[i] : a[i]) * (1 - k) + b[i] * k; len += out[i] * out[i]; }
    len = Math.sqrt(len) || 1;
    for (let i = s + 10; i < s + 14; i++) out[i] /= len;
  }
  return out;
};

// A copy of the core and the places in its memory where it writes.
export class CoreGame {
  static async load() {
    const r = await fetch(URL_WASM).catch(() => { throw new Error('The game could not be loaded. Is this phone still connected?'); });
    if (!r.ok) throw new Error('The game part (game.wasm) is missing on this server.');
    return new this((await WebAssembly.instantiate(await r.arrayBuffer(), {})).instance.exports);
  }

  constructor(x) {
    this.x = x;
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    this.viewPtr = x.blood_alloc(SIZE * 4, 16) >>> 0;
    this.eventPtr = x.blood_alloc(MOST_EVENTS * 32, 16) >>> 0;
    if (!this.viewPtr || !this.eventPtr) throw new Error('Out of memory in the game part.');
    [this.old, this.new, this.out] = [0, 0, 0].map(() => new Float32Array(SIZE));
    this.h = 0n;
  }

  knows(what, value) {
    const h = this.x.gm_open(1), yes = this.x.gm_tune(h, what, value) === 1;
    this.x.gm_close(h);
    return yes;
  }

  // Views of the memory are made anew each time: it may have grown.
  read(into, h = this.h) {
    if (this.x.gm_view(h, this.viewPtr, SIZE) !== SIZE) throw new Error('The game part gives no view.');
    into.set(new Float32Array(this.x.memory.buffer, this.viewPtr, SIZE));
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
    this.open(0);
  }

  // A fresh game with everybody on their places, still in the lobby.
  open(bots, level = 1, seed = Math.random() * 2 ** 32 >>> 0) {
    const { x } = this;
    x.gm_close(this.h);
    this.h = x.gm_open(seed);
    if (!this.h) throw new Error('The game part could not start.');
    this.tunes.forEach((v, what) => x.gm_tune(this.h, what, v));
    this.me = x.gm_join(this.h, 0) - 1;
    this.bots = []; // their slots
    this.crowd(bots, level);
    this.rest = 0;
    this.paused = false;
    this.read(this.new);
    this.old.set(this.new);
  }

  // Changes the bots in the lobby; those who stay go on. level: 1 easy, 2 medium, 3 hard.
  crowd(bots, level) {
    if (level !== this.level) while (this.bots.length) this.x.gm_leave(this.h, this.bots.pop());
    this.level = level;
    while (this.bots.length > bots) this.x.gm_leave(this.h, this.bots.pop());
    while (this.bots.length < bots) { const slot = this.x.gm_join(this.h, level) - 1; if (slot < 0) break; this.bots.push(slot); }
  }

  start(bots, level) { this.open(bots, level); return this.x.gm_start(this.h) === 1; }
  pause(on) { this.paused = on; }
  input(x, z, bits) { this.x.gm_input(this.h, this.me, x, z, bits); }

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
    return blend(this.old, this.new, Math.min(1, this.rest / STEP), this.out);
  }

  events() { const list = []; this.drain(list); return list; }
}
