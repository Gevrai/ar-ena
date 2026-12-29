// Thumb joystick and dash button on one surface, any thumb, both at once; arrows and space on a keyboard.

// Turns directions on the screen into directions on the table, as the player sees them. The two axes of the screen,
// laid on the table, get shorter and skewed when looking at a slant; the rotation nearest to them is the player's
// heading. It holds from every side, looking straight down, and with the phone turned in the hand.
export class Heading {
  constructor() { this.c = 1; this.s = 0; }

  // view: table to camera. Without a call the last good heading stays.
  look(v) {
    const c = v[0] - v[9], s = v[1] + v[8], l = Math.hypot(c, s);
    if (l > 0.05) { this.c = c / l; this.s = s / l; }
  }

  // x right, y up on the screen; returns [x, z] on the table.
  turn(x, y) { return [this.c * x + this.s * y, this.s * x - this.c * y]; }
}

const REACH = 52;  // pixels from the middle to full speed
const DEAD = 0.14;
const KEYS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] };

export class Controls {
  // pad: the surface; stick with one child, the knob; dash: the button's picture, which the pad's touches hit.
  constructor(pad, stick, dash) {
    Object.assign(this, { pad, stick, knob: stick.firstElementChild, dash, left: false, enabled: false, keys: new Set() });
    this.reset();
    pad.addEventListener('pointerdown', e => this.down(e));
    pad.addEventListener('pointermove', e => { if (e.pointerId === this.stickId) this.move(e.clientX, e.clientY); });
    for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, e => this.up(e.pointerId));
    // iPhones otherwise zoom, select or show their magnifying glass.
    for (const n of ['touchstart', 'touchmove', 'contextmenu', 'gesturestart', 'dblclick']) pad.addEventListener(n, e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', e => this.key(e, true));
    window.addEventListener('keyup', e => this.key(e, false));
    window.addEventListener('blur', () => this.keys.clear());
  }

  reset() {
    this.stickId = this.dashId = null;
    this.x = this.y = 0;
    this.tapped = false;
    this.keys.clear();
    this.show();
  }

  down(e) {
    const w = this.pad.clientWidth, side = (e.clientX < w / 2) !== this.left;
    try { this.pad.setPointerCapture(e.pointerId); } catch (err) { /* already lifted */ }
    if (side) {
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      this.ox = e.clientX; this.oy = e.clientY;
      this.move(e.clientX, e.clientY);
      return;
    }
    const r = this.dash.getBoundingClientRect(), far = Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2);
    if (this.dashId !== null || far > r.width * 0.95) return; // a good way around the button counts too
    this.dashId = e.pointerId;
    this.tapped = true;
    this.show();
  }

  move(x, y) {
    let dx = x - this.ox, dy = y - this.oy;
    const l = Math.hypot(dx, dy);
    if (l > REACH) { // the middle follows the thumb, so turning back works at once
      this.ox += dx * (1 - REACH / l); this.oy += dy * (1 - REACH / l);
      dx *= REACH / l; dy *= REACH / l;
    }
    this.x = dx / REACH; this.y = -dy / REACH;
    this.show();
  }

  up(id) {
    if (id === this.stickId) { this.stickId = null; this.x = this.y = 0; }
    if (id === this.dashId) this.dashId = null;
    this.show();
  }

  key(e, down) {
    if (!KEYS[e.code] && e.code !== 'Space') return;
    if (!down) { this.keys.delete(e.code); return; }
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.code === 'Space' && !e.repeat) this.tapped = true;
    this.keys.add(e.code);
  }

  show() {
    const on = this.stickId !== null;
    this.stick.classList.toggle('on', on);
    this.stick.style.transform = on ? `translate(${this.ox}px, ${this.oy}px)` : '';
    this.knob.style.transform = on ? `translate(${this.x * REACH}px, ${-this.y * REACH}px)` : '';
    this.dash.classList.toggle('on', this.dashId !== null);
  }

  // x right, y up, length up to 1. A short tap on dash between two pictures isn't lost.
  read() {
    let { x, y } = this;
    for (const k of this.keys) if (KEYS[k]) { x += KEYS[k][0]; y += KEYS[k][1]; }
    const l = Math.hypot(x, y), dash = this.dashId !== null || this.tapped || this.keys.has('Space');
    this.tapped = false;
    if (l < DEAD) return { x: 0, y: 0, dash };
    const size = Math.min(1, (l - DEAD) / (1 - DEAD)) / l;
    return { x: x * size, y: y * size, dash };
  }
}
