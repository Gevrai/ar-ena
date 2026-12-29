// Hoops: what only this minigame says and draws. Rings, balls, the line and the throwing itself are drawn for all that throw.
import { COLORS } from '../skins.js';

const BASKET = 10, MOVE = 11, RING = 3;
const GOLD = [1, 0.8, 0.25], WHITE = [1, 1, 1];

export const hoops = {
  key: 'hoops',
  hands: 1, // balls that one player can have in the air

  says(e, me) {
    // The strength of an event stays within 1, so the points come from the ring: 1, 3 and 5.
    if (e.kind === BASKET && e.slot === me) return { text: `+${e.other * 2 + 1}`, ms: 1100, buzz: [40, 40, 40 + 40 * e.other] };
    if (e.kind === MOVE) return { text: 'The rings move', ms: 900 };
    return null;
  },

  // Through a ring: sparks in the colour of who threw.
  leaves(e, leave, color) {
    if (e.kind !== BASKET) return;
    const { x, y, z } = e, own = COLORS[color(e.slot)] || WHITE;
    leave(750, (k, mark) => { for (let i = 0; i < 10; i++) { const a = i * 0.628, far = 0.12 + 0.35 * k; mark(x + Math.cos(a) * far, y + 0.25 * k - 0.4 * k * k, z + Math.sin(a) * far, 0.08 * (1 - k * 0.7), i % 2 ? own : WHITE, 1 - k, 5); } });
  },

  // What a ring gives, as dots on the floor in its shadow: 1, 3 or 5.
  marks(scene, mark) {
    for (const t of scene.things) if (t.kind === RING) for (let i = 0; i < t.state; i++) { const a = i / t.state * 6.2832, far = t.state > 1 ? t.hx * 0.42 : 0; mark(t.x + Math.cos(a) * far, scene.floor(t.x, t.z) + 0.007, t.z + Math.sin(a) * far, 0.028, GOLD, 0.95, 3); }
  },
};
