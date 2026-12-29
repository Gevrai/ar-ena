// Tests of the published page on the phone: starts without a network, new versions, never two mixed: `node web/test/keep.mjs
// [part ...]`. $CHROMIUM must be set, PORT is 20034 unless told otherwise. Sites are built by .github/site.mjs.
// Parts, all by default: offline, update, late, halfway, off.
import assert from 'node:assert/strict';
import { mkdtemp, rm, cp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';
import { build } from '../../.github/site.mjs';
import { numberOf } from '../js/version.js';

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
// One reload by the user, and what runs once the page can be used.
const one = async (p, n) => { await p.call('Page.reload'); await until('version ' + n, async () => (await number(p).catch(() => []))[0] === versions[n - 1] && await p.eval(READY), 15000); await is(p, n); };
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
  await sleep(300); // the bar has found its places
  await p.click('invite');
  await until('words', async () => /Without it, guests join by scanning|Getting a code/.test(await p.text('meetText')));
  await p.call('Page.navigate', { url: `${ORIGIN}/offline/tracker.html` });
  await until('the tracker', () => p.eval(`document.querySelectorAll('#screenTag rect').length > 2`).catch(() => false));
  // With a link, and an address the site doesn't know.
  await p.call('Page.navigate', { url: `${ORIGIN}/offline/?join=ABCD` }); await sleep(200); await loaded(p);
  assert.equal(await p.eval(`document.getElementById('joinCode').value`), 'ABCD');
  quiet(p);
});

await test('update', 'a file changed on the site: one reload, and the new version runs, whole; without a network the last one does', async () => {
  site = join(dir, '1');
  const p = await open('update');
  await is(p, 1);
  assert.ok((await p.text('version')).includes(versions[0]), await p.text('version'));
  site = join(dir, '2');
  await one(p, 2); // well inside the time after the first load
  await until('shown', async () => (await p.text('version')).includes(versions[1]));
  await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000);
  assert.equal((await p.eval('__parts')).room, 2);
  assert.equal(await p.eval(`caches.keys().then(k => k.length)`), 1, 'the old one is thrown away');
  site = () => null;
  await again(p); await is(p, 2);
  // A site that answers nothing at all, as in a wifi without internet: starts after a short wait.
  site = () => 'never';
  const t = Date.now();
  await again(p); await is(p, 2);
  assert.ok(Date.now() - t < 6000, `${Date.now() - t} ms`);
  quiet(p);
});

await test('late', 'a new version during a game or beside a second page: nothing changes by itself, and a tap loads it', async () => {
  site = join(dir, '1');
  const p = await open('late');
  await is(p, 1);
  await p.click('playGame'); await until('the card', () => p.shown('card'));
  site = join(dir, '2');
  await p.eval(`document.dispatchEvent(new Event('visibilitychange'))`); // the app comes back to the front
  await next(p); await sleep(500);
  assert.ok(await p.shown('card')); await is(p, 1);
  await p.eval(`document.getElementById('leave').click()`);
  await p.click('together'); await until('the lobby', () => p.shown('lobby'), 15000); // loads the room only now
  assert.deepEqual(await p.eval('__parts'), { game: 1, room: 1 });
  await p.eval(`document.getElementById('leave').click()`);
  assert.ok(await p.shown('newVersion'));
  const { targetId } = await browser.call('Target.createTarget', { url: `${ORIGIN}/late/tracker.html`, browserContextId: p.context });
  await sleep(2500);
  await p.click('newVersion');
  await until('words', async () => /close the other/.test(await p.text('newVersion')));
  await again(p); await is(p, 1);
  assert.ok(await p.shown('newVersion'));
  await browser.call('Target.closeTarget', { targetId }); await sleep(300);
  await p.click('newVersion');
  await until('the new one', async () => (await number(p).catch(() => []))[0] === versions[1], 8000);
  await loaded(p); await is(p, 2);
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
  await one(p, 3);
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
  await again(q);
  await until('nothing kept', async () => (await q.eval(`Promise.all([navigator.serviceWorker.getRegistration().then(r => !!r), caches.keys().then(k => k.length)])`)).join() === 'false,0');
  await again(q);
  assert.deepEqual(await q.eval(`Promise.all([navigator.serviceWorker.getRegistration().then(r => !!r), caches.keys().then(k => k.length)])`), [false, 0]);
  assert.equal(await q.eval(`document.querySelector('meta[name=version]').content`), '');
  // Its number comes from the files, is the one that site.mjs tells, and changes with any of them.
  const shown = async () => until('a number', async () => (/^Version (\d{6})\./.exec(await q.text('version')) || [])[1]), first = await shown();
  assert.equal(first, await numberOf('index.html', path => readFile(join(web, path))));
  await until('sent', () => files.site('was').versions.some(b => b.m.version === +first));
  await q.call('Page.reload'); await sleep(300); await loaded(q);
  assert.equal(await shown(), first);
  site = join(dir, 'src2');
  await q.call('Page.reload'); await sleep(300); await loaded(q);
  assert.notEqual(await shown(), first);
});
};
try { await run(); } finally { await browser.close(); files.close(); await rm(dir, { recursive: true, force: true }); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
