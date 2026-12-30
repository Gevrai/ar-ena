// The real games on the billiards table (options from 1 on): what they say, draw and steer. Two sides, a shot clock, the white
// marble in hand, a called pocket and choices are in game/core/billiard_frame.blood, the rules of 8-ball in billiard_pool.blood.
import { wordCss } from '../skins.js';
import { HEAD, EACH, SLOTS, THINGS, THING, LOOSE, BOARDS, PLAY, OVER, TURN } from '../game.js';

const POTTED = 10, WHITE_IN = 11, FOULED = 14, TAKES = 15, ASKS = 16, RACKED = 17, STUCK = 18, POCKET = 13;
const AIM = 0, HAND = 1, ASK = 2, ROLLS = 3; // stages
const BEHIND = 2; // where the white marble may be put: behind the line
const WHITE = [1, 1, 1], AMBER = [1, 0.72, 0.15], DARK = [0.03, 0.04, 0.09];
const HURRY = 15, LAST = 5; // seconds left, from when on they are shown, and large
const SLIDES = 1.1; // units a second with the thumb all the way out

// The numbers of gm_told (`billiard_told`).
const read = t => ({ stage: t[0], question: t[1], side: t[2], group: t[3], left: [t[4], t[5]], ball: t[6], pocket: t[7], safe: t[8] > 0, reason: t[9], zone: t[10], breaks: t[11] > 0, won: t[12], dry: t[13], black: t[14] > 0, calls: t[15] > 0 });
const KIND = ['Full', 'Striped'];
// Why a shot was a foul, or lost the frame.
const WHY = ['', 'white potted', 'no marble hit', 'full one hit first', 'striped one hit first', 'black one hit first', 'no cushion after the hit', 'one behind the line hit first', 'time is up', 'weak break', 'black one too early', 'black one in the wrong pocket', 'black one with a foul'];
const fault = n => (n === 9 ? 'Weak break' : n > 9 ? `Lost: ${WHY[n]}` : `Foul: ${WHY[n]}`);
// The questions and their answers; the first counts when time runs out.
const ASKED = [null,
  { text: 'Weak break of the others', buttons: ['Play on', 'I break', 'They break again'] },
  { text: 'Black one potted at the break', buttons: ['Black back, go on', 'Break again'] },
  { text: 'White and black potted at the break', buttons: ['Black back, play on', 'I break'] }];

export const some = slot => slot >= 0 && slot < SLOTS;
export const make = (tag, box, className, text) => { const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };
const kindOf = (t, side) => (!t.group ? -1 : side === 1 ? t.group - 1 : 2 - t.group);

// The two sides with the slots of their players, one's own first.
export const sidesOf = (g, me, teams) => {
  const sides = [1, 2].map(side => ({ side, slots: [] })), mine = teams && teams[me] === 2 ? 2 : 1;
  for (let i = 0; i < SLOTS; i++) if (g[HEAD + i * EACH] && teams && teams[i]) sides[teams[i] - 1].slots.push(i);
  return sides.sort((a, b) => (b.side === mine) - (a.side === mine));
};
// Their names in a row of the board: whose shot it is comes first, the partners dimmed.
export const whoIn = (row, slots, { turn, me, names, colors }) => {
  const who = make('span', row, 'who');
  [...slots].sort((a, b) => (b === turn) - (a === turn) || (b === me) - (a === me)).forEach((i, k) => { if (k) who.append(' + '); const e = make('b', who, turn >= 0 && i !== turn ? 'rest' : '', i === me ? 'You' : names[i]); e.dir = 'auto'; e.style.color = wordCss(colors[i]); });
};

export const frame = {
  // In hand without AR the phone counts as being straight above the white marble, and the thumb moves it.
  walks(spot, white, ms, way, turn) {
    if (!this.at || this.of !== turn) { this.at = [...white]; this.of = turn; }
    for (const k of [0, 1]) this.at[k] = Math.max(-8, Math.min(8, this.at[k] + way[k] * SLIDES * Math.min(ms, 100) / 1000));
    // It is held where the marble can't follow, but not farther.
    const x = this.at[0] - white[0], z = this.at[1] - white[1], far = Math.hypot(x, z);
    if (far > 0.35) { this.at[0] = white[0] + x / far * 0.35; this.at[1] = white[1] + z / far * 0.35; }
    return [this.at[0], 3, this.at[1], 0, -1, 0, 0, 0, -1, spot[9]];
  },
  putDown() { this.at = null; },

  says(e, me, name) {
    const mine = e.slot === me, who = mine ? 'You' : some(e.slot) ? name(e.slot) : '';
    if (e.kind === FOULED) { this.first = fault(e.other); return { text: this.first, ms: 2600, buzz: mine ? [90, 50, 90] : 40 }; }
    if (e.kind === TAKES) { this.first = `${who}: ${KIND[e.other].toLowerCase()} marbles`; return { text: this.first, ms: 2200, buzz: 40 }; }
    if (e.kind === RACKED) return { text: e.other ? 'Stalemate: a new break' : 'A new break', ms: 2200 };
    if (e.kind === STUCK) return { text: 'Nothing falls: a new break soon', ms: 2600 };
    if (e.kind === POTTED) return { buzz: mine ? 40 : 0 };
    if (e.kind === WHITE_IN) return { buzz: mine ? [90, 50, 90] : 0 };
    if (e.kind === ASKS) return null;
    if (e.kind !== TURN) return null;
    const first = this.first ? this.first + '. ' : '';
    this.first = '';
    return { text: first + (mine ? 'Your turn' : `${name(e.slot)}’s turn`), ms: first ? 2800 : 1300, buzz: mine ? [60, 40, 60] : 0 };
  },

  tells({ g, me, phase, names, still, told }) {
    const turn = g[15], left = Math.ceil(g[12]);
    if (phase !== PLAY || !some(turn) || !told || told[0] === ROLLS) return null;
    const t = read(told), big = turn === me && left <= LAST ? String(left) : '';
    if (turn !== me) return { small: `${names[turn]} ${t.stage === ASK ? 'decides' : t.stage === HAND ? 'puts the white one down' : t.breaks ? 'breaks' : 'shoots'}` };
    if (t.stage === ASK) return { small: ASKED[t.question] ? ASKED[t.question].text : '', big };
    if (t.stage === HAND) return { small: `${still ? 'Move the white one with your thumb' : 'Look where the white one should lie'}${t.zone === BEHIND ? ', behind the line' : ''}.`, big };
    if (t.breaks) return { small: still ? 'Your break: turn the cue, hold Strike, let go.' : 'Your break: look over the white one, hold Strike.', big };
    if (t.safe) return { small: 'Safety: the others are on after this shot.', big };
    if (!t.ball) return { small: !t.calls ? '' : t.black ? 'Aim at the black one.' : t.group ? `Aim at a ${KIND[kindOf(t, t.side)].toLowerCase()} one.` : 'Aim at any but the black one.', big };
    return { small: t.black || t.ball === 8 ? 'Black one: only in the marked pocket it wins.' : 'Into the marked pocket.', big };
  },

  picks({ g, me, told }) {
    if (g[15] !== me || !told) return null;
    const t = read(told);
    if (t.stage === ASK && ASKED[t.question]) return { ask: true, buttons: ASKED[t.question].buttons.map((b, i) => [b, null, i === 0]) };
    if (t.stage === HAND) return { buttons: [['Put it here', null, true]] };
    if (t.stage !== AIM) return null;
    const list = [!t.breaks && t.ball && !t.safe ? ['Other pocket'] : null, t.breaks || !t.calls ? null : ['Safety', t.safe], t.zone ? ['Move white'] : null];
    return list.some(b => b) ? { buttons: list } : null;
  },

  // A line for each side: who, whose shot, full or striped, and what is left of them.
  board(box, { g, me, names, colors, teams, phase, told }) {
    if (!told) return;
    const t = read(told), turn = phase === PLAY ? g[15] : -1, left = Math.ceil(g[12]), sides = sidesOf(g, me, teams);
    const title = phase === OVER || t.won ? (t.reason ? fault(t.reason) : 'The frame is over') : t.dry ? `New break after ${t.dry} more ${t.dry === 1 ? 'shot' : 'shots'} without a pot` : t.reason ? fault(t.reason) : t.breaks ? 'Break' : !t.group ? 'Open table' : t.black ? 'On the black one' : '8-ball';
    const clock = some(turn) && t.stage !== ROLLS && left <= HURRY ? left : 0, key = JSON.stringify([title, turn, clock, sides, t.group, t.left, names, colors, t.won]);
    if (key === this.shown && box.firstChild) return;
    this.shown = key;
    box.textContent = '';
    box.classList.remove('many');
    make('small', box, 'end' + (t.reason ? ' foul' : ''), title);
    for (const { side, slots } of sides) {
      const now = slots.includes(turn), row = make('div', box, 'side low' + (now ? ' turn' : '')), kind = kindOf(t, side);
      whoIn(row, slots, { turn: now ? turn : -1, me, names, colors });
      if (now && clock) make('b', row, 'time', `${clock} s`);
      if (kind < 0) continue;
      const n = t.left[kind], dots = make('span', row, 'dots' + (kind ? ' striped' : ''), KIND[kind] + ' ');
      dots.setAttribute('aria-label', n ? `${KIND[kind]}, ${n} left` : `${KIND[kind]}, on the black one`);
      for (let k = 0; k < n; k++) make('i', dots, '');
      if (!n) make('i', dots, 'black');
    }
  },

  marks(scene, mark) {
    const { told, now, things: list } = scene;
    if (!told || scene.phase !== PLAY) return;
    const t = read(told), white = list.find(b => b.kind === LOOSE && b.state === 0 && b.y > 0), rail = list.find(b => b.kind === BOARDS), beat = Math.sin(now * 0.006);
    // The called pocket: a ring on the rail around it, and an arrowhead over it; the marble that is meant has a thin ring.
    const hole = list.find(b => b.kind === POCKET && b.state > 0), ball = hole && t.ball ? list.find(b => b.kind === LOOSE && b.state === 16 + t.ball && b.y > 0) : null;
    if (hole) {
      const high = rail ? rail.y + rail.hy + 0.012 : 0.02, black = hole.state === 2;
      mark(hole.x, high, hole.z, hole.corner * (1.75 + 0.1 * beat), DARK, 0.75, 1, 0.55);
      mark(hole.x, high + 0.003, hole.z, hole.corner * (1.65 + 0.1 * beat), black ? WHITE : AMBER, 1, 1, black ? 0.6 : 0.7);
      if (black) mark(hole.x, high + 0.006, hole.z, hole.corner * (1.3 + 0.1 * beat), AMBER, 1, 1, 0.8);
      mark(hole.x, high + hole.corner * (1.6 + 0.2 * beat), hole.z, hole.corner * 0.75, black ? WHITE : AMBER, 1, 6);
    }
    if (ball) mark(ball.x, 0.009, ball.z, ball.hx * 1.55, hole.state === 2 ? WHITE : AMBER, 1, 1, 0.78);
    if (!white || t.stage !== HAND) return;
    mark(white.x, 0.008, white.z, white.hx * (1.9 + 0.15 * beat), WHITE, 0.95, 1, 0.8);
    if (t.zone !== BEHIND || !rail) return;
    for (let i = 0; i < 25; i++) mark((i - 12) / 12.5 * rail.hx, 0.007, rail.hz / 2, 0.014, WHITE, 0.8, 3);
  },
};
