// The way to a host's phone, for a connection (connection.js, link.js): links over one wire (rtc.js). The wire outlives them: when it was
// silent for a while, it dials again and says hello with its token, as over the server. When the wire itself is
// gone, or stays silent, another one is begun through the host's code, if that is known.
//
// Words between the two pages, as texts on the sure channel next to the messages of the room:
//   guest: "open N"   a new link begins; hello follows        host: "open N"   what follows belongs to it
//   host: "away", "back"   its page is hidden, and visible again     both: "bye"   leaves for good
//   host: "code CCCC"      how it can be called again
import { HOLD } from './link.js';

const AWAY = 60000; // ms to wait for a host who said that he is away: his clock may stand still, and our place with it
const PACE = 2000;  // ms between two new wires

export class HostWay {
  // wire: one that is open or about to be. call(code): begins another one; code: '' while it isn't known.
  constructor(wire, call = null, code = '') {
    this.call = call;
    this.meeting = code;
    this.n = 0;
    this.link = null;
    this.away = this.left = this.failed = this.stood = this.closed = false;
    this.why = '';       // of a wire that never opened, see broker.js
    this.entry = 120000; // the host may still be inviting others
    this.onmeeting = () => {};
    this.calledAt = -PACE;
    this.take(wire);
  }

  // From here on this wire carries the links.
  take(wire) {
    this.wire = wire;
    this.answered = true;
    this.stood = this.stood || wire.open;
    wire.onopen = () => { this.stood = true; this.greet(); };
    wire.onword = word => {
      const [, code] = /^code ([A-Z2-9]{4})$/.exec(word) || [];
      if (code) { this.meeting = code; this.onmeeting(); }
      if (word === 'open ' + this.n) { this.answered = true; if (this.link) this.link.heard = true; this.forget(); }
      if (word === 'away' || word === 'back') this.away = word === 'away';
      if (word === 'bye') { this.left = true; this.forget(); wire.close(); }
    };
    wire.onmessage = data => { const { link } = this; if (link && link.heard) link.onmessage(data); };
    wire.onclose = () => {
      if (!this.stood) { this.failed = true; this.why = wire.why || ''; }
      const { link } = this;
      this.link = null;
      if (link) link.onclose();
    };
    if (wire.over) wire.onclose(); // given up before anybody listened
  }

  get over() { return this.left || this.failed || this.wire.over && !(this.call && this.meeting); }
  // A wire that stood must be given time in any case; it often recovers by itself.
  get patience() { return this.away ? AWAY : HOLD; }

  // A second wire beside a silent or closed one. Whichever speaks first is the one.
  renew() {
    if (this.next || this.closed || !this.call || !this.meeting) return;
    clearTimeout(this.soon);
    const wait = this.calledAt + PACE - performance.now();
    if (wait > 0) { this.soon = setTimeout(() => { if (this.wire.over) this.renew(); }, wait); return; }
    this.calledAt = performance.now();
    const wire = this.next = this.call(this.meeting);
    wire.onopen = () => {
      const { wire: old } = this;
      this.next = null;
      old.onclose = () => {};
      old.close();
      this.away = false;
      this.take(wire);
      this.greet();
    };
    wire.onclose = () => { if (this.next === wire) this.next = null; };
  }

  forget() { const { next } = this; this.next = null; clearTimeout(this.soon); if (next) { next.onclose = () => {}; next.close(); } }

  dial() {
    if (this.closed || this.over && !this.failed) return null;
    const way = this, link = this.link = {
      heard: false, begun: false, mute: false,
      get ready() { return link.begun && way.wire.open; },
      get over() { return way.over; },
      get blocked() { return way.wire.blocked; },
      send: data => { if (link.heard || !link.mute) way.wire.send(data); },
      close: () => { if (this.link === link) this.link = null; },
    };
    if (this.failed) { setTimeout(() => { if (this.link === link) { this.link = null; link.onclose(); } }); return link; } // told as if it happened now
    if (this.wire.over || this.wire.open && !this.answered && !this.away) this.renew();
    this.greet();
    return link;
  }

  greet() {
    const { wire, link } = this;
    if (!link || !wire.open) return;
    link.begun = true;
    // While the last link wasn't answered, its hello still waits on the sure channel, and would arrive with this one.
    link.mute = !this.answered;
    if (link.mute) return;
    this.answered = false;
    wire.word('open ' + ++this.n);
    setTimeout(() => { if (this.link === link && this.wire === wire && wire.open) link.onopen(); });
  }

  close() { this.closed = true; this.forget(); this.wire.word('bye'); setTimeout(() => this.wire.close(), 300); }
}
