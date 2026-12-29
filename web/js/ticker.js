// A worker that only keeps time: browsers slow down the timers of a hidden page to one a second, but not a worker's.
// Counted from the start, so that no rounding adds up.
const STEP = 1000 / 60;
let start = performance.now(), n = 0;
const tick = () => {
  const now = performance.now();
  if (now - start > (n + 30) * STEP) { start = now; n = 0; }
  postMessage(0);
  while (start + n * STEP <= now) n++;
  setTimeout(tick, Math.max(0, start + n * STEP - performance.now()));
};
tick();
