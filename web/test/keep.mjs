// Tests of the published page on the phone: starts without a network, new versions, never two mixed: `node web/test/keep.mjs
// [part ...]`. $CHROMIUM must be set, PORT is 20034 unless told otherwise. Sites are built by .github/site.mjs.
// Parts, all by default: offline, update, halfway, off.
import assert from 'node:assert/strict';
import { mkdtemp, rm, cp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';
import { build } from '../../.github/site.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +process.env.PORT || 20034, ORIGIN = `http://localhost:${PORT}`, parts = process.argv.slice(2);
const dir = await mkdtemp(join(tmpdir(), 'ar-ena-site-')), asked = [];
let site = join(dir, '1'), failed = 0;
const versions = [];
// Three versions. Each tells its number in a script, a style and the room's part for the host, as a trailing custom section.
for (const n of ['1', '2', '3']) {
  const src = join(dir, 'src' + n);
  await cp(web, src, { recursive: true, filter: f => !f.startsWith(join(web, 'test')) });
  await writeFile(join(src, 'js/link.js'), await readFile(join(src, 'js/link.js'), 'utf8') + `\nwindow.__script = ${n};\n`);
  await writeFile(join(src, 'style.css'), await readFile(join(src, 'style.css'), 'utf8') + `\n:root { --number: ${n}; }\n`);
  for (const part of ['room', 'game']) await writeFile(join(src, `wasm/${part}.wasm`), Buffer.concat([await readFile(join(src, `wasm/${part}.wasm`)), Buffer.from([0, 4, 1, 0x76, 0x30 + +n, 0])]));
  versions.push((await build(src, join(dir, n))).version);
}
const files = await serve((name, path) => { asked.push(name + '/' + path); return typeof site === 'function' ? site(path) : site; }, PORT, null);
const browser = await Browser.open([]);
const test = async (part, name, f) => {
  if (parts.length && !parts.includes(part)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  await browser.tidy();
};
// Remembers the version each WebAssembly part was loaded with.
const spy = `(() => { const start = WebAssembly.instantiate; window.__parts = {}; WebAssembly.instantiate = async (b, i) => { const u = new Uint8Array(b), r = await start.call(WebAssembly, b, i), x = r.instance.exports; __parts[x.rm_open ? 'room' : x.gm_open ? 'game' : 'track'] = u[u.length - 2] - 48; return r; }; })();
  if (location.origin === '${ORIGIN}') { localStorage.setItem('ar-ena.way', '"flat"'); localStorage.setItem('ar-ena.meetingService', '"ws://localhost:9/peerjs"'); }`;
const READY = `!document.getElementById('together').disabled`;
const loaded = p => until('the page', () => p.eval(READY).catch(() => false), 20000);
const open = async (name, page = '') => { const p = await browser.page(`${ORIGIN}/${name}/${page}`, { inject: [spy] }); if (!page) await loaded(p); return p; };
const again = async p => { await p.call('Page.reload'); await sleep(200); await loaded(p); };
const number = p => p.eval(`[document.querySelector('meta[name=version]').content, String(window.__script), getComputedStyle(document.documentElement).getPropertyValue('--number').trim(), String(!!navigator.serviceWorker.controller)]`);
const is = async (p, n) => assert.deepEqual(await number(p), [versions[n - 1], String(n), String(n), 'true']);
const next = p => until('a new version waits', () => p.eval(`navigator.serviceWorker.getRegistration().then(r => !!r && !!r.waiting)`), 15000);
const quiet = p => assert.deepEqual(p.errors.filter(e => !/WebSocket|ERR_/.test(e)), []);

const run = async () => {
await test('offline', 'kept at the first visit; without any network it starts, plays against bots, hosts, and shows the tracker', async () => {
  site = join(dir, '1');
  const p = await open('offline');
  await is(p, 1);
  assert.ok(!asked.some(a => a.includes('api/')), 'a published page asks for no test server');
  site = () => null;
  asked.length = 0;
  await again(p);
  await is(p, 1);
  await p.click('playGame');
  await until('the card', () => p.shown('card'));
  await p.click('go'); await until('the round', () => p.shown('mine'));
  await p.eval(`document.getElementById('leave').click()`);
  await p.click('together');
  await until('the lobby', () => p.shown('lobby'), 15000);
  assert.deepEqual(await p.eval('__parts'), { game: 1, room: 1 });
  await p.click('invite');
  assert.match(await p.text('meetText'), /Without it, guests join by scanning|Getting a code/);
  await p.call('Page.navigate', { url: `${ORIGIN}/offline/tracker.html` });
  await until('the tracker', () => p.eval(`document.querySelectorAll('#screenTag rect').length > 2`).catch(() => false));
  // With a link, and an address the site doesn't know.
  await p.call('Page.navigate', { url: `${ORIGIN}/offline/?join=ABCD` }); await sleep(200); await loaded(p);
  assert.equal(await p.eval(`document.getElementById('joinCode').value`), 'ABCD');
  quiet(p);
});

await test('update', 'a new version comes at the next start, whole; a game that runs keeps the old one to its end, also beside a second page', async () => {
  site = join(dir, '1');
  const p = await open('update');
  await is(p, 1);
  site = join(dir, '2');
  await again(p); // asks for news only now, so this is still the old one
  await is(p, 1);
  await next(p);
  await p.click('playGame'); await until('the card', () => p.shown('card'));
  await p.eval(`document.getElementById('leave').click()`);
  await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000); // loads the room only now
  assert.deepEqual(await p.eval('__parts'), { game: 1, room: 1 });
  // Another page on this phone, such as the tracker: nothing is changed under either of them.
  const { targetId } = await browser.call('Target.createTarget', { url: `${ORIGIN}/update/`, browserContextId: p.context });
  await sleep(2500);
  await again(p);
  await is(p, 1);
  await browser.call('Target.closeTarget', { targetId });
  await sleep(300);
  await again(p);
  await until('the new one', async () => (await number(p))[0] === versions[1], 8000).catch(() => {}); await loaded(p);
  await is(p, 2);
  await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000);
  assert.equal((await p.eval('__parts')).room, 2);
  assert.equal(await p.eval(`caches.keys().then(k => k.length)`), 1, 'the old one is thrown away');
  quiet(p);
});

await test('halfway', 'files of two versions on the site at the same moment: never taken, and tried again', async () => {
  site = join(dir, '2');
  const p = await open('halfway');
  await is(p, 2);
  site = path => join(dir, path === 'wasm/room.wasm' ? '2' : '3');
  asked.length = 0;
  await again(p);
  await until('it was tried', () => asked.includes('halfway/wasm/room.wasm')); await sleep(800);
  assert.equal(await p.eval(`navigator.serviceWorker.getRegistration().then(r => !!r.waiting)`), false);
  await again(p);
  await is(p, 2);
  site = join(dir, '3');
  await again(p); await next(p); await again(p); await sleep(500); await loaded(p);
  await is(p, 3);
  // The browser threw a file away meanwhile, and the site has gone on: an error, never a file of another version.
  await p.eval(`caches.keys().then(([k]) => caches.open(k)).then(c => c.delete('${ORIGIN}/halfway/wasm/room.wasm'))`);
  site = path => (path === 'sw.js' ? null : join(dir, '1'));
  assert.equal(await p.eval(`fetch('wasm/room.wasm').then(() => 'a file', () => 'nothing')`), 'nothing');
  site = join(dir, '3');
  assert.equal(await p.eval(`fetch('wasm/room.wasm').then(r => r.arrayBuffer()).then(b => new Uint8Array(b).slice(-2)[0])`), 0x33);
});

await test('off', 'the plain folder, as on the test server: nothing is kept; and what was kept once goes away', async () => {
  site = web;
  const p = await open('off');
  assert.equal(await p.eval(`navigator.serviceWorker.getRegistration().then(r => !!r)`), false);
  site = join(dir, '1');
  const q = await open('was');
  await is(q, 1);
  site = web;
  await again(q); await sleep(1000); await again(q);
  assert.deepEqual(await q.eval(`Promise.all([navigator.serviceWorker.getRegistration().then(r => !!r), caches.keys().then(k => k.length)])`), [false, 0]);
  assert.equal(await q.eval(`document.querySelector('meta[name=version]').content`), '');
});
};
try { await run(); } finally { await browser.close(); files.close(); await rm(dir, { recursive: true, force: true }); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
