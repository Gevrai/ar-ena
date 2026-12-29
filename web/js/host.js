// The room of a host's phone: room/ as WebAssembly (contract in docs/plan.md, "Phone to phone"). This file keeps its
// clock and carries messages between it and the links: one within this page for the host's own connection, and a wire
// (rtc.js) for every guest. The words on the wires are described in guest.js. No rules of the game here.
import { WELCOME } from './link.js';

const URL_WASM = new URL('../wasm/room.wasm', import.meta.url);
const STEP = 1000 / 60;
const MOST_LATE = 30;     // steps; further behind, the clock starts anew: the page was asleep
const SILENT = 5000;      // ms without a word until a guest counts as lost; a visible page sends 60 a second
const FORGOTTEN = 60000;  // ms until its wire is given up
const UNUSED = 600000;    // the same for one that never played: people take their time with texts
const CUT = 2050;         // bytes; the room refuses anything longer than 2049, so the rest needn't go in
const MOST_WIRES = 24;    // more than there are places, so that a late one learns that the game is full
const OPENINGS = 20;      // links a wire may begin at once, and one more each second
const FLEETING = 1, LAST = 2, HEAD = 5, CHANCE = 32, OWN = 1;
const encoder = new TextEncoder();
const now = () => performance.now();

export class HostRoom {
  static async load() {
    const r = await fetch(URL_WASM).catch(() => { throw new Error('The room could not be loaded. Is this phone still connected?'); });
    if (!r.ok) throw new Error('The room part (room.wasm) is missing here.');
    return new HostRoom((await WebAssembly.instantiate(await r.arrayBuffer(), {})).instance.exports);
  }

  constructor(x) {
    this.x = x;
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    this.size = 16384;
    this.data = x.blood_alloc(this.size, 16) >>> 0;
    this.luck = x.blood_alloc(CHANCE, 16) >>> 0;
    const [seed] = crypto.getRandomValues(new Uint32Array(1));
    this.h = this.data && this.luck ? x.rm_open(seed) : 0n;
    if (!this.h) throw new Error('Out of memory in the room part.');
    this.code = '';
    this.meeting = ''; // the code under which guests can call this phone; told to them for coming back
    this.onover = () => {};
    this.last = OWN;
    this.own = null;   // {id, link}
    this.guests = new Set(); // {wire, id: 0 without a link, heard, openings}
    this.over = false;
    this.patience = Infinity; // as a way for the own connection: the room can't get lost
    this.entry = 5000;
    this.times = []; this.turns = []; this.late = this.bytes = this.dropped = 0;
    this.steps = 0;
    this.start = this.before = now();
    this.clock();
    this.seen = () => this.tell(document.hidden ? 'away' : 'back');
    // Closed or left for another page; a locked screen doesn't do this.
    this.left = e => { if (!e.persisted) this.close(true); };
    document.addEventListener('visibilitychange', this.seen);
    window.addEventListener('pagehide', this.left);
  }

  clock() {
    const tick = () => this.tick(), plain = () => { if (!this.over) this.timer = this.timer || setInterval(tick, STEP); };
    try {
      this.ticker = new Worker(new URL('./ticker.js', import.meta.url));
      this.ticker.onmessage = tick;
      this.ticker.onerror = plain;
    } catch (e) { plain(); }
  }

  // ---- The room
  // Views of the memory are made anew each time: it may have grown.
  put(at, bytes) { new Uint8Array(this.x.memory.buffer, at, bytes.length).set(bytes); }

  connect(code) {
    const c = encoder.encode(code), id = ++this.last;
    this.put(this.data, c);
    this.put(this.luck, crypto.getRandomValues(new Uint8Array(CHANCE)));
    this.x.rm_connect(this.h, id, this.data, c.length, this.luck, CHANCE);
    return id;
  }

  receive(id, data) {
    const bytes = new Uint8Array(data.buffer || data, data.byteOffset || 0, Math.min(data.byteLength, CUT));
    this.put(this.data, bytes);
    this.x.rm_receive(this.h, id, this.data, bytes.length);
    this.deliver();
  }

  // Hands out what the room has to say. A message can cause the next one at once, which then waits for its turn here.
  deliver() {
    if (this.busy || this.over) return;
    this.busy = true;
    try {
      for (let n; (n = this.x.rm_take(this.h, this.data, this.size));) {
        if (n > this.size) {
          this.x.blood_free(this.data, this.size);
          this.size = 2 * n;
          this.data = this.x.blood_alloc(this.size, 16) >>> 0;
          if (!this.data) throw new Error('Out of memory in the room part.');
          continue;
        }
        const m = new Uint8Array(this.x.memory.buffer, this.data, n), id = new DataView(m.buffer, this.data, 4).getUint32(0, true), flags = m[4];
        this.pass(id, flags, m.slice(HEAD));
        if (this.over) return;
      }
    } finally { this.busy = false; }
  }

  pass(id, flags, data) {
    if (this.own && this.own.id === id) {
      const { link } = this.own;
      if (!this.code && data[0] === WELCOME) this.named(data);
      if (data.length) link.onmessage(data.buffer);
      if (flags & LAST) { this.x.rm_gone(this.h, id); if (this.own && this.own.link === link) this.own = null; link.over = true; link.onclose(); }
      return;
    }
    let g = null;
    for (const one of this.guests) if (one.id === id) g = one;
    if (!g) { this.x.rm_gone(this.h, id); return; }
    if (data.length) {
      if (flags & FLEETING && g.wire.blocked) this.dropped++;
      else { g.wire.send(data); this.bytes += data.length; }
    }
    if (flags & LAST) this.lost(g);
  }

  // The own welcome tells the room's code; guests who were faster than the host waited for it.
  named(welcome) {
    this.code = JSON.parse(new TextDecoder().decode(welcome.subarray(1))).room;
    for (const g of this.guests) if (g.early) { const { early, hello } = g; g.early = g.hello = null; this.begin(g, early); if (hello) this.receive(g.id, hello); }
  }

  // ---- Time
  tick() {
    if (this.over) return;
    const t = now(), due = Math.round((t - this.start) / STEP) - this.steps;
    if (t - this.before > MOST_LATE * STEP) for (const g of this.guests) g.heard = t; // asleep: what they said still waits
    this.late = Math.max(this.late, t - this.before - STEP);
    this.before = t;
    if (due > 0) {
      if (due > MOST_LATE) { this.start = t; this.steps = 0; } else this.steps += due;
      for (let i = 0; i < Math.min(due, MOST_LATE); i++) {
        const a = now();
        this.x.rm_step(this.h, STEP);
        const b = now();
        this.deliver();
        if (this.over) return;
        this.times.push(b - a);
        this.turns.push(now() - a);
      }
      if (this.times.length > 5000) this.times.length = this.turns.length = 0; // nobody asks
    }
    for (const g of [...this.guests]) {
      if (g.id && t - g.heard > SILENT) this.lost(g);
      if (t - g.heard > (g.played ? FORGOTTEN : UNUSED)) g.wire.close();
    }
  }

  // ---- The host's own page, as a way for its connection
  dial() {
    if (this.over) return null;
    if (this.own) this.x.rm_gone(this.h, this.own.id);
    const id = this.connect(this.code), own = this.own = { id };
    const link = own.link = {
      ready: true, over: false, blocked: false,
      send: data => { if (this.own === own && !this.over) this.receive(id, data); },
      close: () => { if (this.own === own) { this.own = null; if (!this.over) this.x.rm_gone(this.h, id); } },
    };
    setTimeout(() => { if (this.own === own && !this.over) link.onopen(); });
    return link;
  }

  // ---- Guests
  // A wire that is about to open, or is open already.
  join(wire) {
    if (this.guests.size >= MOST_WIRES) for (const g of this.guests) if (!g.wire.open) { g.wire.close(); break; }
    if (this.over || this.guests.size >= MOST_WIRES) { wire.close(); return; }
    const g = { wire, id: 0, early: null, hello: null, played: false, heard: now(), openings: OPENINGS, openedAt: now() };
    this.guests.add(g);
    wire.onopen = () => { g.heard = now(); if (this.meeting) wire.word('code ' + this.meeting); if (document.hidden) wire.word('away'); };
    wire.onclose = () => { this.lost(g); this.guests.delete(g); };
    wire.onmessage = data => { g.heard = now(); if (g.id) this.receive(g.id, data); else if (g.early && !g.hello) g.hello = data.slice(0, CUT); };
    wire.onword = word => {
      const t = g.heard = now(), [, n] = /^open (\d{1,9})$/.exec(word) || [];
      if (word === 'bye') { wire.close(); return; }
      g.openings = Math.min(OPENINGS, g.openings + (t - g.openedAt) / 1000) - 1;
      g.openedAt = t;
      if (!n || g.openings < 0) { wire.close(); return; } // nothing our page would say
      if (this.code) this.begin(g, n); else { g.early = n; g.hello = null; }
    };
    if (wire.open) wire.onopen();
  }

  begin(g, n) {
    this.lost(g);
    g.id = this.connect(this.code);
    g.played = true;
    g.wire.word('open ' + n);
  }

  lost(g) {
    if (!g.id || this.over) return;
    this.x.rm_gone(this.h, g.id);
    g.id = 0;
  }

  invite(code) { this.meeting = code; if (code) this.tell('code ' + code); }

  tell(word) { for (const g of this.guests) g.wire.word(word); }

  // The game ends for everybody. atOnce: the page is going, nothing can wait.
  close(atOnce) {
    if (this.over) return;
    this.tell('bye');
    this.over = true;
    if (this.ticker) this.ticker.terminate();
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.seen);
    window.removeEventListener('pagehide', this.left);
    const wires = [...this.guests].map(g => g.wire), end = () => wires.forEach(w => w.close());
    if (atOnce) end(); else setTimeout(end, 500);
    this.x.rm_close(this.h);
    this.h = 0n;
    this.onover();
  }

  // For the telemetry, once a second: like the server's own.
  metrics() {
    const p95 = a => { const s = a.splice(0).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : undefined; };
    const steps = this.times.length, ms = this.turns.reduce((n, v) => n + v, 0), m = { host_step_ms_p95: p95(this.times), host_turn_ms_p95: p95(this.turns), host_steps: steps, host_ms: ms, host_late_ms_max: this.late,
      host_out_bytes: this.bytes, host_states_dropped: this.dropped, host_guests: [...this.guests].filter(g => g.id).length };
    this.late = this.bytes = this.dropped = 0;
    return m;
  }
}
