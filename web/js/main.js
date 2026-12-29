// Start screen and AR view: puts the camera or WebXR, the tracker, the drawing and the measurements together.
import { Core } from './core.js';
import { CameraView } from './camera.js';
import { XRView } from './xr.js';
import { Scene } from './scene.js';
import { GameScreen } from './play.js';
import { FlatView } from './flat.js';
import { Stats, Recorder } from './stats.js';
import { askMotion, listenMotion, screenAngle } from './motion.js';
import { Sizer } from './sizer.js';
import { median } from './mat.js';
import * as net from './net.js';

const $ = id => document.getElementById(id);
const canvas = $('view');
const set = { tag: net.load('tag', net.CARD_TAG), size: net.load('size', 24), lens: net.load('lens', 0.78), lensFrom: net.load('lensFrom', 'guess'), stats: net.load('stats', true), grey: net.load('grey', 0), exposure: net.load('exposure', 0), statsGame: net.load('statsGame', false) };
const keep = (k, v) => { set[k] = v; net.save(k, v); };

let gl, scene, core, view, stats, stopMotion, timer, recorder, xrOk = false, handMode = false, faults = 0, tagFrom = '', motion = 'none', guesses = [];
// what: 'track' (tracking test), 'game', or 'flat' (the game without AR). game: the game's screen while it is in use.
let what = 'track', goOn = false, screen = null, game = null;
const statsKey = () => (what === 'track' ? 'stats' : 'statsGame');

// ---- Start screen
$('name').value = net.load('name', '');
$('name').oninput = () => net.save('name', $('name').value.trim());
$('way').value = net.load('way', 'auto');
$('way').onchange = () => { net.save('way', $('way').value); about(); };
const about = () => {
  $('about').textContent = !window.isSecureContext ? 'This address is not secure (https), so the camera will not work.'
    : xrOk && $('way').value === 'auto' ? 'This phone supports WebXR: the arena stays put even when the tracker is out of sight.'
      : 'Uses the camera and the motion sensors. Keep the tracker in the picture.';
};
XRView.supported().then(ok => { xrOk = ok; about(); $('play').disabled = $('playGame').disabled = false; });

net.server.onChange = up => { $('dash').hidden = !up; recordButton(); };
// The tracker phone tells its size through the test server.
// The same size again is ignored, so a size entered by hand stays.
let tagTime = 0, tagHeard = 0;
net.server.onBatch = b => {
  if (!b || b.mode !== 'tracker' || !b.m || !(b.m.tag_mm > 5) || b.t < tagTime || Math.abs(Date.now() - b.t) > 600000) return;
  tagTime = b.t;
  if (b.m.tag_mm === tagHeard) return;
  tagHeard = b.m.tag_mm;
  tagFrom = `From the tracker phone “${b.name}”.`;
  if (b.m.tag_mm !== set.tag) { keep('tag', b.m.tag_mm); showSettings(); }
  $('tagFrom').textContent = tagFrom;
};

// again: go on with the round that was open.
const go = (which, again) => {
  what = which;
  goOn = !!again;
  const xr = what !== 'flat' && xrOk && $('way').value === 'auto';
  const asked = what === 'flat' ? Promise.resolve('none') : askMotion(); // these must come first: the browser only allows them directly in the tap
  if (!xr && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  begin(xr, asked);
};
$('play').onclick = () => go('track');
$('playGame').onclick = () => go('game');
$('flat').onclick = () => go('flat');

// ---- The AR view
const note = (text, ...buttons) => {
  $('note').hidden = !text;
  $('noteText').textContent = text;
  $('noteButtons').textContent = '';
  buttons.forEach(([label, act], i) => {
    const b = document.createElement('button');
    if (!i) b.className = 'main';
    b.textContent = label;
    b.style.marginBottom = '12px';
    b.onclick = () => { note(''); act(); };
    $('noteButtons').append(b);
  });
};
let sayTimer = 0, said = '';
const say = (text, ms) => { said = text; clearTimeout(sayTimer); if (ms) sayTimer = setTimeout(() => { said = ''; }, ms); };

const graphics = () => {
  if (gl) return;
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) throw new Error('This browser cannot draw in 3D (WebGL 2 is missing).');
  scene = new Scene(gl);
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    note('The phone stopped the 3D drawing.', ['Load the page again', () => location.reload()]);
  });
};

const resize = () => {
  const s = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * s), h = Math.round(canvas.clientHeight * s);
  if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
};

const host = {
  root: $('ar'), canvas, video: $('video'),
  get gl() { return gl; },
  get core() { return core; },
  tag: () => set.tag / 1000,
  lens: () => set.lens,
  sizer: new Sizer(),
  size: () => set.size / 100, // the arena's diameter in metres

  // camera: its pose in XR space, only with WebXR.
  onDetect(found, out, ms, read, t, w, h, k, camera) {
    stats.detected(found, out, ms, read, w, h);
    if (found) handMode = false;
    if (recorder) {
      recorder.k = { fx: k.fx, fy: k.fy, cx: k.cx, cy: k.cy, width: w, height: h };
      if (recorder.frame(t, core.gray(w * h), w, h, stats.rate || 30) && camera) recorder.pose(t, camera);
    }
    if (!recorder && view.mode === 'camera' && set.lensFrom !== 'hand' && found && out[14] > 0) guessLens(out[14] / Math.max(w, h));
  },

  onFrame(f) {
    if (view.mode !== 'webxr') resize();
    if (game) game.frame(f, host.size()); else if (f.view) { scene.setSize(set.size / 100, set.tag / 1000); scene.draw(f.projection, f.view, f.strength); }
    stats.drawn(f.t, f.state, f.state ? f.view : null);
    stats.preview = !!f.preview;
  },

  onTrouble: text => say(text),
  onEnd() { if (view) { leave(); $('ar').hidden = false; note('The AR view was closed, for example because the screen was locked. Continue, then look at the tracker.', ['Continue', () => { $('ar').hidden = true; go(what, true); }], ['Back to the start', leave]); } },

  // The tracking part failed: load it afresh, a few times.
  onFault(e) {
    net.reportError(e);
    core = null;
    if (++faults > 3) { note('The tracking failed: ' + e.message, ['Try again', () => { faults = 0; reload(); }], ['Leave', leave]); return; }
    reload();
  },
};
const reload = () => Core.load().then(c => { core = c; }).catch(e => { net.reportError(e); note(e.message, ['Try again', reload], ['Leave', leave]); });

// The tracker can work out the lens. When 20 sightings in a row agree within 3 %, we take their middle.
const guessLens = f => {
  guesses.push(f);
  if (guesses.length < 20) return;
  const m = median(guesses);
  if (m > 0.4 && m < 1.6 && Math.max(...guesses) - Math.min(...guesses) < 0.03 * m) {
    if (Math.abs(m - set.lens) > 0.004) keep('lens', m);
    if (set.lensFrom !== 'auto') { keep('lensFrom', 'auto'); say('Camera angle found: ' + angleOf(m).toFixed(0) + '°', 2500); }
    if ($('panel').hidden) showSettings();
    guesses = [];
  } else guesses.shift();
};

let starting = false;
const begin = async (xr, asked) => {
  if (starting) return;
  starting = true;
  $('start').hidden = true;
  $('ar').hidden = false;
  canvas.hidden = false;
  $('video').hidden = xr;
  $('ar').dataset.what = what;
  $('stats').hidden = !set[statsKey()];
  say('Starting…');
  $('hint').textContent = said;
  stats = new Stats();
  host.sizer = new Sizer();
  host.sizer.fixed = set.grey;
  handMode = false; faults = 0; guesses = [];
  let first = null;
  try {
    graphics();
    game = what === 'track' ? null : screen = screen || new GameScreen(gl, $('ar'));
    first = view = what === 'flat' ? new FlatView(host, /[?&]circle/.test(location.search)) : xr ? new XRView(host) : new CameraView(host);
    // WebXR must be asked for within the tap, so its start isn't delayed by the loading.
    const loaded = Promise.all([what === 'flat' ? null : Core.load().then(c => { core = c; }), game && game.open(goOn)]);
    if (!xr) { resize(); await loaded; }
    await Promise.all([loaded, view.start()]);
    if (view !== first) return; // left meanwhile
    motion = await asked;
    stopMotion = listenMotion((t, s) => {
      if (core) core.imu(t, s);
      if (view && view.imu) view.imu(s);
      if (stats) stats.imu(s);
      if (recorder) recorder.imu(t, s);
    });
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => {});
    say('');
    stats.clear();
    timer = setInterval(second, 1000);
    if (motion === 'denied') say('No motion sensors: without them the arena is lost as soon as the tracker is. On an iPhone, close the page and open it again to be asked anew.', 6000);
    showSettings();
  } catch (e) {
    if (first) first.stop();
    if (view !== first && first) return; // left meanwhile
    view = null;
    net.reportError(e);
    say('');
    note(e.message, ['Try again', () => { askMotion(); begin(xr, asked); }],
      ...(xr ? [['Use the camera only', () => begin(false, askMotion())]] : []), ['Back to the start', leave]);
  } finally { starting = false; }
};
let lock = null;

const leave = () => {
  const old = view;
  view = null;
  if (old) old.stop();
  if (game) game.close();
  game = null;
  if (stopMotion) stopMotion();
  stopMotion = null;
  if (lock) lock.release().catch(() => {});
  lock = null;
  clearInterval(timer);
  recorder = null;
  core = null;
  note('');
  $('panel').hidden = true;
  $('ar').hidden = true;
  canvas.hidden = true;
  $('video').hidden = true;
  $('start').hidden = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && view && navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => {});
  if (!document.hidden && stats) { stats.clear(); stats.lastFound = performance.now(); }
});

// ---- Exposure, where the camera allows it. A camera that was opened again gets the remembered value again.
let exposed = null;
const light = () => (view && view.exposure ? view.exposure() : null);
const expose = () => {
  exposed = light();
  view.setExposure(set.exposure).catch(e => { net.reportError(e); say('The camera refused this exposure.', 4000); });
};

// ---- Once a second
const STATES = ['no arena', 'on the tracker', 'from the sensors'];
const show = (v, digits, unit) => (v === undefined ? '–' : v.toFixed(digits) + unit);
const second = () => {
  if (!view || document.hidden) return;
  const m = stats.take({ screen_angle: screenAngle(), tag_mm: set.tag, exposure_ev: light() ? view.exposureNow(set.exposure) : undefined, lens: view.mode === 'camera' ? set.lens : undefined,
    xr_camera: view.mode === 'webxr' ? (stats.out ? 1 : 0) : undefined, ...(view.metrics ? view.metrics() : {}) });
  stats.rate = m.fps;
  if (game) Object.assign(m, game.metrics());
  if (light() && light() !== exposed) { if (set.exposure) expose(); else exposed = light(); showSettings(); }
  net.send(view.mode, m);
  const state = view.mode === 'webxr' && m.pose_state === 1 ? (m.found_ratio ? 'on the table, tracker seen' : 'on the table') : STATES[m.pose_state];
  $('stats').textContent = `${{ webxr: 'WebXR', camera: 'Camera', flat: 'Without AR' }[view.mode]}: ${state}
${show(m.fps, 0, ' fps')}, found ${show(m.found_ratio && m.found_ratio * 100, 0, ' %')}, ${m.frame_w ? `${m.frame_w}x${m.frame_h}` : '–'}
detect ${show(m.detect_ms_p50, 1, ' ms')} (p95 ${show(m.detect_ms_p95, 1, '')}), read ${show(m.read_ms_p50, 1, '')}
error ${show(m.reproj_px, 2, ' px')}, light ${show(m.brightness, 0, '')}
jitter ${show(m.jitter_mm, 2, ' mm')} ${show(m.jitter_deg, 2, '°')}
distance ${show(m.distance_m && m.distance_m * 100, 0, ' cm')}, sensors ${show(m.imu_hz, 0, ' Hz')}` +
    (view.mode === 'webxr' ? `\nsightings within ${show(m.spread_mm, 0, ' mm')} ${show(m.spread_deg, 1, '°')}, restarts ${m.restarts}` : '') +
    (net.problem.last ? '\n! ' + net.problem.last : '');

  let hint = said, offer = false;
  if (view.mode === 'webxr') {
    if (!hint && !m.pose_state) {
      hint = stats.preview ? 'Look at the tracker, or tap to place the arena here.' : 'Look at the tracker, and move the phone slowly over the table.';
    } else if (!hint && view.byHand && !(game && game.running)) hint = 'Drag to turn the arena.';
  } else if (view.mode === 'camera') {
    const lost = performance.now() - stats.lastFound > 3000;
    offer = lost && !handMode && !view.placed;
    if (!hint && lost && !handMode && !view.placed) hint = 'Point the camera at the tracker.' + (m.imu_hz ? '' : ' (No motion sensors.)');
    if (!lost) view.placed = false;
  }
  if (recorder) hint = `Recording… ${Math.max(0, Math.ceil((recorder.until - performance.now()) / 1000))} s`;
  $('hint').textContent = hint;
  $('byHand').hidden = !offer;
  $('hand').hidden = !handMode;
  if (recorder && performance.now() >= recorder.until) sendRecording();
};

// ---- Placing by hand: tap, drag to turn, slider for the distance
$('byHand').onclick = () => {
  handMode = view.placed = true;
  $('byHand').hidden = true;
  $('hand').hidden = false;
  view.tap(0, 0);
  view.distance(+$('far').value);
  say('Tap where the arena should stand. Drag to turn it.');
  $('hint').textContent = said;
};
$('handDone').onclick = () => { handMode = false; $('hand').hidden = true; say(''); $('hint').textContent = ''; };
$('far').oninput = () => { $('farText').textContent = Math.round($('far').value * 100) + ' cm'; if (view && handMode) view.distance(+$('far').value); };
$('far').oninput();

let drag = null;
$('ar').addEventListener('pointerdown', e => { if (e.target === $('ar')) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, moved: false }; });
$('ar').addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id || !view) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 12) return;
  drag.moved = true;
  if (view.mode === 'webxr' || handMode) view.turn((e.clientX - drag.last) / 150);
  drag.last = e.clientX;
});
$('ar').addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const tap = !drag.moved;
  drag = null;
  if (tap && view && (view.mode === 'webxr' || handMode)) view.tap(2 * e.clientX / innerWidth - 1, 1 - 2 * e.clientY / innerHeight);
});
$('ar').addEventListener('pointercancel', () => { drag = null; });

// ---- Settings
const angleOf = f => 2 * Math.atan(0.5 / f) * 180 / Math.PI;
const showSettings = () => {
  $('tag').value = set.tag;
  $('tagFrom').textContent = tagFrom;
  $('size').value = set.size;
  $('sizeText').textContent = set.size + ' cm';
  $('lens').value = angleOf(set.lens);
  $('lensText').textContent = `${angleOf(set.lens).toFixed(1)}° (${{ guess: 'a guess', hand: 'by hand', auto: 'measured' }[set.lensFrom]})`;
  $('lensBox').hidden = !!view && view.mode === 'webxr';
  $('grey').value = set.grey;
  const l = light();
  $('exposureBox').hidden = !l;
  if (l) {
    Object.assign($('exposure'), l); // min, max, step
    $('exposure').value = set.exposure;
    $('exposureText').textContent = `${set.exposure > 0 ? '+' : ''}${set.exposure.toFixed(1)} EV`;
  }
  $('showStats').textContent = set[statsKey()] ? 'Hide the measurements' : 'Show the measurements';
};
$('menu').onclick = () => { showSettings(); $('panel').hidden = false; };
$('close').onclick = () => { $('panel').hidden = true; };
$('tag').onchange = () => {
  const v = parseFloat($('tag').value);
  if (v >= 10 && v <= 400) { keep('tag', v); tagFrom = 'Entered by hand.'; }
  showSettings();
};
$('size').oninput = () => { keep('size', +$('size').value); showSettings(); };
$('lens').oninput = () => { keep('lens', 0.5 / Math.tan($('lens').value * Math.PI / 360)); keep('lensFrom', 'hand'); showSettings(); };
$('lensAuto').onclick = () => { keep('lensFrom', 'guess'); guesses = []; showSettings(); };
$('grey').onchange = () => { keep('grey', +$('grey').value); host.sizer.fixed = set.grey; };
$('exposure').oninput = () => { keep('exposure', +$('exposure').value); showSettings(); expose(); };
$('showStats').onclick = () => { keep(statsKey(), !set[statsKey()]); $('stats').hidden = !set[statsKey()]; showSettings(); };
$('again').onclick = () => { $('panel').hidden = true; if (view.reset) view.reset(); else { core.reset(); view.placed = handMode = false; } };
$('leave').onclick = leave;

// ---- Recording
const recordButton = () => {
  $('record').disabled = !net.server.up || !!recorder;
  if (!recorder && !net.server.up) $('recordText').textContent = 'Recording needs the test server.';
  else if ($('recordText').textContent === 'Recording needs the test server.') $('recordText').textContent = '';
};
$('record').onclick = () => { host.sizer.keep(true); recorder = new Recorder(10); $('panel').hidden = true; recordButton(); $('hint').textContent = 'Recording… 10 s'; };
const sendRecording = async () => {
  const r = recorder;
  recorder = null;
  host.sizer.keep(false);
  const blob = r.blob({ ...r.k, tag_m: set.tag / 1000, lens_from: set.lensFrom, mode: view.mode, screen_angle: screenAngle(), user_agent: navigator.userAgent });
  say('Sending the recording…');
  try {
    const q = `device=${encodeURIComponent(net.device)}&name=${encodeURIComponent(net.deviceName())}`;
    const a = await fetch('api/recording?' + q, { method: 'POST', body: blob });
    if (!a.ok) throw new Error('the server answered ' + a.status);
    say(`Recording sent (${(blob.size / 1e6).toFixed(0)} MB).`, 4000);
  } catch (e) {
    net.reportError(new Error('Recording not sent: ' + e.message));
    say('The recording could not be sent.', 4000);
  }
  recordButton();
};
recordButton();
net.connect();
if (/[?&]try/.test(location.search)) go('flat'); // index.html?try, and ?try&circle for a camera that circles
