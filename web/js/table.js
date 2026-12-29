// What there is to draw at one moment, put together for the minigames' modules (modes/) and look.js from the game's numbers (game.js). The objects are used again for every picture, so nobody may keep one.
import { HEAD, EACH, SLOTS, LOBBY, THINGS, THING, MOST_THINGS, PLACE, OUT, WAITING, floorAt } from './game.js';

const pool = (n, make) => Array.from({ length: n }, make);

export class Table {
  constructor() {
    this.allThings = pool(MOST_THINGS, () => ({})); this.allBalls = pool(SLOTS, () => ({ q: new Float32Array(4) })); this.allPhones = pool(SLOTS, () => ({}));
    this.things = []; this.balls = []; this.phones = [];
    this.shape = { x: 1, z: 1, corner: 1 }; this.full = { x: 1, z: 1, corner: 1 };
    this.names = new Array(SLOTS).fill(''); this.colors = pool(SLOTS, (_, i) => i); this.patterns = new Uint8Array(SLOTS);
    this.badges = new Array(SLOTS).fill(0);
    this.me = 0; this.aim = null; this.now = 0;
  }

  // The height of the ground at a place.
  floor(x, z) { return floorAt(this.g, x, z); }

  // As in Look.draw().
  fill(g, me, now, aim, { things = g.subarray(THINGS + 1), n = g[THINGS], walls = g[1] === LOBBY, scores = null, phones = null, page = null, teams = null } = {}) {
    const { shape, full } = this;
    this.g = g; this.now = now; this.me = me; this.aim = aim; this.walls = walls; this.page = page; this.teams = teams;
    this.phase = g[1]; this.seconds = g[2];
    shape.x = g[4]; shape.z = g[8]; shape.corner = g[9];
    // It shrinks by the same length on all sides; in the lobby and before that this is the shape itself.
    if (g[4] >= 1) { full.z = g[8]; full.corner = g[9]; } else if (full.z < g[8]) { full.z = g[8] + 1 - g[4]; full.corner = 1; }
    this.shrinks = g[4] < 1;
    this.things.length = this.balls.length = this.phones.length = 0;
    for (let i = 0, s = 0; i < Math.min(n, MOST_THINGS); i++, s += THING) {
      const t = this.allThings[i];
      t.kind = things[s]; t.state = things[s + 1]; t.x = things[s + 2]; t.y = things[s + 3]; t.z = things[s + 4]; t.hx = things[s + 5]; t.hy = things[s + 6]; t.hz = things[s + 7]; t.owner = things[s + 8]; t.progress = things[s + 9]; t.corner = things[s + 10]; t.extra = things[s + 11];
      this.things.push(t);
    }
    for (let slot = 0, s = HEAD; slot < SLOTS; slot++, s += EACH) {
      this.badges[slot] = scores ? Math.floor(scores[slot] + 0.001) : g[s + 2];
      if (!g[s] || g[s + 3] === OUT || g[s + 3] === WAITING) continue; // also all of them in a minigame without a joystick
      const b = this.allBalls[slot];
      b.slot = slot; b.state = g[s + 3]; b.x = g[s + 4]; b.y = g[s + 5]; b.z = g[s + 6]; b.r = g[5]; b.ready = g[s + 14]; b.left = g[s + 15];
      for (let k = 0; k < 4; k++) b.q[k] = g[s + 10 + k];
      b.floor = floorAt(g, b.x, b.z);
      this.balls.push(b);
    }
    if (phones) for (let slot = 0; slot < SLOTS; slot++) {
      const s = slot * PLACE, p = this.allPhones[slot];
      if (slot === me || !g[HEAD + slot * EACH] || !(phones[s + 3] || phones[s + 4] || phones[s + 5])) continue;
      p.slot = slot; p.x = phones[s]; p.y = phones[s + 1]; p.z = phones[s + 2]; p.ax = phones[s + 3]; p.ay = phones[s + 4]; p.az = phones[s + 5];
      this.phones.push(p);
    }
    return this;
  }
}
