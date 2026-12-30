// What the host can add to a minigame, if it allows that (`extras` in gm_about): walls around the
// arena, clutter on it, the dotted line for aiming where it isn't there by itself, and calling pockets in 8-ball.
export const EXTRAS = [['walls', 'Walls'], ['clutter', 'Clutter'], ['aim', 'Aim line'], ['calls', 'Call pockets']];
const BITS = { walls: 1, clutter: 2, aim: 4, calls: 8 };

// Without `calls`: it is on where nothing is said, so where it isn't allowed nothing is.
export const NONE = { walls: false, clutter: false, aim: false };
export const bitsOf = extras => EXTRAS.reduce((n, [k]) => n | (extras[k] ? BITS[k] : 0), 0); // for gm_extras
export const allowed = about => EXTRAS.filter(([k]) => ((about && about.extras) || []).includes(k));
// Those of a minigame as this phone remembers them, else as it begins (`preset`). kept: by the minigames' keys.
export const extrasOf = (about, kept) => Object.fromEntries([...Object.entries(NONE), ...allowed(about).map(([k]) => [k, !!((kept[about.key] || {})[k] ?? (about.preset || []).includes(k))])]);
// Once on each phone: walls were off everywhere before some minigames began with them, so a remembered "off" is
// forgotten, in the kept extras and in the list of a game night. What is chosen from then on stays. wallsSince 1: the
// phone has done that for tag, zombies and crown, so only the two that came later (by key and number) are still to do.
const LATER = { hill: 1, bomb: 2 };
export function freshWalls(load, save) {
  const since = load('wallsSince', 0);
  if (since >= 2) return;
  const kept = load('extras', {}), night = load('night', []);
  const forget = (e, due) => { if (e && e.walls === false && (!since || due)) delete e.walls; };
  for (const [key, e] of Object.entries(kept)) forget(e, key in LATER);
  for (const e of night) forget(e, !!e && Object.values(LATER).includes(e.mode));
  save('extras', kept);
  save('night', night);
  save('wallsSince', 2);
}
export const named = e => EXTRAS.filter(([k]) => e[k]).map(([, word]) => word.toLowerCase());
