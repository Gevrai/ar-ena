// The play area: the free place on the table, x_cm (left and right) by y_cm (away and back), the same for all minigames, with
// the scale of the game and the rotation on the table, in degrees clockwise. Every minigame lies in the middle of it in its
// own proportions, or fills it (fill), as `fit` of a game says (gm_fit in the core, the same for the room and the page). Until
// somebody has set an area (own_size) each has its usual size. The same limits and rules as in the room (room/room.blood).
export const LEAST = 12, MOST = 150, LEAST_SCALE = 0.5, MOST_SCALE = 3;
export const OWN = 0, ROUND = 1, SQUARE = 2; // fill: the minigame's own shape, or all of the area with such corners
const USUAL = 24;
const within = (v, least, most) => Math.min(most, Math.max(least, v));

export const NAMES = ['x_cm', 'y_cm', 'scale', 'rotation', 'own_size'];
export const pick = a => Object.fromEntries(NAMES.filter(k => k in a).map(k => [k, a[k]]));

// The sides of the area while nobody has set one. fit: of the minigame then.
export const follow = (a, fit) => (a.own_size && fit ? { x_cm: fit.x, y_cm: fit.y } : {});
// A change counts as set. what: any of the names; own_size: true gives all back.
export const change = what => ({ ...(what.own_size ? { rotation: 0, scale: 1 } : {}), ...what, ...('x_cm' in what || 'y_cm' in what ? { own_size: false } : {}) });

// What this phone remembers of it: only what was set. The shapes are kept elsewhere, for each minigame.
export const kept = a => {
  const all = { ...(a.rotation ? { rotation: a.rotation } : {}), ...(a.own_size ? {} : { x_cm: a.x_cm, y_cm: a.y_cm }), ...(a.scale === 1 ? {} : { scale: a.scale }) };
  return Object.keys(all).length ? all : null;
};
// And back. Older ones: with corners for all minigames, which are forgotten; from before there was a scale, when the width
// decided how large everything was; `size` is still older.
export const remembered = (a, size) => {
  const all = { x_cm: USUAL, y_cm: USUAL, scale: 1, rotation: 0, own_size: true };
  const old = a && a.width_cm ? a : a === undefined && size ? { width_cm: size, length_cm: size } : null;
  if (old) a = { x_cm: old.width_cm, y_cm: old.length_cm, scale: old.width_cm / USUAL };
  if (!a) return all;
  const good = (k, least, most) => (+a[k] ? { [k]: within(+a[k], least, most) } : {});
  return { ...all, ...change({ ...good('x_cm', LEAST, MOST), ...good('y_cm', LEAST, MOST), ...good('scale', LEAST_SCALE, MOST_SCALE), ...good('rotation', 0, 360) }) };
};

const cm = (x, y) => `${Math.round(x)} x ${Math.round(y)} cm`;
// How large a minigame is as it lies in the area, and the area where that is another size. fit: as above, or null.
export const arenaOf = (a, fit) => (!fit ? cm(a.x_cm, a.y_cm) : fit.quarter ? cm(fit.y, fit.x) : cm(fit.x, fit.y));
export const differs = (a, fit) => arenaOf(a, fit) !== cm(a.x_cm, a.y_cm);
// scale: the one that is used.
export const wordsOf = (a, fit, scale = a.scale) => `${arenaOf(a, fit)}${differs(a, fit) ? ` in a play area of ${cm(a.x_cm, a.y_cm)}` : ''}${Math.abs(scale - 1) < 0.005 ? '' : `, scale ${Math.round(scale * 100)}%`}${a.rotation % 360 ? `, turned by ${Math.round(a.rotation)}°` : ''}`;
