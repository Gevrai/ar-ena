// The looks of the balls: 16 colours and 16 patterns. A skin is a pair of numbers, the same on every phone.

// Chosen by a search for the largest distance between any two of them, for normal sight and the three kinds of colour
// blindness, away from the platform, white and steel (nearly 8 times the distance of a rainbow of 16). Each
// is the one farthest from all before it, so few players get the clearest ones.
export const COLORS = [[0.6, 1, 0], [0.4, 0, 1], [0.75, 0.15, 0], [0.65, 0.65, 1], [1, 0.45, 0.45], [0.6, 0.15, 0.51], [0, 0.6, 0.75], [0.88, 0.7, 0],
  [0.45, 0.89, 1], [1, 0.93, 0.65], [0, 0.45, 0.27], [0.75, 0.45, 0], [0.42, 0.34, 0.75], [0.34, 0.75, 0.67], [0.88, 0.22, 0.48], [0.85, 0.25, 1]];
export const COLOR_NAMES = ['lime', 'violet', 'rust', 'lavender', 'salmon', 'plum', 'ocean', 'gold', 'sky', 'cream', 'forest', 'bronze', 'indigo', 'mint', 'raspberry', 'magenta'];
export const PATTERN_NAMES = ['cross', 'belt', 'stripes', 'halves', 'quarters', 'six dots', 'many dots', 'star', 'chess', 'rings', 'eye', 'spiral', 'cubes', 'wave', 'zigzag', 'net'];
// Bright enough for words on a dark ground.
export const wordCss = color => { const c = COLORS[color], l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], k = Math.max(0, (0.5 - l) / (1 - l)); return `rgb(${c.map(v => Math.round((v + (1 - v) * k) * 255))})`; };
export const css = color => `rgb(${COLORS[color].map(v => Math.round(v * 255))})`;

// How far inside the marked part of pattern k the place b on the ball is, above 0 inside. The marked part is darker
// than the ball, or white on the own one. No pattern is plain: rolling has to show.
export const PATTERN_GLSL = `float marked(int k, vec3 b) {
    float a = atan(b.z, b.x), y = abs(b.y), r = length(b.xz);
    if (k == 1) return .3 - y;
    if (k == 2) return sin(b.y * 11.);
    if (k == 3) return b.x;
    if (k == 4) return b.x * b.z;
    if (k == 5) return max(max(abs(b.x), y), abs(b.z)) - .88;
    if (k == 6) return max(max(max(abs(b.x), y), abs(b.z)) - .95, (abs(b.x) + y + abs(b.z)) * .57735 - .95);
    if (k == 7) return .52 + .24 * cos(5. * a) - acos(min(y, 1.)) * .66;
    if (k == 8) return sin(4. * a) * sin(5. * asin(clamp(b.y, -1., 1.)));
    if (k == 9) return .1 - abs(y - .5);
    if (k == 10) return max(y - .93, .09 - abs(y - .68));
    if (k == 11) return sin(2. * a + 6. * b.y);
    if (k == 12) return b.x * b.y * b.z;
    if (k == 13) return .13 - abs(b.y - .5 * sin(2. * a));
    if (k == 14) return .14 - abs(b.y - .9 * (abs(fract(a * .95493) * 2. - 1.) - .5));
    if (k == 15) return max(.08 - abs(sin(3. * a)) * r * .4, .07 - min(y, abs(y - .62)));
    return max(.13 - min(abs(b.x), abs(b.z)), y - .87);
  }`;
