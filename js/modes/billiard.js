// Billiards: what only this minigame says, draws and steers. The marbles, the pockets and the cue are drawn for all.
import { COLORS, wordCss } from '../skins.js';
import { frame } from './billiard-frame.js';
import { snooker } from './billiard-snooker.js';
import { HEAD, EACH, SLOTS, THINGS, THING, LOOSE, PLAY, TURN } from '../game.js';

const POTTED = 10, WHITE_IN = 11, AGAIN = 12, LATE = 13, CUE = 14, ALL = 12;
const WHITE = [1, 1, 1], AMBER = [1, 0.72, 0.15], PINK = [1, 0.2, 0.55];
const HURRY = 5; // seconds left, from when on they are shown large
const SPIN = 1.7; // radians a second with the thumb all the way to the side
const BACK = 3, HIGH = 2; // without AR: where the phone counts as being, behind the white marble and above it

const some = slot => slot >= 0 && slot < SLOTS;
const make = (tag, box, className, text) => { const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };
const real = option => (option >= 2 ? snooker : frame); // the games for two sides
const mayStrike = (g, slot) => g[HEAD + slot * EACH + 7] > 0;
// The white marble's state is 0 in the core.
const whiteOf = g => { for (let i = 0, s = THINGS + 1; i < g[THINGS]; i++, s += THING) if (g[s] === LOOSE && g[s + 1] === 0 && g[s + 3] > 0) return [g[s + 2], g[s + 4]]; return null; };

export const billiard = {
  key: 'billiard',
  you: ' Look over the white marble at your target, hold Strike, let go.',
  button: 'Strike',
  aims: true,
  first: 'Points',

  // Without AR, on a wide screen, the table lies across it.
  heading: () => (window.innerWidth > window.innerHeight ? Math.PI / 2 : 0),

  // Without AR the thumb turns the cue: the phone counts as standing behind the white marble, looking over it.
  // In the games with the white marble in hand it moves that first, to all sides.
  stick(option, still) { this.option = option; return still ? (option ? 'all' : 'sideways') : ''; },
  walks(spot, g, me, thumb, ms, way, told) {
    const white = whiteOf(g);
    if (!white) return this.stood || spot;
    if (g[11] && told[0] === 1 && g[15] === me) { this.turned = -1; return this.stood = frame.walks(spot, white, ms, way, me); }
    frame.putDown();
    const [x, z] = white, turn = g[15];
    // Each turn begins towards the middle of the table.
    if (turn !== this.turned) { this.turned = turn; if (turn === me || this.angle === undefined) this.angle = Math.hypot(x, z) > 0.2 ? Math.atan2(-z, -x) : this.angle ?? -Math.PI / 2; }
    // Little by little near the middle of the stick, for the last degree.
    this.angle += Math.sign(thumb) * thumb * thumb * SPIN * Math.min(ms, 100) / 1000;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return this.stood = [x - c * BACK, HIGH, z - s * BACK, c * BACK, -HIGH, s * BACK, ...spot.slice(6)];
  },

  says(e, me, name, g) {
    if (g[11]) return real(g[11]).says(e, me, name);
    const mine = e.slot === me;
    if (e.kind === LATE) this.first = mine ? 'Too late. ' : `${name(e.slot)} was too late. `; // said together with whose turn it is
    if (e.kind === AGAIN) this.again = true;
    if (e.kind === WHITE_IN) return { text: 'White potted: −1', ms: 1500, buzz: mine ? [90, 50, 90] : 0 };
    if (e.kind === POTTED) return { text: `+${e.other}`, ms: 900, buzz: mine ? 40 : 0 };
    if (e.kind !== TURN) return null;
    const { first = '', again } = this;
    this.first = ''; this.again = false;
    return { text: first + (again ? (mine ? 'You shoot again' : `${name(e.slot)} shoots again`) : mine ? 'Your turn' : `${name(e.slot)}’s turn`), ms: first ? 2000 : 1300, buzz: mine ? [60, 40, 60] : 0 };
  },

  // A marble in a pocket: a ring in the colour of who potted it.
  leaves(e, leave, color) {
    if (e.kind !== POTTED && e.kind !== WHITE_IN) return;
    const { x, z } = e, own = e.kind === POTTED ? COLORS[color(e.slot)] || WHITE : WHITE;
    leave(700, (k, mark) => mark(x, 0.02, z, 0.12 + 0.22 * k, own, 1 - k, 1, 0.75));
  },

  picks: said => (said.g[11] ? real(said.g[11]).picks(said) : null),

  tells(said) {
    const { g, me, phase, names, still } = said;
    if (g[11]) return real(g[11]).tells(said);
    const turn = g[15], left = Math.ceil(g[12]);
    if (phase !== PLAY || !some(turn) || !mayStrike(g, turn)) return null;
    if (turn !== me) return { small: `${names[turn]} shoots` };
    return { small: still ? 'Your turn: turn the cue, hold Strike, let go.' : 'Your turn: walk around, look over the white marble, hold Strike.', big: left <= HURRY ? String(left) : '' };
  },

  // In place of the lives: a line for each player with the points, one's own first.
  board(box, said) {
    const { g, me, names, colors, scores, phase } = said;
    if (g[11]) { const game = real(g[11]); game.board(box, said); (game === frame ? snooker : frame).shown = ''; return; }
    frame.shown = snooker.shown = '';
    const turn = phase === PLAY ? g[15] : -1, left = Math.ceil(g[12]), rows = [];
    let rest = 0;
    for (let i = 0, s = THINGS + 1; i < g[THINGS]; i++, s += THING) if (g[s] === LOOSE && g[s + 1] > 0 && g[s + 3] > 0) rest++;
    for (let i = 0; i < SLOTS; i++) if (g[HEAD + i * EACH]) rows.push({ i, points: Math.floor(scores[i] + 0.001) });
    rows.sort((a, b) => (b.i === me) - (a.i === me));
    const may = some(turn) && mayStrike(g, turn), key = JSON.stringify([rest, turn, may && left, rows, names, colors]);
    if (key === this.shown && box.firstChild) return;
    this.shown = key;
    box.textContent = '';
    box.classList.toggle('many', rows.length > 3);
    make('small', box, 'end', rest === 1 ? '1 marble left' : `${rest} marbles left`);
    for (const { i, points } of rows) {
      const row = make('div', box, 'side' + (i === turn ? ' turn' : '')), who = make('b', make('span', row, 'who'), '', i === me ? 'You' : names[i]);
      who.dir = 'auto'; who.style.color = wordCss(colors[i]);
      if (i === turn && may) make('b', row, 'time', `${left} s`);
      make('b', row, 'points', String(points)).setAttribute('aria-label', `${points} of ${ALL} points`);
    }
  },

  // The power as a clock around the white marble, the line where the host wants it, and whose turn it is as a ring.
  marks(scene, mark) {
    if (scene.told) real(this.option).marks(scene, mark);
    const { hand } = scene, cue = scene.things.find(t => t.kind === CUE), white = scene.things.find(t => t.kind === LOOSE && t.state === 0 && t.y > 0);
    if (cue && white) mark(white.x, 0.008, white.z, white.hx * 1.8, COLORS[scene.colors[cue.owner]] || WHITE, 1, 1, 0.72);
    if (!hand || !white) return;
    const { power, falls, dots } = hand, r = white.hx;
    for (let i = 0, n = dots.length / 3; i < n; i++) mark(dots[i * 3], dots[i * 3 + 1], dots[i * 3 + 2], r * (i === n - 1 ? 0.4 : 0.24), WHITE, 0.9, 12);
    if (power > 0) mark(white.x, white.y, white.z, r * 1.9, falls ? PINK : power > 0.97 ? WHITE : AMBER, 1, 11, power);
  },
};
