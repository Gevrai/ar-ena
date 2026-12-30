// The one place where the table as a view sees it becomes the arena as everything else knows it: drawing, thumbs, the
// phones' places, names and the ruler all use what comes out of here, so they agree. No other file turns anything.
import { mul, rotY } from './mat.js';

// Degrees are clockwise, seen from above, as on a compass.
const clockwise = (view, deg) => (deg % 360 ? mul(view, rotY(-deg * Math.PI / 180)) : view);

// f: a picture of a view (camera, WebXR, flat), whose table lies as the marker does, or as the player placed it by hand;
// f.bearing: then the heading of its far side by the compass, or null. rotation: of the arena, set by the host.
// north: the heading of the far side that all agree on: the marker's where a phone has told it, else 0. null: nobody to agree with.
// The result: the table with the arena's sides X and Y along its axes.
export const onTable = (f, rotation = 0, north = null) => {
  const by = rotation + (typeof f.bearing === 'number' && north !== null ? north - f.bearing : 0);
  return by && f.view ? { ...f, view: clockwise(f.view, by) } : f;
};

// The game's length can lie along X: then its place (x, z) is at (z, -x) there. That is so where the minigame lies turned by a
// right angle in the play area (quarter, from gm_fit), or where the core itself plays across (arena, from gm_arena).
export const isAcross = (arena, quarter) => !!(arena[1] || quarter);
const QUARTER = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
export const inGame = (f, arena, quarter) => (isAcross(arena, quarter) && f.view ? { ...f, view: mul(f.view, QUARTER) } : f);
