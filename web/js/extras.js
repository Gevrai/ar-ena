// What the host can add to a minigame, if it allows that (`extras` in gm_about): walls around the
// arena, clutter on it, and the dotted line for aiming where it isn't there by itself.
export const EXTRAS = [['walls', 'Walls'], ['clutter', 'Clutter'], ['aim', 'Aim line']];
const BITS = { walls: 1, clutter: 2, aim: 4 };

export const NONE = { walls: false, clutter: false, aim: false };
export const bitsOf = extras => EXTRAS.reduce((n, [k]) => n | (extras[k] ? BITS[k] : 0), 0); // for gm_extras
export const allowed = about => EXTRAS.filter(([k]) => ((about && about.extras) || []).includes(k));
// Those of a minigame as this phone remembers them. kept: by the minigames' keys.
export const extrasOf = (about, kept) => Object.fromEntries([...Object.entries(NONE), ...allowed(about).map(([k]) => [k, !!(kept[about.key] || {})[k]])]);
export const named = e => EXTRAS.filter(([k]) => e[k]).map(([, word]) => word.toLowerCase());
