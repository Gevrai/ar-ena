// The compass, read only when the arena is placed: the last moments of the phone's orientation go to trk_bearing, which
// averages them and says whether to believe them. Nothing here knows or tells where on the Earth the phone is.
import { screenAngle } from './motion.js';

const KEPT = 1000;    // ms of readings that count
const PACE = 35;      // ms between two of them
const FRESH = 300;    // ms after which the last one is too old
const UNSURE = 45;    // degrees; an iPhone that says more than this needs to be calibrated
const NONE = [NaN, NaN, NaN];
// Where it comes from, for the telemetry.
const ABSOLUTE = 1, IPHONE = 2, FLAGGED = 3;

export class Compass {
  constructor() { this.list = []; this.source = 0; }

  start() {
    this.stop();
    const both = 'ondeviceorientationabsolute' in window, angles = e => [e.alpha, e.beta, e.gamma], good = e => typeof e.alpha === 'number' && typeof e.beta === 'number';
    let own = null; // the orientation without the compass: tells how the phone turned meanwhile
    const absolute = (e, t, source) => this.add(t, [...angles(e), NaN, ...(own && t - own.t < 100 ? own.angles : NONE)], source);
    const on = e => {
      if (!good(e)) return;
      const t = performance.now(), heading = e.webkitCompassHeading;
      if (typeof heading === 'number') {
        this.accuracy = e.webkitCompassAccuracy;
        if (this.accuracy >= 0 && this.accuracy <= UNSURE) this.add(t, [...NONE, heading, ...angles(e)], IPHONE);
      } else if (e.absolute && !both) absolute(e, t, FLAGGED);
      else if (!e.absolute) own = { t, angles: angles(e) };
    };
    const onAbsolute = e => { if (good(e)) absolute(e, performance.now(), ABSOLUTE); };
    window.addEventListener('deviceorientation', on);
    window.addEventListener('deviceorientationabsolute', onAbsolute);
    this.stop = () => {
      window.removeEventListener('deviceorientation', on);
      window.removeEventListener('deviceorientationabsolute', onAbsolute);
      this.list = []; this.source = 0; this.accuracy = undefined;
    };
  }

  stop() {}

  add(t, values, source) {
    const last = this.list[this.list.length - 1];
    if (last && t - last.t < PACE) return;
    this.source = source;
    this.list.push({ t, values });
    while (t - this.list[0].t > KEPT) this.list.shift();
  }

  // view: the table as the camera sees it now. {heading: of its far side, or null; and for the telemetry source, accuracy,
  // spread and readings}.
  read(core, view) {
    const t = performance.now(), last = this.list[this.list.length - 1];
    if (!core || !last || t - last.t > FRESH) return { heading: null, source: this.source, accuracy: this.accuracy, readings: 0 };
    const { sure, heading, spread, used } = core.bearing([].concat(...this.list.filter(r => t - r.t <= KEPT).map(r => r.values)), view, screenAngle());
    return { heading: sure ? heading : null, source: this.source, accuracy: this.accuracy, spread, readings: used };
  }
}
