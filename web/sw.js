// Keeps the page on the phone, so that it starts without a network, and all of its files of one version. No words of the
// game here. Two lines are filled in when the site is published (.github/site.mjs); without them, as on the test server
// where files change all the time, no page asks for this file, and an old one that is still there removes itself.
//
// A version is taken over only as a whole: every file must have the fingerprint it was published with. A page always gets
// the files of the version it began with, since the next one waits until no other page is open (js/keep.js).
const VERSION = '';
const FILES = {}; // path: SHA-256
const BASE = new URL('./', location.href).href, MINE = `keep ${BASE} `, NAME = MINE + VERSION; // other sites of the same address keep theirs

const load = async path => {
  const r = await fetch(BASE + path, { cache: 'reload' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const data = await r.arrayBuffer(), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(sum, b => b.toString(16).padStart(2, '0')).join('') !== FILES[path]) throw new Error(path + ' is of another version');
  return new Response(data, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } });
};

const install = async () => {
  if (!VERSION) { await self.skipWaiting(); return; }
  try {
    const c = await caches.open(NAME);
    await Promise.all(Object.keys(FILES).map(async path => c.put(BASE + path, await load(path))));
  } catch (e) { await caches.delete(NAME); throw e; } // the next start tries again
};
const activate = async () => {
  for (const name of await caches.keys()) if (name.startsWith(MINE) && (name !== NAME || !VERSION)) await caches.delete(name);
  if (!VERSION) await self.registration.unregister();
};
const alone = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(BASE)).length < 2;
const takeOver = async () => {
  for (let i = 0; i < 10; i++) { // a page that was just left may still count
    if (await alone()) { await self.skipWaiting(); return; }
    await new Promise(done => setTimeout(done, 100));
  }
};

const answer = async path => {
  const kept = await caches.match(BASE + path, { cacheName: NAME });
  if (kept) return kept;
  // The browser threw it away for want of space.
  const r = await load(path);
  const c = await caches.open(NAME);
  await c.put(BASE + path, r.clone()).catch(() => {});
  return r;
};

self.addEventListener('install', e => e.waitUntil(install()));
self.addEventListener('activate', e => e.waitUntil(activate()));
self.addEventListener('message', e => { if (e.data === 'take over') e.waitUntil(takeOver()); });
self.addEventListener('fetch', e => {
  const { request } = e, url = request.url.split(/[?#]/)[0];
  if (request.method !== 'GET' || !url.startsWith(BASE)) return;
  const path = url.slice(BASE.length) || 'index.html';
  if (!Object.prototype.hasOwnProperty.call(FILES, path)) return;
  e.respondWith(answer(path).catch(async () => {
    if (request.mode !== 'navigate') return Response.error();
    await self.registration.unregister(); // begin again with whatever is there now
    return fetch(request);
  }));
});
