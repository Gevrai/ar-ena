// Ringer: what only this minigame says and draws. The marbles and the shooting itself are drawn for all.
import { COLORS, wordCss } from '../skins.js';
import { HEAD, EACH, SLOTS, LOOSE, PLAY, TURN } from '../game.js';

const OUT = 10, AGAIN = 11, LATE = 12, ALL = 13;
const WHITE = [1, 1, 1];
const HURRY = 5; // seconds left, from when on they are shown large

const some = slot => slot >= 0 && slot < SLOTS;
const make = (tag, box, className, text) => { const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };
const inHand = (g, slot) => g[HEAD + slot * EACH + 7] > 0;

export const ringer = {
  key: 'ringer',
  you: ' Aim with the phone, hold Throw and let go. The first shot of a round never gives another one.',

  says(e, me, name) {
    const mine = e.slot === me;
    if (e.kind === LATE) this.first = mine ? 'Too late. ' : `${name(e.slot)} was too late. `; // said together with whose turn it is
    if (e.kind === AGAIN) this.again = true;
    if (e.kind === OUT && some(e.slot)) return { text: mine ? `+${e.other}` : '', ms: 900, buzz: mine ? 40 : 0 };
    if (e.kind !== TURN) return null;
    const { first = '', again } = this;
    this.first = ''; this.again = false;
    return { text: first + (again ? (mine ? 'You shoot again' : `${name(e.slot)} shoots again`) : mine ? 'Your turn' : `${name(e.slot)}’s turn`), ms: first ? 2000 : 1300, buzz: mine ? [60, 40, 60] : 0 };
  },

  // A marble that is won: a ring in the winner's colour where it left.
  leaves(e, leave, color) {
    if (e.kind !== OUT) return;
    const { x, z } = e, own = COLORS[color(e.slot)] || WHITE;
    leave(700, (k, mark) => mark(x, 0.02, z, 0.08 + 0.22 * k, own, 1 - k, 1, 0.75));
  },

  tells({ g, me, phase, names, clear }) {
    const turn = g[15], left = Math.ceil(g[12]);
    if (phase !== PLAY || !some(turn) || !inHand(g, turn)) return null;
    if (turn !== me) return { small: `${names[turn]} shoots` };
    return { small: clear >= 0 ? 'Your turn: aim, hold Throw, let go.' : 'Step back from the arena.', warn: clear < 0, big: left <= HURRY ? String(left) : '' };
  },

  // In place of the lives: a line for each player with the marbles won, one's own first.
  board(box, { g, me, names, colors, scores, phase }) {
    const turn = phase === PLAY ? g[15] : -1, left = Math.ceil(g[12]), rows = [];
    for (let i = 0; i < SLOTS; i++) if (g[HEAD + i * EACH]) rows.push({ i, won: Math.floor(scores[i] + 0.001) });
    rows.sort((a, b) => (b.i === me) - (a.i === me));
    const rest = ALL - rows.reduce((n, r) => n + r.won, 0), key = JSON.stringify([rest, turn, left, rows, names, colors]);
    if (key === this.shown && box.firstChild) return;
    this.shown = key;
    box.textContent = '';
    box.classList.toggle('many', rows.length > 3);
    make('small', box, 'end', rest === 1 ? '1 marble left' : `${rest} marbles left`);
    for (const { i, won } of rows) {
      const row = make('div', box, 'side' + (i === turn ? ' turn' : '')), who = make('b', make('span', row, 'who'), '', i === me ? 'You' : names[i]);
      who.dir = 'auto'; who.style.color = wordCss(colors[i]);
      if (i === turn && inHand(g, i)) make('b', row, 'time', `${left} s`);
      make('b', row, 'points', String(won)).setAttribute('aria-label', `${won} marbles won`);
    }
  },

  // Whose turn it is: a ring around the marble that was shot.
  marks(scene, mark) {
    for (const t of scene.things) if (t.kind === LOOSE && some(t.owner) && scene.phase === PLAY && t.y < scene.floor(t.x, t.z) + t.hx * 1.5) mark(t.x, scene.floor(t.x, t.z) + 0.008, t.z, t.hx * 1.8, COLORS[scene.colors[t.owner]] || WHITE, 1, 1, 0.72);
  },
};
