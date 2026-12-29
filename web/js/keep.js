// The page's side of sw.js. A published page has a version in its head, and is kept on the phone; the one of the test
// server has none, and always comes from there.
import { numberOf } from './version.js';

const version = typeof document === 'undefined' ? '' : (document.querySelector('meta[name=version]') || {}).content; // no page: in tests
export const kept = !!version && 'serviceWorker' in navigator;

const FIRST = 10000;  // ms to wait for all files at the first visit
const NEWS = 2500;    // ms to wait for the answer whether there is something new
const WHOLE = 12000;  // ms for its files, once there is
const later = ms => new Promise(done => setTimeout(done, ms));
const within = (ms, work) => Promise.race([work, later(ms).then(() => false)]);

// A new version that came too late for this start waits here. The page says so where it disturbs nobody.
//   idle()     told by the page: nothing has begun that a reload would end
//   onready()  a new version is there, whole      take()   changes to it; false when another open page prevents it
export const news = { ready: false, idle: () => true, onready: () => {}, take: async () => false };

// Not more than three times in 20 s without the user, whatever goes wrong.
const mayReload = () => {
  const key = 'keep.reloaded', t = Date.now();
  let l = [];
  try { l = JSON.parse(sessionStorage.getItem(key)) || []; } catch (e) { /* none */ }
  l = l.filter(at => t - at < 20000);
  if (l.length >= 3) return false;
  try { sessionStorage.setItem(key, JSON.stringify([...l, t])); } catch (e) { return false; }
  return true;
};
const reload = () => { location.reload(); return new Promise(() => {}); };

// Resolves when this worker has got as far as `state`, or has failed.
const reaches = (w, state) => new Promise(done => {
  const look = () => { if (w.state === state || w.state === 'activated') done(true); else if (w.state === 'redundant') done(false); };
  w.addEventListener('statechange', look);
  look();
});

const settle = async () => {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  const reg = await sw.getRegistration() || await sw.register(new URL('../sw.js', import.meta.url).href);
  const take = async () => {
    if (!reg.waiting) return false;
    const changed = new Promise(done => sw.addEventListener('controllerchange', () => done(true), { once: true }));
    reg.waiting.postMessage('take over');
    return await within(2500, changed) ? reload() : false;
  };
  if (!had) {
    if (reg.active) return; // loaded past the kept files on purpose
    // The first visit: files that came one by one could be of two versions. The kept ones are checked, so begin with those.
    const w = reg.installing || reg.waiting;
    if (w && await within(FIRST, reaches(w, 'activated')) && news.idle() && mayReload()) await reload();
    return;
  }
  // The page came from the phone. Ask for news before anything begins, so that one reload is enough to get them.
  const ask = async () => { if (navigator.onLine !== false) await reg.update(); };
  const asked = ask().catch(() => {});
  await within(NEWS, asked);
  if (reg.installing && !reg.waiting) await within(WHOLE, reaches(reg.installing, 'installed'));
  if (reg.waiting && news.idle() && mayReload()) await take();

  // From now on nothing changes by itself.
  const ready = () => { if (reg.waiting && !news.ready) { news.ready = true; news.onready(); } };
  const follow = () => { if (reg.installing) reaches(reg.installing, 'installed').then(() => setTimeout(ready)); };
  news.take = take;
  reg.addEventListener('updatefound', follow);
  follow(); ready();
  // An app on the home screen is often not loaded anew, but goes on where it was left.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ask().then(ready).catch(() => {}); });
};

// Settled when the page may begin.
export const settled = kept ? settle().catch(() => {}) : Promise.resolve();

// The version of the code that runs. Scripts and page are looked at as the browser has them, not as they are on the server
// by now; the WebAssembly parts are always asked for anew, here as where they are used.
export const running = async () => {
  if (version) return version;
  const page = location.pathname.split('/').pop() || 'index.html';
  return numberOf(page, async path => {
    const r = await fetch(path === page ? location.href.split('#')[0] : path, { cache: /\.wasm$/.test(path) ? 'default' : 'force-cache' });
    if (!r.ok) throw new Error(path);
    return r.arrayBuffer();
  });
};
