// Petanque: what only this minigame says and draws. The line, the balls, the mark over the closest one and the throwing
// itself are drawn for all.
import { COLORS, wordCss } from '../skins.js';
import { HEAD, EACH, SLOTS, THINGS, THING, LOOSE, MARK, WALL, COUNTDOWN, PLAY, TURN, ROUND } from '../game.js';

const CLOSEST = 10, POINTS = 11, HIT = 12, LOST = 13;
const GOLD = [1, 0.8, 0.25], WHITE = [1, 1, 1], RED = [1, 0.15, 0.12], DARK = [0.03, 0.04, 0.09];
const HURRY = 5; // seconds left, from when on they are shown large

const some = slot => slot >= 0 && slot < SLOTS;
const sideOf = (teams, slot) => (teams && teams[slot] ? -teams[slot] : slot);
const make = (tag, box, className, text) => { const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };

// The balls on the court from the closest on: [{slot, side, lead (the first of its side, whose colour stands for all), x, y, z, r, far (between the surfaces)}], and the target or null.
// scoring: so many of them would count now.
export const court = (list, teams) => {
  const target = list.find(b => !some(b.slot)) || null, balls = list.filter(b => some(b.slot));
  for (const b of balls) { b.side = sideOf(teams, b.slot); b.lead = b.side < 0 ? teams.indexOf(-b.side) : b.slot; b.far = target ? Math.max(0, Math.hypot(b.x - target.x, b.z - target.z) - b.r - target.r) : 0; }
  balls.sort((a, b) => a.far - b.far);
  const other = balls.findIndex(b => b.side !== balls[0].side);
  return { target, balls, scoring: other < 0 ? balls.length : other };
};
const things = g => { const l = []; for (let i = 0, s = THINGS + 1; i < g[THINGS]; i++, s += THING) l.push({ kind: g[s], state: g[s + 1], slot: g[s + 8], x: g[s + 2], y: g[s + 3], z: g[s + 4], r: g[s + 5] }); return l; };
const lineOf = list => list.find(t => t.kind === WALL && t.state === 1);

export const petanque = {
  key: 'petanque',
  you: ' Aim with the phone, hold Throw and let go.',

  // How far behind the line a place is, below 0 in front of it. Only there one may throw (petanque_may_stand in the core).
  stands(g, x, z) { const line = lineOf(things(g)); return line ? (line.z < 0 ? line.z - z : z - line.z) : Infinity; },

  // Without AR: seen from where one throws.
  heading(g) { const line = lineOf(things(g)); return line && line.z < 0 ? Math.PI : 0; },

  says(e, me, name, g) {
    if (e.kind === CLOSEST) this.first = e.slot === me ? 'You are closest. ' : `${name(e.slot)} is closest. `; // said together with whose turn it is
    if (e.kind === LOST) this.first = e.slot === me ? 'Too late, one ball lost. ' : `${name(e.slot)} was too late. `;
    if (e.kind === HIT) return some(e.slot) ? { text: e.slot === me ? 'You moved the target!' : `${name(e.slot)} moved the target`, ms: 900, buzz: 30 } : null;
    if (e.kind === POINTS) this.points = Math.round(e.strength);
    if (e.kind === TURN) { const { first } = this; this.first = ''; return { text: (first || '') + (e.slot === me ? 'Your turn' : `${name(e.slot)}’s turn`), ms: first ? 2000 : 1300, buzz: e.slot === me ? [60, 40, 60] : 0 }; }
    if (e.kind === ROUND) { this.first = ''; return { text: some(e.slot) && this.points ? `${name(e.slot)}: ${this.points} ${this.points === 1 ? 'point' : 'points'}` : 'No points', ms: 4000 }; }
    return null;
  },

  tells({ g, me, phase, names, clear }) {
    const turn = g[15], hand = some(turn) && g[HEAD + turn * EACH + 7] > 0, left = Math.ceil(g[12]);
    if (phase === COUNTDOWN && g[13] > 1) return { small: 'Now from the other end of the court.' };
    if (phase !== PLAY || !hand) return null;
    if (turn !== me) return { small: `${names[turn]} throws` };
    const line = lineOf(things(g));
    return { small: clear >= 0 ? 'Your turn: aim, hold Throw, let go.' : line && clear < -Math.abs(line.z) ? 'Walk to the other end, behind the white line.' : 'Step back behind the white line.', warn: clear < 0, big: left <= HURRY ? String(left) : '' };
  },

  // In place of the lives: a line for each side with its points, its balls left, and who is closest by how much.
  board(box, { g, me, names, colors, scores, teams, metres, phase, about }) {
    const all = things(g), { balls, scoring } = court(all.filter(t => t.kind === LOOSE), teams), turn = phase === PLAY ? g[15] : -1, sides = new Map();
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, side = sideOf(teams, i);
      if (!g[s]) continue;
      if (!sides.has(side)) sides.set(side, { slots: [], points: 0, left: g[s + 8] });
      const o = sides.get(side);
      o.slots.push(i); o.points += Math.floor(scores[i] + 0.001); o.left -= g[s + 9];
    }
    const near = all.some(t => t.kind === MARK) ? balls[0] : null, gap = near ? near.far * metres * 100 : 0;
    const rows = [...sides].map(([side, o]) => ({ ...o, side, turn: o.slots.includes(turn), best: !!near && near.side === side })), mine = sideOf(teams, me);
    rows.sort((a, b) => (b.side === mine) - (a.side === mine));
    const title = g[14] > about.rounds ? 'Extra end' : `End ${Math.max(1, g[13])} of ${g[14]}`, goal = Math.round(scores[SLOTS]), far = gap < 9.95 ? gap.toFixed(1) : String(Math.round(gap)), left = Math.ceil(g[12]);
    const key = JSON.stringify([title, goal, turn, left, near && far, scoring, rows, names, colors]);
    if (key === this.shown && box.firstChild) return;
    this.shown = key;
    box.textContent = '';
    box.classList.toggle('many', rows.length > 3);
    make('small', box, 'end', `${title}, ${goal} points win`);
    for (const r of rows) {
      const row = make('div', box, 'side' + (r.turn ? ' turn' : '') + (r.best ? ' best' : '')), who = make('span', row, 'who');
      // In a team who throws comes first, the others dimmed.
      [...r.slots].sort((a, b) => (b === turn) - (a === turn) || (b === me) - (a === me)).forEach((i, k) => { if (k) who.append(' + '); const e = make('b', who, r.turn && i !== turn ? 'rest' : '', i === me ? 'You' : names[i]); e.dir = 'auto'; e.style.color = wordCss(colors[i]); });
      if (r.turn) make('b', row, 'time', `${left} s`);
      const dots = make('span', row, 'dots', r.left > 6 ? `${r.left} ` : ''), color = wordCss(colors[r.slots[0]]);
      dots.setAttribute('aria-label', `${r.left} balls left`);
      for (let k = 0; k < (r.left > 6 ? 1 : r.left); k++) make('i', dots, '').style.background = color;
      if (r.best) make('span', row, 'near', `${far} cm${phase === PLAY ? `, +${scoring}` : ''}`);
      make('b', row, 'points', String(r.points));
    }
  },

  marks(scene, mark) {
    const { g, me, now, teams } = scene, list = scene.things, floor = (x, z) => scene.floor(x, z) + 0.008, turn = scene.phase === PLAY ? g[15] : -1;
    const { target, balls, scoring } = court(list.filter(t => t.kind === LOOSE).map(t => ({ slot: t.owner, x: t.x, y: t.y, z: t.z, r: t.hx })), teams), best = list.some(t => t.kind === MARK) && balls[0];
    if (target) {
      const { x, z, r } = target;
      mark(x, floor(x, z), z, r * (2.6 + 0.3 * Math.sin(now * 0.005)), DARK, 0.6, 1, 0.55);
      mark(x, floor(x, z) + 0.002, z, r * (2.4 + 0.3 * Math.sin(now * 0.005)), GOLD, 1, 1, 0.65);
      mark(x, target.y + r * (3.2 + 0.4 * Math.sin(now * 0.005)), z, r * 1.3, GOLD, 1, 6);
      // As far as the closest one: what lies inside this ring is better.
      if (best) { const far = best.far + best.r + r; mark(x, floor(x, z) + 0.001, z, far, COLORS[scene.colors[best.lead]] || WHITE, 0.85, 1, Math.max(0, 1 - 0.022 / far)); }
    }
    // From above the pattern is small, so each ball lies in a ring of its colour; those that count now also in a white one.
    balls.forEach((b, i) => {
      if (b.y > scene.floor(b.x, b.z) + b.r * 1.5) return;
      if (best && i < scoring) mark(b.x, floor(b.x, b.z) + 0.003, b.z, b.r * (2.25 + 0.15 * Math.sin(now * 0.006)), WHITE, 0.95, 1, 0.86);
      mark(b.x, floor(b.x, b.z) + 0.004, b.z, b.r * 1.8, COLORS[scene.colors[b.lead]] || WHITE, 1, 1, 0.72);
    });
    // Whose turn it is sees where to stand: dots run to the line, red as long as one is in front of it.
    const line = list.find(t => t.kind === WALL && t.state === 1);
    if (!line || turn !== me || !(g[HEAD + me * EACH + 7] > 0)) return;
    const out = Math.sign(line.z), eye = scene.eye, front = !!eye && this.stands(g, eye[0], eye[2]) < 0, color = front ? RED : COLORS[scene.colors[me]] || WHITE;
    for (let k = 0; k < 4; k++) for (const x of [-0.6 * line.hx, 0, 0.6 * line.hx]) { const s = (k + 1 - now * 0.0012 % 1) * 0.16, z = line.z + out * s * (front ? -1 : 1); mark(x, floor(x, z), z, 0.035, color, 1 - s / 0.64, 3); }
    if (front) for (let i = 0; i < 15; i++) { const x = (i - 7) / 7.5 * line.hx; mark(x, floor(x, line.z) + 0.004, line.z, 0.045, RED, 0.6 + 0.4 * Math.sin(now * 0.01), 3); }
  },
};
