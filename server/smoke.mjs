// Smoke and load test of a running server (server/run.sh), from the same machine:
//   node server/smoke.mjs [port]
// It reads web/ and .data/ next to this folder. It leaves about 25 MB of telemetry lines from
// devices called smoke-* in today's log and removes the recordings it makes.
// No game may be open: the server reports on open rooms every second, so no stream would be idle.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import https from 'node:https';
import { dirname, join, relative } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] ?? 20030);
const ca = readFileSync(join(root, '.data/tls/cert.pem'));
const target = { host: 'localhost', port, ca };
const run = `smoke-${Date.now().toString(36)}`;
const began = performance.now();

let failures = 0;
function check(ok, what) {
  if (!ok) failures += 1;
  if (!ok) console.log(`FAIL ${what}`);
}
const step = (what) => console.log(`[${((performance.now() - began) / 1000).toFixed(1)} s] ${what}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(condition, ms) {
  const end = performance.now() + ms;
  while (!condition() && performance.now() < end) await sleep(5);
  return condition();
}
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : NaN;
};
const ms = (v) => `${v.toFixed(1)} ms`;

function request(method, path, { body, headers = {}, agent = false } = {}) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const all = body === undefined ? headers : { 'content-length': Buffer.byteLength(body), ...headers };
    const req = https.request({ ...target, method, path, headers: all, agent }, (res) => {
      const parts = [];
      res.on('data', (part) => parts.push(part));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, body: Buffer.concat(parts),
        ms: performance.now() - start,
      }));
      res.on('error', reject);
    });
    req.setTimeout(60000, () => req.destroy(new Error(`timeout: ${method} ${path}`)));
    req.on('error', reject);
    req.end(body);
  });
}

// An SSE client. `onEvent(data, id)` gets every event.
function listen(onEvent) {
  const reader = { events: 0, comments: 0, closed: false, status: 0 };
  return new Promise((resolve, reject) => {
    const req = https.get({ ...target, path: '/api/live', agent: false }, (res) => {
      reader.status = res.statusCode;
      reader.type = res.headers['content-type'];
      let pending = '';
      res.setEncoding('utf8');
      res.on('data', (text) => {
        pending += text;
        let end;
        while ((end = pending.indexOf('\n\n')) >= 0) {
          const lines = pending.slice(0, end).split('\n');
          pending = pending.slice(end + 2);
          if (lines.every((line) => line.startsWith(':'))) {
            reader.comments += 1;
            continue;
          }
          const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart());
          const id = lines.find((l) => l.startsWith('id:'))?.slice(3).trim();
          if (data.length) {
            reader.events += 1;
            onEvent?.(data.join('\n'), id);
          }
        }
      });
      res.on('close', () => { reader.closed = true; });
      res.on('error', () => {});
      reader.close = () => req.destroy();
      resolve(reader);
    });
    req.on('error', reject);
  });
}

// An SSE client that asks and then never reads.
function stall() {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ ...target, servername: 'localhost' }, () => {
      socket.write('GET /api/live HTTP/1.1\r\nHost: localhost\r\n\r\n');
      socket.pause();
      resolve(socket);
    });
    socket.on('error', reject);
  });
}

const batch = (device, seq, m = {}) =>
  JSON.stringify({ device, name: `${device} name`, t: seq, mode: 'camera', m });

function serverMemory() {
  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try {
      const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (!argv[0].endsWith('/arena') || argv[3] !== String(port)) continue;
      const status = readFileSync(`/proc/${pid}/status`, 'utf8');
      const mb = (key) => Number(status.match(new RegExp(`${key}:\\s+(\\d+)`))[1]) / 1024;
      return { pid, rss: mb('VmRSS'), peak: mb('VmHWM') };
    } catch {
      // The process is gone or belongs to somebody else.
    }
  }
  return null;
}
const showMemory = (when) => {
  const m = serverMemory();
  console.log(m ? `memory ${when}: rss ${m.rss.toFixed(1)} MB, peak ${m.peak.toFixed(1)} MB`
    : `memory ${when}: server process not found`);
  return m;
};

const first = showMemory('at start');

// Every event any reader gets is matched to the moment its batch was sent.
const sent = new Map();
let latencies = [];
const received = new Map();
const onEvent = (data) => {
  const got = JSON.parse(data);
  const key = `${got.device}/${got.t}`;
  const start = sent.get(key);
  if (start === undefined) return;
  latencies.push(performance.now() - start);
  received.set(key, (received.get(key) ?? 0) + 1);
};
const idle = await listen(onEvent);
const idleSince = performance.now();
check(idle.status === 200 && idle.type?.startsWith('text/event-stream'), 'live stream headers');

step('static files');
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};
function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}
const web = join(root, 'web');
let served = 0;
for (const file of files(web)) {
  const path = `/${relative(web, file).split('/').map(encodeURIComponent).join('/')}`;
  const res = await request('GET', path);
  const extension = file.slice(file.lastIndexOf('.'));
  check(res.status === 200, `GET ${path}: ${res.status}`);
  check(res.body.equals(readFileSync(file)), `GET ${path}: other bytes than on disk`);
  if (types[extension]) {
    check(res.headers['content-type']?.startsWith(types[extension]),
      `GET ${path}: content type ${res.headers['content-type']}`);
  }
  check(res.headers['cache-control'] === 'no-cache', `GET ${path}: cache-control`);
  const again = await request('GET', path, { headers: { 'if-none-match': res.headers.etag } });
  check(again.status === 304, `GET ${path} with its ETag: ${again.status}`);
  served += 1;
}
if (existsSync(join(web, 'index.html'))) check((await request('GET', '/')).status === 200, 'GET /');
console.log(`${served} files served and compared`);

step('paths that try to leave web/');
for (const path of [
  '/../.data/tls/key.pem', '/%2e%2e/.data/tls/key.pem', '/..%2f.data%2ftls%2fkey.pem',
  '/x/../../.data/tls/key.pem', '/..%5c.data%5ctls%5ckey.pem', '//.data/tls/key.pem',
  '/.data/tls/key.pem', '/%252e%252e/.data/tls/key.pem', '/../.data/server.log',
  '/dash.js%00/../../.data/tls/key.pem', '/../server/run.sh',
]) {
  const res = await request('GET', path);
  check(res.status !== 200, `GET ${path}: ${res.status}`);
  check(!/PRIVATE KEY|#!\/usr/.test(res.body.toString()), `GET ${path}: leaked a file`);
}

step('bad input and limits');
for (const body of [
  '', '{', '[]', '{"device":"d"}', '['.repeat(65000), '{"a":'.repeat(13000),
  `{"device":"d","name":"n","t":1,"mode":"m","m":{},"x":${'['.repeat(65000)}`,
  `{"device":"d","name":"n","t":1e999,"mode":"m","m":{}}`,
  Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x7d]), randomBytes(4096),
]) {
  const res = await request('POST', '/api/telemetry', { body });
  check(res.status === 400, `bad batch ${String(body).slice(0, 30)}: ${res.status}`);
}
const oversize = await request('POST', '/api/telemetry', { body: 'x'.repeat(65537) });
check(oversize.status === 413, `telemetry over 64 KB: ${oversize.status}`);
// The refusal has to come from the head alone, so no body is sent.
const tooLong = await new Promise((resolve) => {
  const socket = tls.connect({ ...target, servername: 'localhost' }, () => socket.write(
    'POST /api/recording?device=d&name=n HTTP/1.1\r\nHost: localhost\r\n' +
    `Content-Length: ${64 * 1024 * 1024 + 1}\r\n\r\n`));
  socket.once('data', (data) => { resolve(data.toString()); socket.destroy(); });
  socket.on('error', (error) => resolve(error.message));
});
check(tooLong.startsWith('HTTP/1.1 413'), `recording over 64 MB: ${tooLong.slice(0, 40)}`);

step('waiting for the keepalive of an idle stream');
check(await until(() => idle.comments > 0, 18000), 'no keepalive comment on an idle stream');
console.log(`keepalive after ${((performance.now() - idleSince) / 1000).toFixed(1)} s`);

step('one batch to the stream and the log');
const one = batch(`${run}-one`, 1, { fps: 59.5, made_up_metric: -3 });
sent.set(`${run}-one/1`, performance.now());
const posted = await request('POST', '/api/telemetry', { body: one });
check(posted.status === 204, `telemetry: ${posted.status}`);
check(await until(() => received.has(`${run}-one/1`), 2000), 'the batch did not reach the stream');
const log = join(root, `.data/telemetry-${new Date().toISOString().slice(0, 10)}.jsonl`);
// The server writes the batch again in its own form (1 becomes 1.0), so compare the values.
const logged = readFileSync(log, 'utf8').split('\n').filter((line) => line.includes(`${run}-one`));
check(logged.length === 1 && JSON.stringify(JSON.parse(logged[0])) === JSON.stringify(JSON.parse(one)),
  'the batch is not in the log');
console.log(`first connection, handshake included: ${ms(posted.ms)}`);

step('64 MB recording while batches keep coming');
const recording = randomBytes(64 * 1024 * 1024);
const during = new https.Agent({ keepAlive: true, maxSockets: 1 });
const stalls = [];
let uploading = true;
const beat = (async () => {
  for (let seq = 0; uploading; seq += 1) {
    const res = await request('POST', '/api/telemetry', { body: batch(`${run}-beat`, seq), agent: during });
    stalls.push(res.ms);
    await sleep(20);
  }
})();
await sleep(100);
const upload = await request('POST', `/api/recording?device=${run}&name=..%2Fbig+one`, { body: recording });
uploading = false;
await beat;
during.destroy();
check(upload.status === 200, `recording: ${upload.status} ${upload.body}`);
const stored = join(root, '.data/recordings', upload.body.toString().trim());
const sha = (data) => createHash('sha256').update(data).digest('hex');
check(upload.body.toString().includes(`${run}-___big_one`), `recording name ${upload.body}`);
check(existsSync(stored) && sha(readFileSync(stored)) === sha(recording), 'recording differs from what was sent');
if (existsSync(stored)) unlinkSync(stored);
console.log(`upload ${(upload.ms / 1000).toFixed(2)} s (${(64 / upload.ms * 1000).toFixed(0)} MB/s), ` +
  `slowest batch meanwhile ${ms(Math.max(...stalls))}`);
showMemory('after the recording');

step('20 devices at one batch a second, 5 listeners, one of them never reads, 20 s');
const stalled = await stall();
// Forget the earlier batches: new listeners get them again as remembered ones, which is no latency.
sent.clear();
const readers = [idle];
for (let i = 0; i < 3; i += 1) readers.push(await listen(onEvent));
latencies = [];
const rtts = [];
const metrics = {
  fps: 29.7, detect_ms_p50: 8.1, detect_ms_p95: 14.2, found_ratio: 0.93, reproj_px: 0.7,
  jitter_mm: 0.8, jitter_deg: 0.2, lost_ms_max: 120, brightness: 96, saturated: 0.01,
  contrast: 140, imu_hz: 60, frame_w: 640, frame_h: 480, distance_m: 0.62, pose_state: 1,
};
const seconds = 20;
await Promise.all(Array.from({ length: 20 }, async (_, i) => {
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
  const device = `${run}-${i}`;
  const start = performance.now() + i * 50;
  for (let seq = 0; seq < seconds; seq += 1) {
    await sleep(start + seq * 1000 - performance.now());
    sent.set(`${device}/${seq}`, performance.now());
    const res = await request('POST', '/api/telemetry', { body: batch(device, seq, metrics), agent });
    check(res.status === 204, `batch from ${device}: ${res.status}`);
    if (seq) rtts.push(res.ms);
  }
  agent.destroy();
}));
const complete = () => Array.from({ length: 20 }, (_, i) => i).every((i) =>
  Array.from({ length: seconds }, (_, seq) => received.get(`${run}-${i}/${seq}`)).every((n) => n === 4));
check(await until(complete, 3000), 'a listener missed a batch');
console.log(`stream latency over ${latencies.length} deliveries: median ${ms(percentile(latencies, 0.5))}, ` +
  `p95 ${ms(percentile(latencies, 0.95))}, max ${ms(Math.max(...latencies))}`);
console.log(`POST round trip on a kept connection: median ${ms(percentile(rtts, 0.5))}, ` +
  `p95 ${ms(percentile(rtts, 0.95))}, max ${ms(Math.max(...rtts))}`);
showMemory('after the load');

step('burst of 24 MB against the listener that never reads');
latencies = [];
const flood = new https.Agent({ keepAlive: true, maxSockets: 1 });
const padding = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`${'p'.repeat(220)}${i}`, i]));
const burst = 400;
const burstStart = performance.now();
for (let seq = 0; seq < burst; seq += 1) {
  sent.set(`${run}-burst/${seq}`, performance.now());
  const res = await request('POST', '/api/telemetry', { body: batch(`${run}-burst`, seq, padding), agent: flood });
  check(res.status === 204, `burst batch: ${res.status}`);
}
const burstSeconds = (performance.now() - burstStart) / 1000;
flood.destroy();
check(await until(() => latencies.length === burst * 4, 8000),
  `healthy listeners got ${latencies.length} of ${burst * 4} burst events`);
console.log(`${burst} batches in ${burstSeconds.toFixed(1)} s, listeners' latency p95 ${ms(percentile(latencies, 0.95))}, ` +
  `max ${ms(Math.max(...latencies))}`);
let stalledBytes = 0;
let dropped = false;
stalled.on('data', (data) => { stalledBytes += data.length; });
stalled.on('close', () => { dropped = true; });
stalled.on('error', () => {});
stalled.resume();
check(await until(() => dropped, 8000), 'the listener that never read was not dropped');
console.log(`the listener that never read got ${(stalledBytes / 1e6).toFixed(1)} MB and was dropped: ${dropped}`);
stalled.destroy();
showMemory('after the burst');

step('a new listener gets the last batch of every device first');
const snapshot = [];
const late = await listen((data, id) => snapshot.push({ ...JSON.parse(data), age: Number(id) }));
await sleep(500);
for (let i = 0; i < 20; i += 1) {
  const last = snapshot.find((b) => b.device === `${run}-${i}`);
  check(last?.t === seconds - 1 && last.age >= 0, `no last batch of device ${i}`);
}
check(snapshot.length <= 32, `${snapshot.length} remembered batches`);
late.close();
for (const reader of readers) {
  check(!reader.closed, 'a healthy listener was dropped');
  reader.close();
}

const last = showMemory('at the end');
check(!first || last?.pid === first.pid, 'the server was restarted during the test');
step(failures ? `${failures} checks FAILED` : 'all checks passed');
process.exit(failures ? 1 : 0);
