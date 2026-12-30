// Tests of playing phone to phone: pages that talk over real WebRTC, with nothing but static files from a server:
// and with nothing that brings them together but texts carried by hand (with a code: code.mjs). `node web/test/p2p.mjs [part ...]`. $CHROMIUM must be set. Ports: PORT (20034) for the files, and four for the bad lines (udp.mjs, UDP_PORT, 20035 on).
//   --shots DIR   keep the screenshots there
// Parts, all by default: play, early, camera, lost, away, bye, busy, wrong, half. Numbers: p2p-lag.mjs.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';
import { udpLine } from './udp.mjs';
import { read, write, OFFER, ANSWER } from '../js/invite.js';

const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null;
const parts = process.argv.slice(2).filter((a, i, l) => a !== '--shots' && l[i - 1] !== '--shots'), wanted = p => !parts.length || parts.includes(p);
const PORT = +process.env.PORT || 20034, UDP = +process.env.UDP_PORT || 20035, ORIGIN = `http://localhost:${PORT}`;
let failed = 0, browser, lines = [];
const files = await serve(join(here, '..'), PORT, join(here, '../wasm/track.wasm'));
const test = async (part, name, f) => {
  if (!wanted(part)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  await browser.tidy();
  lines.splice(0).forEach(l => l.close());
};
// As in room.mjs: hears what the page and the core tell each other; and every wire of the page, to look at it.
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { me: -1, view: null, loads: 0 };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_input = (h, s, ...i) => { log.me = s; return e.gm_input(h, s, ...i); };
    x.gm_load = (...i) => { log.loads++; return e.gm_load(...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); return k; };
    return { instance: { exports: x } }; };
  const P = RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (...a) { const p = new P(...a); __pcs.push(p); return p; };
  const send = RTCDataChannel.prototype.send; window.__lose = 0; RTCDataChannel.prototype.send = function (d) { if (this.label === 'quick' && Math.random() < window.__lose) return; send.call(this, d); }; })();`;
const remember = o => Object.entries(o).map(([k, v]) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
// The page is loaded, and knows that it plays phone to phone.
const READY = `!document.getElementById('together').disabled && !document.getElementById('joinPhone').hidden && document.getElementById('meet').hidden`;
const open = async (o = {}, { site = 'static', named = false } = {}) => {
  const p = await browser.page('about:blank', { inject: [spy, `if (location.origin === '${ORIGIN}') { ${remember({ way: 'flat', runs: 'phone', ...o })} }`] });
  if (!named) await browser.call('Browser.grantPermissions', { origin: ORIGIN, permissions: ['videoCapture'], browserContextId: p.context });
  await p.call('Page.navigate', { url: `${ORIGIN}/${site}/` });
  await until('the buttons', () => p.eval(READY).catch(() => false));
  return p;
};
const put = (p, t) => p.eval(`(() => { const e = document.getElementById('meetIn'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); })()`);
const out = p => until('a text', () => p.eval(`document.getElementById('meetOutBox').hidden ? '' : document.getElementById('meetOut').value`));
const host = async (o, more) => { const p = await open(o, more); await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000); return p; };
// The host's panel for texts by hand, out of sight behind two buttons.
const invite = async h => { if (!(await h.shown('meet'))) await h.click('invite'); if (await h.shown('meetOffline')) await h.click('meetOffline'); await h.eval(`document.getElementById('meetTexts').open = true`); };
const back = async h => { while (await h.shown('meet')) await h.click('meetClose'); };
// The texts go through `line` when there is one.
const meet = async (h, g, line) => {
  await g.click('joinPhone');
  const offer = await out(g);
  await invite(h);
  await h.eval(`document.getElementById('meetOut').value = ''`);
  await put(h, line ? line.offer(offer) : offer);
  const answer = await out(h);
  await put(g, line ? line.answer(answer) : answer);
  await until('connected', () => g.shown('meetPlay'), 15000);
  return [offer, answer];
};
const enter = async p => { if (await p.shown('lobby')) { await back(p); return; } await p.click('meetPlay'); await until('the lobby', () => p.shown('lobby')); };
const bad = async (n, o) => { const l = await udpLine([UDP + 2 * n, UDP + 2 * n + 1], o); lines.push(l); return l; };
const view = p => p.eval('__gm.view'), slot = p => p.eval('__gm.me'), loads = p => p.eval('__gm.loads');
const is = (p, want) => until('phase ' + want, async () => (await view(p))?.[1] === want, 25000);
const count = p => p.text('peopleCount'), tab = (p, t) => p.eval(`(() => { const b = document.querySelector('[data-tab=${t}]'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); })()`);
const press = (p, kind, x, y, id = 5) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${x}, clientY: ${y}, pointerId: ${id} }))`);
const off = async p => { const v = await view(p), s = 16 + 16 * await slot(p), l = Math.hypot(v[s + 4], v[s + 6]); await press(p, 'down', 100, 700); await press(p, 'move', 100 + 50 * v[s + 4] / l, 700 + 50 * v[s + 6] / l); };
const set = (p, id, v) => p.eval(`(() => { const e = document.getElementById('${id}'); e.value = '${v}'; e.dispatchEvent(new Event('input')); })()`);
const shot = async (p, name) => { if (shotDir) await writeFile(join(shotDir, name + '.png'), await p.shot()); };
const goesOn = async (p, what, ms = 8000) => { const n = await loads(p); await until(what, async () => (await loads(p)) > n + 10, ms); };
const hide = (p, on) => p.eval(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: ${on} }); document.dispatchEvent(new Event('visibilitychange')); })()`);
const quiet = (...pages) => pages.forEach(p => assert.deepEqual(p.errors.filter(e => !/api\/live|ERR_|404|peerjs/.test(e)), []));
const small = p => p.text('small');

if (shotDir) await mkdir(shotDir, { recursive: true });
browser = await Browser.open(['--use-fake-ui-for-media-stream']);

const run = async () => {
await test('play', 'host and two guests: names, skins, sizes, start, a round, result, back to the lobby, somebody who comes late', async () => {
  const h = await host({ name: 'Ada', size: 30 }, { named: true }), g = await open({ name: '<b>Bo', color: 0 }, { named: true });
  await shot(h, 'p2p-host');
  await g.click('joinPhone'); await out(g); await g.eval(`document.getElementById('meetTexts').open = true`); await shot(g, 'p2p-guest'); await g.click('meetClose');
  const texts = await meet(h, g); // by the made-up names of the browser: no camera allowed
  assert.ok(texts.every(t => t.length === 114), texts.map(t => t.length).join());
  await shot(h, 'p2p-host-answer');
  await enter(g); await enter(h);
  const c = await open({ name: 'Cy', color: 5 }), short = await meet(h, c);
  assert.deepEqual(short.map(t => t.length), [96, 114]); // a guest with the permission, a host without
  await enter(c);
  await shot(h, 'p2p-invite');
  await back(h);
  await until('three everywhere', async () => (await Promise.all([h, g, c].map(count))).every(n => n === '3'));
  await shot(h, 'p2p-lobby');
  assert.ok(await h.shown('invite') && !(await g.shown('invite')) && !(await h.shown('room')) && !(await h.shown('copy')));
  await tab(g, 'people'); await tab(h, 'arena');
  assert.deepEqual(await g.eval(`[...document.querySelectorAll('#people span')].map(e => e.textContent)`), ['Ada', '<b>Bo', 'Cy'], 'in the order they came');
  await until('30 cm', async () => (await g.text('facts')).startsWith('Arena 30 x 30 cm'));
  for (let cm = 31; cm <= 62; cm++) { await set(h, 'arenaX', cm); await sleep(16); }
  await until('62 cm', async () => (await g.text('facts')).startsWith('Arena 30 x 30 cm in a play area of 62 x 30 cm'));
  await tab(g, 'skin');
  await g.eval(`document.querySelectorAll('#colors button')[8].click(); document.querySelectorAll('#patterns button')[12].click()`);
  await tab(c, 'skin');
  await until('the choice at the others', () => c.eval(`document.querySelectorAll('#colors button')[8].disabled`));
  await tab(h, 'game'); await h.click('livesFewer'); await h.click('livesFewer');
  await until('all landed', async () => (await view(h))[7] === 0);
  await h.click('startRound');
  await Promise.all([is(h, 2), is(g, 2), is(c, 2)]);
  const d = await open({ name: 'Late', color: 4 });
  assert.equal(await h.shown('invite'), false); // during a round it is in the menu
  await off(g); await off(c);
  await Promise.all([is(h, 3), is(g, 3), is(c, 3)]);
  for (const p of [h, g, c]) await until('the result', () => p.shown('card'));
  assert.deepEqual(await Promise.all([h, g, c].map(p => p.text('title'))), ['You win!', 'Ada wins', 'Ada wins']);
  await h.click('toLobby');
  await Promise.all([h, g, c].map(p => until('the lobby', () => p.shown('lobby'))));
  await meet(h, d); await enter(d); await back(h);
  await until('four', async () => (await count(g)) === '4');
  // A guest leaves: gone at once for the wire; the ball stays its 20 seconds.
  await c.click('menu'); await c.click('leave');
  assert.ok(await c.shown('start'));
  await tab(g, 'people');
  await until('away', () => g.eval(`document.querySelectorAll('#people .away').length === 1`), 3000);
  assert.deepEqual(files.site('static').refused.filter(r => r !== 'GET api/live'), [], 'something asked for a server');
  quiet(h, g, c, d);
});

await test('early', 'a guest who is in before the host has entered: waits, and gets a place', async () => {
  const h = await open({ name: 'Ada' }), g = await open({ name: 'Bo', color: 3 });
  await h.eval(`import('./js/host.js').then(async ({ HostRoom }) => { const { Wire } = await import('./js/rtc.js'); window.room = await HostRoom.load(); window.answer = t => new Promise(ok => { const w = new Wire({ send: ok }); room.join(w); w.hear(t); }); })`);
  await g.click('joinPhone');
  await put(g, await h.eval(`answer(${JSON.stringify(await out(g))})`));
  await until('connected', () => g.shown('meetPlay'), 15000);
  await g.click('meetPlay');
  await until('waits', async () => /Joining/.test(await small(g)));
  // The host's own page is another peer without a network: its hello brings the welcome, and with it the room's code.
  await h.eval(`(() => { const l = room.dial(); l.onmessage = () => {}; l.onclose = () => {}; l.onopen = () => { const t = new TextEncoder().encode('\\x01{"v":5,"name":"Ada","color":1,"pattern":0,"token":""}'); l.send(t); }; })()`);
  await until('in', async () => (await g.shown('lobby')) && (await count(g)) === '2');
  quiet(h, g);
});

await test('camera', 'with the camera: opened for the addresses, then for the game; invited from within the AR view; telemetry when a server is there', async () => {
  const h = await host({ name: 'Ada', way: 'camera' }, { site: 'a' }), g = await open({ name: 'Bo', color: 3, way: 'camera' }, { site: 'a' });
  await enter(h);
  const texts = await meet(h, g);
  assert.ok(texts.every(t => t.length === 96), texts.map(t => t.length).join());
  assert.ok(await h.eval(`document.getElementById('ar').contains(document.getElementById('meet'))`));
  await enter(g); await back(h);
  await until('both', async () => (await count(g)) === '2' && (await count(h)) === '2');
  assert.ok(await g.eval(`document.getElementById('video').videoWidth > 0`));
  const { batches } = files.site('a');
  const m = await until('the host’s numbers', () => batches.findLast(b => b.name === 'Ada' && b.m.host_guests === 1 && b.m.host_steps > 40)?.m), o = await until('the guest’s', () => batches.findLast(b => b.name === 'Bo' && b.m.ping_ms !== undefined && b.m.room_players === 2)?.m);
  for (const n of ['host_step_ms_p95', 'host_turn_ms_p95', 'host_ms', 'host_late_ms_max', 'host_out_bytes', 'host_states_dropped', 'ping_ms', 'room_players']) assert.equal(typeof m[n], 'number', n);
  assert.equal(o.host_steps, undefined);
  quiet(h, g);
});

await test('lost', 'a guest cut off for 4 and for 12 seconds, page loaded again: the same place', async () => {
  const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo', color: 3 }), l = await bad(0, { delay: 5 });
  await meet(h, g, l); await enter(h); await enter(g);
  await until('both', async () => (await count(h)) === '2');
  await until('packets on the line', () => l.packets > 100);
  await sleep(1300); await h.click('startRound'); await is(g, 2);
  const mine = await slot(g);
  for (const s of [4, 12]) {
    l.cut = true;
    await until('said so', async () => /Connection lost/.test(await small(g)));
    await sleep(s * 1000 - 2500);
    l.cut = false;
    const t = Date.now();
    await goesOn(g, `back after ${s} s`, 15000);
    await until('no more words', async () => !/lost/.test(await small(g)));
    console.log(`     cut for ${s} s: goes on ${((Date.now() - t) / 1000).toFixed(1)} s after the line is back`);
    assert.equal(await slot(g), mine);
  }
  // The page loaded again: both exchange new texts, and the token gives the place back.
  while ((await view(h))[1] !== 3) { await off(g); await sleep(500); }
  await h.click('toLobby'); await until('lobby', () => h.shown('lobby'));
  await g.call('Page.reload');
  await until('loaded', () => g.eval(READY).catch(() => false));
  l.close(); lines = [];
  await sleep(200);
  await meet(h, g, await bad(1)); await enter(g);
  await goesOn(g, 'states');
  assert.equal(await slot(g), mine);
  assert.equal(await count(g), '2');
  // For good: words and a way back.
  lines[0].cut = true;
  await until('given up', () => g.shown('note'), 40000);
  assert.match(await g.text('noteText'), /exchange their codes or texts again/);
  await shot(g, 'p2p-gone');
  quiet(h, g);
});

await test('away', 'host hidden: the others play on; host’s page frozen: they are told, and it goes on where it stood', async () => {
  const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo', color: 3 });
  await meet(h, g); await enter(h); await enter(g);
  await until('both', async () => (await count(h)) === '2');
  await until('its place', async () => (await slot(g)) >= 0); // known from the first input on
  const mine = await slot(g);
  await hide(h, true);
  await until('told', async () => /The host is away/.test(await small(g)));
  await goesOn(g, 'states from a hidden page');
  const tick = async p => (await view(p))[0], before = await tick(g);
  await h.call('Page.setWebLifecycleState', { state: 'frozen' });
  await sleep(6000);
  await until('told', async () => /goes on when they are back/.test(await small(g)));
  await shot(g, 'p2p-away');
  const frozen = (await tick(g)) - before;
  await sleep(24000); // longer than a place is kept: the host's clock stands still too
  assert.equal(await g.shown('note'), false);
  await h.call('Page.setWebLifecycleState', { state: 'active' });
  await hide(h, false);
  await goesOn(g, 'back', 10000);
  await until('no more words', async () => (await small(g)) === '');
  assert.equal(await slot(g), mine); assert.equal(await count(g), '2');
  console.log(`     states went on for ${frozen} steps after freezing`);
  await h.click('startRound');
  await is(g, 2);
  quiet(h, g);
});

await test('bye', 'host leaves; host closes the page: the guests are told', async () => {
  for (const how of ['leaves', 'closes']) {
    const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo', color: 3 });
    await meet(h, g); await enter(h); await enter(g);
    await until('both', async () => (await count(h)) === '2');
    const t = Date.now();
    if (how === 'leaves') { await h.click('menu'); await h.click('leave'); } else await h.call('Page.navigate', { url: 'about:blank' });
    await until('told', () => g.shown('note'), 5000);
    console.log(`     host ${how}: told after ${Date.now() - t} ms: ${await g.text('noteText')}`);
    assert.match(await g.text('noteText'), how === 'leaves' ? /ended the game/ : /ended the game|is gone/);
    await g.eval(`document.querySelector('#noteButtons button').click()`);
    await until('a new text', () => out(g));
  }
});

await test('busy', 'junk from a guest: the room goes on, the guest is thrown out', async () => {
  const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo', color: 3 }), e = await open({ name: 'Eve', color: 4 });
  await meet(h, g); await enter(h); await enter(g);
  await e.eval(`import('./js/rtc.js').then(({ Wire }) => { window.w = new Wire({ send: t => { window.t = t; } }); w.onword = x => { (window.words = window.words || []).push(x); }; return w.call(); })`);
  await invite(h); await put(h, await e.eval('t'));
  await e.eval(`w.hear(${JSON.stringify(await out(h))})`);
  await until('open', () => e.eval('w.open'));
  await e.eval(`(() => { const r = n => crypto.getRandomValues(new Uint8Array(n)); w.word('open 1'); for (let i = 0; i < 30; i++) { w.sure.send(r(i * 100)); w.quick.send(r(i * 40)); } w.word('open 2'); w.sure.send(new Uint8Array([1, 123])); w.sure.send(new Uint8Array(60000)); for (let i = 0; i < 40; i++) w.sure.send(r(30)); })()`);
  await sleep(800);
  await e.eval(`(() => { for (let i = 0; i < 100 && w.open; i++) w.word(i % 3 ? 'open ' + i : 'x'); })()`);
  await until('thrown out', () => e.eval('w.over'));
  await goesOn(g, 'the others play on');
  assert.equal(await count(g), '2');
  quiet(h, g);
});

await test('wrong', 'wrong texts: plain words, and the right one still works', async () => {
  const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo' });
  await g.click('joinPhone');
  const offer = await out(g), says = async (p, t, re) => { await put(p, t); await until('words ' + re, async () => re.test(await p.text('meetSays')), 4000); };
  await invite(h);
  await says(h, 'hello', /not a text/); await says(h, offer.slice(0, -4), /damaged|missing/);
  await says(g, offer, /guest’s text/);
  await put(h, offer);
  const answer = await out(h);
  await says(h, answer, /This is an answer/);
  await shot(h, 'p2p-wrong');
  await says(g, answer.slice(3), /damaged|missing|version|text/); await says(g, answer.slice(0, -3), /damaged/);
  await put(g, ' ' + answer.toLowerCase() + '\n');
  await until('connected', () => g.shown('meetPlay'));
  await shot(g, 'p2p-connected');
  await back(h); await h.click('menu'); await h.click('leave'); // back to the start: the room is gone, and the guest learns it
  await until('told', async () => /is gone/.test(await g.text('meetSays')));
  quiet(h, g);
});

await test('half', 'the address of one phone is enough, as with a hotspot that doesn’t know its own', async () => {
  for (const side of ['guest', 'host']) {
    const h = await host({ name: 'Ada' }), g = await open({ name: 'Bo' });
    let told = '', given = '';
    const line = { offer: t => { told = t; given = side === 'guest' ? write({ ...read(t, OFFER), places: [] }) : t; return given; },
      answer: t => { const d = read(t, ANSWER, given); return write(side === 'host' ? { ...d, places: [] } : d, told); } };
    await meet(h, g, line);
    quiet(h, g);
  }
});
};
try { await run(); } finally { await browser.close(); files.close(); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
