// Chooses how large a grey picture the tracker gets: its long side is 640, 960 or 1280. Larger finds a far or slanted
// tracker more often, and costs time. What counts is the measured time to read and search one picture.
//
// Down one step when the mean over 12 pictures is above 22 ms (a picture comes every 33 ms, and drawing needs time
// too). Up one step when 30 pictures say that the larger one would stay under 16 ms. A size that turned out too slow
// is tried again only after 10 s, then 20 s, 40 s and so on, so the size doesn't swing to and fro.
const SIZES = [640, 960, 1280], TOO_SLOW = 22, EASY = 16;

export class Sizer {
  constructor() {
    this.fixed = 0;       // a size chosen by the player, or 0 for automatic
    this.hold = false;    // a recording keeps one size
    this.at = 1;
    this.wait = SIZES.map(() => 5000);
    this.again = SIZES.map(() => 0);
    this.list = [];
    this.skip = 0;
  }

  get max() {
    if (this.hold) return this.held;
    return this.fixed || SIZES[this.at];
  }

  keep(on) { this.held = this.max; this.hold = on; }

  // ms: time for one picture; source: long side of the camera's picture; now: milliseconds.
  add(ms, source, now) {
    if (this.fixed || this.hold) { this.list = []; return; }
    if (this.skip > 0) { this.skip--; return; } // the first pictures of a new size also pay for new memory
    this.list.push(ms);
    if (this.list.length > 30) this.list.shift();
    const mean = n => this.list.slice(-n).reduce((a, b) => a + b, 0) / n;
    if (this.at > 0 && this.list.length >= 12 && mean(12) > TOO_SLOW) {
      this.wait[this.at] *= 2;
      this.again[this.at] = now + this.wait[this.at];
      this.go(this.at - 1);
    } else if (this.at + 1 < SIZES.length && SIZES[this.at] < source && this.list.length >= 30 && now >= this.again[this.at + 1]
      && mean(30) * (SIZES[this.at + 1] / SIZES[this.at]) ** 2 < EASY) this.go(this.at + 1);
  }

  go(at) { this.at = at; this.list = []; this.skip = 2; }
}
