// A game that runs elsewhere: on the server or in a host's phone, reached through a connection (connection.js). Same use
// as LocalGame in game.js. Nothing here touches the page, so it also runs in the tests without a browser.
//
// The core runs here too, a little ahead of the server: by as much as an input needs to get there. So an input counts
// at the same step here and there, and the own ball moves at once. Every state from the server is put into the core,
// and the steps from there to now are made again with the own inputs the server hadn't used. Where that ends up
// elsewhere than before, the difference is shown fading and not as a jump.
// All balls are forecast alike, the others with their last known joystick. The core knows it, and in the short time
// ahead a ball can't leave its way far; shown late instead, others would be hit where they no longer are.
//
// Events: hits, dashes, strikes, jumps and landings come from the forecast, at the moment they are seen; the server's report of
// the same one is left out. What the forecast didn't foresee, such as the dash of somebody else, comes from the server.
// Falls, lives, scores, the end of a round and its winner come only from the server, since they must be true, and so do
// the events that belong to a minigame. The things on the arena are forecast with the balls: a hill is solid and rises
// here at the same step as there, and whose it is shows at once.
import { CoreGame, blend, readEvents, HEAD, EACH, SLOTS, SIZE, PLACE, STEP, LOBBY, COUNTDOWN, PLAY, PLAYING, FALLING, PROTECTED, HIT, DASH, BACK, JUMP, LAND, STRIKE, MISS, THINGS, THING, LOOSE, HELD, DASH_BIT, JUMP_BIT, PRESSES } from './game.js';

import { Connection, jsonOf } from './connection.js';
import { INPUT, WISH, ROOM, STATE, EVENTS, NIGHT } from './link.js';
import { change } from './sides.js';

const KEPT = 256;       // own inputs remembered; a power of 2
const AHEAD = 45;       // steps; further than this from the last state nothing is forecast
const FAR = 0.6;        // a larger difference is a new place and not an error of the forecast
const FADE = 90;        // ms in which a difference fades to 37 %
const SAME = 20;        // steps apart that two reports of the same event can be
const SAMPLES = 6;      // states that settle how far ahead to run
const PACE = 100;       // ms between two sizes while a slider moves
const SIZES = ['x_cm', 'y_cm', 'scale', 'rotation', 'tag_mm'];
const FORESEEN = [HIT, DASH, BACK, JUMP, LAND, STRIKE, MISS];
const now = () => performance.now();
const middle = a => a.sort((x, y) => x - y)[a.length >> 1];
const p95 = a => { a.sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * 0.95))] : undefined; };
const onPlatform = s => s === PLAYING || s === PROTECTED;

export class RemoteGame extends CoreGame {
  constructor(x) {
    super(x);
    this.canPause = false;
    this.dataPtr = x.blood_alloc(2048, 16) >>> 0;
    this.h = x.gm_open(1);
    if (!this.dataPtr || !this.h) throw new Error('Out of memory in the game part.');
    [this.truth, this.before] = [0, 0].map(() => new Float32Array(SIZE));
    this.off = new Float32Array(SLOTS * 3);
    this.turn = new Float32Array(SLOTS * 4);
    this.astray = new Map(); // the same as `off` for loose balls, by their number
    this.at = new Int32Array(KEPT); this.xs = new Float32Array(KEPT); this.zs = new Float32Array(KEPT); this.bits = new Uint8Array(KEPT); this.spots = new Array(KEPT).fill(null);
    const bytes = new ArrayBuffer(16 + HELD * 4);
    // The second one with the phone's place, the third also with how it is held.
    this.packet = new DataView(bytes, 0, 16); this.longer = new DataView(bytes, 0, 16 + PLACE * 4); this.longest = new DataView(bytes);
    this.spot = null; // the place to send
    this.packet.setUint8(0, INPUT);
    this.list = []; this.seen = [];
    this.number = 0; this.dashes = this.jumps = 0;
    this.x_ = this.z_ = this.want = this.held = 0;
    this.me = 0;
    this.lives = 3;
    this.room = null;
    this.night = null; // the night message, or null while the room has sent none
    this.settled = [];
    this.lead = 0;
    this.quiet();
    this.gaps = []; this.trips = []; this.wrong = []; this.wrongOwn = [];
    this.onRoom = this.onNight = this.onStatus = this.onRefused = this.onSeat = () => {}; // for the one who uses it
    const c = this.line = new Connection();
    c.onstatus = s => this.onStatus(s);
    c.onwelcome = w => this.seated(w);
    c.onrefused = code => { this.close(); this.onRefused(code); };
    c.onping = ms => this.trips.push(this.trip = ms);
    c.onmessage = (kind, buffer) => this.hear(buffer, kind);
  }

  quiet() {
    this.old.fill(0); this.old[4] = 1; this.old[5] = 0.15; this.old[3] = -1;
    this.new.set(this.old); this.truth.set(this.old);
    this.off.fill(0); this.turn.fill(0); this.astray.clear();
    this.tick = this.rest = 0; this.rate = 1;
    this.state = null; this.known = false;
  }

  // ---- The connection
  // hello: {name, color, pattern}. The rest as in connection.js.
  open(way, code, hello, token) { this.line.open(way, code, hello, token); }

  close() { this.line.close(); clearTimeout(this.pace); this.pace = null; }

  // Frees what the core holds; the game can't be used afterwards.
  end() { this.close(); this.line.end(); this.x.gm_close(this.h); }

  get status() { return this.line.status; }
  get way() { return this.line.way; }
  get code() { return this.line.code; }
  get sat() { return this.line.sat; }
  get reconnects() { return this.line.reconnects; }

  // The page is about to be hidden: nobody steers.
  sleep() { this.x_ = this.z_ = this.want = this.held = 0; this.spot = null; if (this.line.welcomed) this.sendInput(); }
  wake() { this.line.wake(); }

  // A place, the first time or again.
  seated(w) {
    this.me = w.slot;
    this.night = null; // said again by the room, if there is one
    this.onNight();
    this.stateAt = 0; this.known = false; this.state = null; this.newest = -1;
    this.x_ = this.z_ = this.want = this.held = 0;
    this.sendInput(); // the first one tells the server where the counters stand
    this.onSeat(w.room, w.token);
  }

  // What this player or the host would like; also kept for connecting again.
  wish(what) {
    for (const k of ['name', 'color', 'pattern']) if (k in what) this.line.hello[k] = what[k];
    if (!this.line.welcomed) return;
    if ('lives' in what) { this.lives = what.lives; this.livedAt = now(); }
    if (what.own_size) { this.sizes = this.next = null; clearTimeout(this.pace); this.pace = null; } // what a slider still had to say
    if (!SIZES.some(k => k in what) || !this.isHost) { this.line.tell(WISH, what); return; }
    // A moving slider: counts here at once, goes out at most every 100 ms, and always with its last value. The echo of
    // an earlier value doesn't move it back.
    const now_ = change(what);
    Object.assign(this.room, now_);
    this.sizes = { ...this.sizes, ...now_ };
    this.sizedAt = now();
    this.next = { ...this.next, ...what };
    if (!this.pace) this.pace = setTimeout(() => { this.pace = null; const w = this.next; this.next = null; if (this.line.welcomed) this.line.tell(WISH, w); }, PACE);
  }

  hear(buffer, kind) {
    const t = now();
    if (kind === STATE) {
      const tick = new DataView(buffer).getUint32(9, true);
      if (tick <= this.newest) return; // overtaken by a newer one
      this.newest = tick;
      if (this.stateAt) this.gaps.push(t - this.stateAt);
      this.stateAt = t;
      this.state = buffer; // drawn from the next picture on; an older one that wasn't used is out of date
      this.measure(buffer);
    } else if (kind === EVENTS) {
      if (!this.news) this.news = [];
      readEvents(new Float32Array(buffer.slice(1)), this.news);
      if (this.news.length > 400) this.news.splice(0, 200); // hidden for a while
    } else if (kind === ROOM) {
      this.room = jsonOf(buffer);
      if (this.isHost && this.sizedAt > t - 600) Object.assign(this.room, this.sizes); else this.sizes = null;
      this.onRoom(this.room);
    } else if (kind === NIGHT) {
      this.night = jsonOf(buffer);
      this.onNight();
    }
  }

  // ---- Inputs
  // Taken with the next step. Presses are counted, so none is lost with a message.
  input(x, z, bits) { this.x_ = x; this.z_ = z; this.want |= bits & PRESSES; this.held = bits & ~PRESSES; }
  place(p) { this.spot = p; }

  sendInput() {
    const p = this.packet, n = ++this.number, i = n & (KEPT - 1), { want } = this;
    this.want = 0;
    if (want & DASH_BIT) this.dashes = (this.dashes + 1) & 255;
    if (want & JUMP_BIT) this.jumps = (this.jumps + 1) & 255;
    this.at[i] = this.tick; this.xs[i] = this.x_; this.zs[i] = this.z_; this.bits[i] = want | this.held;
    p.setUint32(1, n, true); p.setFloat32(5, this.x_, true); p.setFloat32(9, this.z_, true);
    p.setUint8(13, this.held); p.setUint8(14, this.dashes); p.setUint8(15, this.jumps);
    const spot = this.spots[i] = this.spot;
    if (spot) {
      for (let k = 0; k < spot.length; k++) this.longest.setFloat32(16 + k * 4, spot[k], true);
      this.put(spot);
      this.spot = null;
    }
    this.line.offer(!spot ? p : spot.length > PLACE ? this.longest : this.longer); // the next one says it all
    return i;
  }

  // ---- The clock: how far ahead of the states to run
  // Every state says which input the server used last. Best is the one meant for that very step.
  measure(buffer) {
    if (!this.known) return;
    const v = new DataView(buffer), used = v.getUint32(1, true);
    if (used < this.since || used > this.number || this.number - used >= KEPT) return;
    const late = v.getUint32(9, true) - this.at[used & (KEPT - 1)];
    if (this.settled) {
      this.settled.push(late);
      if (this.settled.length < SAMPLES) return;
      const by = middle(this.settled);
      if (Math.abs(by) < 1) { this.settled = null; this.late = 0; return; }
      this.shift(by);
      return;
    }
    // The clock runs a little faster or slower until most inputs come in time; single late ones hardly count.
    this.late += Math.max(-1, Math.min(1, late - this.late)) * 0.1;
    this.rate = Math.abs(this.late) > 0.3 ? 1 + Math.max(-0.05, Math.min(0.05, this.late * 0.04)) : 1;
    if (Math.abs(this.late) > 6) { this.settled = []; this.since = this.number + 1; }
  }

  shift(by) {
    this.jump = (this.jump || 0) + by;
    this.settled = [];
    this.since = this.number + 1;
  }

  // ---- States
  adopt(buffer) {
    const { x } = this, bytes = new Uint8Array(buffer, 5), tick = new DataView(buffer).getUint32(9, true), used = new DataView(buffer).getUint32(1, true);
    if (bytes.length > 2048) return;
    new Uint8Array(x.memory.buffer, this.dataPtr, bytes.length).set(bytes);
    if (x.gm_load(this.h, this.dataPtr, bytes.length) !== 1) { if (this.line.wanted) { this.close(); this.onRefused('version'); } return; }
    const [unit] = this.arena, { quarter } = this;
    this.reshape();
    this.read(this.truth);
    // Another unit or a turned arena: all places mean something else now.
    const other = unit !== this.arena[0] || quarter !== this.quarter;
    this.fetch(x.gm_scores, this.scores);
    // In the lobby every ball shows with how many lives a round starts.
    const lives = this.truth[HEAD + this.me * EACH + 2];
    if (this.truth[1] === LOBBY && lives && lives !== this.lives && !(now() - this.livedAt < 600)) { this.lives = lives; if (this.room) this.onRoom(this.room); }
    let start = !this.known || tick - this.tick > 2 || this.tick - tick > AHEAD;
    if (start) {
      // Begun, or cut off for long: from this state on, as far ahead as it was right before, or as a guess.
      this.known = true;
      this.tick = tick + (this.lead || 2 + Math.round((this.trip || 40) * 0.06));
      this.rest = 0;
      this.rate = 1;
      this.settled = [];
      this.since = this.number + 1;
      this.jump = 0;
    } else if (this.jump) {
      const by = Math.max(tick - this.tick, this.jump);
      this.tick += by;
      for (let i = 0; i < KEPT; i++) this.at[i] += by;
      this.jump = 0;
      start = 'moved';
    }
    if (this.tick < tick) { this.tick = tick; start = start || 'moved'; }
    if (!this.settled) this.lead = Math.round(this.tick - tick);
    this.before.set(this.new);

    // Again from the state to now, with the inputs the server had not used.
    let n = used;
    if (this.number - n >= KEPT || n > this.number) n = this.number;
    if (this.tick === tick) { if (this.new[0] < tick) this.old.set(this.new); this.new.set(this.truth); }
    for (let k = tick + 1; k <= this.tick; k++) {
      // A press counts once; what is held stays held in a step without an input of its own, or a throw would leave there.
      let press = 0;
      // The phone's places, too, each at its step: a paddle that follows the phone is forecast like a ball.
      while (n < this.number && this.at[(n + 1) & (KEPT - 1)] <= k) { const i = ++n & (KEPT - 1), spot = this.spots[i]; press |= this.bits[i] & PRESSES; if (spot) this.put(spot); }
      if (n) x.gm_input(this.h, this.me, this.xs[n & (KEPT - 1)], this.zs[n & (KEPT - 1)], press | this.bits[n & (KEPT - 1)] & ~PRESSES);
      x.gm_step(this.h, 1);
      if (k === this.tick - 1) this.read(this.old);
    }
    if (this.tick > tick) { this.read(this.new); if (this.tick === tick + 1) this.old.set(this.truth); }
    this.drain(null);
    if (other) this.old.set(this.new);
    this.ease(other || start);
    if (!other && start !== true) this.slip();
    this.easeLoose(other || start);
  }

  // In the lobby the arena has the shape that belongs to the size in the list of players: the two come by different ways,
  // and the host's slider counts here before the room has heard of it.
  reshape() {
    if (!this.room) return;
    this.read(this.truth);
    if (this.truth[1] !== LOBBY) { this.quarter = !!this.room.quarter; return; }
    const { arena, room } = this, f = this.fit(room);
    if (!f) return;
    this.quarter = f.quarter;
    const unit = this.fits(room) * 12, half = [f.x / 2 / unit, f.y / 2 / unit];
    const right = [unit, 0, ...half, half[0] * f.corners];
    if (unit && right.some((v, i) => Math.abs(arena[i] - v) > 0.01)) this.x.gm_size(this.h, f.x, f.y, room.scale, f.corners);
  }

  // The balls stay where they were drawn; the difference to where they should be fades.
  ease(start) {
    const { before: a, new: b, off, turn } = this;
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, o = i * 3, q = i * 4, was = a[s + 3], is = b[s + 3];
      const dx = a[s + 4] - b[s + 4], dy = a[s + 5] - b[s + 5], dz = a[s + 6] - b[s + 6], far = Math.hypot(dx, dy, dz);
      const same = a[s] && b[s] && start !== true && (was === is || (onPlatform(was) || was === FALLING) && (onPlatform(is) || is === FALLING));
      if (same && !start && this.wrong.length < 2000) { this.wrong.push(far); if (i === this.me) this.wrongOwn.push(far); }
      if (!same || Math.hypot(off[o] + dx, off[o + 1] + dy, off[o + 2] + dz) > FAR) {
        off[o] = off[o + 1] = off[o + 2] = turn[q] = turn[q + 1] = turn[q + 2] = 0;
        continue;
      }
      off[o] += dx; off[o + 1] += dy; off[o + 2] += dz;
      // The small rotation from b to a, as twice the vector part of a * conjugate(b).
      const ax = a[s + 10], ay = a[s + 11], az = a[s + 12], aw = a[s + 13], bx = -b[s + 10], by = -b[s + 11], bz = -b[s + 12], bw = b[s + 13];
      const k = (aw * bw - ax * bx - ay * by - az * bz < 0 ? -2 : 2);
      turn[q] += k * (aw * bx + ax * bw + ay * bz - az * by);
      turn[q + 1] += k * (aw * by - ax * bz + ay * bw + az * bx);
      turn[q + 2] += k * (aw * bz + ax * by - ay * bx + az * bw);
      const l = Math.hypot(turn[q], turn[q + 1], turn[q + 2]);
      if (l > 1) { turn[q] /= l; turn[q + 1] /= l; turn[q + 2] /= l; }
    }
  }

  // The same for the loose balls. A state can give a ball another number than the forecast did: then it is the one of the
  // same owner that is gone.
  slip() {
    const { before: a, new: b, slides } = this, all = g => { const l = []; for (let s = THINGS + 1, n = g[THINGS]; n > 0; n--, s += THING) if (g[s] === LOOSE) l.push(s); return l; }, was = all(a), is = all(b);
    for (const s of is) {
      const id = b[s + 11], o = was.find(o => a[o + 11] === id && a[o + 8] === b[s + 8]) || was.find(o => a[o + 8] === b[s + 8] && !is.some(k => b[k + 11] === a[o + 11]));
      const slide = o && slides.get(a[o + 11]);
      if (!slide) continue;
      const x = slide.x + a[o + 2] - b[s + 2], y = slide.y + a[o + 3] - b[s + 3], z = slide.z + a[o + 4] - b[s + 4], near = Math.hypot(x, y, z) < FAR;
      if (a[o + 11] !== id) slides.delete(a[o + 11]);
      slides.set(id, near ? { x, y, z } : { x: 0, y: 0, z: 0 });
    }
  }

  // The same for loose balls that nobody threw: somebody else's paddle hit one harder than foreseen.
  easeLoose(start) {
    const { before: a, new: b, astray } = this, next = new Map();
    for (let i = 0, s = THINGS + 1; start !== true && i < b[THINGS]; i++, s += THING) {
      if (b[s] !== LOOSE || this.slides.has(b[s + 11])) continue; // a thrown one is moved by slip()
      for (let k = 0, o = THINGS + 1; k < a[THINGS]; k++, o += THING) {
        if (a[o] !== LOOSE || a[o + 11] !== b[s + 11]) continue;
        const was = astray.get(b[s + 11]) || [0, 0, 0], off = was.map((v, n) => v + a[o + 2 + n] - b[s + 2 + n]);
        if (Math.hypot(...off) <= FAR) next.set(b[s + 11], off);
        break;
      }
    }
    this.astray = next;
  }

  // ---- What to draw
  // The next steps, each with a new input.
  go(passed) {
    this.rest += Math.min(passed, 1000) / 1000 / STEP * this.rate;
    let n = Math.floor(this.rest);
    this.rest -= n;
    const last = this.truth[0] + AHEAD;
    for (; n > 0 && this.tick < last; n--) {
      this.tick++;
      const i = this.sendInput(), final = n === 1 || this.tick === last;
      this.x.gm_input(this.h, this.me, this.xs[i], this.zs[i], this.bits[i]);
      if (final) { [this.old, this.new] = [this.new, this.old]; if (this.tick > this.old[0] + 1) this.read(this.old); }
      this.x.gm_step(this.h, 1);
      if (final) this.read(this.new);
      this.drain(this.list);
    }
    if (n > 0) this.rest = 0;
  }

  view(t) {
    const passed = Math.max(0, t - this.last || 0), { state } = this;
    this.last = t;
    // After a hiccup of the page the state can be ahead of the forecast: then time goes on first.
    const ahead = state && this.known && new DataView(state).getUint32(9, true) > this.tick;
    if (ahead) this.go(passed);
    if (state) { this.state = null; this.adopt(state); }
    if (!ahead && this.known) this.go(passed);
    this.fetch(this.x.gm_phones, this.phones);
    const out = blend(this.old, this.new, Math.min(1, this.rest), this.out), { off, turn, truth } = this, keep = Math.exp(-Math.min(passed, 1000) / FADE);
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, o = i * 3, q = i * 4;
      if (!out[s]) continue;
      off[o] *= keep; off[o + 1] *= keep; off[o + 2] *= keep;
      turn[q] *= keep; turn[q + 1] *= keep; turn[q + 2] *= keep;
      out[s + 4] += off[o]; out[s + 5] += off[o + 1]; out[s + 6] += off[o + 2];
      const tx = turn[q] / 2, ty = turn[q + 1] / 2, tz = turn[q + 2] / 2, tw = Math.sqrt(Math.max(0, 1 - tx * tx - ty * ty - tz * tz));
      const x = out[s + 10], y = out[s + 11], z = out[s + 12], w = out[s + 13];
      out[s + 10] = tw * x + tx * w + ty * z - tz * y;
      out[s + 11] = tw * y - tx * z + ty * w + tz * x;
      out[s + 12] = tw * z + tx * y - ty * x + tz * w;
      out[s + 13] = tw * w - tx * x - ty * y - tz * z;
      out[s + 2] = truth[s] ? truth[s + 2] : out[s + 2];
    }
    for (let i = 0, s = THINGS + 1; this.astray.size && i < out[THINGS]; i++, s += THING) {
      const by = out[s] === LOOSE && this.astray.get(out[s + 11]);
      if (by) for (let n = 0; n < 3; n++) out[s + 2 + n] += by[n] *= keep;
    }
    // The end of a countdown may be foreseen, nothing else about the round.
    if (!(truth[1] === COUNTDOWN && out[1] === PLAY)) { out[1] = truth[1]; out[3] = truth[3]; if (out[1] !== COUNTDOWN) out[2] = truth[2]; }
    return out;
  }

  // Those of the forecast, and those of the server that weren't foreseen.
  events() {
    const { seen, tick } = this, list = [], add = e => { list.push(e); if (FORESEEN.includes(e.kind)) seen.push(e); };
    while (seen.length && Math.abs(tick - seen[0].tick) > 200) seen.shift();
    for (const e of this.list.splice(0)) if (FORESEEN.includes(e.kind)) add(e);
    if (this.news) {
      for (const e of this.news) {
        if (FORESEEN.includes(e.kind)) {
          if (tick - e.tick > 60) continue; // from long ago
          if (seen.some(o => o.kind === e.kind && Math.abs(o.tick - e.tick) <= SAME && (o.slot === e.slot && o.other === e.other || o.slot === e.other && o.other === e.slot))) continue;
        }
        add(e);
      }
      this.news = null;
    }
    return list;
  }

  get people() { return this.room ? this.room.players.filter(p => !p.bot).length : 0; }
  get isHost() { return !!this.room && this.status === 'on' && this.room.host === this.me; }

  // For the telemetry, once a second. Corrections in mm on the table.
  metrics() {
    const mm = this.arena[0] * 10, own = p95(this.wrongOwn.splice(0));
    return { ping_ms: this.trips.length ? middle(this.trips.splice(0)) : undefined, state_gap_ms_p95: p95(this.gaps.splice(0)), correction_mm_p95: mm * p95(this.wrong.splice(0)),
      correction_own_mm_p95: own === undefined ? undefined : mm * own, ahead_ms: this.lead ? this.lead * STEP * 1000 : undefined, reconnects: this.reconnects, room_players: this.people };
  }
}
