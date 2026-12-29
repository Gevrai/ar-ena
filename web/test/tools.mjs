// Test tools without packages: static server with pretend API, Chromium over its debugging pipe (no ports), PNG reading.
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { join, normalize, extname } from 'node:path';
import { tmpdir, homedir } from 'node:os';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const until = async (what, f, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error('waited in vain for: ' + what);
    await sleep(60);
  }
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// Every first folder of the address (/a/, /b/) is its own copy of the site with its own API, which also proves that
// all paths are relative. /static/ is like GitHub Pages: no API. realWasm: this file is served as track.wasm; without it, the page's stand-in answers.
// root can be a function that gives the folder of a request (site, path), null for a line that is cut, or 'never' for no answer.
export const serve = (root, port, realWasm) => new Promise(done => {
  const sites = {};
  const site = n => (sites[n] = sites[n] || { batches: [], versions: [], recordings: [], live: new Set(), refused: [] });
  const server = http.createServer(async (q, a) => {
    const url = new URL(q.url, 'http://x'), [, name, ...rest] = url.pathname.split('/'), path = rest.join('/') || 'index.html', s = site(name), from = typeof root === 'function' ? root(name, path) : root;
    if (from === null) { q.socket.destroy(); return; }
    if (from === 'never') return;
    const body = async () => { const b = []; for await (const c of q) b.push(c); return Buffer.concat(b); };
    if (path.startsWith('api/') && name !== 'static') {
      if (path === 'api/live') {
        a.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        a.write(':\n\n');
        s.live.add(a);
        q.on('close', () => s.live.delete(a));
        const last = {};
        s.batches.forEach(b => { last[b.device] = b; });
        Object.values(last).forEach(b => a.write(`data: ${JSON.stringify(b)}\n\n`));
        return;
      }
      const b = await body();
      if (path === 'api/telemetry') { const j = JSON.parse(b); (j.mode === 'page' ? s.versions : s.batches).push(j); s.live.forEach(l => l.write(`data: ${JSON.stringify(j)}\n\n`)); }
      if (path === 'api/recording') s.recordings.push({ query: url.searchParams, body: b });
      a.writeHead(204).end();
      return;
    }
    if (path.startsWith('api/')) s.refused.push(q.method + ' ' + path);
    if (path === 'wasm/track.wasm' && !realWasm && typeof root !== 'function' && name !== 'nowasm') { a.writeHead(200).end('stand-in'); return; }
    try {
      if (path === 'wasm/track.wasm' && realWasm && name !== 'nowasm') { a.writeHead(200).end(await readFile(realWasm)); return; }
      if (name === 'nowasm' && path.endsWith('.wasm')) throw 0;
      const f = await readFile(join(from, normalize('/' + path)));
      a.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(f);
    } catch (e) { a.writeHead(404).end('not here'); }
  });
  server.listen(port, '127.0.0.1', () => done({ site, close: () => { server.closeAllConnections(); server.close(); } }));
});

export class Browser {
  static async open(flags) {
    const b = new Browser(), dir = await mkdtemp(join(tmpdir(), 'ar-ena-'));
    b.dir = dir;
    // The container has no fonts of its own: use those that came with the tools, so screenshots show text.
    await writeFile(join(dir, 'fonts.conf'), `<fontconfig><dir>/usr/share/fonts</dir><dir>${homedir()}/.local/ar-ena-tools/usr/share/fonts</dir><cachedir>${dir}/fonts</cachedir></fontconfig>`);
    b.child = spawn('nice', [process.env.CHROMIUM, '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-sandbox', '--no-first-run',
      ...(flags.includes('--real-service') ? [] : ['--host-resolver-rules=MAP *.peerjs.com 127.0.0.1:9']), // no test contacts it
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, FONTCONFIG_FILE: join(dir, 'fonts.conf') } });
    b.n = 0; b.calls = new Map(); b.contexts = []; b.listeners = [];
    const heard = text => {
      const m = JSON.parse(text), c = b.calls.get(m.id);
      if (c) { b.calls.delete(m.id); m.error ? c.no(new Error(c.method + ': ' + m.error.message)) : c.ok(m.result); } else b.listeners.forEach(l => l(m));
    };
    let rest = Buffer.alloc(0); // messages end with a zero byte
    b.child.stdio[4].on('data', d => {
      rest = Buffer.concat([rest, d]);
      for (let i; (i = rest.indexOf(0)) >= 0; rest = rest.subarray(i + 1)) heard(rest.toString('utf8', 0, i));
    });
    b.child.stdio[3].on('error', () => {});
    return b;
  }

  call(method, params = {}, sessionId) {
    return new Promise((ok, no) => {
      const id = ++this.n;
      setTimeout(() => { if (this.calls.delete(id)) no(new Error('no answer to ' + method)); }, method.includes('Screenshot') ? 45000 : 15000).unref();
      this.calls.set(id, { ok, no, method }); this.child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  // A page in its own profile. inject: scripts that run before the page's own.
  async page(url, { width = 412, height = 915, angle = 0, dpr = 1, inject = [] } = {}) {
    const { browserContextId } = await this.call('Target.createBrowserContext');
    this.contexts.push(browserContextId);
    const { targetId } = await this.call('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.call('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page(this, sessionId, browserContextId);
    p.dpr = dpr; // 1 by default: software drawing at 2 takes too long
    this.listeners.push(m => { if (m.sessionId === sessionId) p.heard(m); });
    for (const d of ['Page', 'Runtime', 'Log']) await p.call(d + '.enable');
    for (const source of inject) await p.call('Page.addScriptToEvaluateOnNewDocument', { source });
    await p.screen(width, height, angle);
    await p.call('Page.navigate', { url });
    await until('page', () => p.eval('document.readyState === "complete"').catch(() => false));
    return p;
  }

  // Closes all pages: one left open keeps its camera running and slows the next test.
  async tidy() { for (const browserContextId of this.contexts.splice(0)) await this.call('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); }

  async close() {
    const gone = new Promise(r => this.child.once('exit', r));
    await this.call('Browser.close').catch(() => {});
    const t = setTimeout(() => this.child.kill('SIGKILL'), 3000);
    await gone;
    clearTimeout(t);
    await rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

class Page {
  constructor(browser, session, context) { Object.assign(this, { browser, session, context, errors: [] }); }
  call(m, p) { return this.browser.call(m, p, this.session); }
  heard(m) {
    if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
  }
  async eval(expression) {
    const r = await this.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  text(id) { return this.eval(`document.getElementById('${id}').textContent`); }
  shown(id) { return this.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`); }
  async screen(width, height, angle) {
    this.size = { width, height };
    await this.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: this.dpr, mobile: true,
      screenOrientation: { type: { 0: 'portraitPrimary', 90: 'landscapePrimary', 180: 'portraitSecondary', 270: 'landscapeSecondary' }[angle], angle } });
  }
  async mouse(type, x, y) { await this.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); }
  async tap(x, y) { await this.mouse('mousePressed', x, y); await this.mouse('mouseReleased', x, y); }
  async click(id) { // a true tap in the middle of the button
    const [x, y] = await this.eval(`(() => { const e = document.getElementById('${id}'); e.scrollIntoView({block: 'nearest'}); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await this.tap(x, y);
  }
  async shot() { return Buffer.from((await this.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'); }
}

export const readPng = b => {
  let at = 8, w, h, n;
  const data = [];
  while (at < b.length) {
    const len = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); n = d[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') data.push(d);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(data)), row = w * n, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let i = 0; i < row; i++) {
    const f = raw[y * (row + 1)], v = raw[y * (row + 1) + 1 + i], o = y * row + i;
    const a = i >= n ? px[o - n] : 0, up = y ? px[o - row] : 0, c = i >= n && y ? px[o - row - n] : 0;
    const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
    px[o] = v + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
  }
  return { w, h, at: (x, y) => { const o = Math.floor(y) * row + Math.floor(x) * n; return [px[o], px[o + 1], px[o + 2]]; } };
};

// A bad line to a server on this machine: every piece of data comes `delay` ms later in each direction, and a share of
// them `lateBy` ms later still. As with TCP, nothing overtakes a late piece. All can be changed while running; cut()
// breaks all connections, and while `closed` new ones are refused; while `mute` nothing gets through.
export const line = (port, to, { delay = 0, late = 0, lateBy = 150 } = {}) => new Promise((done, fail) => {
  const open = new Set(), l = { delay, late, lateBy, closed: false, mute: false };
  const pipe = (a, b) => {
    const waiting = []; // [time, data], in order
    let free = 0, timer = null;
    const out = () => {
      timer = null;
      for (; waiting.length && waiting[0][0] <= performance.now(); waiting.shift()) if (!l.mute && !b.destroyed) b.write(waiting[0][1]);
      if (waiting.length) timer = setTimeout(out, Math.max(1, waiting[0][0] - performance.now()));
    };
    a.on('data', d => {
      free = Math.max(free, performance.now() + l.delay + (Math.random() < l.late ? l.lateBy : 0));
      waiting.push([free, d]);
      if (!timer) out();
    });
    a.on('close', () => b.destroy()); a.on('error', () => {});
  };
  const server = net.createServer(a => {
    if (l.closed) { a.destroy(); return; }
    const b = net.connect(to, '127.0.0.1');
    a.setNoDelay(true); b.setNoDelay(true);
    open.add(a); a.on('close', () => open.delete(a));
    pipe(a, b); pipe(b, a);
  });
  l.cut = () => open.forEach(a => a.destroy());
  l.close = () => { l.cut(); server.close(); };
  server.on('error', fail);
  server.listen(port, '127.0.0.1', () => done(l));
});
