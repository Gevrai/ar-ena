// Motion sensors, turned into camera axes for trk_imu: rad/s, and m/s² pointing up when at rest.
//
// The page's camera picture is always upright on the screen, so camera axes are screen axes: x right, y up,
// z out of the screen towards the player. Device axes are the same when the phone is upright (angle 0).
//
// Browsers: rotationRate is in degrees per second with alpha, beta, gamma about the device's x, y, z (Chrome and
// Safari both, whatever older documentation says; test/run.mjs proves it for Chromium). accelerationIncludingGravity
// points up at rest on Android, and down on iOS.

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Screen turned from the phone's upright position, in degrees: 0, 90, 180 or 270. 90 is the phone turned
// counter-clockwise, its top to the left.
//
// iOS: window.orientation says 90 for that (and -90 for the top to the right) in every version: WebKit maps
// UIInterfaceOrientationLandscapeRight, which is the top to the left, to 90
// (https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/API/ios/WKWebViewIOS.mm).
// screen.orientation.angle counted the other way round there up to Safari 16.x, so 270 for the top to the left
// (seen on iOS 16.7); WebKit changed it in April 2023 to agree with Chrome and Firefox
// (https://bugs.webkit.org/show_bug.cgi?id=255388). Elsewhere screen.orientation.angle comes first: on Android
// window.orientation says -90 where the angle is 270.
export const angleFrom = (ios, old, angle) => {
  const a = ios && typeof old === 'number' ? old : typeof angle === 'number' ? angle : (old || 0);
  return ((a % 360) + 360) % 360;
};
export const screenAngle = () => angleFrom(isIOS(), window.orientation, screen.orientation && screen.orientation.angle);

// In case a browser still says a wrong angle: gravity decides. In screen axes "up" must not point to the lower edge
// while the phone is sideways; where it does for half a second, the sensors are turned by 180 degrees, until it is
// clearly the other way for as long, or the reported angle changes.
//
// Only at 90 and 270. A phone held upside down under a rotation lock is told apart by its angle, 0: there the
// picture hasn't turned either, gravity is right, and nothing may be turned. For the same reason an angle that
// gravity has agreed with for two seconds is trusted from then on (a lock held sideways, the phone then turned right
// round): a browser that says it wrongly never agrees for that long.
const G = 9.81, HOLD = 500, TRUST = 2000, GAP = 200;

// Returns (t_ms, sample as from toCamera, reported angle) => true where the sample has to be turned by 180 degrees.
export const uprightNet = () => {
  const trusted = new Set();
  let angle, turned = false, side = 0, since = 0, last = 0;
  return (t, s, a) => {
    if (a !== angle) { angle = a; turned = false; side = 0; }
    if (a !== 90 && a !== 270) return false;
    const x = s[3], y = s[4], steady = Math.abs(Math.hypot(x, y, s[5]) - G) < 1.5;
    // 1: clearly the right way up, -1: clearly upside down, 0: flat, on a corner or shaken.
    const now = steady && Math.abs(y) > G / 2 && Math.abs(y) > Math.abs(x) ? Math.sign(y) : 0;
    if (now !== side || t - last > GAP) { side = now; since = t; }
    last = t;
    if (side && t - since >= HOLD) {
      if (side > 0) {
        turned = false;
        if (t - since >= TRUST) trusted.add(a);
      } else if (!trusted.has(a)) turned = true;
    }
    return turned;
  };
};

export const turnedOver = s => [-s[0], -s[1], s[2], -s[3], -s[4], s[5]];

const COS = { 0: 1, 90: 0, 180: -1, 270: 0 }, SIN = { 0: 0, 90: 1, 180: 0, 270: -1 };

export const toCamera = (rate, acc, angle, ios) => {
  const c = COS[angle] ?? 1, s = SIN[angle] ?? 0, d = Math.PI / 180, g = ios ? -1 : 1;
  const turn = (x, y, z) => [c * x - s * y, s * x + c * y, z];
  return [
    ...turn(rate.alpha * d, rate.beta * d, rate.gamma * d),
    ...turn(acc.x * g, acc.y * g, acc.z * g),
  ];
};

// Must be called directly from a tap: iOS asks the player.
export const askMotion = async () => {
  const D = window.DeviceMotionEvent;
  if (!D) return 'none';
  if (typeof D.requestPermission !== 'function') return 'granted';
  try { return await D.requestPermission(); } catch (e) { return 'denied'; }
};

// Calls onSample(t_ms, [gx, gy, gz, ax, ay, az]). Returns the function that stops it.
// onTurned() is called when the safety net starts or stops turning the samples, before the first one turned anew:
// what was worked out from the samples before it is wrong.
export const listenMotion = (onSample, onTurned) => {
  const ios = isIOS(), net = uprightNet();
  let was = false, at;
  const on = e => {
    const r = e.rotationRate, a = e.accelerationIncludingGravity;
    if (!r || !a || r.alpha === null || a.x === null) return; // no such sensor
    const now = performance.now();
    const t = Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now;
    const angle = screenAngle(), s = toCamera(r, a, angle, ios), turned = net(t, s, angle);
    // A new angle starts afresh anyway (camera.js).
    if (turned !== was && angle === at && onTurned) onTurned();
    was = turned;
    at = angle;
    onSample(t, turned ? turnedOver(s) : s);
  };
  window.addEventListener('devicemotion', on);
  return () => window.removeEventListener('devicemotion', on);
};
