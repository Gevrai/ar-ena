// Hot bomb: what only this minigame says and draws. The bomb itself, with its fuse, is a mark of the core that every theme draws.
import { COLORS } from '../skins.js';

const GOT = 10, BLEW = 11, NEW = 12;
const FIRE = [1, 0.45, 0.1], SUN = [1, 0.85, 0.4], WHITE = [1, 1, 1], SMOKE = [0.2, 0.19, 0.22];
const PIECES = 14, FAR = 0.75;

export const bomb = {
  key: 'bomb',

  says(e, me, name) {
    if (e.kind === GOT) return e.slot === me ? { text: 'You have the bomb!', ms: 1000, buzz: [60, 40, 60] } : e.other === me ? { text: `${name(e.slot)} has it now`, ms: 900, buzz: 25 } : null;
    if (e.kind === NEW) return e.slot === me ? { text: 'You have the bomb!', ms: 1200, buzz: [60, 40, 60] } : { text: `${name(e.slot)} has the bomb`, ms: 1200 };
    if (e.kind === BLEW) return { text: e.slot === me ? 'Boom!' : `Boom! ${name(e.slot)} is out`, ms: 1200, buzz: e.slot === me ? [150, 40, 200] : 70 };
    return null;
  },

  // The explosion: a flash, a ring over the floor, pieces in the ball's colour, and smoke.
  leaves(e, leave, color) {
    if (e.kind !== BLEW) return;
    const { x, y, z } = e, own = COLORS[color(e.slot)] || WHITE;
    leave(1100, (k, mark) => {
      const fast = Math.min(1, k * 3.5), out = 1 - (1 - k) ** 3;
      if (fast < 1) { mark(x, y, z, 0.35 + 0.65 * fast, SUN, 1 - fast, 4); mark(x, y, z, 0.2 + 0.5 * fast, WHITE, 1 - fast, 5); }
      if (k < 0.6) mark(x, 0.012, z, 0.1 + 1.1 * out, FIRE, 1 - k / 0.6, 1, 0.86);
      for (let i = 0; i < PIECES; i++) {
        const a = i * 2.4, far = FAR * (0.55 + 0.45 * ((i * 0.618) % 1)) * out, up = (0.5 + 0.5 * ((i * 0.382) % 1)) * 4 * k * (1 - k) * 0.55;
        mark(x + Math.cos(a) * far, y + up, z + Math.sin(a) * far, 0.05 * (1 - k * 0.6), i % 3 ? own : SUN, Math.min(1, 3 * (1 - k)), 10);
        if (i % 3 === 0) mark(x + Math.cos(a) * far * 0.4, y + 0.1 + 0.35 * out, z + Math.sin(a) * far * 0.4, 0.14 + 0.22 * out, SMOKE, 0.75 * Math.min(1, k * 8) * (1 - k), 7, i);
      }
    });
  },
};
