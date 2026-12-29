// The texts two phones exchange to find each other without a server: what differs in a WebRTC description, and nothing
// else. The rest is the same every time and lies in toSdp(). Only signs that a QR code packs tightly (its alphanumeric
// mode) and that survive a messenger and an address: no spaces, no small letters.
//
//   byte 0      version in the high half, kind in the low one: OFFER, ANSWER, MORE (candidates that came later)
//   byte 1      length of ice-ufrag - 4 in the high half, of ice-pwd - 22 in the low one   (not in MORE)
//   then        both, 6 bits a sign: they consist of the 64 signs of base64                (not in MORE)
//   32 bytes    the SHA-256 fingerprint of the certificate                                 (not in MORE)
//   then        places, each: kind (4 IPv4, 6 IPv6, 1 name.local), 4 or 16 bytes, port (2)
//   2 bytes     CRC-16 of all before; for an answer the offer goes in first, so it fits no other offer
// Two bytes become three signs out of 41, as in base45 but without the signs that get lost on the way.
//
// Such a text comes from others: read() takes only what write() could have made, or throws words for the screen.

export const OFFER = 0, ANSWER = 1, MORE = 2;
const VERSION = 1, SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ*-./:', MOST_PLACES = 4, LONGEST = 400;
const ICE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const V4 = 4, V6 = 6, NAME = 1;

const crc = (bytes, c = 0xffff) => {
  for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; }
  return c;
};
const toText = bytes => {
  let t = '';
  for (let i = 0; i < bytes.length; i += 2) {
    const two = i + 1 < bytes.length, v = two ? bytes[i] << 8 | bytes[i + 1] : bytes[i];
    t += SIGNS[v % 41] + SIGNS[Math.floor(v / 41) % 41] + (two ? SIGNS[Math.floor(v / 1681)] : '');
  }
  return t;
};
const toBytes = text => {
  const out = [];
  if (text.length % 3 === 1) return null;
  for (let i = 0; i < text.length; i += 3) {
    const part = [...text.slice(i, i + 3)].map(s => SIGNS.indexOf(s)), v = part.reduceRight((a, d) => a * 41 + d, 0);
    if (part.includes(-1) || v > (part.length === 3 ? 0xffff : 0xff)) return null;
    if (part.length === 3) out.push(v >> 8);
    out.push(v & 255);
  }
  return out;
};

// ---- Addresses
const usable4 = b => b[0] > 0 && b[0] < 224 && b[0] !== 127;
const usable6 = b => b[0] !== 0 && b[0] !== 0xff; // neither ::1 and the like, nor many at once
export const readPlace = (address, port) => {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  let m = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i.exec(address);
  if (m) return { kind: NAME, bytes: m.slice(1).join('').match(/../g).map(h => parseInt(h, 16)), port };
  m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (m) { const bytes = m.slice(1).map(Number); return bytes.every(b => b < 256) && usable4(bytes) ? { kind: V4, bytes, port } : null; }
  if (!/^[0-9a-f:]+$/i.test(address) || address.split('::').length > 2) return null;
  const [a, b] = address.split('::').map(s => (s ? s.split(':') : [])), gap = b ? 8 - a.length - b.length : 0;
  const words = b ? [...a, ...new Array(Math.max(0, gap)).fill('0'), ...b] : a;
  if (words.length !== 8 || words.some(w => !/^[0-9a-f]{1,4}$/i.test(w))) return null;
  const bytes = words.flatMap(w => { const v = parseInt(w, 16); return [v >> 8, v & 255]; });
  return usable6(bytes) ? { kind: V6, bytes, port } : null;
};
const hex = b => b.toString(16).padStart(2, '0');
const addressOf = ({ kind, bytes }) => {
  if (kind === V4) return bytes.join('.');
  const h = bytes.map(hex).join('');
  return kind === V6 ? h.match(/..../g).join(':') : h.replace(/^(.{8})(....)(....)(....)(.{12})$/, '$1-$2-$3-$4-$5') + '.local';
};

// ---- Between texts and descriptions
// A description as an object: {kind, ufrag, pwd, print: 32 bytes, places}.
export const fromSdp = (sdp, kind) => {
  const find = re => (re.exec(sdp) || [])[1] || '';
  return { kind, ufrag: find(/^a=ice-ufrag:(\S+)/m), pwd: find(/^a=ice-pwd:(\S+)/m), print: find(/^a=fingerprint:sha-256 (\S+)/im).split(':').map(h => parseInt(h, 16)), places: placesIn(sdp.split(/\r?\n/)) };
};
// Lines of the kind "candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host ...". IPv6 only when there is nothing
// else: it is long, and phones that share a wifi have IPv4 or a name.
export const placesIn = lines => {
  const all = [];
  for (const line of lines) {
    const m = /^(?:a=)?candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/i.exec(line), p = m && readPlace(m[1], +m[2]);
    if (p && !all.some(o => o.port === p.port && o.bytes.join() === p.bytes.join())) all.push(p);
  }
  const short = all.filter(p => p.kind !== V6);
  return (short.length ? short : all).slice(0, MOST_PLACES);
};
export const candidateOf = (place, i) => `candidate:${i + 1} 1 udp ${2122260223 - i * 256} ${addressOf(place)} ${place.port} typ host`;

export const toSdp = d => ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
  'a=mid:0', `a=ice-ufrag:${d.ufrag}`, `a=ice-pwd:${d.pwd}`, 'a=ice-options:trickle', `a=fingerprint:sha-256 ${d.print.map(hex).join(':').toUpperCase()}`,
  `a=setup:${d.kind === OFFER ? 'actpass' : 'active'}`, 'a=sctp-port:5000', 'a=max-message-size:65536', ...d.places.map((p, i) => 'a=' + candidateOf(p, i)), ''].join('\r\n');

// offer: the text an answer belongs to.
export const write = (d, offer = '') => {
  const out = [VERSION << 4 | d.kind];
  if (d.kind !== MORE) {
    const u = d.ufrag.length - 4, p = d.pwd.length - 22, signs = [...d.ufrag + d.pwd].map(s => ICE.indexOf(s));
    if (u < 0 || u > 15 || p < 0 || p > 15 || signs.includes(-1) || d.print.length !== 32 || d.print.some(b => !(b >= 0))) throw new Error('This browser describes its connection in a way this page doesn’t know.');
    out.push(u << 4 | p);
    let bits = 0, have = 0;
    for (const s of signs) { bits = bits << 6 | s; have += 6; if (have >= 8) { have -= 8; out.push(bits >> have & 255); bits &= (1 << have) - 1; } }
    if (have) out.push(bits << 8 - have);
    out.push(...d.print);
  }
  for (const p of d.places) out.push(p.kind, ...p.bytes, p.port >> 8, p.port & 255);
  const c = crc(out, d.kind === ANSWER ? mark(offer) : undefined);
  return toText([...out, c >> 8, c & 255]);
};

const clean = text => String(text).replace(/\s+/g, '').toUpperCase();
// What ties an answer to its offer: the offer's own checksum. (Over all of it the CRC would always be 0.)
const mark = offer => crc((toBytes(clean(offer)) || []).slice(0, -2));
// kind: what is expected. offer: this phone's own text when it waits for the answer to it.
export const read = (raw, kind, offer = '') => {
  if (String(raw).length > 4 * LONGEST) throw new Error('This is not a text of this game.');
  const text = clean(raw), b = text.length <= LONGEST && toBytes(text);
  if (!b || b.length < 3) throw new Error('This is not a text of this game, or a piece of it is missing.');
  if (b[0] >> 4 !== VERSION) throw new Error('This text comes from another version of the game, or it is damaged. Load the page again on both phones.');
  const told = b[0] & 15, body = b.slice(0, -2), sum = b[b.length - 2] << 8 | b[b.length - 1];
  if (told !== kind) throw new Error(told === OFFER && kind === ANSWER ? 'This is a guest’s text. Here belongs the answer of the host’s phone.' : told === ANSWER && kind === OFFER ? 'This is an answer. Here belongs the text of the guest’s phone.' : 'This is another kind of text.');
  if (crc(body, kind === ANSWER ? mark(offer) : undefined) !== sum) throw new Error(kind === ANSWER ? 'This answer is damaged, or meant for another phone or an earlier try.' : 'This text is damaged. Copy all of it.');
  const bad = () => { throw new Error('This text makes no sense.'); }, d = { kind, places: [] };
  let at = 1;
  const next = n => { if (at + n > body.length) bad(); at += n; return body.slice(at - n, at); };
  if (kind !== MORE) {
    const [sizes] = next(1), u = (sizes >> 4) + 4, n = u + (sizes & 15) + 22, packed = next(Math.ceil(n * 6 / 8));
    let signs = '';
    for (let i = 0; i < n; i++) { const k = i * 6 >> 3; signs += ICE[(packed[k] << 8 | (packed[k + 1] || 0)) >> 10 - (i * 6 & 7) & 63]; }
    if (n * 6 % 8 && packed[packed.length - 1] & (1 << 8 - n * 6 % 8) - 1) bad();
    d.ufrag = signs.slice(0, u); d.pwd = signs.slice(u);
    d.print = next(32);
  }
  while (at < body.length) {
    const [k] = next(1);
    if (k !== V4 && k !== V6 && k !== NAME) bad();
    const bytes = next(k === V4 ? 4 : 16), [hi, lo] = next(2), place = { kind: k, bytes, port: hi << 8 | lo };
    if (place.port < 1024 || k === V4 && !usable4(bytes) || k === V6 && !usable6(bytes)) bad();
    d.places.push(place);
  }
  if (d.places.length > MOST_PLACES || kind === MORE && !d.places.length) bad();
  return d;
};
