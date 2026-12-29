// Tests of game night and teams on the page: `node web/test/night.mjs [part ...] [--shots DIR]`. $CHROMIUM must be set.
// The parts server, random and teams need the server on SERVER_PORT (20032); solo and phone use only files, on PORT (20034).
// Parts, all by default: server, random, teams, solo, phone.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';

process.removeAllListeners('warning');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null;
const parts = process.argv.slice(2).filter((a, i, l) => a !== '--shots' && l[i - 1] !== '--shots'), wanted = p => !parts.length || parts.includes(p);
const SERVER = `https://localhost:${+process.env.SERVER_PORT || 20032}/`, PORT = +process.env.PORT || 20034, ORIGIN = `http://localhost:${PORT}`;
let failed = 0, browser;
const test = async (part, name, f) => {
  if (!wanted(part)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  await browser.tidy();
};
// As in room.mjs: hears what the page and the core tell each other.
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { me: -1, view: null };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_input = (h, s, ...i) => { log.me = s; return e.gm_input(h, s, ...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); return k; };
    return { instance: { exports: x } }; }; })();`;
const remember = o => Object.entries(o).map(([k, v]) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
const SMALL = { width: 360, height: 640 };
const open = (o = {}, q = '') => browser.page(`${SERVER}?look=0${q}`, { inject: [spy, remember({ way: 'flat', ...o })], ...SMALL });
const code = p => until('a code', async () => { const c = await p.text('roomCode'); return /^[A-Z2-9]{4}$/.test(c) && await p.shown('lobby') && c; });
const create = async p => { await until('the button', () => p.eval(`!document.getElementById('together').disabled`)); await p.click('together'); return code(p); };
const join_ = async (o, c) => { const p = await open(o, `&room=${c}`); await until('ready', () => p.eval(`!document.getElementById('join').disabled`)); await p.click('join'); // In the lobby, or where a night is under way.
  await until('in', async () => await p.shown('lobby') || await p.shown('nightCard') || await p.shown('nightLine')); return p; };
const tab = (p, t) => p.eval(`(() => { const b = document.querySelector('[data-tab=${t}]'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); })()`);
// Presses the first button in `sel` whose words are these.
const tap = (p, sel, word) => until(`the button ${word}`, () => p.eval(`(() => { const b = [...document.querySelectorAll('${sel} button')].find(b => b.textContent === ${JSON.stringify(word)} && !b.disabled && b.getClientRects().length); if (b) b.click(); return !!b; })()`));
const all = (p, sel) => p.eval(`[...document.querySelectorAll('${sel}')].filter(e => e.getClientRects().length).map(e => e.textContent)`);
const words = (p, sel) => p.eval(`(document.querySelector('${sel}') || {}).textContent || ''`);
const count = p => p.text('peopleCount');
const view = p => p.eval('__gm.view'), is = (p, want) => until('phase ' + want, async () => (await view(p))?.[1] === want, 25000);
const press = (p, kind, x, y) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${x}, clientY: ${y}, pointerId: 5 }))`);
// Drives off the arena, straight away from its middle.
const off = async p => { const v = await view(p), s = 16 + 16 * await p.eval('__gm.me'), l = Math.hypot(v[s + 4], v[s + 6]) || 1; await press(p, 'down', 100, 500); await press(p, 'move', 100 + 50 * v[s + 4] / l, 500 + 50 * v[s + 6] / l); };
const shot = async (p, name) => { if (shotDir) await writeFile(join(shotDir, name + '.png'), await p.shot()); };
// Upright and sideways; on the way nothing of `sel` may be smaller than a finger or lie on the menu or sound button.
const fits = (p, sel) => p.eval(`(() => { const r = e => e.getBoundingClientRect(), seen = [...document.querySelectorAll('${sel}')].filter(e => e.getClientRects().length), bad = [];
  for (const e of seen) { const a = r(e); if (e.tagName === 'BUTTON' && (a.width < 39.5 || a.height < 39.5)) bad.push('small: ' + e.textContent + ' ' + Math.round(a.width) + 'x' + Math.round(a.height));
    for (const id of ['menu', 'mute']) { const m = document.getElementById(id), b = r(m); if (m.getClientRects().length && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(id + ' under ' + (e.id || e.textContent)); } }
  return bad; })()`);
const both = async (p, name, sel) => {
  for (const [w, h, a, end] of [[740, 360, 90, '-wide'], [360, 640, 0, '']]) {
    await p.screen(w, h, a); await sleep(350); await shot(p, name + end);
    if (sel) assert.deepEqual(await fits(p, sel), [], `${name}${end}`);
  }
};
const quiet = (...pages) => pages.forEach(p => assert.deepEqual(p.errors.filter(e => !/WebSocket|ERR_|api\/live|404|peerjs/.test(e)), []));
const night = p => p.eval(`(() => ({ card: !document.getElementById('nightCard').hidden, title: document.querySelector('#nightCard .nightTitle').textContent, rows: [...document.querySelectorAll('#nightCard .nightTable > div:not(.head)')].map(r => [r.querySelector('.name').textContent, r.querySelector('.last').textContent, r.querySelector('b').textContent]), next: document.querySelector('#nightCard .nightNext b').textContent }))()`);
const card = (p, what) => until(what, async () => { const n = await night(p); return n.card && n.title.includes(what) && n; }, 25000);
const running = async (...pages) => { for (const p of pages) await is(p, 2); };

if (shotDir) await mkdir(shotDir, { recursive: true });
const files = await serve(join(here, '..'), PORT, join(here, '../wasm/track.wasm'));
browser = await Browser.open(['--ignore-certificate-errors', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']);

const run = async () => {
await test('server', 'a list of minigames: built, played, points between them, a late one, a reload, skip, the end', async () => {
  const h = await open({ name: '<i>Ann', color: 0, level: 1 }), c = await create(h), g = await join_({ name: 'Bo', color: 3 }, c);
  await until('two', async () => (await count(h)) === '2');
  await tab(h, 'game'); await h.click('livesFewer'); await h.click('livesFewer');
  await tab(h, 'night');
  assert.ok(await g.eval(`document.querySelector('[data-tab=night]').hidden`), 'nothing to see for a guest yet');
  assert.ok(await h.eval(`document.getElementById('nightStart').disabled`), 'an empty list');
  for (const name of ['Goals', 'Sumo', 'Sumo', 'King of the hill']) await tap(h, '.nightAdd', name);
  // Goals to the end, and the hill out again.
  const move = (row, label) => h.eval(`document.querySelectorAll('.nightDraft li')[${row}].querySelector('[aria-label^="${label}"]').click()`);
  await move(0, 'Later'); await move(1, 'Later'); await move(3, 'Remove');
  const rows = () => h.eval(`[...document.querySelectorAll('.nightDraft .name')].map(e => e.firstChild.textContent)`);
  assert.deepEqual(await rows(), ['Sumo', 'Sumo', 'Goals']);
  await both(h, 'build', '#sheet button, #bar button');
  await tap(h, '#nightSheet', 'Start night');
  await running(h, g);
  await until('the line', () => g.shown('nightLine'));
  assert.equal(await g.text('nightLine'), 'Game 1 of 3, you have 0 points');
  await both(g, 'playing');
  // Somebody comes late: sees what runs.
  const d = await join_({ name: 'Cy', color: 5 }, c);
  await until('three', async () => (await count(h)) === '3');
  await off(g);
  const first = await card(h, 'Sumo is done');
  assert.deepEqual(first.rows, [['<i>Ann', '+2', '2'], ['Bo', '+1', '1']]); // the late one comes into it with the next minigame
  assert.match(first.next, /^Next in \d s: Sumo$/);
  assert.deepEqual((await card(g, 'Sumo is done')).rows, first.rows);
  assert.deepEqual((await card(d, 'Sumo is done')).rows, first.rows);
  assert.equal(await g.eval(`document.querySelectorAll('#nightCard i').length`), 0, 'a name stays words');
  assert.ok(!(await h.shown('card')) && !(await h.shown('lobby')));
  // Only 8 s: looked at quickly.
  assert.deepEqual(await fits(h, '#nightCard, #nightCard button'), []);
  await shot(h, 'pause');
  await tap(h, '#nightCard', 'Start now');
  await running(h, g, d);
  // Loaded again: the same place, and the night as it is now.
  await g.eval('location.reload()'); await sleep(300);
  await until('ready', () => g.eval(`!!document.getElementById('join') && !document.getElementById('join').disabled`).catch(() => false));
  await g.click('join');
  await until('the line again', () => g.shown('nightLine'));
  await until('its points', async () => (await g.text('nightLine')) === 'Game 2 of 3, you have 1 point');
  await g.click('menu');
  assert.deepEqual(await all(g, '#menuNight li span'), ['Sumo', 'Sumo', 'Goals (Thumb)']);
  assert.deepEqual(await all(g, '#menuNight li small'), ['played', 'on now', '']);
  assert.deepEqual(await all(g, '#menuNight button'), [], 'only the host steers it');
  await g.click('close');
  await h.click('menu');
  assert.deepEqual(await all(h, '#menuNight button'), ['Skip', 'End night']);
  await both(h, 'menu', '#menuNight button');
  await h.click('close');
  // Two of the three leave the arena.
  await off(h); await off(d);
  const second = await card(h, 'Sumo is done');
  assert.deepEqual(second.rows.find(r => r[0] === 'Bo'), ['Bo', '+3', '4']);
  assert.match(second.next, /Goals/);
  await h.screen(740, 360, 90);
  await sleep(200);
  assert.deepEqual(await fits(h, '#nightCard, #nightCard button'), []);
  await shot(h, 'pause-wide');
  // Goals is for two, and three are there.
  await tap(h, '#nightCard', 'Skip');
  await h.screen(360, 640, 0);
  const end = await card(g, 'night');
  assert.match(end.title, /win|share/);
  await both(h, 'over', '#nightCard, #nightCard button');
  await both(g, 'over-guest', '#nightCard button');
  await tap(g, '#nightCard', 'Close');
  await until('the lobby', () => g.shown('lobby'), 15000);
  await tap(h, '#nightCard', 'New night');
  await until('the builder', () => h.shown('nightStart'), 15000);
  assert.deepEqual(await rows(), ['Sumo', 'Sumo', 'Goals'], 'the list is remembered');
  assert.ok(await h.eval(`document.querySelector('.nightDraft li.unfit') !== null`), 'marked: not for three');
  await until('nothing left', () => g.eval(`document.querySelector('[data-tab=night]').hidden`));
  quiet(h, g, d);
});

await test('random', 'drawn minigames: the picker is away, skip and end', async () => {
  const h = await open({ name: 'Ann', color: 0 }), c = await create(h), g = await join_({ name: 'Bo', color: 3 }, c);
  await until('two', async () => (await count(h)) === '2');
  await tab(h, 'night'); await tap(h, '.nightKind', 'Random'); await tap(h, '.nightCount', '−');
  assert.equal(await words(h, '.nightCount span'), '3 minigames');
  await shot(h, 'random');
  await tap(h, '#nightSheet', 'Start night');
  await until('a line', () => g.shown('nightLine'), 20000);
  await h.click('menu');
  await tap(h, '#menuNight', 'Skip');
  await h.click('close');
  const skipped = await card(g, 'skipped');
  assert.match(skipped.next, /^Next in/);
  // It goes on by itself; then the minigame picker is not there.
  await until('the second', async () => (await words(g, '#nightLine')).startsWith('Game 2 of 3'), 20000);
  await h.click('menu');
  await tap(h, '#menuNight', 'End night'); await tap(h, '#menuNight', 'Tap again to end');
  await h.click('close');
  // Nothing was played: no standing, and the night is gone.
  await until('gone', async () => !(await g.shown('nightLine')) && g.eval(`document.getElementById('nightCard').hidden`), 15000);
  await h.click('menu');
  assert.ok(await h.eval(`document.querySelector('#menuNight .nightRun').hidden`));
  quiet(h, g);
});

await test('teams', 'Petanque: pick, move, mix; a late one sees them', async () => {
  const h = await open({ name: 'Ann', color: 0 }), c = await create(h), g = await join_({ name: 'Bo', color: 3 }, c);
  await until('two', async () => (await count(h)) === '2');
  assert.ok(!(await h.shown('teamRow')), 'no teams in Sumo');
  await tab(h, 'game'); await tap(h, '#roomGames', 'Petanque'); await tab(h, 'people');
  await until('teams', async () => await h.shown('teamRow') && await g.shown('teamRow'));
  await tap(h, '#teamRow', '1'); await tap(g, '#teamRow', '1');
  await until('both in one', async () => (await all(h, '#people .team')).join() === 'Team 1,Team 1' && await h.eval(`document.getElementById('startRound').disabled`));
  await tap(h, '#people', 'Team 1'); // the host moves the other one
  await until('moved', async () => (await all(h, '#people .team')).join() === 'Team 1,Team 2');
  await tab(g, 'people');
  await until('at the guest', async () => (await all(g, '#people .team')).join() === 'Team 1,Team 2');
  const d = await join_({ name: 'Cy', color: 5 }, c);
  await until('a side for the late one', async () => (await all(g, '#people .team')).length === 3 && (await all(g, '#people .team')).every(t => /^Team/.test(t)));
  await tab(d, 'people');
  assert.deepEqual(await all(d, '#people .team'), await all(g, '#people .team'));
  await tap(h, '#teamRow', 'Mix');
  await sleep(500);
  assert.equal(new Set(await all(h, '#people .team')).size, 2);
  await both(h, 'teams-host', '#bar button, #sheet button');
  await both(g, 'teams-guest', '#bar button');
  await until('landed', async () => (await view(h))[7] === 0);
  await h.click('startRound');
  await until('two sides', () => g.eval(`document.querySelectorAll('#board .side').length === 2`), 25000);
  quiet(h, g, d);
});

await test('solo', 'alone against bots: the team survives the start', async () => {
  const p = await browser.page(`${ORIGIN}/static/?look=0`, { inject: [spy, remember({ way: 'flat', mode: 0, bots: 3 })], ...SMALL });
  await until('ready', () => p.eval(`!document.getElementById('playGame').disabled`));
  await p.click('playGame');
  await until('the card', () => p.shown('card'));
  assert.ok(!(await p.shown('soloTeams')));
  await p.click('choose'); await tap(p, '#soloGames .cards', 'Petanque'); await until('the teams', () => p.shown('soloTeams')); await p.click('choose');
  await until('closed', async () => !(await p.shown('soloSheet')));
  await tap(p, '#soloTeams', '1');
  await both(p, 'solo-teams', '#card button');
  await p.click('go');
  await until('two sides', () => p.eval(`document.querySelectorAll('#board .side').length === 2`), 25000);
  assert.ok(!(await p.shown('nightLine')) && !(await p.shown('nightCard')));
  quiet(p);
});

await test('phone', 'phone to phone: the host’s phone runs the night', async () => {
  const phone = async o => {
    const p = await browser.page('about:blank', { inject: [spy, `if (location.origin === '${ORIGIN}') { ${remember({ way: 'flat', runs: 'phone', ...o })} }`], ...SMALL });
    await p.call('Page.navigate', { url: `${ORIGIN}/static/?look=0` });
    await until('the buttons', () => p.eval(`!document.getElementById('together').disabled && !document.getElementById('joinPhone').hidden`).catch(() => false));
    return p;
  };
  const out = p => until('a text', () => p.eval(`document.getElementById('meetOutBox').hidden ? '' : document.getElementById('meetOut').value`), 15000);
  const put = (p, t) => p.eval(`(() => { const e = document.getElementById('meetIn'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); })()`);
  const h = await phone({ name: 'Ann', night: [{ mode: 0, option: 0 }, { mode: 0, option: 0 }] }), g = await phone({ name: 'Bo', color: 3 });
  await h.click('together'); await until('the lobby', () => h.shown('lobby'), 15000);
  await g.click('joinPhone');
  const offer = await out(g);
  await h.click('invite'); await h.click('meetOffline'); await h.eval(`document.getElementById('meetTexts').open = true`);
  await put(h, offer);
  await put(g, await out(h));
  await until('connected', () => g.shown('meetPlay'), 15000);
  while (await h.shown('meet')) await h.click('meetClose');
  await g.click('meetPlay');
  await until('two', async () => (await count(h)) === '2' && g.shown('lobby'));
  await tab(h, 'game'); await h.click('livesFewer'); await h.click('livesFewer');
  await tab(h, 'night'); await tap(h, '#nightSheet', 'Start night');
  await running(h, g);
  await until('the line', () => g.shown('nightLine'));
  await off(g);
  assert.deepEqual((await card(g, 'Sumo is done')).rows, [['Ann', '+2', '2'], ['Bo', '+1', '1']]);
  await tap(h, '#nightCard', 'End night'); await tap(h, '#nightCard', 'Tap again to end');
  await card(g, 'Ann wins the night');
  await tap(h, '#nightCard', 'Done');
  await until('done', () => g.eval(`document.getElementById('nightCard').hidden`));
  quiet(h, g);
});
};

try { await run(); } finally { await browser.close(); files.close(); }
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
