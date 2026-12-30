// Crown: what only this minigame says and draws. The crown itself is a mark of the core that every theme draws.
const TAKEN = 10, LOST = 11, BACK = 12;
const GOLD = [1, 0.8, 0.25], NOBODY = -1, CROWN = 4;

export const crown = {
  key: 'crown',

  says(e, me, name) {
    if (e.kind === TAKEN) return e.slot === me ? { text: 'The crown is yours', ms: 900, buzz: [30, 30, 30] } : e.other === me ? { text: `${name(e.slot)} has your crown`, ms: 1100, buzz: 60 } : null;
    if (e.kind === LOST && e.slot === me) return { text: 'You lost the crown!', ms: 900, buzz: [70, 40, 70] };
    if (e.kind === LOST && e.other === me) return { text: 'Knocked it off!', ms: 900, buzz: 40 };
    return null;
  },

  // Golden sparks where it is knocked off, and a ring where it comes back.
  leaves(e, leave) {
    const { x, y, z } = e;
    if (e.kind === LOST) leave(600, (k, mark) => { for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.3, far = 0.4 * (1 - (1 - k) ** 2); mark(x + Math.cos(a) * far, y + 0.1 + 0.5 * k * (1 - k), z + Math.sin(a) * far, 0.07 * (1 - k), GOLD, 1 - k, 5); } });
    if (e.kind === BACK) leave(700, (k, mark) => mark(x, 0.012, z, 0.6 - 0.45 * k, GOLD, k, 1, 0.85));
  },

  // Without a wearer it wants to be seen: a ring on the floor below it, wherever it lies or flies.
  marks(scene, mark) {
    for (const t of scene.things) if (t.kind === CROWN && t.owner === NOBODY) mark(t.x, scene.floor(t.x, t.z) + 0.008, t.z, 0.17 + 0.03 * Math.sin(scene.now * 0.005), GOLD, 0.9, 1, 0.82);
  },
};
