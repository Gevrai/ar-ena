// Tests of the texts for meeting without a server: `node web/test/invite.mjs`.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { read, write, fromSdp, toSdp, placesIn, readPlace, candidateOf, OFFER, ANSWER, MORE } from '../js/invite.js';

const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ*-./:', ICE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const pick = (n, from = ICE) => Array.from({ length: n }, () => from[randomInt(from.length)]).join('');
const NAME = '5f06f4bf-1bb5-4b05-ade6-03d79a8d3d25.local';
const some = (places, u = 4, p = 24) => ({ kind: OFFER, ufrag: pick(u), pwd: pick(p), print: Array.from({ length: 32 }, () => randomInt(256)), places: places.map(([a, port]) => readPlace(a, port)) });
const test = (name, f) => { f(); console.log('ok   ' + name); };

test('comes back as it was, for all browsers’ lengths; sizes', () => {
  for (const [what, places] of [['IPv4', [['192.168.1.23', 50000]]], ['name', [[NAME, 65535]]], ['IPv6', [['2001:db8::1:0:2', 1024]]], ['nothing', []], ['four', [[NAME, 2000], [NAME, 2001], ['10.0.0.1', 2002], ['172.16.0.9', 2003]]]]) for (const [u, p] of [[4, 24], [8, 32], [5, 22], [19, 37]]) {
    const d = some(places, u, p), t = write(d), a = { ...d, kind: ANSWER };
    assert.deepEqual(read(t, OFFER), d);
    assert.deepEqual(read(' ' + t.toLowerCase().replace(/(.{30})/g, '$1\n'), OFFER), d);
    assert.deepEqual(read(write(a, t), ANSWER, t), a);
    assert.match(t, /^[0-9A-Z*\-./:]+$/);
    if (u !== 5 && u !== 19) console.log(`     ${what}, ${u === 4 ? 'Chrome and Safari' : 'Firefox'}: ${t.length} signs`);
  }
});

test('between texts and descriptions', () => {
  const d = some([['192.168.1.23', 50000], [NAME, 50001]]), sdp = toSdp(d);
  assert.deepEqual(fromSdp(sdp, OFFER), d);
  assert.equal(candidateOf(readPlace('fe80::1', 5000), 0), 'candidate:1 1 udp 2122260223 fe80:0000:0000:0000:0000:0000:0000:0001 5000 typ host');
  const lines = ['a=candidate:1 1 udp 1 2001:db8::1 5000 typ host', 'candidate:1 1 UDP 1 10.0.0.1 5000 typ host generation 0', 'a=candidate:1 1 udp 1 10.0.0.1 5000 typ host', 'a=candidate:1 1 tcp 1 10.0.0.1 9 typ host tcptype active', 'a=candidate:1 1 udp 1 1.2.3.4 5000 typ srflx raddr 10.0.0.1 rport 5000', 'a=candidate:1 1 udp 1 127.0.0.1 5000 typ host'];
  assert.deepEqual(placesIn(lines), [readPlace('10.0.0.1', 5000)]);
  assert.deepEqual(placesIn(lines.slice(0, 1)), [readPlace('2001:db8::1', 5000)]);
});

test('wrong addresses', () => {
  for (const a of ['256.1.1.1', '1.2.3', '127.0.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'ff02::1', '1::2::3', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '12345::1', 'a.local', 'x' + NAME, '', '1.1.1.1\r\na=x']) assert.equal(readPlace(a, 5000), null, a);
  for (const p of [0, 53, 1023, 65536, NaN, 1.5]) assert.equal(readPlace('10.0.0.1', p), null);
});

test('every changed sign and every missing piece is noticed', () => {
  const t = write(some([['192.168.1.23', 50000]]));
  for (let i = 0; i < t.length; i++) {
    assert.throws(() => read(t.slice(0, i) + SIGNS[(SIGNS.indexOf(t[i]) + randomInt(1, 41)) % 41] + t.slice(i + 1), OFFER));
    assert.throws(() => read(t.slice(0, i), OFFER));
    if (i) assert.throws(() => read(t.slice(i), OFFER));
  }
});

test('the wrong text says so', () => {
  const o = write(some([])), other = write(some([])), a = write({ ...some([]), kind: ANSWER }, o), says = (f, re) => assert.throws(f, re);
  says(() => read(a, OFFER), /This is an answer/); says(() => read(o, ANSWER, o), /guest’s text/);
  says(() => read(a, ANSWER, other), /another phone/); says(() => read('hello', OFFER), /not a text/); says(() => read('', OFFER), /not a text/);
  says(() => read('0'.repeat(5000), OFFER), /not a text/); says(() => read('2' + o.slice(1), OFFER), /./);
  const m = write({ kind: MORE, places: [readPlace('10.0.0.1', 5000)] });
  assert.equal(read(m, MORE).places.length, 1);
  says(() => read(write({ kind: MORE, places: [] }), MORE), /no sense/);
  says(() => write({ ...some([]), pwd: 'short' }), /doesn’t know/); says(() => write({ ...some([]), ufrag: 'a\r\nb' }), /doesn’t know/);
});

test('anything else: only words, and what is accepted holds nothing but plain values', () => {
  let taken = 0;
  const crc = (b, c = 0xffff) => { for (const v of b) { c ^= v << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; } return c; };
  for (let i = 0; i < 60000; i++) {
    // Half of them with a right checksum, so that the inside is reached.
    let t = pick(randomInt(200), SIGNS);
    if (i & 1) {
      const b = [0x10 + (i & 2)], any = n => Array.from({ length: n }, () => randomInt(256));
      if (!(i & 2)) b.push(0x02, ...any(21 + 32));
      for (let n = randomInt(6); n > 0; n--) { const k = [1, 4, 6][randomInt(3)]; b.push(k, ...any(k === 4 ? 4 : 16), ...any(2)); }
      if (!randomInt(3)) b[randomInt(1, b.length + 1)] = randomInt(256);
      if (!randomInt(4)) b.length = randomInt(1, b.length + 1);
      const c = crc(b), all = [...b, c >> 8, c & 255];
      t = '';
      for (let k = 0; k < all.length; k += 2) { const two = k + 1 < all.length, v = two ? all[k] << 8 | all[k + 1] : all[k]; t += SIGNS[v % 41] + SIGNS[Math.floor(v / 41) % 41] + (two ? SIGNS[Math.floor(v / 1681)] : ''); }
    }
    try {
      const kind = i & 2 ? MORE : OFFER, d = read(t, kind);
      taken++;
      assert.ok(d.places.length <= 4);
      if (kind === OFFER) { assert.match(d.ufrag + d.pwd, /^[A-Za-z0-9+/]{26,}$/); assert.ok(/^[\x20-\x7e\r\n]+$/.test(toSdp(d)) && toSdp(d).split('\r\n').length === 16 + d.places.length); }
    } catch (e) { if (e.code === 'ERR_ASSERTION') throw e; assert.match(e.message, /text/, e.stack); }
  }
  assert.ok(taken > 5000, `only ${taken} got through`);
  console.log(`     ${taken} of 60,000 random ones were well-formed`);
});
