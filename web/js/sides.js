// The arena on the table: its sides x_cm (left and right) and y_cm (away and back), the scale of the game on it, and its
// corners (a share of half the shorter side, 1: round). And its rotation on the table, in degrees clockwise. Until somebody has set them (own_size, own_corners) they follow
// the minigame. The same limits and rules as in the room (room/room.blood).
export const LEAST = 12, MOST = 150, USUAL = 24, LEAST_SCALE = 0.5, MOST_SCALE = 3;
const within = (v, least, most) => Math.min(most, Math.max(least, v));

export const NAMES = ['x_cm', 'y_cm', 'scale', 'corners', 'rotation', 'own_size', 'own_corners'];
export const pick = a => Object.fromEntries(NAMES.filter(k => k in a).map(k => [k, a[k]]));

// What the minigame likes best, for all that nobody has set. about: its description from the core.
export const follow = (a, about) => ({
  ...(a.own_size ? { x_cm: USUAL, y_cm: Math.round(USUAL * within(about.long || 1, 1, MOST / USUAL)), scale: 1 } : {}),
  ...(a.own_corners ? { corners: within(about.corner || 1, 0.1, 1) } : {}),
});
// A change counts as set. what: any of the names; own_size: true gives all back to the minigame.
export const change = what => ({
  ...what, ...(what.own_size ? { own_corners: true, rotation: 0 } : {}),
  ...('x_cm' in what || 'y_cm' in what || 'scale' in what ? { own_size: false } : {}), ...('corners' in what ? { own_corners: false } : {}),
});

// What this phone remembers of it: only what was set.
export const kept = a => (a.own_size && a.own_corners && !a.rotation ? null : { ...(a.rotation ? { rotation: a.rotation } : {}), ...(a.own_size ? {} : { x_cm: a.x_cm, y_cm: a.y_cm, scale: a.scale }), ...(a.own_corners ? {} : { corners: a.corners }) });
// And back. old: from before there was a scale, when the width decided how large everything was; `size` is still older.
export const remembered = (a, size) => {
  const all = { x_cm: USUAL, y_cm: USUAL, scale: 1, corners: 1, rotation: 0, own_size: true, own_corners: true };
  const old = a && a.width_cm ? a : a === undefined && size ? { width_cm: size, length_cm: size, corners: 1 } : null;
  if (old) a = { x_cm: old.width_cm, y_cm: old.length_cm, scale: old.width_cm / USUAL, corners: old.corners };
  if (!a) return all;
  const good = (k, least, most) => (+a[k] ? { [k]: within(+a[k], least, most) } : {});
  return { ...all, ...change({ ...good('x_cm', LEAST, MOST), ...good('y_cm', LEAST, MOST), ...good('scale', LEAST_SCALE, MOST_SCALE), ...good('corners', 0.1, 1), ...good('rotation', 0, 360) }) };
};

// For gm_size.
export const sizeOf = a => [a.x_cm, a.y_cm, a.scale, a.corners];
export const wordsOf = a => `${Math.round(a.x_cm)} x ${Math.round(a.y_cm)} cm${Math.abs(a.scale - 1) < 0.005 ? '' : `, scale ${Math.round(a.scale * 100)}%`}${a.rotation % 360 ? `, turned by ${Math.round(a.rotation)}°` : ''}`;
