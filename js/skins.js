// The looks of the balls: 16 colours, and 16 kinds of marble (called pattern in messages), which are in look/marbles. A skin
// is a pair of numbers, the same on every phone.

// Chosen by a search for the largest distance between any two of them, for normal sight and the three kinds of colour
// blindness, away from the platform, white and steel (nearly 8 times the distance of a rainbow of 16). Each
// is the one farthest from all before it, so few players get the clearest ones.
export const COLORS = [[0.6, 1, 0], [0.4, 0, 1], [0.75, 0.15, 0], [0.65, 0.65, 1], [1, 0.45, 0.45], [0.6, 0.15, 0.51], [0, 0.6, 0.75], [0.88, 0.7, 0],
  [0.45, 0.89, 1], [1, 0.93, 0.65], [0, 0.45, 0.27], [0.75, 0.45, 0], [0.42, 0.34, 0.75], [0.34, 0.75, 0.67], [0.88, 0.22, 0.48], [0.85, 0.25, 1]];
export const COLOR_NAMES = ['lime', 'violet', 'rust', 'lavender', 'salmon', 'plum', 'ocean', 'gold', 'sky', 'cream', 'forest', 'bronze', 'indigo', 'mint', 'raspberry', 'magenta'];
// Bright enough for words on a dark ground.
export const wordCss = color => { const c = COLORS[color], l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], k = Math.max(0, (0.5 - l) / (1 - l)); return `rgb(${c.map(v => Math.round((v + (1 - v) * k) * 255))})`; };
export const css = color => `rgb(${COLORS[color].map(v => Math.round(v * 255))})`;
