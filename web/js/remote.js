// A game that runs elsewhere: on the server, later on a host's phone. Same use as LocalGame in game.js; messages as in
// docs/plan.md, "Playing together". Nothing here touches the page, so it also runs in the tests without a browser.
//
// The core runs here too, a little ahead of the server: by as much as an input needs to get there. So an input counts
// at the same step here and there, and the own ball moves at once. Every state from the server is put into the core,
// and the steps from there to now are made again with the own inputs the server hadn't used. Where that ends up
// elsewhere than before, the difference is shown fading and not as a jump.
// All balls are forecast alike, the others with their last known joystick. The core knows it, and in the short time
// ahead a ball can't leave its way far; shown late instead, others would be hit where they no longer are.
//
// Events: hits, dashes, jumps and landings come from the forecast, at the moment they are seen; the server's report of
// the same one is left out. What the forecast didn't foresee, such as the dash of somebody else, comes from the server.
// Falls, lives, the end of a round and its winner come only from the server, since they must be true.
import { CoreGame, blend, readEvents, HEAD, EACH, SLOTS, SIZE, STEP, LOBBY, COUNTDOWN, PLAY, PLAYING, FALLING, PROTECTED, HIT, DASH, BACK, JUMP, LAND, DASH_BIT, JUMP_BIT } from './game.js';

const HELLO = 1, INPUT = 2, WISH = 3, PING = 4, WELCOME = 17, ROOM = 18, STATE = 19, EVENTS = 20, PONG = 21, REFUSED = 22;
const KEPT = 256;       // own inputs remembered; a power of 2
const AHEAD = 45;       // steps; further than this from the last state nothing is forecast
const FAR = 0.6;        // a larger difference is a new place and not an error of the forecast
const FADE = 90;        // ms in which a difference fades to 37 %
const SAME = 20;        // steps apart that two reports of the same event can be
const SAMPLES = 6;      // states that settle how far ahead to run
const SILENT = 2500;    // ms without a word: the connection is dead
const PACE = 100;       // ms between two sizes while a slider moves
const TRY = 4000;       // ms for one attempt to connect
export const HOLD = 20000;     // ms the server keeps the place
const FORESEEN = [HIT, DASH, BACK, JUMP, LAND];
const encoder = new TextEncoder(), decoder = new TextDecoder();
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
    this.scratch = x.gm_open(1);
    if (!this.dataPtr || !this.h || !this.scratch) throw new Error('Out of memory in the game part.');
    [this.truth, this.before] = [0, 0].map(() => new Float32Array(SIZE));
    this.off = new Float32Array(SLOTS * 3);
    this.turn = new Float32Array(SLOTS * 4);
    this.at = new Int32Array(KEPT); this.xs = new Float32Array(KEPT); this.zs = new Float32Array(KEPT); this.bits = new Uint8Array(KEPT);
    this.packet = new DataView(new ArrayBuffer(16));
    this.packet.setUint8(0, INPUT);
    this.list = []; this.seen = [];
    this.number = 0; this.dashes = this.jumps = 0;
    this.x_ = this.z_ = this.want = 0;
    this.me = 0;
    this.lives = 3;
    this.room = null;
    this.settled = [];
    this.lead = 0;
    this.quiet();
    this.gaps = []; this.trips = []; this.wrong = []; this.wrongOwn = []; this.reconnects = 0;
    // For the one who uses it: status is 'joining', 'on', 'lost' or 'gone'.
    this.status = 'joining';
    this.onRoom = this.onStatus = this.onRefused = this.onSeat = () => {};
  }

  quiet() {
    this.old.fill(0); this.old[4] = 1; this.old[5] = 0.15; this.old[3] = -1;
    this.new.set(this.old); this.truth.set(this.old);
    this.off.fill(0); this.turn.fill(0);
    this.tick = this.rest = 0; this.rate = 1;
    this.state = null; this.known = false;
  }

  // ---- The connection
  // url: address of /api/play without a room. hello: {name, color, pattern}. token: of the old place, or ''.
  open(url, code, hello, token = '') {
    Object.assign(this, { url, code, hello, token, wanted: true });
    this.lostAt = now();
    this.dog = setInterval(() => this.watch(), 500);
    this.connect();
  }

  close() {
    this.wanted = false;
    clearInterval(this.dog); clearTimeout(this.again); clearTimeout(this.pace);
    this.pace = null;
    this.drop();
  }

  // Frees what the core holds; the game can't be used afterwards.
  end() { this.close(); this.x.gm_close(this.h); this.x.gm_close(this.scratch); }

  drop() {
    const { ws } = this;
    this.ws = null;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try { ws.close(); } catch (e) { /* it never opened */ }
  }

  set(status) { if (this.status !== status) { this.status = status; this.onStatus(status); } }

  connect() {
    clearTimeout(this.again);
    this.drop();
    this.triedAt = this.heardAt = now();
    this.welcomed = false;
    const ws = this.ws = new WebSocket(this.url + (this.code ? '?room=' + encodeURIComponent(this.code) : ''));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => this.tell(HELLO, { v: 1, ...this.hello, token: this.token });
    ws.onmessage = e => { if (ws === this.ws && typeof e.data !== 'string') this.hear(e.data); };
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }

  // Try again at once, then every second, as long as the server keeps the place.
  lost() {
    const t = now();
    this.drop();
    if (this.status === 'on') { this.lostAt = t; this.reconnects++; this.set('lost'); }
    if (!this.wanted) return;
    if (t - this.lostAt > (this.sat ? HOLD : 5000)) { this.wanted = false; clearInterval(this.dog); this.set('gone'); return; }
    clearTimeout(this.again);
    this.again = setTimeout(() => this.connect(), Math.max(t - this.lostAt < 1000 ? 100 : 0, 1000 - (t - this.triedAt)));
  }

  watch() {
    if (!this.ws) return;
    const t = now();
    if (this.welcomed ? t - this.heardAt > SILENT : t - this.triedAt > TRY) { this.lost(); return; }
    if (!this.welcomed) return;
    const b = new DataView(new ArrayBuffer(9));
    b.setUint8(0, PING); b.setFloat64(1, t, true);
    this.post(b);
  }

  // The page is about to be hidden: nobody steers.
  sleep() { this.x_ = this.z_ = this.want = 0; if (this.welcomed) this.sendInput(); }

  // The page is back. Whatever happened meanwhile, the time for connecting again starts now.
  wake() {
    if (!this.wanted) return;
    const t = now();
    this.lostAt = t;
    if (!this.ws || this.ws.readyState > 1) { if (this.status === 'on') { this.reconnects++; this.set('lost'); } this.connect(); } else this.heardAt = Math.min(this.heardAt, t - SILENT + 1000);
  }

  post(data) { if (this.ws && this.ws.readyState === 1) this.ws.send(data); }

  tell(kind, what) {
    const text = encoder.encode(JSON.stringify(what)), b = new Uint8Array(text.length + 1);
    b[0] = kind; b.set(text, 1);
    this.post(b);
  }

  // What this player or the host would like; also kept for connecting again.
  wish(what) {
    for (const k of ['name', 'color', 'pattern']) if (k in what) this.hello[k] = what[k];
    if (!this.welcomed) return;
    if ('lives' in what) this.lives = what.lives;
    if (!('diameter_cm' in what || 'tag_mm' in what) || !this.isHost) { this.tell(WISH, what); return; }
    // A moving slider: counts here at once, goes out at most every 100 ms, and always with its last value. The echo of
    // an earlier value doesn't move it back.
    Object.assign(this.room, what);
    this.sizes = { ...this.sizes, ...what };
    this.sizedAt = now();
    this.next = { ...this.next, ...what };
    if (!this.pace) this.pace = setTimeout(() => { this.pace = null; const w = this.next; this.next = null; if (this.welcomed) this.tell(WISH, w); }, PACE);
  }

  hear(buffer) {
    const kind = new Uint8Array(buffer, 0, 1)[0], t = now();
    this.heardAt = t;
    const json = () => JSON.parse(decoder.decode(new Uint8Array(buffer, 1)));
    if (kind === STATE) {
      if (this.stateAt) this.gaps.push(t - this.stateAt);
      this.stateAt = t;
      this.state = buffer; // drawn from the next picture on; an older one that wasn't used is out of date
      this.measure(buffer);
    } else if (kind === EVENTS) {
      if (!this.news) this.news = [];
      readEvents(new Float32Array(buffer.slice(1)), this.news);
      if (this.news.length > 400) this.news.splice(0, 200); // hidden for a while
    } else if (kind === PONG) this.trips.push(this.trip = t - new DataView(buffer).getFloat64(1, true));
    else if (kind === ROOM) {
      this.room = json();
      if (this.isHost && this.sizedAt > t - 600) Object.assign(this.room, this.sizes); else this.sizes = null;
      this.probe = 3; // the state that waits may be older than this
      this.onRoom(this.room);
    } else if (kind === WELCOME) {
      const w = json();
      this.me = w.slot; this.code = w.room; this.token = w.token;
      this.welcomed = this.sat = true;
      this.stateAt = 0; this.known = false; this.state = null;
      this.x_ = this.z_ = this.want = 0;
      this.sendInput(); // the first one tells the server where the counters stand
      this.onSeat(w.room, w.token);
      this.set('on');
    } else if (kind === REFUSED) {
      const { code } = json();
      this.wanted = false;
      this.close();
      this.onRefused(code);
    }
  }

  // ---- Inputs
  // Taken with the next step. Presses are counted, so none is lost with a message.
  input(x, z, bits) { this.x_ = x; this.z_ = z; this.want |= bits; }

  sendInput() {
    const p = this.packet, n = ++this.number, i = n & (KEPT - 1), { want } = this;
    this.want = 0;
    if (want & DASH_BIT) this.dashes = (this.dashes + 1) & 255;
    if (want & JUMP_BIT) this.jumps = (this.jumps + 1) & 255;
    this.at[i] = this.tick; this.xs[i] = this.x_; this.zs[i] = this.z_; this.bits[i] = want;
    p.setUint32(1, n, true); p.setFloat32(5, this.x_, true); p.setFloat32(9, this.z_, true);
    p.setUint8(13, 0); p.setUint8(14, this.dashes); p.setUint8(15, this.jumps);
    // When the way out is blocked the next one says it all.
    if (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount < 1000) this.ws.send(p);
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
    if (x.gm_load(this.h, this.dataPtr, bytes.length) !== 1) { if (this.wanted) { this.close(); this.onRefused('version'); } return; }
    if (this.probe && --this.probe === 0) this.askLives(bytes.length);
    this.read(this.truth);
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
      let bits = 0;
      while (n < this.number && this.at[(n + 1) & (KEPT - 1)] <= k) bits |= this.bits[++n & (KEPT - 1)];
      if (n) x.gm_input(this.h, this.me, this.xs[n & (KEPT - 1)], this.zs[n & (KEPT - 1)], bits);
      x.gm_step(this.h, 1);
      if (k === this.tick - 1) this.read(this.old);
    }
    if (this.tick > tick) { this.read(this.new); if (this.tick === tick + 1) this.old.set(this.truth); }
    this.drain(null);
    this.ease(start);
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

  // How many lives a round would start with: the messages don't say, but the core does when it starts one.
  askLives(length) {
    const { x, scratch, before } = this;
    if (x.gm_load(scratch, this.dataPtr, length) !== 1) return;
    this.read(before, scratch);
    if (before[1] === LOBBY) {
      x.gm_join(scratch, 1);
      if (x.gm_start(scratch) !== 1) return;
      this.read(before, scratch);
    }
    let most = 0;
    for (let s = HEAD; s < SIZE; s += EACH) if (before[s]) most = Math.max(most, before[s + 2]);
    if (before[1] !== COUNTDOWN || !most || most === this.lives) return;
    this.lives = most;
    this.onRoom(this.room);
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
      out[s + 2] = truth[1] === LOBBY ? this.lives : truth[s] ? truth[s + 2] : out[s + 2];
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

  // For the telemetry, once a second. Corrections in mm at the present size of the arena.
  metrics() {
    const mm = (this.room ? this.room.diameter_cm : 24) * 5, own = p95(this.wrongOwn.splice(0));
    return { ping_ms: this.trips.length ? middle(this.trips.splice(0)) : undefined, state_gap_ms_p95: p95(this.gaps.splice(0)), correction_mm_p95: mm * p95(this.wrong.splice(0)),
      correction_own_mm_p95: own === undefined ? undefined : mm * own, ahead_ms: this.lead ? this.lead * STEP * 1000 : undefined, reconnects: this.reconnects, room_players: this.people };
  }
}
