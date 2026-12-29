// Meeting by a short code, through a service that speaks the protocol of PeerJS (peerjs-server 1.x), without its library.
// Only the texts of invite.js go there. What the service sees besides: the internet address of each phone, the code, and
// the addresses in the wifi that the texts carry. Once two phones have their wire, nothing more of theirs passes through it.
//
// The protocol, as in peerjs/lib/socket.ts and peerjs-server/src: a WebSocket to <url>?key=peerjs&id=..&token=.. holds an id
// as long as it is open. Messages are JSON {type, src, dst, payload}; the service sets src.
//   from it: OPEN (the id is ours; missing when the same token comes back), ID-TAKEN, ERROR, INVALID-KEY,
//            EXPIRE (nobody of that name came within 5 s)
//   passed on to dst: OFFER, ANSWER, CANDIDATE, LEAVE. Our own HEARTBEAT keeps the id for 60 s and more.
// Everything that comes in was written by somebody unknown.
//
// service: {url, prefix}: the host waits as prefix + code, guests call from prefix + 'g-' + something random.
import { Wire } from './rtc.js';

export const SIGNS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that are mistaken for each other
const BEAT = 20000;        // ms; also asks whether the way still works, by a message to ourselves
const REACH = 10000;       // ms for the service to answer
const ANSWER = 12000;      // ms for the host to answer
const MEET = 15000;        // ms from the answer to an open wire
const UNUSED = 30000;      // ms a host waits for a guest's wire
const AGAIN = [1000, 30000]; // ms before trying the service again: at first, at most
const LONGEST = 2000;      // signs of a message
const MANY = 24;           // offers at once, and one more each second
const FEW = 20;            // texts of one guest
const now = () => performance.now();
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b & 31).toString(32)).join('');
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), v => SIGNS[v % SIGNS.length]).join('');

// One id at the service. on: {open, taken, lost, text(from, type, text), nobody}; after taken or lost it is over.
class Post {
  constructor(url, id, token, on) {
    Object.assign(this, { id, on, over: false, open: false, waiting: [] });
    this.reach = setTimeout(() => this.end('lost'), REACH);
    try { this.ws = new WebSocket(`${url}?key=peerjs&id=${id}&token=${token}`); } catch (e) { setTimeout(() => this.end('lost')); return; }
    this.ws.onopen = () => this.ask();
    this.ws.onclose = () => this.end('lost');
    this.ws.onmessage = e => this.hear(e.data);
  }

  hear(data) {
    if (this.over || typeof data !== 'string' || data.length > LONGEST) return;
    let m;
    try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    const { type, src, payload } = m;
    if (type === 'OPEN' || src === this.id && type === 'CANDIDATE') { this.asked = false; this.stands(); } // the second one is our own question
    else if (type === 'ID-TAKEN') this.end('taken');
    else if (type === 'ERROR' || type === 'INVALID-KEY') this.end('lost');
    else if (type === 'EXPIRE') this.on.nobody();
    else if (['OFFER', 'ANSWER', 'CANDIDATE'].includes(type) && typeof src === 'string' && src.length < 64 && typeof payload === 'string') this.on.text(src, type, payload);
  }

  stands() {
    if (this.open) return;
    this.open = true;
    clearTimeout(this.reach);
    this.beat = setInterval(() => { if (this.asked) this.end('lost'); else this.ask(); }, BEAT);
    this.waiting.splice(0).forEach(m => this.put(m));
    this.on.open();
  }

  ask() { this.asked = true; this.put({ type: 'HEARTBEAT' }); this.put({ type: 'CANDIDATE', dst: this.id, payload: '?' }); }
  put(m) { if (!this.over && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  send(m) { if (this.open) this.put(m); else this.waiting.push(m); }

  close() {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.reach); clearInterval(this.beat);
    if (this.ws) { this.ws.onopen = this.ws.onclose = this.ws.onmessage = null; this.ws.close(); }
  }

  end(how) { if (!this.over) { this.close(); this.on[how](); } }
}

// Texts are taken one after the other: a late address must wait until the description before it is settled.
const listen = wire => { let turn = Promise.resolve(); return text => (turn = turn.then(() => (wire.over ? null : wire.hear(text)))); };

// The host's side. on: {guest(wire): a wire about to open, change()}. code is '' until the service has given it;
// state is 'calling', 'open' or 'away'. Goes on trying by itself as long as it isn't closed.
export class Reception {
  constructor(service, on) {
    Object.assign(this, { service, on, code: '', state: 'calling', over: false, wait: AGAIN[0], credit: MANY, creditAt: now() });
    this.lines = new Map(); // by the guest's id
    this.soon = () => { if (this.state === 'away') { this.wait = AGAIN[0]; this.call(); } };
    window.addEventListener('online', this.soon);
    this.call();
  }

  set(state) { if (this.state !== state) { this.state = state; this.on.change(); } }

  call() {
    clearTimeout(this.again);
    if (this.post) this.post.close();
    // The same code and token as before, so that guests find the way back.
    if (!this.wanted) { this.wanted = newCode(); this.token = random(16); }
    const { wanted } = this;
    this.post = new Post(this.service.url, this.service.prefix + wanted, this.token, {
      open: () => { this.wait = AGAIN[0]; const other = this.code !== wanted; this.code = wanted; if (this.state === 'open' && other) this.on.change(); this.set('open'); },
      taken: () => { this.wanted = ''; if (this.wait > 4000) this.later(); else { this.wait *= 2; this.call(); } },
      lost: () => this.later(),
      nobody: () => {},
      text: (from, type, text) => this.hear(from, type, text),
    });
  }

  later() {
    this.set('away');
    this.again = setTimeout(() => this.call(), this.wait);
    this.wait = Math.min(AGAIN[1], this.wait * 2);
  }

  hear(from, type, text) {
    let l = this.lines.get(from);
    if (l) { if (type === 'CANDIDATE' && ++l.texts < FEW) l.hear(text).catch(() => {}); return; }
    const t = now();
    this.credit = Math.min(MANY, this.credit + (t - this.creditAt) / 1000);
    this.creditAt = t;
    if (type !== 'OFFER' || this.credit < 1 || !from.startsWith(this.service.prefix)) return;
    this.credit--;
    let said = 0;
    const wire = new Wire({ more: true, send: text => this.post.send({ type: said++ ? 'CANDIDATE' : 'ANSWER', dst: from, payload: text }), close: () => this.lines.delete(from) });
    l = { texts: 0, hear: listen(wire) };
    this.lines.set(from, l);
    setTimeout(() => { if (!wire.open) wire.close(); }, UNUSED);
    this.on.guest(wire);
    l.hear(text).catch(() => wire.close());
  }

  close() {
    this.over = true;
    clearTimeout(this.again);
    window.removeEventListener('online', this.soon);
    this.post.close();
  }
}

// The guest's side: a wire to the host with this code. It opens, or closes with a word in wire.why:
//   'service' it can't be reached   'nobody' no such code   'silent' the host's phone doesn't answer
//   'apart'   both know each other, but no way leads from one to the other
// wire.begun: settled when the own addresses are known. around: does the work of finding them, for browsers that want
// something special for it.
export const callHost = (service, code, around = work => work()) => {
  let said = 0, answered = false, timer = 0;
  const host = service.prefix + code, me = `${service.prefix}g-${random(20)}`;
  const line = { more: true, send: text => post.send({ type: said++ ? 'CANDIDATE' : 'OFFER', dst: host, payload: text }), close: () => { clearTimeout(timer); post.close(); } };
  const wire = new Wire(line), hear = listen(wire), fail = why => { if (!wire.open && !wire.over) { wire.why = why; wire.close(); } };
  const post = new Post(service.url, me, random(16), {
    open: () => { timer = setTimeout(() => fail('silent'), ANSWER); },
    taken: () => fail('service'), lost: () => { if (!answered) fail('service'); }, nobody: () => { if (!answered) fail('nobody'); },
    text: (from, type, text) => {
      if (from !== host || type === 'OFFER' || type === 'ANSWER' && answered) return;
      if (type === 'ANSWER') { answered = true; clearTimeout(timer); timer = setTimeout(() => fail('apart'), MEET); }
      hear(text).catch(() => { if (type === 'ANSWER') fail('silent'); });
    },
  });
  wire.begun = Promise.resolve(around(() => wire.call())).catch(e => { wire.why = 'apart'; wire.trouble = e; wire.close(); });
  return wire;
};
