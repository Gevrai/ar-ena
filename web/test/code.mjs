// Tests of meeting by code and by QR: pages over real WebRTC, and a stand-in for the meeting service (broker.mjs):
// `node web/test/code.mjs [part ...] [--shots DIR]`. $CHROMIUM must be set. Ports: PORT (20034) for the files, UDP_PORT
// (20035, 20036) for a bad line, BROKER_PORT (20033).
// Parts, all by default: code, wrong, service, lost, qr, camera, junk.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep, readPng } from './tools.mjs';
import { broker } from './broker.mjs';
import { udpLine } from './udp.mjs';
import { fromPicture } from './unqr.mjs';
import { OFFER, ANSWER, fromSdp, toSdp, write, read } from '../js/invite.js';

const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null;
const parts = process.argv.slice(2).filter((a, i, l) => a !== '--shots' && l[i - 1] !== '--shots');
const PORT = +process.env.PORT || 20034, UDP = +process.env.UDP_PORT || 20035, BROKER = +process.env.BROKER_PORT || 20033, ORIGIN = `http://localhost:${PORT}`;
const files = await serve(join(here, '..'), PORT, join(here, '../wasm/track.wasm')), service = await broker(BROKER), browser = await Browser.open(['--use-fake-ui-for-media-stream']);
if (shotDir) await mkdir(shotDir, { recursive: true });
let failed = 0, lines = [];
const test = async (part, name, f) => {
  if (parts.length && !parts.includes(part)) return;
  const t = Date.now();
  service.log.length = 0;
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  await browser.tidy();
  lines.splice(0).forEach(l => l.close());
  service.closed = service.mute = service.lax = false;
  service.change = m => m;
  service.drop();
};
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { me: -1, view: null, loads: 0 };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_input = (h, s, ...i) => { log.me = s; return e.gm_input(h, s, ...i); };
    x.gm_load = (...i) => { log.loads++; return e.gm_load(...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); return k; };
    return { instance: { exports: x } }; }; })();`;
const EYES = `window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect() { return window.__sees ? [{ rawValue: window.__sees }] : []; } };`;
const READY = `!document.getElementById('together').disabled && !document.getElementById('joinPhone').hidden`;
const open = async (o = {}, { q = '', inject = [], scans = false, site = 'static' } = {}) => {
  const set = Object.entries({ way: 'flat', runs: 'phone', meetingService: `ws://localhost:${BROKER}/peerjs`, ...o }).map(([k, v]) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
  const p = await browser.page('about:blank', { inject: [spy, `if (location.origin === '${ORIGIN}') { ${set} }`, scans ? EYES : 'delete window.BarcodeDetector;', ...inject] });
  await browser.call('Browser.grantPermissions', { origin: ORIGIN, permissions: ['videoCapture'], browserContextId: p.context });
  await p.call('Page.navigate', { url: `${ORIGIN}/${site}/${q}` });
  await until('the page', () => p.eval(READY).catch(() => false));
  return p;
};
const codeOf = p => until('a code', async () => { const c = await p.text('roomCode'); return /^[A-Z2-9]{4}$/.test(c) && await p.shown('room') && c; });
const host = async (o, more) => { const p = await open(o, more); await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000); return p; };
const type = async (p, code) => { await p.eval(`(() => { const e = document.getElementById('joinCode'); e.value = '${code}'; e.dispatchEvent(new Event('input')); })()`); await p.click('join'); };
const guest = async (code, o, more) => { const p = await open(o, more); await type(p, code); return p; };
const inside = p => until('in the lobby', async () => (await p.shown('lobby')) && (await p.eval('__gm.loads')) > 3, 15000);
const view = p => p.eval('__gm.view'), slot = p => p.eval('__gm.me'), loads = p => p.eval('__gm.loads'), count = p => p.text('peopleCount'), small = p => p.text('small');
const is = (p, want) => until('phase ' + want, async () => (await view(p))?.[1] === want, 25000);
const goesOn = async (p, what, ms = 8000) => { const n = await loads(p); await until(what, async () => (await loads(p)) > n + 10, ms); };
const said = async (p, re, ms = 12000) => { await until('words ' + re, async () => (await p.shown('note')) && re.test(await p.text('noteText')), ms); };
const note = (p, i) => p.eval(`document.querySelectorAll('#noteButtons button')[${i}].click()`);
const shot = async (p, name) => { if (shotDir) await writeFile(join(shotDir, name + '.png'), await p.shot()); };
const quiet = (...pages) => pages.forEach(p => assert.deepEqual(p.errors.filter(e => !/api\/live|ERR_|404|WebSocket/.test(e)), []));
// What a camera would read on this page's screen, from a screenshot.
const reads = async p => { const r = await p.eval(`(() => { const r = document.getElementById('qr').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: innerHeight, all: innerWidth }; })()`); assert.ok(r.y >= 0 && r.y + r.w <= r.h && r.x >= 0 && r.x + r.w <= r.all, 'all of it on the screen: ' + JSON.stringify(r)); return fromPicture(readPng(await p.shot()), r); };
const off = async p => { const v = await view(p), s = 16 + 16 * await slot(p), l = Math.hypot(v[s + 4], v[s + 6]) || 1, press = (k, x, y) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${k}', { clientX: ${x}, clientY: ${y}, pointerId: 5 }))`); await press('down', 100, 700); await press('move', 100 + 50 * v[s + 4] / l, 700 + 50 * v[s + 6] / l); };

const run = async () => {
await test('code', 'three at once by code, one by link during a round, page loaded again; nothing but texts and random names goes to the service', async () => {
  const h = await host({ name: 'Adalovelace', color: 1 }), c = await codeOf(h);
  assert.equal(await h.eval('location.search'), '', 'the host’s own address stays plain');
  await shot(h, 'code-host');
  const all = await Promise.all([2, 3, 4].map(i => guest(c.toLowerCase(), { name: 'Bobguest' + i, color: i })));
  await Promise.all(all.map(inside));
  const [g, g2] = all;
  await until('four', async () => (await count(h)) === '4' && (await count(g)) === '4');
  assert.equal(await codeOf(g), c); assert.match(await g.eval('location.search'), new RegExp('^\\?join=' + c));
  await until('only the host stays with the service', () => service.clients.size === 1);
  await sleep(1300); await h.click('startRound'); await is(g, 2);
  const late = await open({ name: 'Late', color: 9 }, { q: '?join=' + c });
  assert.equal(await late.eval(`document.getElementById('joinCode').value`), c);
  await late.click('join');
  await until('watches', async () => /You watch this round/.test(await small(late)), 15000);
  // Loaded again: the link still stands in the address, and the place is the same.
  const mine = await slot(g);
  await g.call('Page.reload'); await sleep(300);
  await until('loaded', () => g.eval(READY).catch(() => false));
  await g.click('join');
  await goesOn(g, 'states again', 15000);
  assert.equal(await slot(g), mine);
  await until('the round ends', async () => { if ((await view(h))[1] === 3) return true; for (const p of [g, g2, all[2]]) await off(p); await sleep(400); }, 30000);
  const texts = service.log.filter(m => m.type !== 'HEARTBEAT' );
  assert.equal(service.thrown, 0);
  assert.ok(texts.length >= 10 && texts.every(m => /^ar-ena-([A-Z2-9]{4}|g-[0-9a-v]{20})$/.test(m.src) && /^dc_[0-9a-v]{12}$/.test(m.payload.connectionId) && m.size < 1500 && Object.keys(m).sort().join() === 'dst,payload,size,src,type'), JSON.stringify(texts.slice(0, 3)));
  assert.deepEqual([...new Set(texts.flatMap(m => Object.keys(m.payload)))].sort(), ['candidate', 'connectionId', 'label', 'reliable', 'sdp', 'serialization', 'type'].filter(k => k !== 'candidate' || texts.some(m => m.type === 'CANDIDATE')));
  assert.doesNotMatch(JSON.stringify(service.log), /adalove|bobguest/i);
  console.log(`     ${texts.length} texts for 5 meetings, the longest ${Math.max(...texts.map(m => m.size))} signs`);
  quiet(h, g, g2, late);
});

await test('wrong', 'wrong code; a code that is taken; host gone', async () => {
  const same = `(() => { const r = crypto.getRandomValues.bind(crypto); let first = true; crypto.getRandomValues = a => { r(a); if (first && a instanceof Uint32Array && a.length === 4) { first = false; a.fill(0); } return a; }; })();`;
  const a = await host({ name: 'Ada' }, { inject: [same] }), b = await host({ name: 'Bea' }, { inject: [same] });
  assert.equal(await codeOf(a), 'AAAA'); assert.notEqual(await codeOf(b), 'AAAA');
  const g = await guest('ZZZZ', { name: 'Bo' });
  await said(g, /no game with the code ZZZZ/);
  await shot(g, 'code-wrong');
  await g.eval(`[...document.querySelectorAll('#noteButtons button')].pop().click()`);
  assert.ok(await g.shown('start'));
  await type(g, 'AAAA'); await inside(g);
  await a.click('menu'); await a.click('leave');
  await said(g, /The host has ended/);
  await until('the code is given back', () => service.clients.size === 1);
  quiet(a, b, g);
});

await test('service', 'service away before: the way without internet is offered; away later: the game goes on, and the same code works again', async () => {
  service.closed = true;
  const h = await host({ name: 'Ada' }), g = await guest('ABCD', { name: 'Bo', color: 3 });
  await said(g, /can’t be reached.*internet/);
  await shot(g, 'code-service');
  await note(g, 1);
  await until('its own code', () => g.shown('qr'));
  await g.click('meetClose');
  await until('told', async () => { if (!(await h.shown('meet'))) await h.click('invite'); return /no code/.test(await h.text('meetText')); });
  await shot(h, 'code-service-host');
  assert.ok(await h.shown('meetOffline'));
  await h.click('meetClose');
  service.closed = false;
  const c = await until('a code', async () => { const c = await h.text('roomCode'); return await h.shown('room') && c; }, 40000);
  await type(g, c); await inside(g);
  for (const unseen of [false, true]) { // the second time the service keeps the name, and doesn't say OPEN
    service.closed = true; service.drop(unseen);
    await goesOn(g, 'the game goes on'); await sleep(500);
    service.closed = false;
    await until('back at the service', () => [...service.clients.values()].some(x => x.id === 'ar-ena-' + c && !x.socket.destroyed), 40000);
    assert.equal(await codeOf(h), c);
  }
  const late = await guest(c, { name: 'Cy', color: 5 });
  await inside(late);
  await until('three', async () => (await count(h)) === '3');
  // A service that takes everything and answers nothing: found out, and said.
  service.mute = true;
  const x = await guest(c, { name: 'Di', color: 6 });
  await said(x, /doesn’t answer/, 20000);
  quiet(h, g, late, x);
});

await test('lost', 'a guest whose wire goes dead comes back by itself over a new one, in the middle of a round; so does one who came by hand', async () => {
  const h = await host({ name: 'Ada' }), c = await codeOf(h), l = await udpLine([UDP, UDP + 1]);
  lines.push(l);
  // Everything between the two goes over the bad line: the addresses in the descriptions are changed, later ones left out.
  const through = m => {
    if (m.type === 'EXPIRE') return m;
    if (m.type !== 'OFFER' && m.type !== 'ANSWER') return null;
    const first = m.type === 'OFFER', { sdp } = m.payload.sdp;
    const d = first ? read(l.offer(write(fromSdp(sdp, OFFER))), OFFER) : read(l.answer(write(fromSdp(sdp, ANSWER), l.given)), ANSWER, l.told);
    return { ...m, payload: { ...m.payload, sdp: { ...m.payload.sdp, sdp: toSdp(d) } } };
  };
  service.change = through;
  const g = await guest(c, { name: 'Bo', color: 3 });
  await inside(g);
  service.change = m => m;
  await until('packets on the line', () => l.packets > 100);
  const mine = await slot(g);
  await sleep(1300); await h.click('startRound'); await is(g, 2);
  l.cut = true;
  const t = Date.now();
  await until('said so', async () => /Connection lost/.test(await small(g)));
  await goesOn(g, 'back over another wire', 18000);
  console.log(`     back ${((Date.now() - t) / 1000).toFixed(1)} s after the wire went dead`);
  assert.equal(await slot(g), mine);
  await until('no more words', async () => !/lost/.test(await small(g)));
  // By hand: the host tells his code over the wire.
  const b = await open({ name: 'Cy', color: 5 });
  await b.click('joinPhone');
  const offer = await until('a text', () => b.eval(`document.getElementById('meetOutBox').hidden ? '' : document.getElementById('meetOut').value`));
  while ((await view(h))[1] !== 3) { await off(g); await sleep(300); }
  await h.click('toLobby'); await until('lobby', () => h.shown('lobby'));
  await h.click('invite'); await h.click('meetOffline');
  const put = (p, v) => p.eval(`(() => { const e = document.getElementById('meetIn'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); })()`);
  await put(h, offer);
  await put(b, await until('an answer', () => h.eval(`document.getElementById('meetOut').value`)));
  await until('connected', () => b.shown('meetPlay'), 15000);
  await b.click('meetPlay'); await inside(b);
  assert.equal(await codeOf(b), c);
  assert.match(await b.eval('location.search'), new RegExp('join=' + c));
  quiet(h, g, b);
});

await test('qr', 'without internet: guest shows, host scans, host shows, guest scans; link and wifi; read from the screen, upright and sideways', async () => {
  service.closed = true;
  const h = await host({ name: 'Ada' }, { scans: true }), g = await open({ name: 'Bo', color: 3 }, { scans: true });
  await g.click('joinPhone');
  await until('its code', () => g.shown('qr'));
  const offer = await reads(g);
  console.log(`     offer: version ${offer.version}, ${offer.cell} pixels a square`);
  assert.ok(offer.cell >= 7 && offer.version <= 6);
  await shot(g, 'qr-offer');
  await h.click('invite'); await h.click('meetOffline'); await shot(h, 'qr-by-hand'); await h.click('meetScan');
  await until('a picture', () => h.shown('scan'));
  await h.eval(`window.__sees = 'https://example.com/'`);
  await until('words for a wrong code', async () => /text/.test(await h.text('meetSays')));
  await h.eval(`window.__sees = ${JSON.stringify(offer.text)}`);
  await until('the answer', () => h.shown('qr'));
  const answer = await reads(h);
  await shot(h, 'qr-answer');
  await g.click('meetScan'); await shot(g, 'qr-scan');
  await g.eval(`window.__sees = ${JSON.stringify(answer.text)}`);
  await until('connected', () => g.shown('meetPlay'), 15000);
  assert.match(await h.text('meetSays'), /The guest is in/);
  await g.click('meetPlay'); await inside(g);
  assert.equal(await h.eval(`document.getElementById('scan').srcObject`), null, 'the camera is off');
  // Without a code there is nothing to invite with for a guest.
  assert.ok(!(await g.shown('invite')) && !(await g.shown('room')));
  service.closed = false;
  await h.click('meetClose');
  const c = await until('a code', async () => { const c = await h.text('roomCode'); return await h.shown('room') && c; }, 40000);
  await until('told to the guest', async () => (await g.shown('room')) && (await g.text('roomCode')) === c);
  await g.click('invite');
  const link = await reads(g);
  assert.equal(link.text, `${ORIGIN}/static/?join=${c}`);
  await shot(g, 'qr-link');
  await g.screen(915, 412, 90); await sleep(300);
  assert.equal((await reads(g)).text, link.text); await shot(g, 'qr-link-wide');
  await g.screen(412, 915, 0);
  // Scanned on the start screen.
  const s = await open({ name: 'Cy', color: 5 }, { scans: true });
  await s.click('scanJoin');
  await s.eval(`window.__sees = 'https://example.com/?room=ABCD'`);
  await until('words', async () => /not of a game here/.test(await s.text('meetSays')));
  await s.eval(`window.__sees = ${JSON.stringify(link.text)}`);
  await inside(s);
  // The wifi stays on this phone.
  await h.click('invite'); await h.click('meetWifi');
  await h.eval(`(() => { for (const [i, v] of [['wifiName', 'Ada; phone'], ['wifiPassword', 'pass:word1']]) { const e = document.getElementById(i); e.value = v; e.dispatchEvent(new Event('input')); } })()`);
  await sleep(100);
  assert.equal((await reads(h)).text, 'WIFI:T:WPA;S:Ada\\; phone;P:pass\\:word1;;');
  await shot(h, 'qr-wifi');
  assert.doesNotMatch(JSON.stringify(service.log), /word1|; phone/);
  await h.click('meetClose'); await h.click('meetClose');
  assert.ok(await h.shown('lobby') && !(await h.shown('meet')));
  // Without a reader: said, with the texts as a way on.
  const n = await open({ name: 'Di' });
  assert.equal(await n.shown('scanJoin'), false);
  await n.click('joinPhone'); await until('its code', () => n.shown('qr'));
  assert.match(await n.text('meetText'), /can’t scan/); assert.equal(await n.shown('meetScan'), false);
  await shot(n, 'qr-no-reader');
  quiet(h, g, s, n);
});

await test('camera', 'in the camera game: scanning takes the camera for a while, the room goes on, and the game comes back', async () => {
  const h = await host({ name: 'Ada', way: 'camera' }, { scans: true, site: 'cam' }), c = await codeOf(h), g = await guest(c, { name: 'Bo', color: 3 });
  await inside(g);
  await h.click('invite');
  assert.ok(await h.eval(`document.getElementById('ar').contains(document.getElementById('meet'))`));
  await h.click('meetOffline'); await h.click('meetScan');
  await until('a picture', () => h.eval(`document.getElementById('scan').videoWidth > 0 && document.getElementById('video').srcObject === null`));
  await goesOn(g, 'the room goes on');
  await h.click('meetClose'); await h.click('meetClose'); await h.click('meetClose');
  await until('the camera view again', () => h.eval(`document.getElementById('video').videoWidth > 0 && document.getElementById('video').srcObject !== null`));
  await until('the lobby', () => h.shown('lobby'));
  assert.equal(await count(h), '2');
  assert.doesNotMatch(JSON.stringify(files.site('cam').batches), new RegExp(c), 'the code is not in the telemetry');
  quiet(h, g);
});

await test('junk', 'anything that comes through the service: the game goes on, and others still get in', async () => {
  const h = await host({ name: 'Ada' }), c = await codeOf(h), g = await guest(c, { name: 'Bo', color: 3 });
  await inside(g);
  service.lax = true; // all of it arrives
  const e = await open({ name: 'Eve' });
  await e.eval(`(async () => { const to = 'ar-ena-${c}', r = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ*-./:'[b % 41]).join('');
    for (let i = 0; i < 60; i++) await new Promise(ok => { const w = new WebSocket('ws://localhost:${BROKER}/peerjs?key=peerjs&id=ar-ena-g-junk' + i + '&token=x'); w.onopen = () => {
      for (const m of ['x', '[]', 'null', ...[{ a: 1 }, { connectionId: 'x' }, { connectionId: 'x', sdp: null }, { connectionId: 'x', sdp: { sdp: r(300) } }, { connectionId: 'x', sdp: { sdp: ['v=0'] } }].map(payload => JSON.stringify({ type: 'OFFER', dst: to, payload })), JSON.stringify({ type: 'OFFER', dst: to, payload: r(100) }), JSON.stringify({ type: 'OFFER', dst: to, payload: 'x'.repeat(5000) }), ...Array(30).fill(JSON.stringify({ type: 'CANDIDATE', dst: to, payload: { connectionId: 'x', candidate: { candidate: r(24) } } })), JSON.stringify({ type: 'ANSWER', dst: to, payload: r(90) }), JSON.stringify({ type: 'EXPIRE', dst: to }), JSON.stringify({ type: 'ID-TAKEN', dst: to })]) w.send(m);
      setTimeout(() => { w.close(); ok(); }, 10); }; }); })()`);
  await goesOn(g, 'the game goes on');
  assert.equal(await codeOf(h), c);
  const late = await until('room for another one', async () => { const p = await guest(c, { name: 'Cy', color: 5 }); try { await inside(p); return p; } catch (x) { return null; } }, 40000);
  quiet(h, g, late);
});
};
try { await run(); } finally { await browser.close(); files.close(); service.close(); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
