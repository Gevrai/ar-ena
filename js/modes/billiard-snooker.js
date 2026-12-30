// Snooker (options 2 and 3 of Billiards): what it says, draws and steers beyond billiard-frame.js. The rules are in
// game/core/billiard_snooker.blood.
import { frame, make, some, sidesOf, whoIn } from './billiard-frame.js';
import { LOOSE, BOARDS, PLAY, OVER, TURN } from '../game.js';

const SCORED = 19, FAULTY = 20, EVEN = 21; // events
const AIM = 0, HAND = 1, ASK = 2, ROLLS = 3; // stages
const IN_D = 3; // where the white marble may be put
const RED = 0, ANY = 1; // what is on; else the value of the only one
const THIRD = 14, GAVE_UP = 15; // faults that lose the frame
const WHITE = [1, 1, 1], DARK = [0.03, 0.04, 0.09];
const HURRY = 15, LAST = 5; // seconds left, from when on they are shown, and large
const D_WIDE = 0.3285; // the D's radius, as in the core

// The numbers of gm_told (`billiard_snooker_told`).
const read = t => ({ stage: t[0], question: t[1], side: t[2], points: [t[3], t[4]], run: t[5], ball: t[6], on: t[7], free: t[8] > 0, fault: t[9], penalty: t[10], zone: t[11], won: t[12], dry: t[13], reds: t[14], left: t[15], misses: t[16], mayStop: t[17] > 0, touching: t[18], tie: t[19] > 0 });
// By a marble's value.
const NAME = ['', 'red', 'yellow', 'green', 'brown', 'blue', 'pink', 'black'], CSS = ['', '#f0303a', '#ffd52a', '#1fc05a', '#9a5a30', '#4a78ff', '#ff8fb5', '#0b0b10'];
const valueOf = n => (n < 16 ? 1 : n - 14);
const WHY = ['', 'white potted', 'no marble hit', ...NAME.slice(1).map(n => `${n} one hit first`), 'wrong marble potted', 'touching marble pushed', 'white hidden behind the meant one', 'time is up', 'third miss in a row', 'gave up'];
const fault = (n, points) => (n >= THIRD ? `Lost: ${WHY[n]}` : `Foul, ${points} points: ${WHY[n]}`);
// The questions and their answers; the first counts when time runs out.
const ASKED = { 4: { text: 'A foul of the others: who shoots?', buttons: ['I shoot', 'They shoot on'] },
  5: { text: 'A foul and a miss: who shoots?', buttons: ['I shoot', 'They shoot on', 'They repeat it'] },
  6: { text: 'Give up this frame?', buttons: ['Play on', 'Give up'] },
  7: { text: 'The fifth miss in a row', buttons: ['I shoot', 'They shoot on', 'I place the white'] } };

export const snooker = {
  ...frame,

  says(e, me, name) {
    const mine = e.slot === me;
    if (e.kind === FAULTY) { this.first = fault(e.other, Math.round(e.strength * 10)); return { text: this.first, ms: 2600, buzz: mine ? [90, 50, 90] : 40 }; }
    if (e.kind === SCORED) { this.first = `+${e.other}`; return { text: this.first, ms: 900, buzz: mine ? 40 : 0 }; }
    if (e.kind === EVEN) { this.first = 'Equal: the black one decides'; return { text: this.first, ms: 2600, buzz: 40 }; }
    if (e.kind === TURN && /^\+/.test(this.first || '')) { const points = this.first; this.first = ''; return { text: `${points}, ${mine ? 'go on' : `${name(e.slot)} goes on`}`, ms: 1300, buzz: mine ? [60, 40, 60] : 0 }; }
    return frame.says.call(this, e, me, name);
  },

  tells({ g, me, phase, names, still, told }) {
    const turn = g[15], left = Math.ceil(g[12]);
    if (phase !== PLAY || !some(turn) || !told || told[0] === ROLLS) return null;
    const t = read(told), big = turn === me && left <= LAST ? String(left) : '';
    if (turn !== me) return { small: `${names[turn]} ${t.stage === ASK ? 'decides' : t.stage === HAND ? 'puts the white one down' : 'shoots'}` };
    if (t.stage === ASK) return { small: !ASKED[t.question] ? '' : t.free && t.question !== 6 ? 'The white one is snookered: you get a free ball' : ASKED[t.question].text, big };
    if (t.stage === HAND) return { small: `${still ? 'Move the white one with your thumb' : 'Look where the white one should lie'}${t.zone === IN_D ? ', in the D' : ''}.`, big };
    const meant = t.ball ? NAME[valueOf(t.ball)] : '';
    if (t.touching) return { small: `The white one touches the ${NAME[valueOf(t.touching)]} one: play away from it.`, big };
    if (g[11] === 2 && t.misses === 2) return { small: 'Two misses: a third one can lose the frame.', big };
    if (t.free) return { small: meant ? `Free ball: you mean the ${meant} one.` : 'Free ball: aim at any one.', big };
    if (t.on === ANY) return { small: meant ? `You mean the ${meant} one: ${valueOf(t.ball)} points.` : 'Now a colour: aim at any but red.', big };
    return { small: t.on === RED ? 'Aim at a red one.' : `Aim at the ${NAME[t.on]} one.`, big };
  },

  picks({ g, me, told }) {
    if (g[15] !== me || !told) return null;
    const t = read(told);
    if (t.stage === ASK && ASKED[t.question]) return { ask: true, buttons: ASKED[t.question].buttons.map((b, i) => [b, null, i === 0]) };
    const stop = t.mayStop ? ['Give up'] : null;
    if (t.stage === HAND) return { buttons: stop ? [['Put it here', null, true], stop] : [['Put it here', null, true]] };
    if (t.stage !== AIM) return null;
    const list = [t.on === ANY || t.free ? ['Other colour'] : null, stop, t.zone ? ['Move white'] : null];
    return list.some(b => b) ? { buttons: list } : null;
  },

  // A line for each side: who, whose shot, the points of this break and all; above them what is on and what the table still holds.
  board(box, { g, me, names, colors, teams, phase, told }) {
    if (!told) return;
    const t = read(told), turn = phase === PLAY ? g[15] : -1, left = Math.ceil(g[12]), sides = sidesOf(g, me, teams), over = phase === OVER || t.won > 0;
    const clock = some(turn) && t.stage !== ROLLS && left <= HURRY ? left : 0;
    const title = t.fault ? fault(t.fault, t.penalty) : over ? 'The frame is over' : t.dry ? `New frame after ${t.dry} more ${t.dry === 1 ? 'shot' : 'shots'} without a pot` : t.tie ? 'Equal points: the black one decides' : '';
    const key = JSON.stringify([title, turn, clock, sides, t.points, t.run, t.on, t.free, t.left, t.reds, names, colors, over]);
    if (key === this.shown && box.firstChild) return;
    this.shown = key;
    box.textContent = '';
    box.classList.remove('many');
    const line = make('small', box, 'end' + (t.fault ? ' foul' : ''), title);
    if (!title) {
      const on = t.free ? [1, 2, 3, 4, 5, 6, 7] : t.on === ANY ? [2, 3, 4, 5, 6, 7] : [t.on === RED ? 1 : t.on], dots = make('span', line, 'dots', 'On:');
      dots.setAttribute('aria-label', `On: ${t.free ? 'any, a free ball' : t.on === ANY ? 'any colour' : NAME[on[0]]}`);
      for (const v of on) make('i', dots, v === 7 ? 'black' : '').style.background = CSS[v];
      line.append(`${t.free ? ' free ball' : t.on === ANY ? '' : t.on === RED ? ` red, ${t.reds} left` : ' ' + NAME[t.on]} · ${t.left} points left`);
    }
    for (const { side, slots } of sides) {
      const now = slots.includes(turn), row = make('div', box, 'side low' + (now ? ' turn' : ''));
      whoIn(row, slots, { turn: now ? turn : -1, me, names, colors });
      if (now && clock) make('b', row, 'time', `${clock} s`);
      if (side === t.side && t.run > 0 && !over) make('span', row, 'dots', `Break ${t.run}`);
      make('b', row, 'points', String(t.points[side - 1])).setAttribute('aria-label', `${t.points[side - 1]} points`);
    }
  },

  marks(scene, mark) {
    const { told, now, things: list } = scene;
    if (!told || scene.phase !== PLAY) return;
    const t = read(told), white = list.find(b => b.kind === LOOSE && b.state === 0 && b.y > 0), rail = list.find(b => b.kind === BOARDS), beat = Math.sin(now * 0.006);
    const ball = t.ball && t.stage === AIM ? list.find(b => b.kind === LOOSE && b.state === 16 + t.ball && b.y > 0) : null;
    if (ball) { mark(ball.x, 0.008, ball.z, ball.hx * 1.9, DARK, 0.7, 1, 0.6); mark(ball.x, 0.01, ball.z, ball.hx * (1.7 + 0.1 * beat), WHITE, 1, 1, 0.78); }
    if (!white || t.stage !== HAND) return;
    mark(white.x, 0.008, white.z, white.hx * (1.9 + 0.15 * beat), WHITE, 0.95, 1, 0.8);
    if (t.zone !== IN_D || !rail) return;
    const line = rail.hz * rail.turn, r = Math.min(rail.hx, rail.hz * 0.5) * D_WIDE;
    for (let i = 0; i < 9; i++) mark((i - 4) / 4 * r, 0.007, line, 0.012, WHITE, 0.85, 3);
    for (let i = 1; i < 14; i++) mark(Math.cos(i / 14 * Math.PI) * r, 0.007, line + Math.sin(i / 14 * Math.PI) * r, 0.012, WHITE, 0.85, 3);
  },
};
