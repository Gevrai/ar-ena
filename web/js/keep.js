// The page's side of sw.js. A published page has a version in its head, and is kept on the phone; the one of the test server has none.
const version = (document.querySelector('meta[name=version]') || {}).content;
export const kept = !!version && 'serviceWorker' in navigator;

const PATIENCE = 10000; // ms to wait for all files at the first visit
const later = ms => new Promise(done => setTimeout(done, ms));
const again = async () => {
  const key = 'keep.reloaded', last = +sessionStorage.getItem(key) || 0;
  if (Date.now() - last < 15000) return; // never in circles
  sessionStorage.setItem(key, Date.now());
  location.reload();
  await new Promise(() => {});
};

const settle = async () => {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  const reg = await sw.getRegistration() || await sw.register(new URL('../sw.js', import.meta.url).href);
  if (had) {
    // A new version came during the last visit. Now nothing has begun yet, so this is the moment for it.
    if (!reg.waiting) return;
    const changed = new Promise(done => sw.addEventListener('controllerchange', () => done(true), { once: true }));
    reg.waiting.postMessage('take over');
    if (await Promise.race([changed, later(2500)])) await again();
    return;
  }
  if (reg.active) return; // loaded past the kept files on purpose
  // The first visit: files that came one by one could be of two versions. The kept ones are checked, so begin with those.
  const w = reg.installing || reg.waiting;
  if (!w) return;
  const ready = new Promise(done => { const look = () => { if (w.state === 'activated') done(true); if (w.state === 'redundant') done(false); }; w.addEventListener('statechange', look); look(); });
  if (await Promise.race([ready, later(PATIENCE)])) await again();
};

// Settled when the page may begin.
export const settled = kept ? settle().catch(() => {}) : Promise.resolve();
