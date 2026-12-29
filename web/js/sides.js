// The arena's sides in cm, by the same rule as the room (set_size in room/room.blood): the longer one is the length, and
// it is at most three times the width. The side that was changed counts, and the other one follows when it has to.
export const LEAST = 12, MOST = 150, LONGEST = 3, USUAL = 24;
const within = (v, least, most) => Math.min(most, Math.max(least, v));

export const withLength = (a, cm) => { const length = within(cm, LEAST, MOST); return { length_cm: length, width_cm: within(a.width_cm, Math.max(LEAST, Math.ceil(length / LONGEST)), length) }; };
export const withWidth = (a, cm) => { const width = within(cm, LEAST, MOST); return { width_cm: width, length_cm: within(a.length_cm, width, Math.min(MOST, width * LONGEST)) }; };
// The size that a minigame likes best. about: its description from the core.
export const ownSize = about => ({ width_cm: USUAL, length_cm: Math.round(USUAL * within(about.long || 1, 1, LONGEST)), corners: within(about.corner || 1, 0.1, 1) });
// For gm_shape.
export const shapeOf = a => [within(a.length_cm / a.width_cm, 1, LONGEST), a.corners];
