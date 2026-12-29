// The connection to the side that holds the game: a place there, kept over losses, and the messages of docs/plan.md,
// "Playing together". It carries hello, wishes, inputs and states without knowing what they mean. Links come from a way
// (link.js). Nothing here touches the page.
//
// status is 'joining', 'on', 'lost' or 'gone'. For the one who uses it:
//   onstatus(status), onwelcome({slot, room, token}), onrefused(code), onping(ms)
//   onmessage(kind, buffer)   a room, night, state or events message; only after the welcome
import { HELLO, PING, WELCOME, PONG, REFUSED } from './link.js';

const VERSION = 2;
const SILENT = 2500;    // ms without a word: the connection is dead
const TRY = 4000;       // ms for one attempt to connect
const encoder = new TextEncoder(), decoder = new TextDecoder();
const now = () => performance.now();
export const jsonOf = buffer => JSON.parse(decoder.decode(new Uint8Array(buffer, 1)));

export class Connection {
  constructor() {
    this.status = 'joining';
    this.reconnects = 0;
    this.wanted = this.welcomed = this.sat = false; // sat: had a place once
    this.onstatus = this.onwelcome = this.onrefused = this.onping = this.onmessage = () => {};
  }

  // hello: what the other side learns of this player, sent again after every loss. token: of the old place, or ''.
  open(way, code, hello, token = '') {
    Object.assign(this, { way, code, hello, token, wanted: true });
    this.lostAt = now();
    this.dog = setInterval(() => this.watch(), 500);
    this.connect();
  }

  close() {
    this.wanted = false;
    clearInterval(this.dog); clearTimeout(this.again);
    this.drop();
  }

  // Closes, and leaves the way for good.
  end() { this.close(); if (this.way) this.way.close(); }

  drop() {
    const { link } = this;
    this.link = null;
    if (link) link.close();
  }

  set(status) { if (this.status !== status) { this.status = status; this.onstatus(status); } }

  connect() {
    clearTimeout(this.again);
    this.drop();
    this.triedAt = this.heardAt = now();
    this.welcomed = false;
    const link = this.way.dial(this.code);
    if (!link) { this.lost(); return; }
    this.link = link;
    link.onopen = () => { if (link === this.link) this.tell(HELLO, { v: VERSION, ...this.hello, token: this.token }); };
    link.onmessage = data => { if (link === this.link) this.hear(data); };
    link.onclose = () => { if (link === this.link) this.lost(); };
  }

  // Try again at once, then every second, as long as the place is kept.
  lost() {
    const t = now();
    this.drop();
    if (this.status === 'on') { this.lostAt = t; this.reconnects++; this.set('lost'); }
    if (!this.wanted) return;
    if (this.way.over || t - this.lostAt > (this.sat ? this.way.patience : this.way.entry)) { this.wanted = false; clearInterval(this.dog); this.set('gone'); return; }
    clearTimeout(this.again);
    this.again = setTimeout(() => this.connect(), Math.max(t - this.lostAt < 1000 ? 100 : 0, 1000 - (t - this.triedAt)));
  }

  watch() {
    if (!this.link) return;
    const t = now();
    if (this.welcomed ? t - this.heardAt > SILENT : t - this.triedAt > TRY) { this.lost(); return; }
    if (!this.welcomed) return;
    const b = new DataView(new ArrayBuffer(9));
    b.setUint8(0, PING); b.setFloat64(1, t, true);
    this.post(b);
  }

  // The page is back. Whatever happened meanwhile, the time for connecting again starts now.
  wake() {
    if (!this.wanted) return;
    const t = now();
    this.lostAt = t;
    if (!this.link || this.link.over) { if (this.status === 'on') { this.reconnects++; this.set('lost'); } this.connect(); } else this.heardAt = Math.min(this.heardAt, t - SILENT + 1000);
  }

  // ---- Messages
  post(data) { if (this.link && this.link.ready) this.link.send(data); }

  // For what the next message says again: left out when the way out is blocked.
  offer(data) { if (this.link && !this.link.blocked) this.post(data); }

  tell(kind, what) {
    const text = encoder.encode(JSON.stringify(what)), b = new Uint8Array(text.length + 1);
    b[0] = kind; b.set(text, 1);
    this.post(b);
  }

  hear(buffer) {
    const kind = new Uint8Array(buffer, 0, 1)[0], t = now();
    this.heardAt = t;
    if (kind === WELCOME) {
      const w = jsonOf(buffer);
      this.code = w.room; this.token = w.token;
      this.welcomed = this.sat = true;
      this.onwelcome(w);
      this.set('on');
    } else if (kind === REFUSED) {
      this.close();
      this.onrefused(jsonOf(buffer).code);
    } else if (!this.welcomed) return; // without a fixed order, a state can come before the welcome
    else if (kind === PONG) this.onping(t - new DataView(buffer).getFloat64(1, true));
    else this.onmessage(kind, buffer);
  }
}
