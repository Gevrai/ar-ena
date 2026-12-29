// What a connection (connection.js) talks through. A way leads to the side that holds the game; dial() opens a link on it:
//   way.dial(code)   a link, or null when there is nobody any more
//   way.over         true when dialling again is pointless
//   way.entry, way.patience   ms to go on trying before there is a place, and after a loss
//   way.close()      leaves for good
//   link.ready, link.over, link.blocked (too much still waiting to go out)
//   link.send(data), link.close(), and what the user of it sets: link.onopen, onmessage(ArrayBuffer), onclose
// Here the one to a server. guest.js has the one to a host's phone, host.js the one within that phone.
// Kinds of messages, their first byte (docs/plan.md).
export const HELLO = 1, INPUT = 2, WISH = 3, PING = 4, WELCOME = 17, ROOM = 18, STATE = 19, EVENTS = 20, PONG = 21, REFUSED = 22, NIGHT = 23;
// Those that are out of date soon: they may be lost or overtaken where a link can do that.
export const QUICK = new Set([INPUT, PING, STATE, EVENTS, PONG]);
export const HOLD = 20000; // ms a lost place is kept

class SocketLink {
  constructor(url) {
    const ws = this.ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => this.onopen();
    ws.onmessage = e => { if (typeof e.data !== 'string') this.onmessage(e.data); };
    ws.onclose = () => this.onclose();
  }
  get ready() { return this.ws.readyState === 1; }
  get over() { return this.ws.readyState > 1; }
  get blocked() { return this.ws.bufferedAmount >= 1000; }
  send(data) { this.ws.send(data); }
  close() {
    const { ws } = this;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try { ws.close(); } catch (e) { /* it never opened */ }
  }
}

// url: address of /api/play without a room.
export const server = url => ({
  over: false, entry: 5000, patience: HOLD,
  dial: code => new SocketLink(url + (code ? '?room=' + encodeURIComponent(code) : '')),
  close() {},
});
