// STAND-IN for exports that game.wasm doesn't have yet: docs/plan.md, "Groundwork for many minigames". Each one counts
// only while the core lacks it. When the core has them all: delete this file, its import and complete() in game.js, and
// message 23 in remote.js. The room has the same in room/missing.blood.
const ABOUT = [
  { mode: 0, key: 'sumo', name: 'Sumo', help: 'Push the others off. Who falls loses a life, and the last one with lives wins.', least: 2, most: 16, options: [], controls: ['stick', 'dash', 'jump'], score: 'lives', teams: false, rounds: 1, long: 1, corner: 1, theme: 'wood', trial: false },
  { mode: 1, key: 'hill', name: 'King of the hill', help: 'Jump onto the hill and stay there alone: only then your time runs.', least: 2, most: 16, options: ['The hill moves'], controls: ['stick', 'dash', 'jump'], score: 'seconds', teams: false, rounds: 1, long: 1, corner: 1, theme: 'neon', trial: false },
];
const OLD = 2000; // ms until a phone's place is forgotten

export const complete = x => {
  const phones = new Map(), of = h => { if (!phones.has(h)) phones.set(h, []); return phones.get(h); }, now = () => performance.now();
  const missing = {
    gm_modes(out, room) { ABOUT.slice(0, room).forEach((a, i) => new DataView(x.memory.buffer).setUint32(out + i * 4, a.mode, true)); return Math.min(room, ABOUT.length); },
    gm_about(mode, out, room) {
      const text = new TextEncoder().encode(JSON.stringify(ABOUT.find(a => a.mode === mode) || ''));
      if (text.length < 3 || text.length > room) return 0;
      new Uint8Array(x.memory.buffer, out, room).set(text);
      return text.length;
    },
    gm_phone(h, slot, ...place) { of(h)[slot] = { at: now(), place }; return 1; },
    gm_phones(h, out, room) {
      const v = new Float32Array(x.memory.buffer, out, room).fill(0);
      of(h).forEach((p, slot) => { if (now() - p.at < OLD) v.set(p.place, slot * 6); });
      return 96;
    },
    gm_team: () => 0,
    gm_teams(h, out, room) { new Uint32Array(x.memory.buffer, out, room).fill(0); return 16; },
  };
  // Message 23 of the room: a slot (u8) and six f32 for each phone it knows; the others are forgotten.
  const heard = (h, buffer) => { const v = new DataView(buffer), list = []; for (let i = 1; i + 25 <= v.byteLength; i += 25) list[v.getUint8(i) & 15] = { at: now(), place: [0, 1, 2, 3, 4, 5].map(k => v.getFloat32(i + 1 + k * 4, true)) }; phones.set(h, list); };
  return { ...missing, ...x, heard: x.gm_phones ? () => {} : heard };
};
