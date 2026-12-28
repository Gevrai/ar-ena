// Live dashboard for /api/live. Everything a device sends is untrusted: it only ever reaches the
// page through textContent.
'use strict';

const WINDOW_MS = 120000;
const STALE_MS = 5000;
const GAP_MS = 3500;
const MAX_CARDS = 64;
const PLOT_LEFT = 34;

const CHARTS = [
  { key: 'fps', title: 'fps', floor: 60, format: (v) => number(v) },
  { key: 'detect_ms_p95', title: 'detect_ms_p95 (ms)', floor: 20, format: (v) => number(v) + ' ms' },
  { key: 'found_ratio', title: 'found_ratio', fixed: 1, format: (v) => Math.round(v * 100) + ' %' },
  { key: 'jitter_mm', title: 'jitter_mm (mm)', floor: 2, format: (v) => number(v) + ' mm' },
  { key: 'brightness', title: 'brightness (0-255)', fixed: 255, format: (v) => number(v) },
];

const devices = new Map();
const cards = document.getElementById('cards');
const SVG = 'http://www.w3.org/2000/svg';

function number(v) {
  if (!Number.isFinite(v)) return String(v);
  if (Number.isInteger(v)) return String(v);
  return Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toFixed(3);
}

function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.appendChild(node);
  return node;
}

function svg(tag, attributes, parent) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  parent.appendChild(node);
  return node;
}

function makeChart(spec, parent) {
  const root = el('div', 'chart', parent);
  const title = el('div', 'title', root);
  el('span', 'muted', title, spec.title);
  const value = el('span', '', title);
  const picture = svg('svg', { role: 'img', 'aria-label': spec.title + ', last two minutes' }, root);
  const chart = {
    spec, value, picture, hover: null, points: [],
    top: svg('line', { class: 'grid' }, picture),
    base: svg('line', { class: 'base' }, picture),
    max: svg('text', { x: PLOT_LEFT - 4, 'text-anchor': 'end' }, picture),
    zero: svg('text', { x: PLOT_LEFT - 4, 'text-anchor': 'end' }, picture),
    path: svg('path', { class: 'line' }, picture),
    cross: svg('line', { class: 'cross' }, picture),
    end: svg('circle', { class: 'end', r: 4 }, picture),
  };
  const point = (event) => {
    chart.hover = event.clientX - picture.getBoundingClientRect().left;
    schedule();
  };
  picture.addEventListener('pointermove', point);
  picture.addEventListener('pointerdown', point);
  picture.addEventListener('pointerleave', () => { chart.hover = null; schedule(); });
  return chart;
}

function makeCard(id) {
  const root = el('section', 'card', cards);
  const head = el('div', 'head', root);
  const name = el('h2', '', head);
  const mode = el('span', 'mode', head);
  const sub = el('div', 'sub muted', root);
  el('span', '', sub, id);
  const age = el('span', '', sub);
  const state = el('span', 'dot', null);
  const ageText = el('span', '', null);
  age.append(state, ageText);
  const values = el('dl', '', root);
  const card = { root, name, mode, age: ageText, values, metrics: new Map(), history: [], last: null };
  card.charts = CHARTS.map((spec) => makeChart(spec, root));
  return card;
}

function accept(batch, ageMs) {
  if (!batch || typeof batch.device !== 'string' || !batch.m || typeof batch.m !== 'object') return;
  let card = devices.get(batch.device);
  if (!card) {
    if (devices.size >= MAX_CARDS) dropOldest();
    card = makeCard(batch.device);
    devices.set(batch.device, card);
  }
  // A reconnect sends the last batch again.
  if (card.last && card.last.t === batch.t) return;
  const at = performance.now() - ageMs;
  card.last = { t: batch.t, at };
  card.name.textContent = batch.name || '(no name)';
  card.mode.textContent = batch.mode;
  const metrics = new Map(Object.entries(batch.m));
  card.history.push({ at, metrics });
  for (const [key, value] of metrics) {
    let cell = card.metrics.get(key);
    if (!cell) {
      const item = el('div', '', card.values);
      el('dt', '', item, key);
      cell = { item, value: el('dd', '', item) };
      card.metrics.set(key, cell);
    }
    cell.value.textContent = number(value);
  }
  // A metric that stopped coming is not a current value.
  for (const [key, cell] of card.metrics) {
    if (!metrics.has(key)) {
      cell.item.remove();
      card.metrics.delete(key);
    }
  }
  schedule();
}

function dropOldest() {
  let oldest = null;
  for (const [id, card] of devices) {
    if (!oldest || card.last.at < oldest[1].last.at) oldest = [id, card];
  }
  oldest[1].root.remove();
  devices.delete(oldest[0]);
}

function niceMax(value) {
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * step).find((m) => m >= value);
}

function drawChart(chart, history, now) {
  const { spec, picture } = chart;
  const width = picture.clientWidth || 300;
  const top = 6;
  const bottom = 50;
  const right = width - 6;
  const points = [];
  for (const entry of history) {
    const value = entry.metrics.get(spec.key);
    if (typeof value === 'number') points.push({ at: entry.at, value });
  }
  let high = spec.fixed ?? spec.floor;
  let low = 0;
  for (const p of points) {
    high = Math.max(high, p.value);
    low = Math.min(low, p.value);
  }
  if (high !== spec.fixed) high = niceMax(high);
  const x = (at) => PLOT_LEFT + (right - PLOT_LEFT) * Math.max(0, 1 - (now - at) / WINDOW_MS);
  const y = (value) => bottom - (bottom - top) * (value - low) / (high - low);
  for (const [line, at] of [[chart.top, y(high)], [chart.base, y(0)]]) {
    line.setAttribute('x1', PLOT_LEFT);
    line.setAttribute('x2', right);
    line.setAttribute('y1', at);
    line.setAttribute('y2', at);
  }
  chart.max.setAttribute('y', y(high) + 4);
  chart.max.textContent = spec.key === 'found_ratio' && high === 1 ? '100 %' : number(high);
  chart.zero.setAttribute('y', y(0) + 2);
  chart.zero.textContent = '0';

  let path = '';
  let previous = null;
  for (const p of points) {
    const move = previous === null || p.at - previous > GAP_MS;
    path += `${move ? 'M' : 'L'}${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`;
    // A lone point still shows, as a dot.
    if (move) path += 'h0.01';
    previous = p.at;
  }
  chart.path.setAttribute('d', path);

  let shown = points[points.length - 1];
  let hovered = false;
  if (chart.hover !== null && points.length) {
    hovered = true;
    shown = points.reduce((best, p) =>
      Math.abs(x(p.at) - chart.hover) < Math.abs(x(best.at) - chart.hover) ? p : best);
  }
  chart.cross.setAttribute('visibility', hovered ? 'visible' : 'hidden');
  chart.end.setAttribute('visibility', shown ? 'visible' : 'hidden');
  if (!shown) {
    chart.value.textContent = 'no data';
    return;
  }
  chart.end.setAttribute('cx', x(shown.at));
  chart.end.setAttribute('cy', y(shown.value));
  chart.cross.setAttribute('x1', x(shown.at));
  chart.cross.setAttribute('x2', x(shown.at));
  chart.cross.setAttribute('y1', top);
  chart.cross.setAttribute('y2', bottom);
  const ago = hovered ? `, ${Math.round((now - shown.at) / 1000)} s ago` : '';
  chart.value.textContent = spec.format(shown.value) + ago;
}

function render() {
  const now = performance.now();
  let live = 0;
  for (const card of devices.values()) {
    while (card.history.length && now - card.history[0].at > WINDOW_MS) card.history.shift();
    const age = now - card.last.at;
    const stale = age > STALE_MS;
    if (!stale) live += 1;
    card.root.classList.toggle('stale', stale);
    card.root.classList.toggle('good', !stale);
    const seconds = Math.max(0, Math.round(age / 1000));
    card.age.textContent = (stale ? 'stale, ' : '') +
      (seconds < 120 ? `${seconds} s ago` : `${Math.round(seconds / 60)} min ago`);
    for (const chart of card.charts) drawChart(chart, card.history, now);
  }
  document.getElementById('empty').hidden = devices.size > 0;
  document.getElementById('count').textContent =
    devices.size ? `${live} of ${devices.size} reporting` : '';
}

let queued = false;
function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; render(); });
}

function setStatus(className, text) {
  document.getElementById('status').className = className;
  document.getElementById('status-text').textContent = text;
}

function connect() {
  const source = new EventSource('/api/live');
  source.onopen = () => setStatus('good', 'connected');
  source.onmessage = (event) => {
    let batch;
    try {
      batch = JSON.parse(event.data);
    } catch {
      return;
    }
    // The event id is how old the batch was, in milliseconds, when the server sent it.
    accept(batch, Number(event.lastEventId) || 0);
  };
  source.onerror = () => {
    setStatus('down', 'disconnected, retrying');
    // EventSource gives up on an HTTP error such as 503.
    if (source.readyState === EventSource.CLOSED) setTimeout(connect, 3000);
  };
}

connect();
setInterval(schedule, 1000);
addEventListener('resize', schedule);
