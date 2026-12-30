// What the host can add to a minigame, if it allows that (`extras` in gm_about): walls around the
// arena, clutter on it, and the dotted line for aiming where it isn't there by itself.
import { load, save } from './net.js';

export const EXTRAS = [['walls', 'Walls'], ['clutter', 'Clutter'], ['aim', 'Aim line']];
const BITS = { walls: 1, clutter: 2, aim: 4 };

export const NONE = { walls: false, clutter: false, aim: false };
export const bitsOf = extras => EXTRAS.reduce((n, [k]) => n | (extras[k] ? BITS[k] : 0), 0); // for gm_extras
export const allowed = about => EXTRAS.filter(([k]) => ((about && about.extras) || []).includes(k));
// Those of a minigame as this phone remembers them, else as it begins (`preset`). kept: by the minigames' keys.
export const extrasOf = (about, kept) => Object.fromEntries([...Object.entries(NONE), ...allowed(about).map(([k]) => [k, !!((kept[about.key] || {})[k] ?? (about.preset || []).includes(k))])]);
// Once on each phone: walls were off everywhere before some minigames began with them, so a remembered "off" is
// forgotten, in the kept extras and in the list of a game night. What is chosen from then on stays.
export function freshWalls() {
  if (load('wallsSince', 0)) return;
  const kept = load('extras', {}), night = load('night', []);
  for (const e of [...Object.values(kept), ...night]) if (e && e.walls === false) delete e.walls;
  save('extras', kept);
  save('night', night);
  save('wallsSince', 1);
}
export const named = e => EXTRAS.filter(([k]) => e[k]).map(([, word]) => word.toLowerCase());
