// How well the forecast holds phone to phone, over real WebRTC with a bad line, and what hosting costs. Only measures:
//   node web/test/p2p-lag.mjs [seconds] [lines|load]        ports as in p2p.mjs
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, Browser, until, sleep } from './tools.mjs';
import { udpLine } from './udp.mjs';

const PORT = +process.env.PORT || 20034, UDP = +process.env.UDP_PORT || 20035, ORIGIN = `http://localhost:${PORT}`;
const seconds = +process.argv[2] || 15, only = process.argv[3];
const files = await serve(join(dirname(fileURLToPath(import.meta.url)), '..'), PORT), browser = await Browser.open([]);
const page = async lose => {
  const p = await browser.page('about:blank', { inject: [`window.__lose = ${lose}; (() => { const send = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { if (this.label === 'quick' && Math.random() < window.__lose) return; send.call(this, d); }; })();`] });
  await browser.call('Browser.grantPermissions', { origin: ORIGIN, permissions: ['videoCapture'], browserContextId: p.context });
  await p.call('Page.navigate', { url: ORIGIN + '/static/tracker.html' });
  await until('page', () => p.eval(`import('./test/player.js').then(m => { window.P = m; return true; })`).catch(() => false));
  return p;
};
const guest = async (h, p, i, line) => {
  const o = await p.eval('P.call()'), a = await h.eval(`P.invite(${JSON.stringify(line ? line.offer(o) : o)})`);
  await p.eval(`P.connect(${JSON.stringify(line ? line.answer(a) : a)}, ${i})`);
};
const show = r => Object.entries(r).map(([k, v]) => `${k} ${+(+v).toFixed(2)}`).join(', ');
const begin = async (h, bots, balls) => {
  await h.eval(`P.wish({ bots: ${bots}, bot_level: 1, lives: 9 })`);
  await until('all balls', async () => (await h.eval('P.balls()')) === balls);
  await sleep(1500);
  await h.eval('P.wish({ start: true })');
  await until('play', async () => (await h.eval('P.phase()')) === 2);
};
try {
  if (only !== 'load') for (const [delay, loss, lose] of [[5, 0, 0], [5, 0, 0.1], [5, 0.1, 0], [30, 0, 0], [30, 0, 0.1]]) {
    const lines = [await udpLine([UDP, UDP + 1], { delay }), await udpLine([UDP + 2, UDP + 3], { delay })], h = await page(lose), g = [await page(lose), await page(lose)];
    await h.eval('P.host()');
    for (const i of [0, 1]) await guest(h, g[i], i + 1, lines[i]);
    lines.forEach(l => { l.loss = loss; });
    await begin(h, 1, 4);
    for (const p of [h, ...g]) await p.eval('P.clear()');
    const packets = lines[0].bytes, t = Date.now();
    await sleep(seconds * 1000);
    console.log(`${delay} ms each way, ${loss * 100}% of all packets lost, ${lose * 100}% of the quick channel dropped:`);
    console.log(`  host  ${show(await h.eval('P.report()'))}`);
    console.log(`  guest ${show(await g[0].eval('P.report()'))}, line_kB_s ${((lines[0].bytes - packets) / (Date.now() - t)).toFixed(1)}`);
    await browser.tidy();
    lines.forEach(l => l.close());
  }
  if (only !== 'lines') for (const balls of [8, 16]) {
    const h = await page(0), others = await page(0), guests = balls / 2 - 1;
    await h.eval('P.host()');
    for (let i = 1; i <= guests; i++) await guest(h, others, i);
    await begin(h, balls - guests - 1, balls);
    await h.call('Performance.enable');
    const busy = async () => { const { metrics } = await h.call('Performance.getMetrics'), of = n => metrics.find(m => m.name === n).value; return [of('TaskDuration'), of('Timestamp')]; };
    await h.eval('P.clear()');
    const [a, t] = await busy();
    await sleep(seconds * 1000);
    const [b, u] = await busy(), m = await h.eval('P.load()');
    console.log(`${balls} balls, ${guests} guests: room and sending ${(m.host_ms / (u - t)).toFixed(1)} ms per second, the whole page with its own forecast ${((b - a) / (u - t) * 1000).toFixed(0)}; ${show(m)}`);
    await browser.tidy();
  }
} finally { await browser.close(); files.close(); }
process.exit(0);
