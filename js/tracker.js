// The tracker on the screen of a phone, or printed. The pattern comes from the Blood part (trk_tag_bits).
import { Core } from './core.js';
import { settled } from './keep.js';
import * as net from './net.js';

const $ = id => document.getElementById(id);
const ID = 0, CARD = 85.6, PRINT = net.CARD_TAG;
let bits = null, tagMm = 0, awake = 0;
let white = net.load('white', 55);
let scale = net.load('scale', 0); // CSS pixels per mm; 0 until measured

// Modules as SVG squares, in units of modules with the origin at the black border's corner.
const modules = grey => {
  let s = `<rect width="6" height="6" fill="#000"/>`;
  for (let i = 0; i < 16; i++) {
    if (bits >> (15 - i) & 1) s += `<rect x="${1 + i % 4}" y="${1 + (i >> 2)}" width="1.002" height="1.002" fill="${grey}"/>`;
  }
  return s;
};

const draw = () => {
  if (bits === null) return;
  const W = $('stage').clientWidth, H = $('stage').clientHeight, dpr = window.devicePixelRatio || 1;
  // Whole screen pixels per module, and one white module on each side.
  const cell = Math.floor(Math.min(W, H) * dpr / 8) / dpr, side = 6 * cell, svg = $('screenTag');
  const v = Math.round(white * 2.55), grey = `rgb(${v},${v},${v})`;
  $('stage').style.background = grey;
  svg.setAttribute('viewBox', '0 0 6 6');
  svg.setAttribute('width', side); svg.setAttribute('height', side);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.style.left = Math.round((W - side) / 2 * dpr) / dpr + 'px';
  svg.style.top = Math.round((H - side) / 2 * dpr) / dpr + 'px';
  svg.innerHTML = modules(grey);
  tagMm = Math.round(side / (scale || 6.4) * 10) / 10; // 6.4 per mm is usual for phones, and only a guess
  const text = (scale ? '' : 'about ') + tagMm.toFixed(1) + ' mm';
  $('size').innerHTML = text + (scale ? '' : '<small>not measured yet</small>');
  $('big').textContent = text;
  $('white').value = white;
  $('whiteText').textContent = white + ' %';
};

const drawPrint = () => {
  // 85 x 55 mm. A tracker of 41 mm leaves 7 mm of white above and below: one module.
  $('print').innerHTML = `<svg viewBox="0 0 85 55" shape-rendering="crispEdges"><rect x=".1" y=".1" width="84.8" height="54.8" fill="#fff" stroke="#999" stroke-width=".2"/>
    <g transform="translate(${(85 - PRINT) / 2} ${(55 - PRINT) / 2}) scale(${PRINT / 6})">${modules('#fff')}</g>
    <text x="80" y="27.5" font-size="3.2" fill="#777" text-anchor="middle" transform="rotate(90 80 27.5)">ar-ena ${PRINT} mm</text></svg>
    <p>Print at 100 %, not “fit to page”. The black square must measure ${PRINT} mm. Cut along the grey line.</p>`;
};

// ---- Keeping the screen on. iOS before 16.4 has no wake lock; a playing video may help there, without promise.
let video = null, lock = null;
const keepAwake = async () => {
  if (navigator.wakeLock) {
    try {
      if (!lock || lock.released) lock = await navigator.wakeLock.request('screen');
      lock.onrelease = () => { awake = 0; tellAwake(); };
      awake = 1;
    } catch (e) { awake = 0; }
  } else if (!video) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const x = c.getContext('2d');
    if (c.captureStream) {
      setInterval(() => { x.fillStyle = Date.now() % 2000 < 1000 ? '#000' : '#111'; x.fillRect(0, 0, 16, 16); }, 500);
      video = document.createElement('video');
      video.muted = true;
      video.setAttribute('playsinline', '');
      video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
      video.srcObject = c.captureStream(5);
      document.body.append(video);
    }
  }
  if (video) await video.play().catch(() => {});
  tellAwake();
};
const tellAwake = () => {
  $('awake').textContent = awake ? 'The screen stays on.'
    : 'This phone may still switch off its screen. Set its automatic lock to “never” while you play.';
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
document.addEventListener('click', () => { if (!awake) keepAwake(); });

// ---- Settings
const panel = open => { $('ar').hidden = !open; };
$('open').onclick = () => panel(true);
$('close').onclick = () => {
  panel(false);
  const d = document.documentElement;
  if (d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen().catch(() => {});
};
$('white').oninput = () => { white = +$('white').value; net.save('white', white); draw(); };
$('toPrint').textContent = `Print a card-sized tracker (${PRINT} mm)`;
$('toPrint').onclick = () => window.print();

const ruler = s => {
  scale = Math.min(10, Math.max(3.5, s));
  net.save('scale', scale);
  $('scale').value = scale;
  const h = CARD * scale;
  $('card').style.height = h + 'px';
  $('card').style.top = Math.max(0, ($('ruler').clientHeight - h) / 2) + 'px';
  draw();
};
$('measure').onclick = () => { panel(false); $('ruler').hidden = false; ruler(scale || 6.4); };
$('scale').oninput = () => ruler(+$('scale').value);
$('less').onclick = () => ruler(scale - 0.01);
$('more').onclick = () => ruler(scale + 0.01);
$('scaleDone').onclick = () => { $('ruler').hidden = true; panel(true); };

window.addEventListener('resize', () => { draw(); if (!$('ruler').hidden) ruler(scale); });
net.problem.onError = t => { $('error').textContent = t; };

setInterval(() => {
  if (bits !== null && !document.hidden) {
    net.send('tracker', { tag_mm: tagMm, white_level: white, measured: scale ? 1 : 0, wake_lock: awake, tag_id: ID });
  }
}, 1000);

const start = () => Core.load().then(c => { bits = c.tagBits(ID); draw(); drawPrint(); $('error').textContent = ''; }).catch(e => {
  net.reportError(e);
  panel(true);
  $('error').textContent = e.message + ' Trying again…';
  setTimeout(start, 5000);
});
panel(!scale); // the first time, show the settings: the size must be measured
keepAwake();
settled.then(start);
net.connect();
