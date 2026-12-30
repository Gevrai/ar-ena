// Checks a build of room/wasm before it goes to the page: node room/check.mjs file [parts]
// Parts, all by default: file (no imports, only instructions that Safari 15 knows), same (the same bytes as the
// native room, for a round that exports_tests.blood plays too), fuzz (15 s of whatever other phones may send),
// load (ms per second of playing).
import { randomFillSync, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const [file, ...parts] = process.argv.slice(2), wanted = p => !parts.length || parts.includes(p);
const bytes = readFileSync(file);
const module = new WebAssembly.Module(bytes);
const fail = why => { console.error(`${file}: ${why}`); process.exit(1); };
const EXPORTS = ['rm_open', 'rm_close', 'rm_connect', 'rm_gone', 'rm_receive', 'rm_step', 'rm_take', 'rm_people', 'blood_alloc', 'blood_free', 'memory'];

// ---- file
// As in game/check-wasm.mjs: SIMD, threads, tail calls and newer ones must not be there (iPhone 6s).
let at = 8;
const leb = () => { // Value modulo 2^32 is enough: only sizes and counts are used.
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const b = bytes[at++];
    if (shift < 32) value |= (b & 127) << shift;
    if (b < 128) return value >>> 0;
  }
};
const instructions = end => {
  while (at < end) {
    const start = at, op = bytes[at++];
    if (op === 0xfc) {
      const sub = leb();
      if (sub <= 7) continue; // float to int without traps
      if (sub === 8 || sub === 10) { leb(); leb(); } else if (sub === 9 || sub === 11) leb(); else fail(`instruction fc ${sub} at ${start}`);
    } else if (op >= 0x02 && op <= 0x04) leb(); // block, loop, if
    else if (op === 0x0c || op === 0x0d || op === 0x10 || (op >= 0x20 && op <= 0x24)) leb();
    else if (op === 0x0e) for (let n = leb() + 1; n > 0; n--) leb(); // br_table
    else if (op === 0x11) { leb(); leb(); } // call_indirect
    else if (op >= 0x28 && op <= 0x3e) { leb(); leb(); } // load, store
    else if (op === 0x3f || op === 0x40 || op === 0x41 || op === 0x42) leb();
    else if (op === 0x43) at += 4;
    else if (op === 0x44) at += 8;
    else if (op <= 0x01 || op === 0x05 || op === 0x0b || op === 0x0f || op === 0x1a || op === 0x1b) continue;
    else if (op >= 0x45 && op <= 0xc4) continue;
    else fail(`instruction ${op.toString(16)} at ${start}${op === 0xfd ? ' (SIMD)' : ''}`);
  }
  if (at !== end) fail('code could not be read');
};
if (wanted('file')) {
  if (WebAssembly.Module.imports(module).length) fail('has imports');
  const names = WebAssembly.Module.exports(module).map(e => e.name);
  for (const name of EXPORTS) if (!names.includes(name)) fail(`lacks the export ${name}`);
  while (at < bytes.length) {
    const id = bytes[at++], size = leb(), end = at + size;
    if (id === 10) {
      for (let n = leb(); n > 0; n--) {
        const body = leb(), stop = at + body;
        for (let groups = leb(); groups > 0; groups--) { leb(); if (leb() === 0x7b) fail('a v128 local'); }
        instructions(stop);
      }
    }
    at = end;
  }
  console.log(`${file}: ${bytes.length} bytes, ${gzipSync(bytes, { level: 9 }).length} gzipped, no imports, no SIMD`);
}

// ---- A room to talk to
const x = new WebAssembly.Instance(module, {}).exports;
if (x.__wasm_call_ctors) x.__wasm_call_ctors();
const SPACE = 65536, data = x.blood_alloc(SPACE, 16) >>> 0, luck = x.blood_alloc(32, 16) >>> 0;
const memory = () => new Uint8Array(x.memory.buffer);
const enc = new TextEncoder(), STEP = 16.666666666666668;
const json = (kind, what) => Uint8Array.of(kind, ...enc.encode(typeof what === 'string' ? what : JSON.stringify(what)));
const chance = peer => Uint8Array.from({ length: 32 }, (_, i) => (peer * 37 + i * 11) % 251);
const connect = (h, peer, code, lucky = chance(peer)) => {
  const c = enc.encode(code);
  memory().set(c, data); memory().set(lucky, luck);
  return x.rm_connect(h, peer, data, c.length, luck, 32);
};
const receive = (h, peer, m) => { memory().set(m, data); x.rm_receive(h, peer, data, m.length); };
const take = h => {
  const n = x.rm_take(h, data, SPACE);
  if (!n) return null;
  if (n > SPACE) fail(`a message of ${n} bytes`);
  const m = memory().slice(data, data + n);
  return { peer: new DataView(m.buffer).getUint32(0, true), flags: m[4], body: m.subarray(5), all: m };
};
// place: of the phone, six numbers, in some of the inputs.
const input = (i, a, b, dashes, jumps, place = []) => {
  const v = new DataView(new ArrayBuffer(16 + place.length * 4));
  place.forEach((p, k) => v.setFloat32(16 + k * 4, p, true));
  v.setUint8(0, 2); v.setUint32(1, i, true); v.setFloat32(5, a, true); v.setFloat32(9, b, true); v.setUint8(14, dashes); v.setUint8(15, jumps);
  return new Uint8Array(v.buffer);
};
const codeIn = body => JSON.parse(new TextDecoder().decode(body.subarray(1))).room;
const TOKEN2 = Buffer.from(chance(2).subarray(0, 16)).toString('hex');
const hello = (peer, token = '') => json(1, `{"v":5,"name":"P${peer}","color":${peer},"token":"${token}"}`);

// ---- same
if (wanted('same')) {
  const h = x.rm_open(1);
  let sum = 2166136261, seed = 7, code = '', dashes = 0;
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 8; };
  const add = () => { for (let m; (m = take(h));) { for (const b of m.all) sum = Math.imul(sum ^ b, 16777619) >>> 0; if (m.body[0] === 17) code = codeIn(m.body); if (m.flags & 2) x.rm_gone(h, m.peer); } };
  connect(h, 1, ''); receive(h, 1, hello(1));
  add();
  for (const p of [2, 3]) { connect(h, p, code); receive(h, p, hello(p)); }
  add();
  for (let i = 1; i <= 7500; i++) {
    for (let peer = 1; peer <= 3; peer++) {
      const r = next();
      if (r % 90 === 0) dashes = (dashes + 1) & 255;
      receive(h, peer, input(i, ((r >> 8) & 255) / 256 - 0.5, ((r >> 16) & 255) / 256 - 0.5, dashes, dashes >> 1, i % 6 === peer ? [0, 1, 2, 3, 4, 5].map(k => ((r >> k) & 255) / 16 - 8) : []));
    }
    if (i === 10) receive(h, 1, json(3, '{"bots":3,"bot_level":3,"lives":2,"x_cm":33.3}'));
    if (i === 20) receive(h, 1, json(3, '{"mode":1,"option":1,"y_cm":51.5,"scale":0.6,"fill":2,"fills":[{"mode":7,"fill":1},{"mode":6,"fill":1}],"rotation":45,"north":301.25}'));
    if (i === 2010) receive(h, 1, json(3, '{"night":[{"mode":6},{"mode":7},{"mode":2}],"lives":1}'));
    if (i === 2020) receive(h, 1, json(3, '{"start":true}'));
    if (i === 6900) receive(h, 1, json(3, '{"skip":1}'));
    if (i === 6300) receive(h, 1, json(3, '{"mix":true}'));
    if (i === 7100) receive(h, 1, json(3, '{"skip":2}'));
    if (i === 5260) receive(h, 1, json(3, '{"night":[{"mode":9},5],"skip":-1}'));
    if (i === 7440) receive(h, 1, json(3, '{"night_end":true}'));
    if (i % 400 === 200) receive(h, 1, json(3, '{"start":true}'));
    if (i % 100 === 50) receive(h, 2, json(4, '12345678'));
    if (i % 80 === 0 && i < 3000) { const junk = []; for (let n = next() % 40; n > 0; n--) junk.push(next() & 255); receive(h, 3, Uint8Array.from(junk)); }
    if (i === 1500) x.rm_gone(h, 2);
    if (i === 1600) { connect(h, 2, code); receive(h, 2, hello(2, TOKEN2)); }
    x.rm_step(h, i % 7 === 0 ? 40.25 : STEP);
    add();
  }
  const known = +/assert sum == (\d+)/.exec(readFileSync(new URL('wasm/exports_tests.blood', import.meta.url), 'utf8'))[1];
  if (x.rm_people(h) !== 3) fail('somebody is missing after the round');
  if (sum !== known) fail(`other bytes than the native room: ${sum} and not ${known} (code ${code}, token ${TOKEN2})`);
  x.rm_close(h);
  console.log('same bytes as the native room over 7,500 turns with 3 phones, 3 bots, junk and a lost phone');
}

// ---- fuzz
if (wanted('fuzz')) {
  const texts = ['{"v":5}', '{"v":1}', '{"v":1e999}', '{"mode":1,"option":1}', '{"fills":[{"mode":3,"fill":2},{"mode":1e99,"fill":-1}],"fill":2.5}', '{"fills":7}', '{"mode":0,"y_cm":150,"x_cm":12,"scale":3,"fill":1}', '{"x_cm":150,"own_size":true,"team":2,"mode":4294967296}', '{"v":5,"name":"\\ud800","color":-1,"pattern":1e300,"token":null}', '{"bots":15,"bot_level":3,"lives":9,"start":true}', '{"bots":1e308,"y_cm":-0,"scale":0.5,"option":-1,"lobby":true}',
    '{"name":"' + 'a\u0301'.repeat(900) + '"}', '['.repeat(2000), '{"start":true}', '{"lobby":true}', '{"bots":0}', '{"night":[{"mode":0},{"mode":7}],"start":true}', '{"night_random":10,"bots":2}', '{"skip":0}', '{"skip":1}', '{"night_end":true}', '{"mix":true,"team":1,"slot":3}', '{"rotation":1e999,"north":-0}', '{"night":[{"mode":1e99},{}],"skip":-1}', '{"v":5,"name":"\\u0000\\u202e<b>"}'];
  const end = Date.now() + 15000, size = x.memory.buffer.byteLength;
  let sent = 0, taken = 0, rooms = 0, most = 0, id = 1;
  while (Date.now() < end) {
    const h = x.rm_open(randomInt(2 ** 32)), peers = new Set();
    let code = '';
    rooms++;
    for (let k = 0; k < 20000 && Date.now() < end; k++) {
      const what = randomInt(100), peer = [...peers][randomInt(Math.max(1, peers.size))] || 7;
      if (what < 3 && peers.size < 20) { const p = id++; if (connect(h, p, randomInt(5) ? code : ['', 'ZZZZ', 'é€', '0000000000000000'][randomInt(4)], randomFillSync(new Uint8Array(32)))) peers.add(p); if (randomInt(4)) receive(h, p, json(1, '{"v":5,"name":"x","color":3}')); }
      else if (what < 4) { x.rm_gone(h, peer); peers.delete(peer); }
      else if (what < 30) { const m = input(randomInt(9) ? k : randomInt(2 ** 32), 0, 0, k >> 5, k >> 6, randomInt(3) ? [] : [1, 2, 3, 0, -1, 0]); if (randomInt(2)) randomFillSync(m, 5, 8); if (m.length > 16 && !randomInt(4)) randomFillSync(m, 16); receive(h, peer, m); }
      else if (what < 45) { const m = json([1, 3][randomInt(2)], texts[randomInt(texts.length)]); if (!randomInt(3)) for (let n = randomInt(6); n > 0; n--) m[randomInt(m.length)] = randomInt(256); receive(h, peer, m); }
      else if (what < 48) receive(h, peer, randomFillSync(new Uint8Array(randomInt(3000))));
      else if (what < 50) { const m = randomFillSync(new Uint8Array(randomInt(1, 40))); m[0] = randomInt(1, 5); receive(h, peer, m); }
      else x.rm_step(h, [STEP, STEP, STEP, 33, 700, NaN, -1, Infinity][randomInt(8)]);
      sent++;
      for (let m; (m = take(h));) {
        taken++; most = Math.max(most, m.all.length);
        if (m.body[0] === 17) code = codeIn(m.body);
        if (m.flags & 2) { x.rm_gone(h, m.peer); peers.delete(m.peer); }
      }
    }
    x.rm_close(h);
  }
  const grown = (x.memory.buffer.byteLength - size) / 1048576;
  if (grown > 8) fail(`the memory grew by ${grown} MB`);
  console.log(`fuzz: ${sent} calls in ${rooms} rooms, ${taken} answers, the longest ${most} bytes, no trap, memory grew by ${grown.toFixed(1)} MB`);
}

// ---- load
if (wanted('load')) {
  for (const balls of [8, 16]) {
    const h = x.rm_open(1), people = balls / 2;
    let code = '', answers = 0;
    for (let p = 1; p <= people; p++) { connect(h, p, code); receive(h, p, hello(p)); for (let m; (m = take(h));) if (m.body[0] === 17) code = codeIn(m.body); }
    receive(h, 1, json(3, { bots: balls - people, lives: 9, bot_level: 3 }));
    const run = seconds => { for (let i = 0; i < seconds * 60; i++) { for (let p = 1; p <= people; p++) receive(h, p, input(i + 1, Math.sin(i / 30 + p), Math.cos(i / 40 + p), i >> 6, i >> 7)); if (i % 300 === 0) receive(h, 1, json(3, '{"start":true}')); x.rm_step(h, STEP); while (take(h)) answers++; } };
    run(20);
    const t = performance.now();
    run(60);
    console.log(`load: ${balls} balls, ${people} of them phones: ${((performance.now() - t) / 60).toFixed(2)} ms for a second of playing`);
    x.rm_close(h);
  }
}
