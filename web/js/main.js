// Start screen and AR view: puts the camera or WebXR, the tracker, the drawing and the measurements together.
import { Core } from './core.js';
import { CameraView } from './camera.js';
import { XRView } from './xr.js';
import { Scene } from './scene.js';
import { GameScreen } from './play.js';
import { FlatView } from './flat.js';
import { Stats, Recorder } from './stats.js';
import { askMotion, isIOS, listenMotion, screenAngle } from './motion.js';
import { Compass } from './compass.js';
import { Sizer } from './sizer.js';
import { median } from './mat.js';
import { HOLD, server } from './link.js';
import { Meeting, NOT_FOUND } from './meet.js';
import { arSession, atHome, measured } from './edges.js';
import { settled, news, running as codeRunning } from './keep.js';
import * as net from './net.js';

const $ = id => document.getElementById(id);
const canvas = $('view');
const set = { tag: net.load('tag', net.CARD_TAG), size: net.load('size', 24), lens: net.load('lens', 0.78), lensFrom: net.load('lensFrom', 'guess'), stats: net.load('stats', true), grey: net.load('grey', 0), exposure: net.load('exposure', 0), statsGame: net.load('statsGame', false) };
const keep = (k, v) => { set[k] = v; net.save(k, v); };

let gl, scene, core, view, stats, stopMotion, timer, recorder, xrOk = false, handMode = false, faults = 0, tagFrom = '', motion = 'none', guesses = [];
// what: 'track' (tracking test), 'game', or 'flat' (the game without AR). game: the game's screen while it is in use.
let what = 'track', goOn = false, screen = null, game = null;
// seat: the place in a game with others, or null; room(): that game's word on the sizes, null when playing alone.
let seat = null;
const room = () => (game && game.remote && game.remote.room) || null;
const rules = () => !!room() && !game.remote.isHost; // somebody else decides here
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
settled.then(() => XRView.supported()).then(ok => { xrOk = ok; about(); $('play').disabled = $('playGame').disabled = false; return net.known; })
  .then(() => { $('together').disabled = false; joinable(); running(); });

// Which version runs, and since when on this phone. A new one waits for a tap, here where no game is open.
news.idle = () => $('ar').hidden;
news.onready = () => { $('newVersion').hidden = false; };
$('newVersion').onclick = async () => { $('newVersion').textContent = 'Loading…'; if (!await news.take()) $('newVersion').textContent = 'New version: close the other open pages of the game first, then tap'; };
settled.then(codeRunning).then(async version => {
  let first = net.load('version', {});
  if (first.version !== version) net.save('version', first = { version, at: Date.now() });
  $('version').textContent = `Version ${version}. New on this phone since ${new Date(first.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`;
  await net.known;
  net.send('page', { version: +version });
}).catch(() => {});
$('homeHint').hidden = !isIOS() || atHome() || net.load('homeHint', false);
$('homeHintGone').onclick = () => { net.save('homeHint', true); $('homeHint').hidden = true; };

net.server.onChange = up => { $('dash').hidden = !up; recordButton(); running(); };
// The tracker phone tells its size through the test server.
// The same size again is ignored, so a size entered by hand stays.
let tagTime = 0, tagHeard = 0;
net.server.onBatch = b => {
  if (!b || b.mode !== 'tracker' || !b.m || !(b.m.tag_mm > 5) || b.t < tagTime || Math.abs(Date.now() - b.t) > 600000) return;
  tagTime = b.t;
  if (b.m.tag_mm === tagHeard) return;
  tagHeard = b.m.tag_mm;
  tagFrom = `From the tracker phone “${b.name}”.`;
  if (b.m.tag_mm !== set.tag) newTag(b.m.tag_mm);
  $('tagFrom').textContent = tagFrom;
};

// ---- Playing with others. A place taken is remembered in this tab, so that a page loaded again gets it back.
const SIGNS = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;
const codeOf = t => t.toUpperCase().replace(SIGNS, '').slice(0, 4);
const kept = () => { try { return JSON.parse(sessionStorage.getItem('ar-ena.seat')) || {}; } catch (e) { return {}; } };
// An app on an iPhone's home screen has no address line, and asks for the camera again when the address changes (WebKit bug 215884).
const address = (code, key = 'room') => { if (navigator.standalone === true) return; const u = new URL(location.href); u.searchParams.delete('room'); u.searchParams.delete('join'); if (code) u.searchParams.set(key, code); try { history.replaceState(null, '', u); } catch (e) { /* only the address line */ } };
const joinable = () => { const ok = codeOf($('joinCode').value).length === 4; $('join').disabled = !ok || $('together').disabled; $('join').classList.toggle('main', ok); $('together').classList.toggle('main', !ok); };
$('joinCode').oninput = joinable;
const limit = (v, least, most) => Math.min(most, Math.max(least, v));
// code: '' for a new game.
const playWith = (code, which = $('way').value === 'flat' ? 'flat' : 'game') => {
  const url = new URL('api/play', location.href), old = kept();
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.search = url.hash = '';
  seat = { way: server(url.href), code, token: code && old.code === code && !old.phone ? old.token : '', name: $('name').value.trim(),
    first: first() };
  go(which, false, true);
};
const first = () => ({ tag_mm: limit(set.tag, 20, 200), bots: 0, bot_level: limit(net.load('level', 1), 1, 3), lives: 3 });
$('together').onclick = () => { if (phoneRuns()) phones.host(); else playWith(''); };
$('joinBox').onsubmit = e => { e.preventDefault(); const code = codeOf($('joinCode').value); if (code.length === 4 && !$('join').disabled) { $('joinCode').blur(); if (phoneRuns() || code === invited) phones.join(code); else playWith(code); } };
// A link tells who runs the game: ?room= this server, ?join= a phone.
const asked = new URLSearchParams(location.search), invited = codeOf(asked.get('join') || '');
$('joinCode').value = invited || codeOf(asked.get('room') || '');

// ---- Phone to phone: the room runs in the host's phone, which is `way` for himself too.
const flat = () => $('way').value === 'flat';
const phoneRuns = () => !net.server.up || net.load('runs', 'server') === 'phone';
$('runs').value = net.load('runs', 'server');
$('runs').onchange = () => { net.save('runs', $('runs').value); running(); };
const linkTo = (key, code) => { const u = new URL(location.href); u.search = `?${key}=${code}`; u.hash = ''; return u.href; };
const phones = new Meeting({
  // For the tests another service can be stored; a link can't change it.
  service: { url: net.load('meetingService', 'wss://0.peerjs.com/peerjs'), prefix: 'ar-ena-' },
  flat,
  tap: () => askMotion(),
  ready: () => flat() || !xrOk || $('way').value !== 'auto' || !navigator.userActivation || navigator.userActivation.isActive,
  play(way) {
    const old = kept(), mine = way !== phones.room && old.phone && (!old.meet || !way.meeting || old.meet === way.meeting);
    seat = { way, phone: true, own: way === phones.room, code: '', token: mine ? old.token : '', name: $('name').value.trim(), first: first() };
    way.onmeeting = () => { if (seat && seat.way === way) { remember(seat.token); this.changed(); } };
    go(flat() ? 'flat' : 'game', false, true);
  },
  game() {
    const remote = seat && screen && screen.remote;
    if (!remote) return null;
    const code = seat.phone ? seat.way.meeting : remote.code;
    return { phone: !!seat.phone, code, link: linkTo(seat.phone ? 'join' : 'room', code) };
  },
  changed() { if (seat && screen && screen.remote && screen.remote.room) screen.lobby.show(screen.remote); },
  codeIn(t) {
    let u;
    try { u = new URL(t); } catch (e) { return null; }
    const code = codeOf(u.searchParams.get('join') || ''), here = codeOf(u.searchParams.get('room') || '');
    return code.length === 4 ? { code, phone: true } : here.length === 4 && u.origin === location.origin ? { code: here, phone: false } : null;
  },
  join: (code, phone) => { $('joinCode').value = code; joinable(); if (phone) phones.join(code); else playWith(code); },
  release() { if (!view || view.mode === 'flat') return false; closeView(); $('start').hidden = true; return true; },
  back: () => go(what, true),
});
$('scanJoin').onclick = () => phones.scan('link');
$('joinPhone').onclick = () => phones.joinByHand();
const running = () => {
  $('runsBox').hidden = !net.server.up;
  $('joinPhone').hidden = !phoneRuns();
  phones.settled.then(() => { $('scanJoin').hidden = !phones.scans; });
};
// The place in this tab. For a game in a phone also the code under which it is called, which can come later or change.
const remember = token => {
  const { code, phone, way } = seat;
  seat.token = token;
  try { sessionStorage.setItem('ar-ena.seat', JSON.stringify({ code, token, phone, meet: phone ? way.meeting : undefined })); } catch (e) { /* private mode */ }
  if (!phone) address(code); else if (!seat.own) address(way.meeting, 'join');
};

const REFUSED = {
  full: () => 'This game is full: 16 people are playing.',
  room: () => `There is no game with the code ${seat.code}. It may have ended, or the code is wrong.`,
  busy: () => 'The server has too many games or messages right now. Wait a little, then try again.',
  version: () => (seat.phone ? 'The two phones have different versions of the page. Load it again on both.' : 'This page is older or newer than the game server. Load it again.'),
};
// The game with others ended or never began.
const parted = (text, buttons) => {
  if (!seat) return;
  const { code, phone, way } = seat;
  leave();
  $('ar').hidden = false;
  const off = f => () => { leave(); f(); };
  note(text, ...(phone ? [...(way.meeting ? [['Try again', off(() => phones.join(way.meeting))]] : []), ...(!way.meeting || way.why === 'service' ? [['Join without internet', off(() => phones.joinByHand())]] : [])] : buttons(code)), ['Back to the start', leave]);
};
const together = {
  tag: () => host.tag(),
  seat(code, token) { seat.code = code; remember(token); },
  refused(why) {
    const old = why === 'version';
    parted((REFUSED[why] || REFUSED.busy)(), code => (old ? [['Load the page again', () => location.reload()]] : code ? [['Try again', () => playWith(code, what)], ...(why === 'room' ? [['Look for it in a phone', () => { leave(); phones.join(code); }]] : [])] : [['Try again', () => playWith('', what)]]));
  },
  gone(before) {
    if (seat && seat.phone) {
      const { way } = seat, { why, meeting } = way;
      parted(way.left ? 'The host has ended the game.' : why === 'nobody' ? `There is no game with the code ${meeting}. It may have ended, or the code is wrong.`
        : why === 'service' ? 'The meeting service can’t be reached. It needs internet. Without it you can join by scanning codes.' : why === 'silent' ? 'The host’s phone doesn’t answer. Is its screen on, and the game open?' : why === 'apart' ? NOT_FOUND
          : meeting ? 'The connection to the host’s phone is gone, and it could not be found again. The game may still be running.' : 'The connection to the host’s phone is gone. If the game still runs there, both phones have to exchange their codes or texts again.');
      return;
    }
    parted(before ? `The connection was gone for ${HOLD / 1000} seconds, so your place is free again. The game may still be running.` : 'The game server can’t be reached. Playing together needs it; playing against bots does not.', code => [['Try again', () => playWith(code, what)]]);
  },
  bearing: view => heading(view, 'marker_north'),
  room() { sized(); if ($('panel').hidden) showSettings(); else showRules(); },
};
// The tracker's size counts for the tracking: when it changes, the view is told.
let tagUsed = 0;
const sized = () => { const t = host.tag(); if (tagUsed && t !== tagUsed && view && view.resized) view.resized(); tagUsed = t; };

// again: go on with the round that was open. others: with the place in `seat`.
const go = (which, again, others) => {
  if (!again && !others) seat = null;
  what = which;
  goOn = !!again;
  const xr = what !== 'flat' && xrOk && $('way').value === 'auto';
  const asked = what === 'flat' ? Promise.resolve('none') : askMotion(); // these must come first: the browser only allows them directly in the tap
  if (!xr && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  begin(xr, asked);
};
$('play').onclick = () => go('track');
$('playGame').onclick = () => go($('way').value === 'flat' ? 'flat' : 'game');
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

// The heading of the table's far side by the compass, or null. what: the name of its line in the telemetry.
const compass = new Compass();
let tried = false;
const heading = (table, what) => {
  const c = compass.read(core, table);
  // The marker's is asked for again and again: a line for the first time, and for the one that is told.
  if (what === 'placed' || c.heading !== null || !tried) net.send(what, { compass_source: c.source, compass_accuracy: c.accuracy, compass_spread: c.spread, compass_readings: c.readings, compass_used: c.heading === null ? 0 : 1, webxr: view && view.mode === 'webxr' ? 1 : 0 });
  tried = tried || what !== 'placed';
  return c.heading;
};

const host = {
  root: $('ar'), canvas, video: $('video'),
  get gl() { return gl; },
  get core() { return core; },
  tag: () => (room() ? room().tag_mm : set.tag) / 1000,
  lens: () => set.lens,
  sizer: new Sizer(),
  half: () => (game ? game.half : [set.size / 200, set.size / 200]), // the arena's half sides in metres
  heading: () => (game ? game.side : 0),
  turn: () => (game ? game.turn : 0),
  bearing: view => heading(view, 'placed'),
  covered: () => (game ? game.covered : [0, 0]),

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
    if (game) game.frame(f); else if (f.view) { scene.setSize(set.size / 100, host.tag()); scene.draw(f.projection, f.view, f.strength); }
    stats.drawn(f.t, f.state, f.state ? f.view : null);
    stats.preview = !!f.preview;
  },

  onTrouble: text => say(text),
  onEnd() { if (view) { phones.hide(); closeView(); $('ar').hidden = false; note('The AR view was closed, for example because the screen was locked. Continue, then look at the tracker.', ['Continue', () => { $('ar').hidden = true; go(what, true); }], ['Back to the start', leave]); } },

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
    game = what === 'track' ? null : screen = screen || new GameScreen(gl, $('ar'), together);
    first = view = what === 'flat' ? new FlatView(host, /[?&]circle/.test(location.search)) : xr ? new XRView(host) : new CameraView(host);
    // WebXR must be asked for within the tap, so its start isn't delayed by the loading.
    const loaded = Promise.all([what === 'flat' ? null : Core.load().then(c => { core = c; }), game && game.open(goOn, seat)]);
    tagUsed = 0;
    if (!xr) { resize(); await loaded; }
    await Promise.all([loaded, view.start()]);
    if (view !== first) return; // left meanwhile
    if (xr) arSession(view.session);
    edges = '';
    motion = await asked;
    stopMotion = listenMotion((t, s) => {
      if (core) core.imu(t, s);
      if (view && view.imu) view.imu(s);
      if (stats) stats.imu(s);
      if (recorder) recorder.imu(t, s);
    }, () => { if (view && view.sensorsTurned) view.sensorsTurned(); });
    if (what === 'game') compass.start();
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
let lock = null, edges = ''; // edges: what was last told about the screen

// The AR view goes, a game with others stays.
const closeView = () => {
  const old = view;
  view = null;
  if (old) old.stop();
  arSession(null);
  if (game) game.close();
  game = null;
  if (stopMotion) stopMotion();
  stopMotion = null;
  compass.stop();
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
const leave = () => {
  closeView();
  if (screen) screen.leaveRoom();
  if (seat) { address(''); if (!seat.own) $('joinCode').value = (seat.phone ? seat.way.meeting : seat.code) || ''; joinable(); }
  phones.hide();
  seat = null;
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
  const m = stats.take({ screen_angle: screenAngle(), tag_mm: host.tag() * 1000, exposure_ev: light() ? view.exposureNow(set.exposure) : undefined, lens: view.mode === 'camera' ? set.lens : undefined,
    xr_camera: view.mode === 'webxr' ? (stats.out ? 1 : 0) : undefined, ...(view.metrics ? view.metrics() : {}) });
  stats.rate = m.fps;
  if (game) Object.assign(m, game.metrics());
  if (light() && light() !== exposed) { if (set.exposure) expose(); else exposed = light(); showSettings(); }
  const e = measured(), now = Object.values(e).join();
  if (now !== edges) { edges = now; Object.assign(m, e); } // at the start of a session, and when it changes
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
    } else if (!hint && view.byHand && !(game && game.running)) hint = room() ? 'Two fingers turn it, only for you.' : 'Drag to turn the arena.';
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
  say(`Tap where the arena should stand. ${room() ? 'Two fingers turn it, only for you.' : 'Drag to turn it.'}`);
  $('hint').textContent = said;
};
$('handDone').onclick = () => { handMode = false; $('hand').hidden = true; say(''); $('hint').textContent = ''; };
$('far').oninput = () => { $('farText').textContent = Math.round($('far').value * 100) + ' cm'; if (view && handMode) view.distance(+$('far').value); };
$('far').oninput();

let drag = null;
const fingers = new Map(); // on the picture or the thumbs' surface
$('ar').addEventListener('pointerdown', e => { if (e.target === $('ar') && fingers.size < 2) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, moved: false }; });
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

// Two fingers twist an arena placed by hand, for this player only. Heard before the thumbs' surface, which covers the picture
// in the lobby; a thumb on a button isn't part of it.
let twist = null;
const slant = () => { const [a, b] = [...fingers.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
const mayTwist = () => !!view && view.byHand && !(game && (game.running || [...game.controls.thumbs.values()].some(b => b >= 0)));
$('ar').addEventListener('pointerdown', e => {
  if (e.target !== $('ar') && e.target !== $('pad')) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  twist = fingers.size === 2 ? { last: slant(), sum: 0 } : null;
  if (twist) drag = null;
}, true);
$('ar').addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!twist || !mayTwist()) return;
  const now = slant(), by = Math.atan2(Math.sin(now - twist.last), Math.cos(now - twist.last));
  twist.last = now;
  twist.sum += by;
  if (!twist.on && Math.abs(twist.sum) < 0.12) return;
  if (!twist.on) { twist.on = true; if (game) game.controls.reset(); }
  view.turn(-by);
  e.stopPropagation();
}, true);
for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, e => { if (fingers.delete(e.pointerId)) twist = null; }, true);

// ---- Settings
const angleOf = f => 2 * Math.atan(0.5 / f) * 180 / Math.PI;
const showRules = () => {
  const cm = Math.round(set.size), other = rules(), r = room(), h = r && r.players.find(p => p.slot === r.host);
  if (+$('size').value !== cm) $('size').value = cm;
  $('sizeText').textContent = cm + ' cm';
  if (game) game.panels();
  $('tag').disabled = other;
  $('ruled').textContent = other ? `${h ? h.name : 'The host'} sets the sizes, for everybody.` : 'You set the sizes, for everybody.';
};
// A new size of the tracker, entered or heard from the tracker's phone. In a game with others the host's counts.
const newTag = mm => {
  keep('tag', mm);
  if (room() && !rules()) game.remote.wish({ tag_mm: limit(mm, 20, 200) });
  sized();
  showSettings();
};
const showSettings = () => {
  $('tag').value = Math.round(host.tag() * 10000) / 10;
  $('tagFrom').textContent = tagFrom;
  showRules();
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
  if (v >= 10 && v <= 400) { tagFrom = 'Entered by hand.'; newTag(v); } else showSettings();
};
$('size').oninput = () => { const cm = +$('size').value; keep('size', cm); $('sizeText').textContent = cm + ' cm'; };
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
  const blob = r.blob({ ...r.k, tag_m: host.tag(), lens_from: set.lensFrom, mode: view.mode, screen_angle: screenAngle(), user_agent: navigator.userAgent });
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
if (/[?&]try/.test(location.search)) settled.then(() => { const code = codeOf($('joinCode').value); if (code.length === 4) playWith(code, 'flat'); else go('flat'); }); // index.html?try, and ?try&circle for a camera that circles
