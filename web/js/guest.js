// The way to a host's phone, for a connection (connection.js, link.js): links over one wire (rtc.js). The wire outlives them: when it was
// silent for a while, it dials again and says hello with its token, as over the server.
//
// Words between the two pages, as texts on the sure channel next to the messages of the room:
//   guest: "open N"   a new link begins; hello follows        host: "open N"   what follows belongs to it
//   host: "away", "back"   its page is hidden, and visible again     both: "bye"   leaves for good
import { HOLD } from './link.js';

const AWAY = 60000; // ms to wait for a host who said that he is away: his clock may stand still, and our place with it

export class HostWay {
  constructor(wire) {
    this.wire = wire;
    this.n = 0;
    this.link = null;
    this.answered = true;
    this.away = this.left = false;
    this.entry = 120000; // the host may still be inviting others
    wire.onword = word => {
      if (word === 'open ' + this.n) { this.answered = true; if (this.link) this.link.heard = true; }
      if (word === 'away' || word === 'back') this.away = word === 'away';
      if (word === 'bye') { this.left = true; wire.close(); }
    };
    wire.onmessage = data => { const { link } = this; if (link && link.heard) link.onmessage(data); };
    wire.onclose = () => { const { link } = this; this.link = null; if (link) link.onclose(); };
  }

  get over() { return this.wire.over; }
  // A wire that stood must be given time in any case; it often recovers by itself.
  get patience() { return this.away ? AWAY : HOLD; }

  dial() {
    const { wire } = this;
    if (wire.over) return null;
    // While the last link wasn't answered, its hello still waits on the sure channel, and would arrive with this one.
    const again = !this.answered;
    if (!again) { this.answered = false; wire.word('open ' + ++this.n); }
    const link = this.link = {
      heard: false,
      get ready() { return wire.open; },
      get over() { return wire.over; },
      get blocked() { return wire.blocked; },
      send: data => { if (link.heard || !again) wire.send(data); },
      close: () => { if (this.link === link) this.link = null; },
    };
    if (!again) setTimeout(() => { if (this.link === link && wire.open) link.onopen(); });
    return link;
  }

  close() { this.wire.word('bye'); setTimeout(() => this.wire.close(), 300); }
}
