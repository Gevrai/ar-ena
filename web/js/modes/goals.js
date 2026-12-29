// Goals: what only this minigame says and draws, and how phone and thumb steer the paddle. Goals, paddles, floor and balls are
// drawn for all.
import { COLORS } from '../skins.js';
import { HEAD, EACH, SLOTS, THINGS, THING, LOOSE, COUNTDOWN, PLAY, STRIKE } from '../game.js';

const GOAL = 9, PADDLE = 10, SCORED = 10, SAVED = 11, THUMB = 1;
const WHITE = [1, 1, 1], AMBER = [1, 0.7, 0.1], RED = [1, 0.15, 0.1], GOLD = [1, 0.85, 0.3];
const BEST = 0.99; // a hit this well timed
const SOON = 1.3; // seconds before a ball arrives from when on it is marked

const own = (g, me, kind) => { for (let i = 0, s = THINGS + 1; i < g[THINGS]; i++, s += THING) if (g[s] === kind && g[s + 8] === me) return s; return -1; };

export const goals = {
  key: 'goals',
  you: ' Yours is the one under the arrow.',
  first: 'Phone', // what it is called when no option is chosen
  // The phone's movement steers: its place goes with every picture, in units of so many metres. The core lets the paddle go
  // from the middle to an end over 1 unit (GOALS_REACH), so it is 15 cm on an arena of any size, and about as much forward brings
  // it all the way out.
  steers: 0.15,
  // Without AR nobody knows where the phone is.
  only: still => (still ? THUMB : undefined),
  stick: (option, still) => (option === THUMB || still ? 'all' : ''),

  // The thumb to the right moves the paddle to the right on the screen, from every side of the table. right: that direction on
  // the table, and up away from who stands behind the goal: out of it. Seen along the goal line there is no right, and the last one stays.
  steer(x, y, right, g, me) {
    const s = own(g, me, PADDLE);
    if (s < 0) return [0, 0];
    const c = Math.cos(g[s + 11]), n = Math.sin(g[s + 11]), k = c * right[0] + n * right[1];
    if (Math.abs(k) > 0.15 || !this.way) this.way = k < 0 ? -1 : 1;
    return [(c * x + n * y) * this.way, (n * x - c * y) * this.way];
  },

  // Without AR: seen from behind the own goal.
  heading(g, me) { const s = own(g, me, GOAL); return s >= 0 && g[s + 4] < 0 ? Math.PI : 0; },

  says(e, me, name, g) {
    // Felt at once, by its strength; the save that the server tells of later isn't felt again.
    if (e.kind === STRIKE && e.slot === me) { this.struck = e.tick; return { text: e.strength > BEST ? 'Perfect!' : '', ms: 600, buzz: Math.round(15 + 45 * e.strength) }; }
    if (e.kind === SAVED && e.slot === me && Math.abs(e.tick - this.struck) < 20) return null;
    if (e.kind === SAVED && e.slot === me) return { buzz: Math.round(15 + 25 * e.strength) };
    if (e.kind !== SCORED) return null;
    const left = g[HEAD + me * EACH + 2];
    if (e.slot === me) return { text: left > 1 ? `Goal! ${left} lives left` : left === 1 ? 'Goal! Last life' : 'Goal!', ms: 1300, buzz: [90, 50, 160] };
    return { text: e.other === me ? 'You scored!' : `Goal against ${name(e.slot)}`, ms: 1100, buzz: 40 };
  },

  tells({ g, phase, still, lost }) {
    const thumb = this.stick(g[11], still);
    if (phase === COUNTDOWN) return { small: `Yours are the paddle under the arrow and the goal behind it. ${thumb ? 'Slide your thumb to the left and right, hold it forward to come out.' : 'Move the whole phone: the paddle follows to the sides, and forward out of the goal.'} Press Hit just when the ball touches it.` };
    return phase === PLAY && !thumb && lost ? { small: 'Look at the tracker: your paddle waits.', warn: true } : null;
  },

  leaves(e, leave, color) {
    const { x, y, z } = e, c = e.slot >= 0 && e.slot < SLOTS ? COLORS[color(e.slot)] : WHITE;
    if (e.kind === SAVED) leave(320, (k, mark) => mark(x, y, z, 0.14 + 0.2 * k, c, 1 - k, 5));
    // The paddle flashes by the strength of the hit, for as long as it is seen, and the best one throws sparks.
    if (e.kind === STRIKE) leave(e.strength > BEST ? 520 : 200 + 180 * e.strength, (k, mark, scene) => {
      const p = scene.things.find(t => t.kind === PADDLE && t.owner === e.slot), best = e.strength > BEST, n = 7;
      if (p) for (let i = 0; i < n; i++) { const a = p.hx * (2 * i / (n - 1) - 1) * 0.92, X = p.x + Math.cos(p.extra) * a, Z = p.z + Math.sin(p.extra) * a; mark(X, scene.floor(X, Z) + p.hy * 2, Z, 0.05 + 0.13 * e.strength, best ? WHITE : c, (0.35 + 0.65 * e.strength) * (1 - k), 5); }
      mark(x, y, z, 0.12 + (0.12 + 0.3 * e.strength) * k, WHITE, e.strength * (1 - k), 4);
      if (!best) return;
      const into = z > 0 ? -1 : 1, out = 1 - (1 - k) ** 2;
      for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.33, far = (0.28 + 0.12 * (i % 3)) * out; mark(x + Math.sin(a) * far, y + 0.3 * k * (1 - k) + 0.03 * (i % 2), z + into * Math.cos(a) * far, 0.05 * (1 - 0.6 * k), i % 2 ? GOLD : WHITE, 1 - k, 5); }
    });
    if (e.kind === SCORED) leave(900, (k, mark, scene) => {
      const out = 1 - (1 - k) ** 3, Y = scene.floor(x, z);
      mark(x, Y + 0.1, z, 0.25 + 0.7 * k, RED, 1 - k, 4);
      for (let i = 0; i < 12; i++) { const a = i * 0.5236; mark(x + Math.cos(a) * 0.6 * out, Y + 0.1 + 0.9 * k * (1 - k), z + Math.sin(a) * 0.6 * out, 0.08 * (1 - 0.6 * k), i % 2 ? c : WHITE, 1 - k, 5); }
    });
  },

  // The own goal's line glows in the own colour. A ball on its way there is marked, and the line flashes with it.
  marks(scene, mark) {
    const { now, me } = scene, goal = scene.things.find(t => t.kind === GOAL && t.owner === me), seen = this.seen || new Map(), next = new Map();
    this.seen = next;
    if (!goal) return;
    const s = Math.sign(goal.z), color = COLORS[scene.colors[me]] || WHITE;
    let near = 0;
    for (const t of scene.things) {
      if (t.kind !== LOOSE) continue;
      const old = seen.get(t.extra), dt = old ? (now - old.t) / 1000 : 0;
      // A picture's own movement is uneven: the speed is evened out.
      const speed = old && dt > 0 && dt < 0.3 ? old.speed + ((t.z - old.z) * s / dt - old.speed) * Math.min(1, dt * 15) : old && dt === 0 ? old.speed : 0;
      next.set(t.extra, { z: t.z, t: now, speed });
      const time = speed > 0.15 ? (goal.z - t.z) * s / speed : Infinity;
      if (!(time < SOON)) continue;
      const k = 1 - Math.max(0, time) / SOON, y = scene.floor(t.x, t.z), c = k > 0.5 ? RED : AMBER;
      near = Math.max(near, k);
      mark(t.x, y + 0.01, t.z, t.hx * (2.8 - 0.9 * k), c, 0.5 + 0.5 * k, 1, 0.75);
      mark(t.x, t.y, t.z, t.hx * (2 + k), c, 0.4 + 0.5 * k, 4);
    }
    const flash = near > 0.35 && now % 240 < 120, n = 15;
    for (let i = 0; i < n; i++) { const x = goal.x + goal.hx * (2 * i / (n - 1) - 1) * 0.94, z = goal.z - s * 0.08; mark(x, scene.floor(x, z) + 0.008, z, 0.02 * (1 + near), flash ? WHITE : color, 0.95, 3); }
  },
};
