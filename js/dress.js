// The page in the style of a theme: a few CSS variables, worked out from the theme's three colours, so that a new theme needs
// nothing here. Words stay readable on every ground: whatever the colours are, the grounds are made dark, and what is
// written on the accent is dark or white. Only colours change; every button stays where it is.
const LINE = 0.5, DARK = 0.025;

// As the eye sees it, 0 to 1 (WCAG).
export const light = c => c.reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const until = (c, to, done) => { let k = 0; while (k < 1 && !done(mix(c, to, k))) k += 0.02; return mix(c, to, Math.min(1, k)); };
const colorful = c => Math.max(...c) - Math.min(...c) > 0.3;

// {line: frames and the joystick, accent: the main button, ink: words on it, back: behind words}, each three numbers.
export const styleOf = ({ main, glow }) => {
  const black = [0.043, 0.039, 0.07], white = [1, 1, 1], strong = until(colorful(main) ? main : glow, white, c => light(c) > 0.12);
  const accent = contrast(strong, white) >= 3.5 ? until(strong, black, c => contrast(c, white) >= 4.5) : strong; // a bit darker, if white can be read then
  return { line: until(glow, white, c => light(c) >= LINE), accent, ink: contrast(accent, white) >= 4.5 ? white : black, back: until(mix(accent, [0.03, 0.04, 0.14], 0.5), [0, 0, 0], c => light(c) <= DARK) };
};

const css = (c, a = 1) => `rgba(${c.map(v => Math.round(v * 255)).join(', ')}, ${a})`;
export const dress = (root, theme) => {
  const s = styleOf(theme), set = (k, v) => root.style.setProperty('--' + k, v);
  root.dataset.theme = theme.key;
  set('line', css(s.line)); set('knob', css(s.line, 0.75)); set('accent', css(s.accent)); set('charge', css(s.accent, 0.85)); set('ink', css(s.ink)); set('back', css(s.back, 0.88)); set('button', css(s.back, 0.94));
};
// The three colours of a theme side by side, for a menu. colors: nine numbers.
export const swatch = c => { const at = i => css(c.slice(i, i + 3)); return `linear-gradient(90deg, ${at(0)} 40%, ${at(3)} 40% 70%, ${at(6)} 70%)`; };
