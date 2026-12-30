// What the phone itself draws over the edges of the page: status bar, camera hole. The browser usually tells it as
// env(safe-area-inset-*). In an AR session it doesn't: Chrome on Android keeps the status bar in sight on purpose while a
// page reads the camera pictures (blink: FullscreenRequestType::kForXrArWithCamera), draws it over the page, and reports
// insets of 0 (XrImmersiveOverlay.onApplyWindowInsets). No page can hide it there, so there has to be room for it.
// The guess is the one variable --bar in style.css, where everything at the edges is measured from.
import { isIOS } from './motion.js';

const UPRIGHT = 48;  // CSS pixels: a usual bar has 24 to 32, one around a camera hole up to 48
const SIDEWAYS = 28; // there the hole is at the side, and the bar is a plain one
const IPHONE = 20;   // without a notch
const SLACK = 12;    // a smaller difference is rounding

export const atHome = () => navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

const insets = () => {
  const e = document.createElement('div');
  e.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)';
  document.body.append(e);
  const s = getComputedStyle(e), r = [parseFloat(s.paddingTop) || 0, parseFloat(s.paddingBottom) || 0];
  e.remove();
  return r;
};

let covered = false, top = null;
const fit = () => {
  const upright = innerHeight >= innerWidth;
  // Below the bar already, if a touch showed that the page begins there.
  const bar = covered ? (top !== null && top >= SLACK ? 0 : upright ? UPRIGHT : SIDEWAYS) : isIOS() && navigator.standalone === true && upright ? IPHONE : 0;
  document.documentElement.style.setProperty('--bar', bar + 'px');
  return bar;
};
// The difference between a touch's place on the screen and on the page is where the page begins.
window.addEventListener('pointerdown', e => {
  if (!e.isTrusted || !covered) return;
  const t = Math.round(e.screenY - e.clientY);
  if (t === top || t < 0 || t > 200) return;
  top = t;
  fit();
}, true);
window.addEventListener('resize', () => { top = null; fit(); });

// session: an XRSession that began, or null when it is over.
export const arSession = session => {
  const f = session && session.enabledFeatures;
  covered = !!session && (!f || Array.from(f).includes('camera-access'));
  top = null;
  fit();
};
fit();

// For the telemetry: what this phone really does. Heights in CSS pixels; view_top is -1 until a touch shows it.
export const measured = () => {
  const [inset_top, inset_bottom] = insets();
  return { inset_top, inset_bottom, inner_h: innerHeight, screen_h: screen.height, outer_h: outerHeight, view_h: Math.round(document.getElementById('ar').getBoundingClientRect().height), view_top: top === null ? -1 : top,
    fullscreen: document.fullscreenElement ? 1 : 0, at_home: atHome() ? 1 : 0, bar_guess: fit() };
};
