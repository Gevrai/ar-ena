// The panels where a minigame and the arena are chosen: in the lobby by the host, alone before a round, and the sizes also
// in the menu. Everything about the minigames comes from the core (gm_about). act(what) gets the same words as the room's
// wishes: {mode}, {option}, {length_cm, width_cm}, {corners}, {own_size: true}.
import { LEAST, MOST, withLength, withWidth } from './sides.js';

const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const make = (tag, box, more = {}) => { const e = Object.assign(document.createElement(tag), more); box.append(e); return e; };
const ROUND = 1, SQUARE = 0.1;

// The minigame and its option. id: in front of the ids of what is made here.
export class Minigames {
  constructor(box, id, act) {
    this.act = act; this.id = id;
    this.list = make('div', box, { className: 'modes' });
    this.list.setAttribute('role', 'group'); this.list.setAttribute('aria-label', 'Minigame');
    this.help = make('p', box, { className: 'quiet', id: id + 'Help' });
    this.options = make('div', box, { className: 'modes' });
    this.options.setAttribute('role', 'group'); this.options.setAttribute('aria-label', 'Variant');
    this.built = null; this.of = null;
  }

  // now: {mode, option}; modes: from the core.
  show(modes, now) {
    if (this.built !== modes) {
      this.built = modes;
      this.list.textContent = '';
      this.buttons = modes.map(m => { const b = make('button', this.list, { textContent: m.name + (m.trial ? ' (trial)' : '') }); b.dataset.mode = m.mode; b.onclick = () => { if (this.mode !== m.mode) this.act({ mode: m.mode, option: 0 }); }; return b; });
    }
    const about = modes.find(m => m.mode === now.mode);
    this.mode = now.mode; this.option = now.option;
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(modes[i].mode === now.mode)));
    text(this.help, about ? about.help : '');
    if (this.of !== about) {
      this.of = about;
      this.options.textContent = '';
      // Tapped again it is off.
      for (const [i, name] of (about ? about.options || [] : []).entries()) make('button', this.options, { textContent: name, onclick: () => this.act({ option: this.option === i + 1 ? 0 : i + 1 }) });
    }
    this.options.hidden = !this.options.children.length;
    [...this.options.children].forEach((b, i) => b.setAttribute('aria-pressed', String(now.option === i + 1)));
  }
}

// Length, width and corners.
export class Sizes {
  constructor(box, id, act) {
    this.sides = { length_cm: 24, width_cm: 24, corners: 1 };
    const slider = (name, word, by) => {
      const label = make('label', box, { textContent: word + ' ' }), b = make('b', label), input = make('input', label, { type: 'range', min: LEAST, max: MOST, step: 1, id: id + name });
      input.oninput = () => { const s = by(this.sides, +input.value); this.show({ ...this.sides, ...s, own_size: false }); act(s); };
      return { b, input };
    };
    this.long = slider('Length', 'Length', withLength); this.wide = slider('Width', 'Width', withWidth);
    const row = make('div', box, { className: 'modes' });
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Corners');
    this.corners = [[ROUND, 'Round'], [SQUARE, 'Square']].map(([corners, word]) => { const b = make('button', row, { textContent: word, id: id + word, onclick: () => { this.show({ ...this.sides, corners, own_size: false }); act({ corners }); } }); b.corners = corners; return b; });
    this.own = make('button', row, { textContent: 'Usual size', id: id + 'Own', onclick: () => act({ own_size: true }) });
  }

  // now: {length_cm, width_cm, corners, own_size}; locked: somebody else decides.
  show(now, locked = false) {
    this.sides = now;
    for (const [{ b, input }, cm] of [[this.long, now.length_cm], [this.wide, now.width_cm]]) {
      const whole = Math.round(cm);
      text(b, whole + ' cm');
      if (+input.value !== whole) input.value = whole;
      input.disabled = locked;
    }
    for (const b of this.corners) { b.disabled = locked; b.setAttribute('aria-pressed', String(Math.abs(now.corners - b.corners) < 0.01)); }
    this.own.disabled = locked || !!now.own_size;
  }
}
