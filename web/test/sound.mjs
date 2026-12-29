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

check('the themes of the looks are here', ['wood', 'garden', 'ice', 'neon', 'cake', 'stadium', 'haunt', 'paper'].every(t => themes.includes(t)), themes.join());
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

// ---- In the game (js/sound-game.js and what play.js tells it). --shots <folder> keeps pictures of the mute button.
async function game(b, port) {
  const { until, sleep } = await import('./tools.mjs'), url = `http://localhost:${port}/g/index.html`, shots = arg('--shots') && process.argv[process.argv.indexOf('--shots') + 1];
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async (p, name) => { if (shots) await writeFile(`${shots}/${name}.png`, await p.shot()); };
  // Writes down every sound that is started, with how loud.
  const spy = `window.__spy = async () => { const hear = await import('./js/sound-game.js'), s = hear.sound; window.__log = [];
    if (!s.spied) { const start = s.start.bind(s); s.spied = true; s.start = (buffer, loud, rate, loop, offset) => { if (!loop) { const i = s.buffers.findIndex(t => t.includes(buffer)); __log.push([s.about.sounds[i].name, +loud.toFixed(2), Math.round(performance.now())]); } return start(buffer, loud, rate, loop, offset); }; }
    return hear; };`;
  const flat = `localStorage.getItem('ar-ena.way') || localStorage.setItem('ar-ena.way', '"flat"'); localStorage.setItem('ar-ena.runs', '"phone"');`; // the lobby of a game in this phone
  const open = async (inject = [], size) => { const p = await b.page(url, { inject: [`if (location.host) { ${flat} }`, spy, ...inject], ...size }); await until('ready', () => p.eval("!document.getElementById('together').disabled"), 20000); return p; };
  const count = log => log.reduce((n, [name]) => ({ ...n, [name]: (n[name] || 0) + 1 }), {});

  let p = await open();
  check('the start of the page loads no sounds', !(await p.eval("performance.getEntriesByType('resource').some(e => e.name.includes('sound.wasm'))")));
  await p.click('about'); // a first touch
  await until('the context runs', () => p.eval("import('./js/sound-game.js').then(h => h.sound.ctx && h.sound.ctx.state === 'running')"));
  await p.eval(`(async () => { const hear = await __spy(); await hear.sound.load('neon'); })()`);

  // Whole rounds of every minigame, by the core of the game with seven bots, faster than in life.
  const rounds = await p.eval(`(async () => {
    const hear = await __spy(), s = hear.sound, { LocalGame, WON, PLAY, OVER } = await import('./js/game.js'), core = await LocalGame.load(), out = [], assertStarted = (yes, key) => { if (!yes) throw new Error(key + ' does not start'); };
    let now = 1e6;
    for (const m of core.modes) {
      core.choose({ mode: m.mode, option: 0, size: [24, 24, 1, 1] }); assertStarted(core.start(Math.min(7, m.most - 1), 2), m.key);
      const kinds = {}, heard = new Set(); let over = 0, rolls = 0, fuse = 0, t = 0;
      __log.length = 0; hear.hush();
      const roll = s.roll, burn = s.fuse;
      s.roll = (v, me) => { if (v.some(x => x > 0.05)) rolls++; roll.call(s, v, me); };
      s.fuse = (v, at) => { if (v !== null) fuse++; burn.call(s, v, at); };
      for (let i = 0; i < 30 * 200 && over < 30; i++) {
        t += 1000 / 30; now += 1000 / 30; s.last = {}; s.voices.splice(0).forEach(v => s.stop(v));
        const g = core.view(t);
        hear.picture(core, g, now, [0, 2, 3], 0);
        for (const e of core.events()) {
          s.last = {};
          const before = __log.length;
          hear.event(e);
          if (e.kind === WON) hear.won(e.slot, false);
          kinds[e.kind] = (kinds[e.kind] || 0) + 1;
          if (__log.length > before) heard.add(e.kind);
        }
        if (g[1] === OVER) over++;
        if (i % 300 === 299) await new Promise(done => setTimeout(done));
      }
      s.roll = roll; s.fuse = burn;
      out.push({ key: m.key, kinds, silent: Object.keys(kinds).map(Number).filter(k => !heard.has(k)), log: __log.slice(), rolls, fuse, phase: core.new[1] });
    }
    return out; })()`);
  for (const r of rounds) {
    const n = count(r.log), loud = name => { const l = r.log.filter(x => x[0] === name).map(x => x[1]); return l.length ? `${Math.min(...l)}..${Math.max(...l)}` : ''; };
    console.log(`     ${r.key.padEnd(9)} events ${JSON.stringify(r.kinds)}\n               sounds ${Object.keys(n).map(k => `${k} ${n[k]} (${loud(k)})`).join(', ')}; rolling in ${r.rolls} pictures${r.fuse ? `, fuse in ${r.fuse}` : ''}`);
    // 5: out of lives, which the fall has said already. A few may be one with another of the same moment.
    check(`${r.key}: go, three ticks, an end, rolling, every kind of event heard`, n.go === 1 && n.tick >= 3 && (n.win || 0) + (n.lose || 0) >= 1 && r.rolls > 30 && r.silent.every(k => k === 5 || k === 6) && (r.key !== 'bomb' || r.fuse > 30), JSON.stringify({ n, silent: r.silent, phase: r.phase }));
  }

  // Own and others', twice, late, hidden, mute, theme.
  const cases = await p.eval(`(async () => {
    const hear = await __spy(), s = hear.sound, G = await import('./js/game.js'), g = new Float32Array(849), me = 2, out = {};
    s.place = null;
    const from = { me, about: { key: 'sumo', teams: false }, x: {}, h: 0n, textPtr: 0 };
    let now = 2e6, tick = 600;
    const picture = (ms = 33, phase = 2) => { now += ms; tick += 2; g[0] = tick; g[1] = phase; g[10] = 0; hear.picture(from, g, now, null, 0); };
    const said = f => { __log.length = 0; s.last = {}; s.voices.splice(0).forEach(v => s.stop(v)); f(); return __log.map(x => [x[0], x[1]]); };
    const ev = (kind, slot, other = -1, at = tick) => ({ kind, slot, other, strength: 1, x: 0, y: 0, z: 0, tick: at });
    hear.hush(); for (let i = 0; i < 40; i++) picture(); // past the quiet second after a return
    out.mine = said(() => hear.event(ev(G.HIT, me, 4)));
    out.mineToo = said(() => hear.event(ev(G.HIT, 5, me)));
    out.theirs = said(() => hear.event(ev(G.HIT, 6, 7)));
    out.jumps = said(() => { hear.event(ev(G.JUMP, me)); s.last = {}; hear.event(ev(G.JUMP, 5)); });
    out.twice = said(() => { hear.event(ev(G.HIT, 8, 9)); s.last = {}; hear.event(ev(G.HIT, 8, 9)); s.last = {}; picture(); hear.event(ev(G.HIT, 9, 8, tick - 4)); });
    out.late = said(() => hear.event(ev(G.DASH, 1, -1, tick - 90)));
    out.round = said(() => { hear.event(ev(G.ROUND, me)); hear.event(ev(G.ROUND, 4)); });
    out.won = said(() => { hear.event(ev(G.WON, me)); hear.won(me, false); });
    out.watched = said(() => hear.won(4, true));
    from.about.teams = true; from.textPtr = 0;
    const memory = new ArrayBuffer(64); new Uint32Array(memory).set([1, 2, 1, 2]); from.x = { memory: { buffer: memory }, gm_teams: () => 16 };
    out.team = said(() => hear.won(0, false)); out.otherTeam = said(() => hear.won(1, false)); from.about.teams = false;
    // Hidden: nothing then, and nothing of it afterwards.
    const hide = on => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    out.hidden = said(() => { hide(true); hear.event(ev(G.HIT, me, 1, tick - 1)); hear.won(me, false); });
    const meanwhile = [ev(G.FALL, me, -1, tick + 3), ev(G.FALL, 3, -1, tick + 30)];
    hide(false);
    await new Promise(done => setTimeout(done, 100));
    out.back = said(() => { tick += 40; picture(5000); meanwhile.forEach(hear.event); hear.won(me, false); });
    out.after = said(() => { picture(); hear.event(ev(G.DASH, me)); });
    out.stall = said(() => { const e = ev(G.HIT, me, 1, tick - 1); picture(900); hear.event(e); });
    s.mute(true); picture(); out.muted = said(() => hear.event(ev(G.FALL, me))); out.gain = [0]; await new Promise(done => setTimeout(done, 100)); out.gain = [s.bus.gain.value]; s.mute(false);
    await s.load('haunt'); const a = s.buffers[1][0].getChannelData(0).slice(0, 200).join();
    await s.load('paper'); const c = s.buffers[1][0].getChannelData(0).slice(0, 200).join();
    await s.load('nothing of this name'); const n = s.buffers[1][0].getChannelData(0).join();
    await s.load('neutral'); out.theme = [a !== c, n === s.buffers[1][0].getChannelData(0).join()];
    // What a picture costs, with every ball and thing there is.
    for (let i = 0; i < 16; i++) { g[16 + i * 16] = 1; g[16 + i * 16 + 3] = 1; g[16 + i * 16 + 7] = 0.5; }
    g[272] = 48; for (let k = 0; k < 48; k++) { g[273 + k * 12] = G.LOOSE; g[273 + k * 12 + 11] = k; }
    picture();
    const from_ = performance.now(); for (let i = 0; i < 3000; i++) picture(); out.cost = (performance.now() - from_) / 3000;
    g.fill(0); return out; })()`);
  const one = (l, name, loud) => l.length === 1 && l[0][0] === name && (loud === undefined || Math.abs(l[0][1] - loud) < 0.02);
  check('own knocks full, others\' quieter', one(cases.mine, 'hit', 1) && one(cases.mineToo, 'hit', 1) && one(cases.theirs, 'hit', 0.4) && cases.jumps.length === 2 && cases.jumps[0][1] > 2 * cases.jumps[1][1], JSON.stringify(cases));
  check('an event reported twice sounds once; an old one not at all', one(cases.twice, 'hit') && !cases.late.length, JSON.stringify([cases.twice, cases.late]));
  check('win and lose: of a round, a series, a team; none for a watcher; once', cases.round[0]?.[0] === 'win' && cases.round[1]?.[0] === 'lose' && one(cases.won, 'win') && !cases.watched.length && one(cases.team, 'win') && one(cases.otherTeam, 'lose'), JSON.stringify([cases.round, cases.won, cases.team, cases.otherTeam]));
  check('nothing while hidden, nothing of it afterwards, then on again', !cases.hidden.length && !cases.back.length && one(cases.after, 'dash') && !cases.stall.length, JSON.stringify([cases.hidden, cases.back, cases.after, cases.stall]));
  check('muted: nothing starts and the bus is shut', !cases.muted.length && cases.gain[0] < 0.01, JSON.stringify([cases.muted, cases.gain]));
  check('another theme sounds otherwise, an unknown one neutral', cases.theme.every(Boolean), JSON.stringify(cases.theme));
  console.log(`     a picture with 16 balls and 48 loose balls: ${(cases.cost * 1000).toFixed(0)} microseconds`);

  // The page itself: a round against bots, the button, leaving.
  await p.eval(`(async () => { await __spy(); })()`);
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  const state = () => p.eval("import('./js/sound-game.js').then(h => ({ theme: h.sound.theme, ready: h.sound.ready, muted: h.sound.muted, rolls: h.sound.rolls.map(r => r.loud), name: h.sound.about && h.sound.buffers.length }))");
  await until('the theme of the minigame', async () => (await state()).theme === await p.eval("document.getElementById('ar').dataset.theme"), 30000);
  const first = (await state()).theme;
  await p.click('choose'); await p.eval("document.querySelector('#soloGames [data-mode=\"1\"]').click()");
  await until('the theme of another minigame', async () => { const t = (await state()).theme; return t !== first && t === await p.eval("document.getElementById('ar').dataset.theme"); }, 30000);
  check(`the sounds follow the theme that is shown (${first}, then ${(await state()).theme})`, true);
  await p.click('choose');
  await until('rendered', () => p.eval("import('./js/sound-game.js').then(h => h.sound.loading).then(() => true)"), 30000);
  await p.eval('__log.length = 0');
  await p.click('go');
  await sleep(8000);
  const real = await p.eval('__log'), n = count(real);
  console.log(`     the first 8 s of a round of hill on the page: ${JSON.stringify(n)}`);
  check('a round on the page: ticks, go, others', n.tick >= 3 && n.go === 1 && Object.keys(n).length > 2, JSON.stringify(n));
  await shot(p, 'round');
  await p.click('mute');
  check('a tap on the button mutes, and it is remembered', (await state()).muted && await p.eval("document.getElementById('mute').getAttribute('aria-pressed') === 'true' && localStorage.getItem('sound-muted') === '1'"));
  await shot(p, 'muted');
  await p.click('mute');
  for (const [w, h, a] of [[375, 667, 0], [667, 375, 90], [915, 412, 90]]) { await p.screen(w, h, a); await sleep(600); await shot(p, `round-${w}x${h}`); }
  await p.screen(412, 915, 0);
  await p.click('menu'); await p.eval("document.getElementById('leave').click()");
  await sleep(100);
  check('leaving stops the rolling', (await state()).rolls.every(v => v === 0), JSON.stringify(await state()));
  // The lobby, with the game run by this phone.
  await p.click('together');
  await until('the lobby', async () => await p.shown('lobby') && !await p.shown('note'), 20000);
  await sleep(2500);
  for (const [w, h, a] of [[412, 915, 0], [375, 667, 0], [667, 375, 90], [915, 412, 90]]) {
    await p.screen(w, h, a); await sleep(600); await shot(p, `lobby-${w}x${h}`);
    // Nothing else lies under it, open sheet or not.
    for (const tab of ['', 'skin']) {
      if (tab) await p.eval(`document.querySelector('[data-tab=${tab}]').click()`);
      await sleep(200);
      const under = await p.eval(`(() => { const r = document.getElementById('mute').getBoundingClientRect(); return [...document.querySelectorAll('#ar button, #bar > *, #sheet, #card, #soloSheet, #dashButton, #jumpButton')].filter(e => e.id !== 'mute' && e.id !== 'tabs' && !e.closest('[hidden]')).filter(e => { const o = e.getBoundingClientRect(); return o.width && o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top; }).map(e => e.id || e.textContent.slice(0, 20)); })()`);
      check(`the mute button is free in the lobby at ${w}x${h}${tab ? ' with a sheet open' : ''}`, !under.length, JSON.stringify(under));
      if (tab) { await shot(p, `lobby-sheet-${w}x${h}`); await p.eval(`document.querySelector('[data-tab=${tab}]').click()`); }
    }
  }
  check('nothing in the browser\'s log', !p.errors.filter(e => !/WebSocket|ERR_|api\/live|404|peerjs/.test(e)).length, p.errors.join('\n').slice(0, 800));
  await b.tidy();

  for (const [what, inject, has] of [['without a worker', 'window.Worker = undefined;', true], ['without WebAudio', 'window.AudioContext = window.webkitAudioContext = undefined;', false]]) {
    const q = await open([inject]);
    await q.click('flat');
    await until('the card', () => q.shown('card'));
    await q.click('go');
    await until('the round', () => q.shown('mine'));
    if (has) await until('rendered', () => q.eval("import('./js/sound-game.js').then(h => h.sound.ready)"), 60000);
    await sleep(1500);
    check(`${what}: a round runs, ${has ? 'with sound' : 'without button or error'}`, await q.shown('mute') === has && !q.errors.filter(e => !/WebSocket|ERR_|api\/live|404/.test(e)).length, q.errors.join('\n').slice(0, 500));
    await b.tidy();
  }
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
    await game(b, port);
  } finally { await b.close(); site.close(); }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
