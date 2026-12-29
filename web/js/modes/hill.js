// King of the hill: what only this minigame says and draws. Its numbers: docs/plan.md, "Modes and arena shape in the core".
const TAKEN = 10, CONTESTED = 11, LOST = 12, WILL_MOVE = 13;
const NEXT = 3, NOBODY = -1;

export const hill = {
  key: 'hill',

  says(e, me, name) {
    if (e.kind === TAKEN) return e.slot === me ? { text: 'The hill is yours', ms: 900, buzz: [30, 30, 30] } : e.other === me ? { text: `${name(e.slot)} took the hill`, ms: 1100, buzz: 60 } : null;
    if (e.kind === CONTESTED && (e.slot === me || e.other === me)) return { text: 'Not alone!', ms: 700, buzz: 25 };
    if (e.kind === LOST && e.slot === me) return { text: 'The hill is free', ms: 700 };
    if (e.kind === WILL_MOVE) return { text: 'The hill moves', ms: 1200, buzz: 20 };
    return null;
  },

  // Around the next place a clock runs until the hill sinks to come there.
  marks(scene, mark) {
    for (const t of scene.things) {
      if (t.state !== NEXT || t.owner !== NOBODY) continue;
      mark(t.x, 0.009, t.z, t.hx * 1.18, [1, 0.85, 0.3], 1, 0.6, 2, 1 - t.progress);
    }
  },
};
