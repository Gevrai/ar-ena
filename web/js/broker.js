// Meeting by a short code, through a service that speaks the protocol of PeerJS (peerjs-server 1.x), without its library.
// What is needed to connect goes there, and nothing else, in the messages PeerJS itself uses: the service closes on anything
// that isn't one of them (seen 2026-12-29). A line's texts (invite.js) are turned into those and back. What the service
// sees: the internet address of each phone, the code, and the addresses in the wifi that the descriptions carry. Once two
// phones have their wire, nothing more of theirs passes through it.
//
// The protocol, as in peerjs/lib/socket.ts and peerjs-server/src: a WebSocket to <url>?key=peerjs&id=..&token=.. holds an id
// as long as it is open. Messages are JSON {type, src, dst, payload}; the service sets src.
//   from it: OPEN (the id is ours; missing when the same token comes back), ID-TAKEN, ERROR, INVALID-KEY,
//            EXPIRE (nobody of that name came within 5 s)
//   passed on to dst: OFFER, ANSWER {sdp: {type, sdp}, type: 'data', connectionId, ..}, CANDIDATE {candidate, ..}.
//   Our HEARTBEAT keeps the id for a minute and more.
// Everything that comes in was written by somebody unknown.
//
// service: {url, prefix}: the host waits as prefix + code, guests call from prefix + 'g-' + something random.
import { Wire } from './rtc.js';
import { OFFER, ANSWER, MORE, fromSdp, toSdp, placesIn, candidateOf, write, read } from './invite.js';

export const SIGNS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that are mistaken for each other
const BEAT = 5000;         // ms, as PeerJS does
const QUIET = 2000;        // ms without a no, after which an id is ours that we had before
const STOOD = 30000;       // ms after which a loss isn't the service's answer to us
const REACH = 10000;       // ms for the service to answer
const REPLY = 12000;       // ms for the host to answer
const MEET = 15000;        // ms from the answer to an open wire
const UNUSED = 30000;      // ms a host waits for a guest's wire
const AGAIN = [1000, 30000]; // ms before trying the service again: at first, at most
const LONGEST = 6000;      // signs of a message
const MANY = 24;           // offers at once, and one more each second
const FEW = 20;            // texts of one guest
const now = () => performance.now();
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b & 31).toString(32)).join('');

// A line's text as the payloads for the service (one address each for those that come later), and back; `offer` is the
// text an answer belongs to. back() throws at anything that isn't a description of a connection.
const KINDS = { OFFER, ANSWER, CANDIDATE: MORE };
const payloads = (type, text, offer, id) => {
  const d = read(text, KINDS[type], offer), about = { type: 'data', connectionId: id };
  if (type === 'CANDIDATE') return d.places.map((p, i) => ({ candidate: { candidate: candidateOf(p, i), sdpMid: '0', sdpMLineIndex: 0 }, ...about }));
  return [{ sdp: { type: type.toLowerCase(), sdp: toSdp(d) }, ...about, ...(type === 'OFFER' ? { label: id, reliable: true, serialization: 'raw' } : {}) }];
};
const back = (type, { sdp, candidate }, offer) => (type === 'CANDIDATE' ? write({ kind: MORE, places: placesIn([String(candidate.candidate)]) }) : write(fromSdp(String(sdp.sdp), KINDS[type]), offer));

const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), v => SIGNS[v % SIGNS.length]).join('');

// One id at the service. on: {open, taken, lost, told(from, type, payload), nobody}; after taken or lost it is over.
class Post {
  constructor(url, id, token, on) {
    Object.assign(this, { id, on, over: false, open: false, waiting: [] });
    this.reach = setTimeout(() => this.end('lost'), REACH);
    try { this.ws = new WebSocket(`${url}?key=peerjs&id=${id}&token=${token}`); } catch (e) { setTimeout(() => this.end('lost')); return; }
    this.ws.onopen = () => { this.quiet = setTimeout(() => this.stands(), QUIET); };
    this.ws.onclose = () => this.end('lost');
    this.ws.onmessage = e => this.hear(e.data);
  }

  hear(data) {
    if (this.over || typeof data !== 'string' || data.length > LONGEST) return;
    let m;
    try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    const { type, src, payload } = m;
    if (type === 'OPEN') this.stands();
    else if (type === 'ID-TAKEN') this.end('taken');
    else if (type === 'ERROR' || type === 'INVALID-KEY') this.end('lost');
    else if (type === 'EXPIRE') this.on.nobody();
    else if (['OFFER', 'ANSWER', 'CANDIDATE'].includes(type) && typeof src === 'string' && src.length < 64 && payload && typeof payload === 'object' && typeof payload.connectionId === 'string') this.on.told(src, type, payload);
  }

  stands() {
    if (this.open) return;
    this.open = true;
    clearTimeout(this.reach);
    this.beat = setInterval(() => this.put({ type: 'HEARTBEAT' }), BEAT);
    this.waiting.splice(0).forEach(m => this.put(m));
    this.on.open();
  }

  put(m) { if (!this.over && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  send(m) { if (this.open) this.put(m); else this.waiting.push(m); }

  close() {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.reach); clearTimeout(this.quiet); clearInterval(this.beat);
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
    // After another network or a long sleep the old way may be dead without a sign: call again, with the same code.
    this.soon = () => { this.wait = AGAIN[0]; this.call(); };
    this.woken = () => { if (document.hidden) this.hiddenAt = now(); else if (now() - this.hiddenAt > STOOD) this.soon(); };
    window.addEventListener('online', this.soon);
    document.addEventListener('visibilitychange', this.woken);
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
      open: () => { this.openAt = now(); const other = this.code !== wanted; this.code = wanted; if (this.state === 'open' && other) this.on.change(); this.set('open'); },
      taken: () => { this.wanted = ''; if (this.wait > 4000) this.later(); else { this.wait *= 2; this.call(); } },
      lost: () => this.later(),
      nobody: () => {},
      told: (from, type, payload) => this.hear(from, type, payload),
    });
  }

  later() {
    if (this.state === 'open' && now() - this.openAt > STOOD) this.wait = AGAIN[0]; // otherwise longer each time: it may be us it refuses
    this.set('away');
    this.again = setTimeout(() => this.call(), this.wait);
    this.wait = Math.min(AGAIN[1], this.wait * 2);
  }

  hear(from, type, payload) {
    let l = this.lines.get(from);
    if (l) { if (type === 'CANDIDATE' && payload.connectionId === l.id && ++l.texts < FEW) try { l.hear(back(type, payload)).catch(() => {}); } catch (e) { /* no address for us */ } return; }
    const t = now();
    this.credit = Math.min(MANY, this.credit + (t - this.creditAt) / 1000);
    this.creditAt = t;
    if (type !== 'OFFER' || this.credit < 1 || !from.startsWith(this.service.prefix)) return;
    this.credit--;
    let said = 0, text;
    const id = payload.connectionId.slice(0, 40);
    try { text = back(type, payload); } catch (e) { return; }
    const wire = new Wire({ more: true, send: mine => { const kind = said++ ? 'CANDIDATE' : 'ANSWER'; payloads(kind, mine, text, id).forEach(payload => this.post.send({ type: kind, dst: from, payload })); }, close: () => this.lines.delete(from) });
    l = { id, texts: 0, hear: listen(wire) };
    this.lines.set(from, l);
    setTimeout(() => { if (!wire.open) wire.close(); }, UNUSED);
    this.on.guest(wire);
    l.hear(text).catch(() => wire.close());
  }

  close() {
    this.over = true;
    clearTimeout(this.again);
    window.removeEventListener('online', this.soon);
    document.removeEventListener('visibilitychange', this.woken);
    this.post.close();
  }
}

// The guest's side: a wire to the host with this code. It opens, or closes with a word in wire.why:
//   'service' it can't be reached   'nobody' no such code   'silent' the host's phone doesn't answer
//   'apart'   both know each other, but no way leads from one to the other
// wire.begun: settled when the own addresses are known. around: does the work of finding them, for browsers that want
// something special for it.
export const callHost = (service, code, around = work => work()) => {
  let offer = '', answered = false, timer = 0;
  const id = 'dc_' + random(12);
  const host = service.prefix + code, me = `${service.prefix}g-${random(20)}`;
  const line = { more: true, send: text => { const type = offer ? 'CANDIDATE' : 'OFFER'; offer = offer || text; payloads(type, text, '', id).forEach(payload => post.send({ type, dst: host, payload })); }, close: () => { clearTimeout(timer); post.close(); } };
  const wire = new Wire(line), hear = listen(wire), fail = why => { if (!wire.open && !wire.over) { wire.why = why; wire.close(); } };
  const post = new Post(service.url, me, random(16), {
    open: () => { timer = setTimeout(() => fail('silent'), REPLY); },
    taken: () => fail('service'), lost: () => { if (!answered) fail('service'); }, nobody: () => { if (!answered) fail('nobody'); },
    told: (from, type, payload) => {
      if (from !== host || payload.connectionId !== id || type === 'OFFER' || type === 'ANSWER' && answered) return;
      if (type === 'ANSWER') { answered = true; clearTimeout(timer); timer = setTimeout(() => fail('apart'), MEET); }
      const bad = () => { if (type === 'ANSWER') fail('silent'); };
      try { hear(back(type, payload, offer)).catch(bad); } catch (e) { bad(); }
    },
  });
  wire.begun = Promise.resolve(around(() => wire.call())).catch(e => { if (wire.over) return; wire.why = 'apart'; wire.trouble = e; wire.close(); });
  return wire;
};
