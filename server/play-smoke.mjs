// Plays with many simulated phones against a running server (server/run.sh) on the same machine:
//   node server/play-smoke.mjs [port] [parts]
// Parts, all by default: full (16 phones in a room), rooms (8 rooms with 4), trouble (4 phones play while others stall,
// break off, load up and send garbage), garbage (15 s of it), chromium. Needs Node 22, and $CHROMIUM for the last one.
// It leaves some telemetry in today's log and removes the recordings it makes.
import { execFile } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync, readdirSync, unlinkSync } from 'node:fs';
import https from 'node:https';
import { connect } from 'node:net';
import { loadavg } from 'node:os';
import { dirname, join } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

// The certificate is our own. This holds for this process only.
process.removeAllListeners('warning');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] ?? 20030);
const parts = process.argv.slice(3);
const wanted = part => !parts.length || parts.includes(part);
const SECONDS = 20;
const sleep = ms => new Promise(done => setTimeout(done, ms));
const now = () => performance.now();

let failures = 0;
const check = (ok, what) => { if (!ok) { failures += 1; console.log(`FAIL ${what}`); } };
const at = (values, p) => {
  if (!values.length) return NaN;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};
const spread = values => `median ${at(values, 0.5).toFixed(1)}, 95% ${at(values, 0.95).toFixed(1)}, max ${at(values, 1).toFixed(1)} ms`;

// The server's process, as ps would show it.
const pid = readdirSync('/proc').filter(n => /^\d+$/.test(n)).find(n => {
  try {
    const argv = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0');
    return argv[0].endsWith('/arena') && argv[3] === String(port);
  } catch { return false; }
});
check(pid, 'server process not found');
const cpuSeconds = () => {
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return (Number(f[11]) + Number(f[12])) / 100;
};
const memory = () => Number(readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024;

// What the server says about itself in the live stream.
const reports = [];
const live = https.get({ host: 'localhost', port, path: '/api/live', agent: false }, res => {
  let rest = '';
  res.setEncoding('utf8');
  res.on('data', text => {
    rest += text;
    for (let end; (end = rest.indexOf('\n\n')) >= 0; rest = rest.slice(end + 2)) {
      const data = rest.slice(0, end).split('\n').find(l => l.startsWith('data:'));
      const batch = data && JSON.parse(data.slice(5));
      if (batch?.device === 'server') reports.push(batch);
    }
  });
  res.on('error', () => {});
});
live.on('error', () => {});

const json = (kind, value) => Buffer.concat([Buffer.of(kind), Buffer.from(JSON.stringify(value))]);

class Phone {
  constructor(name) {
    Object.assign(this, { name, number: 0, dashes: randomInt(256), jumps: 0, sentAt: new Map(), delays: [], gaps: [], steps: [], bytes: 0, states: 0, events: 0, list: null, refused: null, closed: false });
  }

  join(code = '', token = '') {
    this.welcome = null;
    this.closed = false;
    this.lastState = 0;
    const ws = this.ws = new WebSocket(`wss://localhost:${port}/api/play${code && `?room=${code}`}`);
    ws.binaryType = 'arraybuffer';
    return new Promise((done, fail) => {
      ws.onopen = () => ws.send(json(1, { v: 5, name: this.name, color: 3, pattern: 1, token }));
      ws.onclose = () => { this.closed = true; done(this); };
      ws.onerror = () => fail(new Error(`${this.name}: connection failed`));
      ws.onmessage = e => { this.hear(new Uint8Array(e.data)); if (this.welcome || this.refused) done(this); };
    });
  }

  hear(m) {
    const view = new DataView(m.buffer), time = now();
    this.bytes += m.length;
    if (m[0] === 17) this.welcome = JSON.parse(Buffer.from(m.subarray(1)));
    else if (m[0] === 18) this.list = JSON.parse(Buffer.from(m.subarray(1)));
    else if (m[0] === 19) {
      this.states += 1;
      if (this.lastState && this.playing) this.gaps.push(time - this.lastState);
      this.lastState = time;
      const used = view.getUint32(1, true);
      for (const [n, sent] of this.sentAt) {
        if (n > used) break;
        if (n === used) this.delays.push(time - sent);
        this.sentAt.delete(n);
      }
    } else if (m[0] === 20) this.events += 1;
    else if (m[0] === 21) this.steps.push({ sent: view.getFloat64(1, true), heard: time, tick: view.getUint32(9, true) });
    else if (m[0] === 22) this.refused = JSON.parse(Buffer.from(m.subarray(1)));
    else check(false, `${this.name}: unknown message ${m[0]}`);
  }

  wish(what) { this.ws.send(json(3, what)); }

  ping() {
    const b = Buffer.alloc(9);
    b[0] = 4;
    b.writeDoubleLE(now(), 1);
    this.ws.send(b);
  }

  input() {
    if (this.ws.readyState !== 1) return;
    const n = this.number = this.number + 1 >>> 0, t = now() / 700 + this.dashes, b = Buffer.alloc(16);
    if (n % 90 === 0) this.dashes = this.dashes + 1 & 255;
    b[0] = 2;
    b.writeUInt32LE(n, 1);
    b.writeFloatLE(Math.sin(t) * 0.8, 5);
    b.writeFloatLE(Math.cos(t) * 0.8, 9);
    b[14] = this.dashes;
    this.sentAt.set(n, now());
    this.ws.send(b);
  }

  play() {
    this.playing = true;
    this.ping();
    let due = now(), n = 0;
    this.timer = setInterval(() => {
      for (; due <= now(); due += 1000 / 60) { this.input(); if (++n % 60 === 0) this.ping(); }
    }, 4);
  }

  rest() { clearInterval(this.timer); this.playing = false; }
  leave() { this.rest(); this.ws.close(); }
}

// Fills rooms, plays for a while, and tells how regular everything was. `meanwhile` makes trouble.
async function play(title, rooms, size, meanwhile) {
  const phones = [];
  const hosts = await Promise.all(Array.from({ length: rooms }, (_, r) => new Phone(`Host ${r}`).join()));
  await Promise.all(hosts.map(async (host, r) => {
    const others = await Promise.all(Array.from({ length: size - 1 }, (_, i) => new Phone(`Guest ${r}.${i}`).join(host.welcome.room)));
    phones.push(host, ...others);
    const slots = new Set([host, ...others].map(p => p.welcome?.slot));
    check(slots.size === size, `${title}: ${slots.size} places for ${size} phones`);
    host.wish({ lives: 9, start: true });
  }));
  await sleep(300);
  for (const p of phones) check(p.list?.players.length === size && p.list.host === p.list.players[0].slot, `${title}: list of players of ${p.name}`);
  const cpu = cpuSeconds(), from = now(), before = reports.length, bytes = phones.reduce((n, p) => n + p.bytes, 0);
  for (const p of phones) p.play();
  await meanwhile?.(phones);
  while (now() < from + SECONDS * 1000) await sleep(50);
  const seconds = (now() - from) / 1000, load = (cpuSeconds() - cpu) / seconds;
  for (const p of phones) { p.ping(); p.rest(); }
  await sleep(300);
  const gaps = phones.flatMap(p => p.gaps), delays = phones.flatMap(p => p.delays), told = reports.slice(before).map(r => r.m);
  // The answer with the shortest way tells best which step belongs to which moment.
  const drift = phones.map(p => {
    const best = list => list.reduce((a, b) => b.heard - b.sent < a.heard - a.sent ? b : a);
    const a = best(p.steps.slice(0, 4)), b = best(p.steps.slice(-4));
    return b.tick - a.tick - ((b.sent + b.heard) - (a.sent + a.heard)) / 2 * 0.06;
  });
  const pings = phones.flatMap(p => p.steps.map(s => s.heard - s.sent));
  const rate = phones.reduce((n, p) => n + p.bytes, -bytes) / seconds;
  const most = key => Math.max(...told.map(m => m[key]));
  console.log(`${title}: ${phones.length} phones, machine load ${loadavg()[0].toFixed(1)}
  between states: ${spread(gaps)}
  input to state: ${spread(delays)}
  ping: ${spread(pings)}
  drift of the steps in ${seconds.toFixed(0)} s: ${Math.min(...drift).toFixed(1)} to ${Math.max(...drift).toFixed(1)} steps
  server: ${(load * 100).toFixed(0)}% of a processor, ${memory().toFixed(1)} MB, ${(rate / 1024).toFixed(0)} KB/s out (${(rate / 1024 / phones.length).toFixed(1)} a phone)
  its own report: step 95% ${most('step_ms_p95').toFixed(2)} ms, whole turn 95% ${most('turn_ms_p95').toFixed(2)} ms, latest step ${most('step_late_ms_max').toFixed(1)} ms late, ${most('states_dropped')} states dropped`);
  const states = gaps.length / phones.length / seconds;
  check(Math.abs(states - 30) < 1, `${title}: ${states.toFixed(1)} states a second`);
  check(at(gaps, 0.95) < 50, `${title}: states come irregularly`);
  check(at(delays, 0.95) < 75, `${title}: input takes long`);
  check(Math.max(...drift.map(Math.abs)) < 3, `${title}: steps drift`);
  check(told.length >= SECONDS - 2, `${title}: ${told.length} reports from the server`);
  check(phones.every(p => !p.closed), `${title}: a phone was thrown out`);
  check(phones.some(p => p.events > 0), `${title}: no events`);
  return phones;
}

// A WebSocket by hand, for all that a browser wouldn't do.
const raw = (query = '') => new Promise((done, fail) => {
  const tcp = connect(port, '127.0.0.1');
  const s = tls.connect({ socket: tcp, servername: 'localhost' }, () => s.write(
    `GET /api/play${query} HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n`
    + `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`));
  s.reset = () => tcp.resetAndDestroy();
  tcp.on('error', fail);
  s.on('error', fail);
  s.on('close', () => { s.gone = true; });
  s.once('data', () => { s.removeListener('error', fail); tcp.removeListener('error', fail); tcp.on('error', () => {}); s.on('error', () => {}); s.resume(); done(s); });
});
const frame = (payload, { op = 2, fin = true, mask = true, length = payload.length } = {}) => {
  const head = length < 126 ? Buffer.from([0, length]) : length < 65536 ? Buffer.from([0, 126, length >> 8, length & 255])
    : Buffer.concat([Buffer.from([0, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(length)); return b; })()]);
  head[0] = (fin ? 128 : 0) | op;
  if (!mask) return Buffer.concat([head, payload]);
  head[1] |= 128;
  const key = randomBytes(4);
  return Buffer.concat([head, key, Buffer.from(payload.map((v, i) => v ^ key[i & 3]))]);
};
const write = (s, data) => { if (!s.gone && !s.destroyed) s.write(data); };

const pick = list => list[randomInt(list.length)];
const oddNumbers = ['1e999', '-1', '1e19', '0.5', 'null', '"x"', '[]', '18446744073709551616', '-9223372036854775809', '3', '15'];
const oddNames = ['""', '"\\u202e\\u0000"', '"\\ud800"', `"${'\u0301'.repeat(500)}"`, `"${'x'.repeat(1900)}"`, '7', '"Ann"'];
const garbage = [
  () => frame(randomBytes(randomInt(300))),
  () => randomBytes(1 + randomInt(200)),
  () => frame(Buffer.concat([Buffer.of(1 + randomInt(5)), randomBytes(randomInt(40))])),
  () => frame(Buffer.concat([Buffer.of(2), randomBytes(15)])),
  () => { const b = Buffer.alloc(16); b[0] = 2; b.writeUInt32LE(randomInt(2 ** 32), 1); b.writeFloatLE(pick([NaN, Infinity, -Infinity, 1e38, -0, 1e-45]), 5); b.writeFloatLE(pick([NaN, 3e38, 1]), 9); b[13] = randomInt(256); b[14] = randomInt(256); return frame(b); },
  () => frame(Buffer.from(`\x03{"${pick(['bots', 'lives', 'color', 'pattern', 'x_cm', 'y_cm', 'scale', 'fill', 'fills', 'rotation', 'north', 'mode', 'option', 'team', 'own_size', 'tag_mm', 'bot_level', 'start'])}":${pick(oddNumbers)},"name":${pick(oddNames)}}`)),
  () => frame(Buffer.from(`\x03{"start":true,"bots":${randomInt(16)},"bot_level":${1 + randomInt(3)}}`)),
  () => frame(Buffer.from(`\x01{"v":${pick(oddNumbers)},"name":${pick(oddNames)},"token":${pick(oddNames)}}`)),
  () => frame(Buffer.from(`\x03${'['.repeat(randomInt(2040))}`)),
  () => frame(randomBytes(2 + randomInt(5000))),
  () => frame(randomBytes(20), { fin: false, op: pick([0, 1, 2]) }),
  () => frame(randomBytes(randomInt(130)), { op: randomInt(16) }),
  () => frame(randomBytes(10), { mask: false }),
  () => frame(randomBytes(10), { length: pick([200, 70000, 2 ** 40, 2 ** 53 - 1]) }),
];

// Garbage from several connections at once, each with a proper hello first, most of the time.
async function sendGarbage(seconds) {
  const end = now() + seconds * 1000;
  let sent = 0, connections = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (now() < end) {
      const s = await raw(pick(['', '', '?room=0000', '?room=%ff%00', `?room=${'A'.repeat(3000)}`, '?&&=&room'])).catch(() => null);
      if (!s) { check(false, 'a new connection was refused'); return; }
      connections += 1;
      if (randomInt(10)) write(s, frame(json(1, { v: 5, name: 'Mallory' })));
      for (let i = 0; i < 60 && !s.gone && now() < end; i++) {
        write(s, pick(garbage)());
        sent += 1;
        if (randomInt(4) === 0) await sleep(randomInt(12));
      }
      [() => s.destroy(), () => s.end(), s.reset][randomInt(3)]();
    }
  }));
  return `${sent} broken messages over ${connections} connections`;
}

// In a process of its own, so that sending doesn't hold up the phones here.
const upload = () => new Promise(done => {
  const start = now(), url = `https://localhost:${port}/api/recording?device=play-smoke&name=big`;
  execFile('bash', ['-c', `head -c 64M /dev/zero | curl -sfk --data-binary @- '${url}'`], (error, name) => {
    check(!error, `upload: ${error?.message}`);
    if (!error) unlinkSync(join(root, '.data/recordings', name.trim()));
    done(now() - start);
  });
});

if (wanted('full')) {
  const phones = await play('full room', 1, 16);
  const late = await new Phone('Late').join(phones[0].welcome.room);
  check(late.refused?.code === 'full', 'the 17th is told that the room is full');
  for (const p of phones) p.leave();
}
if (wanted('rooms')) for (const p of await play('8 rooms', 8, 4)) p.leave();

if (wanted('trouble')) {
  const phones = await play('with trouble', 1, 4, async ([host]) => {
    const code = host.welcome.room, query = `?room=${code}`;
    // One that stops taking anything, though it stays connected.
    const stalled = await raw(query);
    stalled.write(frame(json(1, { v: 5, name: 'Stalled' })));
    await sleep(300);
    stalled.pause();
    // Slow readers of the live stream and of a file.
    const slow = await Promise.all([1, 2, 3].map(() => new Promise(done => {
      const s = tls.connect({ host: 'localhost', port }, () => { s.write('GET /api/live HTTP/1.1\r\nHost: localhost\r\n\r\n'); s.pause(); done(s); });
      s.on('error', () => {});
    })));
    // One loses its connection in the middle of a message and comes back with its token.
    const lost = await new Phone('Lost').join(code), { slot, token } = lost.welcome;
    lost.ws.close();
    const again = await new Phone('Lost').join(code, token);
    check(again.welcome?.slot === slot, 'the token gives the place back');
    const garbled = sendGarbage(12);
    const breaking = (async () => {
      for (let i = 0; i < 40; i++) {
        const s = await raw(query);
        s.write(frame(json(1, { v: 5, name: `Gone ${i}`, token: again.welcome.token })));
        s.write(frame(randomBytes(30)).subarray(0, 9));
        await sleep(randomInt(100));
        randomInt(2) ? s.destroy() : s.reset();
      }
    })();
    console.log(`  64 MB uploaded in ${(await upload()).toFixed(0)} ms, then in ${(await upload()).toFixed(0)} ms`);
    await breaking;
    console.log(`  ${await garbled}`);
    const here = () => host.list.players.find(p => p.name === 'Stalled')?.here;
    for (const end = now() + 5000; here() !== false && now() < end;) await sleep(100);
    check(here() === false, 'the stalled phone counts as gone');
    stalled.destroy();
    for (const s of slow) s.destroy();
    again.leave();
  });
  check(phones[0].list.players.some(p => p.name === 'Stalled'), 'the stalled phone keeps its place for a while');
  for (const p of phones) p.leave();
}

if (wanted('garbage')) {
  const witness = await new Phone('Witness').join();
  check(witness.welcome, `the witness got no room: ${witness.refused?.code}`);
  witness.play();
  console.log(`garbage: ${await sendGarbage(15)}; a phone meanwhile, between states: ${spread(witness.gaps)}; server ${memory().toFixed(1)} MB`);
  check(!witness.closed && at(witness.gaps, 0.95) < 50, 'garbage disturbs others');
  witness.leave();
}

if (wanted('chromium')) {
  const { Browser } = await import('../web/test/tools.mjs');
  const browser = await Browser.open(['--ignore-certificate-errors']);
  // Any page of the server will do: the game's own page doesn't play together yet.
  const page = await browser.page(`https://localhost:${port}/style.css`);
  const seen = await page.eval(`new Promise(done => {
    const seen = { states: 0, kinds: {}, gaps: [] }, ws = new WebSocket('wss://' + location.host + '/api/play');
    ws.binaryType = 'arraybuffer';
    const send = (kind, value) => ws.send(new Uint8Array([kind, ...new TextEncoder().encode(JSON.stringify(value))]));
    let last = 0, n = 0;
    ws.onopen = () => send(1, { v: 5, name: 'Chromium', color: 1, pattern: 1 });
    ws.onmessage = e => {
      const kind = new Uint8Array(e.data)[0];
      seen.kinds[kind] = (seen.kinds[kind] || 0) + 1;
      if (kind === 17) {
        send(3, { bots: 7, start: true });
        setInterval(() => { const v = new DataView(new ArrayBuffer(16)); v.setUint8(0, 2); v.setUint32(1, ++n, true); v.setFloat32(5, Math.sin(n / 30), true); v.setUint8(14, n / 60); ws.send(v); }, 1000 / 60);
        setTimeout(() => { seen.used = seen.last / n; ws.onclose = null; ws.close(); done(seen); }, 6000);
      }
      if (kind === 19) { const t = performance.now(); if (last) seen.gaps.push(t - last); last = t; seen.last = new DataView(e.data).getUint32(1, true); }
    };
    ws.onclose = e => done({ closed: e.code, ...seen });
  })`);
  console.log(`chromium: messages by kind ${JSON.stringify(seen.kinds)}; between states: ${spread(seen.gaps)}; errors: ${JSON.stringify(page.errors)}`);
  check(seen.closed === undefined && seen.kinds[19] > 150 && seen.kinds[20] > 0 && seen.used > 0.9, 'Chromium plays');
  check(page.errors.length === 0, 'errors in the console');
  await browser.close();
}

live.destroy();
check(readFileSync(`/proc/${pid}/cmdline`).length > 0, 'the server is still the same process');
console.log(failures ? `${failures} failures` : 'all fine');
process.exit(failures ? 1 : 0);
