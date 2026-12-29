// The sounds: every one of every theme measured, the minigames' table, and the page web/sound.html in a browser.
// `node web/test/sound.mjs`; --models without the browser, --measure prints the numbers, --pictures <folder> draws the
// spectrograms, one picture for each theme.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { deflateSync, gzipSync } from 'node:zlib';
import { Synth, RATE } from '../js/sound-render.js';

const here = p => fileURLToPath(new URL(p, import.meta.url)), arg = n => process.argv.includes(n);
let failed = 0;
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + more}`); };
const bytes = await readFile(here('../wasm/sound.wasm')), synth = await Synth.load(bytes), { themes, sounds, table } = synth.about();
const db = x => 20 * Math.log10(Math.max(x, 1e-9));

// Loudness as broadcasters measure it (ITU-R BS.1770: two filters), in the loudest tenth of a second. Not the measure
// the synthesizer levels with, so it is a check of it.
const biquad = (x, [b0, b1, b2, a1, a2]) => { let p = 0, q = 0, r = 0, s = 0; return x.map(v => { const y = b0 * v + b1 * p + b2 * q - a1 * r - a2 * s; q = p; p = v; s = r; r = y; return y; }); };
const rbj = (type, f, q, gain = 0) => {
  const w = 2 * Math.PI * f / RATE, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (gain / 40), k = 2 * Math.sqrt(A) * al;
  const [b0, b1, b2, a0, a1, a2] = type === 'high'
    ? [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al]
    : [A * (A + 1 + (A - 1) * c + k), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - k), A + 1 - (A - 1) * c + k, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - k];
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
};
const loudness = (x, whole) => {
  const y = biquad(biquad(Float64Array.from(x), rbj('shelf', 1682, 0.707, 4)), rbj('high', 38, 0.5)), wide = whole ? y.length : RATE / 10;
  let sum = 0, most = 0;
  for (let i = 0; i < y.length; i++) { sum += y[i] * y[i]; if (i >= wide) sum -= y[i - wide] * y[i - wide]; most = Math.max(most, sum); }
  return db(Math.sqrt(most / wide));
};

const fft = (re, im) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j |= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
    const c = Math.cos(-2 * Math.PI * k / len), s = Math.sin(-2 * Math.PI * k / len), a = i + k, b = a + len / 2, r = re[b] * c - im[b] * s, m = re[b] * s + im[b] * c;
    re[b] = re[a] - r; im[b] = im[a] - m; re[a] += r; im[a] += m;
  }
};
// Shares of the energy below 300 Hz and above 3 kHz.
const shares = x => {
  let n = 1; while (n < x.length) n <<= 1;
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(x); fft(re, im);
  let low = 0, high = 0, all = 0;
  for (let k = 0; k <= n / 2; k++) { const e = re[k] ** 2 + im[k] ** 2, f = k * RATE / n; all += e; if (f < 300) low += e; if (f > 3000) high += e; }
  return [low / all, high / all];
};

const measure = (x, loop) => {
  let peak = 0, mean = 0, sum = 0, step = 0, first = -1;
  for (let i = 0; i < x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); mean += x[i]; sum += x[i] * x[i]; if (i) step = Math.max(step, Math.abs(x[i] - x[i - 1])); }
  for (let i = 0; i < x.length && first < 0; i++) if (Math.abs(x[i]) > peak * 0.05) first = i;
  const tail = x.subarray(x.length - RATE * 0.004).every(v => v === 0), [low, high] = shares(x);
  return { seconds: x.length / RATE, peak, mean: mean / x.length, rms: Math.sqrt(sum / x.length), first: first / RATE, tail, seam: Math.abs(x[0] - x[x.length - 1]), step, low, high, loud: loudness(x, loop) };
};

check('the themes of the looks are here', ['wood', 'garden', 'ice', 'neon', 'cake', 'stadium'].every(t => themes.includes(t)), themes.join());
const all = themes.map((_, t) => sounds.map((s, i) => Array.from({ length: s.takes }, (_, v) => synth.render(t, i, v))));
const bad = [], spread = [], rows = [];
sounds.forEach((s, i) => {
  const loud = [];
  themes.forEach((theme, t) => all[t][i].forEach((x, v) => {
    const loop = s.name === 'roll', m = measure(x, loop), why = [];
    loud.push(m.loud);
    if (!x.every(Number.isFinite)) why.push('not finite');
    if (m.peak > 0.93 || m.peak < 0.05) why.push('peak');
    if (Math.abs(m.mean) > 0.004) why.push('direct offset');
    if (m.seconds > 3.1 || m.seconds < 0.04) why.push('length');
    if (loop ? m.seam > m.step : !m.tail) why.push(loop ? 'loop does not close' : 'no silence at the end');
    if (!loop && m.first > 0.005) why.push('starts late');
    if (why.length) bad.push(`${theme} ${s.name} ${v}: ${why} ${JSON.stringify(m)}`);
    if (!v) rows.push([theme, s.name, m]);
  }));
  spread.push([s.name, Math.max(...loud) - Math.min(...loud), Math.min(...loud), Math.max(...loud)]);
});
check(`${themes.length} themes, ${sounds.length} sounds: finite, peak, no offset, silent end or closed loop, starts within 5 ms`, !bad.length, '\n' + bad.join('\n'));
check('the same sound is about as loud in every theme (3 dB)', spread.every(s => s[1] <= 3), JSON.stringify(spread.filter(s => s[1] > 3).map(([n, d]) => [n, +d.toFixed(1)])));
// The roll's ends sound like its middle: no hole and no swell where it goes round.
const holes = themes.filter((_, t) => { const x = all[t][0][0], n = RATE / 10, part = a => Math.sqrt(x.subarray(a, a + n).reduce((s, v) => s + v * v, 0) / n), parts = Array.from({ length: 15 }, (_, k) => part(k * n)); return Math.abs(db((part(0) + part(x.length - n)) / 2) - db(parts.reduce((a, b) => a + b) / 15)) > 3; });
check('the rolling loop is even where it goes round', !holes.length, holes.join());

const names = (mode, kind) => sounds[table[mode * 64 + kind]]?.name;
check('the minigames\' events', names(0, 1) === 'hit' && names(2, 11) === 'boom' && names(7, 9) === 'gravel' && names(0, 9) === 'land' && names(8, 10) === 'goal' && names(0, 5) === undefined && table.every(v => v === 255 || v < sounds.length));
const x = synth.x, junk = [x.snd_render(0, 999, 0, RATE, synth.samples, 100), x.snd_render(0, 1, 0, NaN, synth.samples, 100), x.snd_render(0, 1, 0, 1e9, synth.samples, 100), x.snd_themes(99, synth.name, 8), x.snd_sound(99, synth.name, 8, synth.facts, 2)];
check('junk gives nothing and no trap; a theme that isn\'t here sounds neutral', junk.every(v => v === 0) && x.snd_render(0, 1, 0, RATE, synth.samples, 3) > 3 && synth.render(77, 7).length === synth.render(0, 7).length, junk.join());

if (arg('--measure')) {
  for (const [theme, name, m] of rows) console.log([theme.padEnd(8), name.padEnd(7), `${m.seconds.toFixed(2)} s`, `peak ${db(m.peak).toFixed(1)}`, `loud ${m.loud.toFixed(1)}`, `low ${(m.low * 100).toFixed(0)}%`, `high ${(m.high * 100).toFixed(0)}%`, `first ${(m.first * 1000).toFixed(1)} ms`].join('  '));
  console.log('spread of loudness over themes, dB:', spread.map(([n, d, a, b]) => `${n} ${d.toFixed(1)} (${a.toFixed(0)}..${b.toFixed(0)})`).join(', '));
  console.log(`wasm ${bytes.length} bytes, ${gzipSync(bytes, { level: 9 }).length} gzipped`);
  for (let t = 0; t < themes.length; t++) {
    const from = performance.now();
    sounds.forEach((s, i) => { for (let v = 0; v < s.takes; v++) synth.render(t, i, v); });
    console.log(`rendering ${themes[t]}: ${(performance.now() - from).toFixed(0)} ms, ${(all[t].flat().reduce((a, b) => a + b.length, 0) * 4 / 1024).toFixed(0)} kB of samples`);
  }
}

const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const png = (w, h, rgb) => {
  const chunk = (type, data) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(data.length); head.write(type, 4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data]))); return Buffer.concat([head, data, tail]); };
  const ihdr = Buffer.alloc(13), raw = Buffer.alloc((w * 3 + 1) * h);
  ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
// A cell for each sound, row by row in the order of their numbers: time to the right (1.8 s), pitch upwards (100 Hz to
// 16 kHz, a line at 1 and at 4 kHz), brighter is stronger (60 dB); above, the samples themselves.
const picture = takes => {
  const W = 240, H = 160, COLS = 4, rows = Math.ceil(takes.length / COLS), rgb = Buffer.alloc(W * COLS * H * rows * 3, 40);
  const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
  takes.forEach((x, i) => {
    const ox = (i % COLS) * W, oy = Math.floor(i / COLS) * H, set = (px, py, r, g, b) => { const o = ((oy + py) * W * COLS + ox + px) * 3; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b; };
    for (let px = 0; px < W - 2; px++) {
      const at = Math.round(px / (W - 2) * 1.8 * RATE), n = 512, re = new Float64Array(n), im = new Float64Array(n);
      for (let k = 0; k < n; k++) re[k] = (x[at + k] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / n));
      fft(re, im);
      for (let py = 0; py < 128; py++) {
        const f = 100 * 160 ** ((127 - py) / 127), bin = Math.min(n / 2, f * n / RATE), k = Math.floor(bin), m = j => Math.hypot(re[j], im[j]), v = Math.max(0, Math.min(1, (db((m(k) + (m(k + 1) - m(k)) * (bin - k)) / (n / 4)) + 66) / 60));
        const line = [1000, 4000].some(l => Math.abs(127 * Math.log(l / 100) / Math.log(160) - (127 - py)) < 0.5) && px % 6 < 2;
        set(px, 30 + py, line ? 90 : 255 * Math.min(1, v * 1.8), line ? 90 : 255 * Math.max(0, v * 1.6 - 0.5), line ? 120 : 80 * v + 180 * Math.max(0, v - 0.75) * 4 + 12);
      }
      let lo = 0, hi = 0;
      for (let k = at; k < at + 1.8 * RATE / W && k < x.length; k++) { lo = Math.min(lo, x[k]); hi = Math.max(hi, x[k]); }
      if (at < x.length) for (let py = Math.round(15 - hi * 14); py <= Math.round(15 - lo * 14); py++) set(px, py, 120, 220, 140);
    }
    [...String(i)].forEach((d, k) => [...DIGITS[d]].forEach((on, j) => { if (on === '1') for (let s = 0; s < 4; s++) set(2 + k * 8 + (j % 3) * 2 + (s & 1), 2 + Math.floor(j / 3) * 2 + (s >> 1), 255, 255, 255); }));
  });
  return png(W * COLS, H * rows, rgb);
};
if (arg('--pictures')) {
  const folder = process.argv[process.argv.indexOf('--pictures') + 1];
  await mkdir(folder, { recursive: true });
  for (let t = 0; t < themes.length; t++) await writeFile(`${folder}/${themes[t]}.png`, picture(all[t].map(takes => takes[0])));
}

if (!arg('--models')) {
  const { Browser, serve, until, sleep } = await import('./tools.mjs'), port = 20036;
  const site = await serve(here('../'), port), b = await Browser.open(['--autoplay-policy=user-gesture-required']);
  try {
    const p = await b.page(`http://localhost:${port}/a/sound.html`);
    await until('rendered', () => p.eval("document.getElementById('facts').textContent.includes('rendered')"), 30000);
    check('rendered in a worker, one button a sound', await p.eval('!!sound.renderer.worker') && await p.eval("document.querySelectorAll('#buttons button').length") === sounds.length - 1);
    await p.click('mute'); await p.click('mute'); // two real taps
    await until('sound starts', () => p.eval("sound.ctx && sound.ctx.state === 'running'"));
    const many = await p.eval(`(() => { for (const s of sound.about.sounds) if (s.name !== 'roll') { sound.last = {}; sound.play(s.name); } sound.roll([1, 0.5, 0.2, 0.1]); sound.fuse(0.5); sound.countdown(2.5); sound.game(2, 1); sound.event(11, 1, { x: 0, z: 0, slot: 1 }); sound.ear(0, 1, 3); sound.event(6, 1, { slot: 2 }); return [sound.voices.length, sound.rolls.length]; })()`);
    check('at most 12 voices at once', many[0] === 9 && many[1] === 3, JSON.stringify(many));
    // Twelve of the loudest at once through the limiter, computed by the browser.
    const top = await p.eval(`(async () => { const { Sound } = await import('./js/sound.js'), s = new Sound(); await s.load('stadium'); s.ctx = new OfflineAudioContext(1, 32000, 32000); s.wire(); for (const n of ['boom', 'goal', 'go', 'win', 'hit', 'hit', 'hit', 'fall', 'crown', 'tagged', 'zombie', 'lose']) s.start(s.buffers[s.about.sounds.findIndex(a => a.name === n)][0], 1, 1, false); const out = (await s.ctx.startRendering()).getChannelData(0); let m = 0; for (const v of out) m = Math.max(m, Math.abs(v)); s.ctx = null; s.close(); return m; })()`);
    check('never louder than the limiter allows', top > 0.3 && top <= 0.951, String(top));
    await p.eval("Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))");
    await until('silent when hidden', () => p.eval("sound.ctx.state === 'suspended'"));
    check('silent while the page is hidden', await p.eval("(sound.voices = [], sound.play('hit'), sound.voices.length === 0)"));
    const alone = await p.eval("(async () => { const { Renderer } = await import('./js/sound-render.js'), W = window.Worker; window.Worker = undefined; try { const r = new Renderer(); return [!r.worker, (await r.ask('sound', 1, 1, 1))[0].length]; } finally { window.Worker = W; } })()");
    check('works without a worker too', alone[0] && alone[1] > 100, JSON.stringify(alone));
    check('nothing in the browser\'s log', !p.errors.length, p.errors.join('\n').slice(0, 800));
    await sleep(10);
  } finally { await b.close(); site.close(); }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
