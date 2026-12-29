// Hoops: what only this minigame says and draws. Ring, posts, balls, the line and the throwing itself are drawn for all that throw.
import { COLORS } from '../skins.js';
import { LOOSE, inside } from '../game.js';

const BASKET = 10, RING = 3, CLEAN = 1, AGAIN = 2;
const WHITE = [1, 1, 1], DARK = [0.03, 0.04, 0.09];
const WORDS = ['+1', 'Clean! +2', 'Again! +2', 'Clean again! +3'];

export const hoops = {
  key: 'hoops',

  says(e, me) {
    if (e.kind !== BASKET || e.slot !== me) return null;
    return { text: WORDS[e.other & 3], ms: 1100, buzz: e.other & CLEAN ? [40, 40, 90] : 40 };
  },

  // Through the ring: sparks in the colour of who threw, more of them for more points.
  leaves(e, leave, color) {
    if (e.kind !== BASKET) return;
    const { x, y, z } = e, own = COLORS[color(e.slot)] || WHITE, n = 8 + 5 * ((e.other & CLEAN ? 1 : 0) + (e.other & AGAIN ? 1 : 0));
    leave(750, (k, mark) => { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, far = 0.12 + 0.35 * k; mark(x + Math.cos(a) * far, y + 0.25 * k - 0.4 * k * k, z + Math.sin(a) * far, 0.08 * (1 - k * 0.7), i % 2 ? own : WHITE, 1 - k, 5); } });
  },

  // For seeing the distance: the ring once more on the ground, straight below, and a dotted plumb line from the own ball in
  // the air down to its spot. Where that spot runs into the ring on the ground, the ball is over the basket.
  marks(scene, mark) {
    const { shape: s, me } = scene;
    for (const t of scene.things) {
      const floor = scene.floor(t.x, t.z);
      if (t.kind === RING) {
        mark(t.x, floor + 0.004, t.z, t.hx, DARK, 0.3, 3);
        mark(t.x, floor + 0.007, t.z, t.hx, WHITE, 0.85, 1, 1 - t.hy / t.hx);
      }
      if (t.kind !== LOOSE || t.owner !== me || inside(t.x, t.z, s.x, s.z, s.corner) < 0) continue;
      const step = Math.max(0.09, (t.y - floor) / 24);
      for (let y = floor + step; y < t.y - t.hx * 1.4; y += step) mark(t.x, y, t.z, 0.016, WHITE, 0.9, 12);
    }
  },
};
