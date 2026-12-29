// Thumb joystick and round buttons on one surface, any thumb, all at once; arrows, space, Shift or J, and K on a keyboard.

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
const BUTTON_KEYS = { Space: 0, ShiftLeft: 1, ShiftRight: 1, KeyJ: 1, KeyK: 2 };

export class Controls {
  // pad: the surface; stick with one child, the knob; buttons: their pictures, which the pad's touches hit.
  constructor(pad, stick, buttons) {
    Object.assign(this, { pad, stick, knob: stick.firstElementChild, buttons, left: false, enabled: false, still: false, keys: new Set(), thumbs: new Map() });
    this.reset();
    pad.addEventListener('pointerdown', e => this.down(e));
    pad.addEventListener('pointermove', e => { if (e.pointerId === this.stickId) this.move(e.clientX, e.clientY); else if (this.thumbs.has(e.pointerId)) this.over(e, 0.5); });
    for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, e => this.up(e.pointerId));
    // iPhones otherwise zoom, select or show their magnifying glass.
    for (const n of ['touchstart', 'touchmove', 'contextmenu', 'gesturestart', 'dblclick']) pad.addEventListener(n, e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', e => this.key(e, true));
    window.addEventListener('keyup', e => this.key(e, false));
    window.addEventListener('blur', () => this.keys.clear());
  }

  // Which buttons there are, and whether there is a joystick: as the minigame says. stick: 'sideways' for one that only slides.
  offer(stick, buttons) { this.still = !stick; this.level = stick === 'sideways'; this.stick.classList.toggle('level', this.level); this.stick.hidden = !stick; this.buttons.forEach((b, i) => { b.hidden = !buttons[i]; }); }

  // A button that comes and goes during a round. A thumb still on it holds nothing.
  give(i, on) {
    if (this.buttons[i].hidden === !on) return;
    this.buttons[i].hidden = !on;
    if (!on) for (const [id, b] of this.thumbs) if (b === i) this.thumbs.set(id, -1);
    this.pressed[i] = false;
    this.show();
  }

  reset() {
    this.stickId = null;
    this.thumbs.clear(); // pointer: the button it holds, or -1
    this.x = this.y = 0;
    this.rest();
    this.keys.clear();
    this.show();
  }

  down(e) {
    const w = this.pad.clientWidth, side = (e.clientX < w / 2) !== this.left;
    try { this.pad.setPointerCapture(e.pointerId); } catch (err) { /* already lifted */ }
    // Inside a button is always the button; on its side of the screen a good way around it counts too.
    if (this.over(e, side ? 0.5 : 0.95) >= 0) return;
    if (side) {
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      this.ox = e.clientX; this.oy = e.clientY;
      this.move(e.clientX, e.clientY);
      return;
    }
    this.thumbs.set(e.pointerId, -1); // it may slide onto a button
  }

  // Presses the nearest button within `reach` of its width. A thumb holds its button until it slides into another one.
  over(e, reach) {
    let best = -1, least = Infinity;
    this.buttons.forEach((b, i) => {
      if (b.hidden) return;
      const r = b.getBoundingClientRect(), far = Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2) - r.width / 2;
      if (far <= r.width * (reach - 0.5) && far < least) { best = i; least = far; }
    });
    if (best >= 0 && this.thumbs.get(e.pointerId) !== best) {
      this.thumbs.set(e.pointerId, best);
      this.pressed[best] = true;
      this.show();
    }
    return best;
  }

  // Forgets presses that nobody asked for.
  rest() { this.pressed = this.buttons.map(() => false); }

  move(x, y) {
    if (this.level) this.oy = y;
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
    this.thumbs.delete(id);
    this.show();
  }

  key(e, down) {
    const button = BUTTON_KEYS[e.code];
    if (!KEYS[e.code] && button === undefined) return;
    if (!down) { this.keys.delete(e.code); return; }
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (button !== undefined && this.buttons[button].hidden) return;
    this.keys.add(e.code);
    if (button !== undefined && !e.repeat) this.pressed[button] = true;
  }

  show() {
    const on = this.stickId !== null;
    this.stick.classList.toggle('on', on);
    this.stick.style.transform = on ? `translate(${this.ox}px, ${this.oy}px)` : '';
    this.knob.style.transform = on ? `translate(${this.x * REACH}px, ${-this.y * REACH}px)` : '';
    const held = [...this.thumbs.values()];
    this.buttons.forEach((b, i) => b.classList.toggle('on', held.includes(i)));
  }

  // x right, y up, length up to 1; dx, dy: the same direction at full length, however little the thumb moved.
  // pressed: for each button, whether it went down since the last call, so no short tap is lost. held: whether it is down.
  read() {
    let { x, y } = this;
    const held = this.buttons.map((b, i) => [...this.thumbs.values()].includes(i));
    for (const k of this.keys) if (KEYS[k]) { x += KEYS[k][0]; y += KEYS[k][1]; } else held[BUTTON_KEYS[k]] = true;
    if (this.still) x = y = 0;
    if (this.level) y = 0;
    const l = Math.hypot(x, y), { pressed } = this;
    this.rest();
    if (l < DEAD) return { x: 0, y: 0, dx: 0, dy: 0, pressed, held };
    const size = Math.min(1, (l - DEAD) / (1 - DEAD)) / l;
    return { x: x * size, y: y * size, dx: x / l, dy: y / l, pressed, held };
  }
}
