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
// counter-clockwise, its top to the left. Safari 15 only has window.orientation, which says -90 for 270.
export const screenAngle = () => {
  const o = screen.orientation;
  const a = o && typeof o.angle === 'number' ? o.angle : (window.orientation || 0);
  return ((a % 360) + 360) % 360;
};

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
export const listenMotion = onSample => {
  const ios = isIOS();
  const on = e => {
    const r = e.rotationRate, a = e.accelerationIncludingGravity;
    if (!r || !a || r.alpha === null || a.x === null) return; // no such sensor
    const now = performance.now();
    const t = Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now;
    onSample(t, toCamera(r, a, screenAngle(), ios));
  };
  window.addEventListener('devicemotion', on);
  return () => window.removeEventListener('devicemotion', on);
};
