// The panels where a minigame and the arena are chosen: in the lobby by the host, and alone before a round. Everything about the minigames comes from the core (gm_about), and about the themes from the looks. act(what)
// gets the same words as the room's wishes: {mode}, {option}, {walls}, {clutter}, {aim}, {calls}, {theme}, {x_cm}, {y_cm}, {scale}, {rotation}, {fill}, {own_size: true}.
import { LEAST, MOST, LEAST_SCALE, MOST_SCALE, OWN, ROUND, SQUARE, arenaOf, differs } from './sides.js';
import { swatch } from './dress.js';
import { pageOf } from './modes/list.js';
import { EXTRAS } from './extras.js';
import { formOf } from './game.js';

const still = () => document.getElementById('ar').dataset.what === 'flat'; // no AR here

const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const make = (tag, box, more = {}) => { const e = Object.assign(document.createElement(tag), more); box.append(e); return e; };
const group = (box, className, name) => { const e = make('div', box, { className }); e.setAttribute('role', 'group'); e.setAttribute('aria-label', name); return e; };
// Brings a card into the middle of its row, without moving anything else on the page.
const centre = (row, card) => { if (card && row.clientWidth) row.scrollLeft = card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2; };

// The minigame, its option and its theme. The minigames are one row of cards to swipe through, however many there are.
// id: in front of the ids of what is made here.
export class Minigames {
  constructor(box, id, act) {
    this.act = act; this.id = id;
    this.list = group(box, 'modes cards', 'Minigame');
    this.help = make('p', box, { className: 'quiet', id: id + 'Help' });
    this.options = group(box, 'modes small', 'Variant');
    this.theme = make('button', this.options, { id: id + 'Theme', className: 'themeOpen', onclick: () => this.open(this.looks.hidden) });
    this.looks = group(box, 'modes cards looks', 'Theme');
    this.extras = EXTRAS.map(([key, name]) => { const b = make('button', this.options, { textContent: name, className: 'extra', onclick: () => this.act({ [key]: b.getAttribute('aria-pressed') !== 'true' }) }); b.dataset.extra = key; return b; });
    this.looks.hidden = true;
    this.built = null; this.of = null; this.themes = [];
    this.open(false);
  }

  open(on) { this.looks.hidden = !on; this.theme.setAttribute('aria-expanded', String(on)); if (on) this.middle(this.looks); }
  middle(row) { centre(row, row.querySelector('[aria-pressed=true]')); }

  // The themes: [{key, name, colors}], as soon as the looks are loaded.
  themed(list) {
    this.themes = list;
    this.built = this.shown = null;
    this.looks.textContent = '';
    this.lookButtons = [{ key: '', name: 'The minigame’s own' }, ...list].map(t => { const b = this.card(this.looks, t.name, t.colors); b.dataset.theme = t.key; b.onclick = () => { if (this.chosen !== t.key) this.act({ theme: t.key }); }; return b; });
  }

  card(box, name, colors) {
    const b = make('button', box);
    make('i', b).style.background = colors ? swatch(colors) : 'none';
    make('span', b, { textContent: name });
    return b;
  }

  // The theme of a minigame: its own, or Neon for one that names none (as in look.js).
  themeOf(m) { return this.themes.find(t => t.key === m.theme) || this.themes.find(t => t.key === 'neon'); }

  // now: {mode, option, walls, clutter, aim, calls, theme}; modes: from the core. A room of an older version doesn't tell the extras.
  show(modes, now) {
    if (this.built !== modes) {
      this.built = modes;
      const at = this.list.scrollLeft;
      this.list.textContent = '';
      this.buttons = modes.map(m => { const t = this.themeOf(m), b = this.card(this.list, m.name + (m.trial ? ' (trial)' : ''), t && t.colors); b.dataset.mode = m.mode; b.onclick = () => { if (this.mode !== m.mode) this.act({ mode: m.mode, option: 0 }); }; return b; });
      this.list.scrollLeft = at;
    }
    const about = modes.find(m => m.mode === now.mode), chosen = this.themes.find(t => t.key === now.theme);
    this.mode = now.mode; this.option = now.option; this.chosen = chosen ? chosen.key : '';
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(modes[i].mode === now.mode)));
    // Shown for the first time, or changed: the chosen card is in sight.
    if (this.list.clientWidth && this.shown !== now.mode) { this.shown = now.mode; this.middle(this.list); }
    text(this.help, about ? formOf(about, now.option).help : '');
    if (this.of !== about) {
      this.of = about;
      this.options.querySelectorAll('[data-option]').forEach(b => b.remove());
      // Tapped again it is off. Where the game without an option has a name of its own, that is one of them.
      const { first } = about ? pageOf(about.key) : {};
      for (const [i, name] of [first, ...(about ? about.options || [] : [])].entries()) if (name) { const b = Object.assign(document.createElement('button'), { textContent: name, onclick: () => { const { only } = pageOf(about.key); if (only && only(still())) return; this.act({ option: this.option === i ? 0 : i }); } }); b.dataset.option = i; this.theme.before(b); }
    }
    // Some play only one of them here.
    const { only } = about ? pageOf(about.key) : {}, one = only && only(still());
    for (const b of this.options.querySelectorAll('[data-option]')) { const i = +b.dataset.option; b.hidden = one !== undefined && i !== one; b.setAttribute('aria-pressed', String((one ?? now.option) === i)); }
    for (const b of this.extras) { const k = b.dataset.extra; b.hidden = !(k in now) || !about || !(formOf(about, now.option).extras || []).includes(k); b.setAttribute('aria-pressed', String(!!now[k])); }
    const t = chosen || (about && this.themeOf(about));
    text(this.theme, `Theme: ${t ? t.name : '…'}`);
    if (this.lookButtons) this.lookButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === this.chosen)));
  }
}

// The play area: its sides X and Y, each on its own, the scale of the game, how it is turned; and for the chosen minigame alone,
// whether it lies there in its own shape or fills it.
const snapped = v => { const n = Math.round(v / 45) * 45; return Math.abs(v - n) <= 3 ? n : v; };
const PERCENT = { min: LEAST_SCALE * 100, max: MOST_SCALE * 100, step: 5 };
export class Sizes {
  // fits(now): [how the minigame lies there (game.js), the scale that the core uses, which is another one where too little or too
  // much would fit, the minigame's name];
  // done(): the panel may close.
  constructor(box, id, act, fits, done) {
    this.fits = fits; this.movedAt = -9999;
    this.words = make('p', box, { id: id + 'Words' });
    const slider = (key, word, limits, k = 1, fine = v => v) => {
      const label = make('label', box, { className: 'slide' }), name = make('span', label, { textContent: word }), input = make('input', label, { type: 'range', ...limits, id: id + word }), b = make('b', label);
      name.className = 'name';
      input.oninput = () => { this.moved = key; this.movedAt = performance.now(); const v = fine(+input.value); if (v !== +input.value) input.value = v; act({ [key]: v * k }); };
      return { key, b, input, k };
    };
    const cm = { min: LEAST, max: MOST, step: 1 };
    this.sliders = [slider('x_cm', 'X', cm), slider('y_cm', 'Y', cm), slider('scale', 'Scale', PERCENT, 0.01), slider('rotation', 'Turn', { min: 0, max: 360, step: 1 }, 1, snapped)];
    const row = group(box, 'modes', 'Shape of this minigame');
    this.fills = [[OWN, 'Own shape', 'Shape'], [ROUND, 'Round', 'Round'], [SQUARE, 'Square', 'Square']].map(([fill, word, name]) => { const b = make('button', row, { textContent: word, id: id + name, onclick: () => act({ fill }) }); b.fill = fill; return b; });
    this.own = make('button', row, { textContent: 'Usual size', id: id + 'Own', onclick: () => act({ own_size: true }) });
    make('button', row, { textContent: 'Done', id: id + 'Done', className: 'main', onclick: done });
  }

  // Which side is being dragged, for the lines in the arena.
  get dragged() { return performance.now() - this.movedAt < 1200 ? this.moved : ''; }

  // now: as in sides.js, with mode and fill
  show(now) {
    const [fit, scale, name] = this.fits(now);
    text(this.words, `Play area ${Math.round(now.x_cm)} x ${Math.round(now.y_cm)} cm${fit && differs(now, fit) ? `, ${name} ${arenaOf(now, fit)}` : ''}`);
    for (const { key, b, input, k } of this.sliders) {
      const v = Math.round((now[key] || 0) / k), used = key === 'scale' ? Math.round((scale || now.scale) * 100) : v;
      text(b, key === 'scale' ? `${used}%${used < v - 1 ? ' max' : used > v + 1 ? ' min' : ''}` : key === 'rotation' ? v + '°' : v + ' cm');
      b.classList.toggle('limited', Math.abs(used - v) > 1);
      if (Math.abs(+input.value - v) >= input.step) input.value = v;
    }
    for (const b of this.fills) b.setAttribute('aria-pressed', String((now.fill || OWN) === b.fill));
    this.own.disabled = !!now.own_size && !now.rotation && now.scale === 1;
  }
}
