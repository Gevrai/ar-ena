// Tests of the edges of the screen: `node web/test/edges.mjs [--shots DIR]`. $CHROMIUM must be set, PORT is 20031 unless
// told otherwise. A pretended ARCore gives the session; insets come from the browser's own emulation.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';
import { renderTag, lookAt } from './render.mjs';

const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null, D = Math.PI / 180;
const PORT = +process.env.PORT || 20031, ORIGIN = `http://localhost:${PORT}`;
const files = await serve(join(here, '..'), PORT, join(here, '../wasm/track.wasm')), browser = await Browser.open(['--use-fake-ui-for-media-stream']);
const bits = (await WebAssembly.instantiate(await readFile(join(here, '../wasm/track.wasm')), {})).instance.exports.trk_tag_bits(0) >>> 0, fakeXr = await readFile(join(here, 'fake-xr.js'), 'utf8');
if (shotDir) await mkdir(shotDir, { recursive: true });
let failed = 0;
const test = async (name, f) => { try { await f(); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); } await browser.tidy(); };
const shot = async (p, name) => { if (shotDir) await writeFile(join(shotDir, name + '.png'), await p.shot()); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const xr = (w, h, more = '') => { // the arena in the middle of a picture as wide or high as the screen
  const f = 1.6, P = [f * Math.max(1, h / w), 0, 0, 0, 0, f * Math.max(1, w / h), 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0], V = lookAt([0, 0, 0], 0.5, 50 * D, 0, 0);
  return [renderTag.toString(), `window.__xr = ${JSON.stringify({ tagBits: bits, tag: 0.041, table: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], views: [Array.from(V)], projection: P, image: { w: 640, h: 480 }, shift: 0, hit: null })};`, fakeXr, more,
    `(() => { const r = navigator.xr.requestSession; navigator.xr.requestSession = async (m, o) => { const s = await r(m, o); if (window.__features) s.enabledFeatures = window.__features; await o.domOverlay.root.requestFullscreen().catch(() => {}); return s; }; })();`];
};
const open = async (w, h, { inset, inject = [], agent, site = 'edges' + w } = {}) => {
  const p = await browser.page('about:blank', { width: w, height: h, angle: w > h ? 90 : 0, inject });
  if (agent) await p.call('Emulation.setUserAgentOverride', { userAgent: agent, platform: 'iPhone' });
  if (inset) await p.call('Emulation.setSafeAreaInsetsOverride', { insets: inset });
  await p.call('Page.navigate', { url: `${ORIGIN}/${site}/` });
  await until('ready', () => p.eval(`document.getElementById('playGame').disabled === false`).catch(() => false));
  return p;
};
// The highest and the lowest pixel of everything at the edges that can be seen.
const span = p => p.eval(`(() => { const r = [...document.querySelectorAll('#menu, #lives > *, #lobby #bar > *, #card, #dashButton, #jumpButton, #hint, #panel > *')].map(e => e.getBoundingClientRect()).filter(r => r.width && r.height); return [Math.min(...r.map(r => r.top)), Math.max(...r.map(r => r.bottom)), Math.min(...r.map(r => r.left)), Math.max(...r.map(r => r.right))]; })()`);
const bar = p => p.eval(`parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar'))`);
const start = async (p, id) => { await p.click(id); await until('the arena', () => p.shown('menu')); await until('the card', () => p.shown('card'), 12000); await sleep(200); };

for (const [name, w, h, guess] of [['upright', 412, 915, 48], ['sideways', 915, 412, 28]]) {
  await test(`WebXR ${name}, bar over the page and no inset: everything stays below it`, async () => {
    const p = await open(w, h, { inject: xr(w, h) });
    await start(p, 'playGame');
    assert.equal(await bar(p), guess);
    const [top] = await span(p);
    assert.ok(top >= guess, `top at ${top}`);
    await shot(p, `edges-xr-${name}`);
    const m = await until('the telemetry', () => files.site('edges' + w).batches.find(b => b.m.bar_guess !== undefined)?.m);
    for (const k of ['inset_top', 'inner_h', 'screen_h', 'outer_h', 'fullscreen', 'view_h', 'view_top', 'at_home']) assert.equal(typeof m[k], 'number', k);
    console.log('     ' + JSON.stringify(Object.fromEntries(['inset_top', 'inner_h', 'screen_h', 'outer_h', 'fullscreen', 'view_top', 'bar_guess'].map(k => [k, m[k]]))));
    assert.ok(files.site('edges' + w).batches.filter(b => b.m.bar_guess !== undefined).length < 4, 'not every second');
    await p.click('menu');
    await shot(p, `edges-xr-panel-${name}`);
    await p.eval(`document.getElementById('leave').click()`);
    assert.equal(await bar(p), 0, 'no space is wasted after the session');
  });
  await test(`WebXR ${name}: no camera pictures, so Chrome hides the bar; or the browser tells an inset`, async () => {
    const p = await open(w, h, { inject: xr(w, h, `window.__features = ['local', 'dom-overlay'];`) });
    await start(p, 'playGame');
    assert.equal(await bar(p), 0);
    assert.ok((await span(p))[0] < 20);
    await p.call('Emulation.setSafeAreaInsetsOverride', { insets: { top: 60, left: 40, right: 40, bottom: 30 } });
    await sleep(200);
    const [top, bottom, left, right] = await span(p);
    assert.ok(top >= 60 && bottom <= h - 30 && left >= 40 && right <= w - 40, [top, bottom, left, right].join());
    await shot(p, `edges-inset-${name}`);
  });
}
await test('a page that begins below the bar: the first touch shows it, and the room is given back', async () => {
  const p = await open(412, 915, { inject: xr(412, 915) });
  await start(p, 'playGame');
  const touch = y => p.eval(`(() => { const e = new PointerEvent('pointerdown', { clientX: 200, clientY: 300, screenX: 200, screenY: ${y} }); Object.defineProperty(e, 'isTrusted', { value: true }); return e.isTrusted; })()`);
  assert.equal(await touch(332), false, 'a page can’t pretend a touch, so this is only seen on a phone');
  await p.tap(200, 300);
  await until('the measure', () => files.site('edges412').batches.some(b => b.m.view_top === 0));
  assert.equal(await bar(p), 48, 'begins at the top edge: the room stays');
});
await test('iPhone: the hint in Safari, once; in the app from the home screen none, and room for its bar', async () => {
  const p = await open(375, 667, { agent: IPHONE, site: 'iphone' });
  assert.ok(await p.shown('homeHint'));
  await shot(p, 'iphone-hint');
  await p.click('homeHintGone');
  await p.call('Page.reload'); await sleep(500);
  await until('loaded', () => p.eval(`document.getElementById('playGame').disabled === false`).catch(() => false));
  assert.equal(await p.shown('homeHint'), false);
  const q = await open(375, 667, { agent: IPHONE, site: 'iphone', inject: [`Object.defineProperty(navigator, 'standalone', { value: true })`] });
  assert.equal(await q.shown('homeHint'), false);
  assert.equal(await bar(q), 20);
  await q.click('flat'); await until('the card', () => q.shown('card'));
  assert.ok((await span(q))[0] >= 20);
  await shot(q, 'iphone-home');
  await q.screen(667, 375, 90); await sleep(300);
  assert.equal(await bar(q), 0, 'an iPhone hides the bar sideways');
  await shot(q, 'iphone-home-sideways');
  const a = await open(412, 915);
  assert.equal(await a.shown('homeHint'), false, 'not on Android');
});
await browser.close(); files.close();
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
