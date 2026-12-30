// The optional test server. A published page (keep.js) never asks for it; elsewhere, without one, api/live fails and nothing is
// ever sent.
import { kept } from './keep.js';

const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();
export const load = (key, other) => {
  try { const v = JSON.parse(store.getItem('ar-ena.' + key)); return v === null ? other : v; } catch (e) { return other; }
};
export const save = (key, v) => { try { store.setItem('ar-ena.' + key, JSON.stringify(v)); } catch (e) { /* private mode */ } };

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
// Edge of the tracker on the printed card, in mm: also the size the AR view assumes until it hears another.
export const CARD_TAG = 41;

export const device = load('device', '') || newId();
save('device', device);
export const deviceName = () => load('name', '') || 'phone-' + device.slice(0, 4);

export const server = { up: false, onChange: () => {}, onBatch: () => {} };
const pending = []; // errors from before the connection stood

// Settled once it is known whether the server is there, or when it takes too long to matter.
let answer;
export const known = new Promise(done => { answer = done; });
setTimeout(() => answer(), 1500);

const setUp = up => {
  answer();
  if (server.up === up) return;
  server.up = up;
  if (up) pending.splice(0).forEach(post);
  server.onChange(up);
};

export const connect = () => {
  if (kept || !window.EventSource) { answer(); return; }
  let was = false;
  const open = () => {
    const es = new EventSource('api/live');
    es.onopen = () => { was = true; setUp(true); };
    es.onmessage = e => { try { server.onBatch(JSON.parse(e.data)); } catch (err) { /* not for us */ } };
    es.onerror = () => {
      setUp(false);
      if (es.readyState === 2 && was) setTimeout(open, 10000); // 2 is closed; otherwise the browser tries again
    };
  };
  open();
};

const post = b => {
  fetch('api/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
    .catch(() => {});
};

export const send = (mode, m) => {
  const clean = {};
  for (const k in m) if (Number.isFinite(m[k])) clean[k] = Math.round(m[k] * 1000) / 1000;
  const batch = { device, name: deviceName(), t: Date.now(), mode, m: clean };
  if (server.up) post(batch);
  else if (mode === 'error' && pending.length < 5) pending.push(batch);
};

// Errors: shown by the page through onError, and sent as a batch with the message as the metric's name.
let lastSent = '';
export const problem = { last: '', onError: () => {} };
export const reportError = e => {
  const text = e && e.message ? `${e.name || 'Error'}: ${e.message}` : String(e);
  problem.last = text;
  problem.onError(text);
  if (text === lastSent) return;
  lastSent = text;
  send('error', { [text.replace(/[^A-Za-z0-9 _.:()-]/g, ' ').slice(0, 120)]: 1 });
};
window.addEventListener('error', e => reportError(e.error || e.message));
window.addEventListener('unhandledrejection', e => reportError(e.reason));
