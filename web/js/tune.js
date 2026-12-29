// The numbers of the game's feel that can be changed while playing (gm_tune, game/README.md), remembered on the phone.
import { load, save, send, server } from './net.js';

// Number for gm_tune, name, meaning, normal value, slider from, to, step.
export const TUNES = [
  [0, 'ACCEL', 'Push of the joystick', 2.8, 0.5, 8, 0.1],
  [1, 'DRAG', 'How fast speed fades', 2.4, 0.2, 8, 0.1],
  [2, 'BRAKE', 'Strongest push against the movement', 2, 1, 5, 0.1],
  [3, 'DASH_SPEED', 'Speed of a dash', 2.3, 0.5, 4.5, 0.1],
  [4, 'DASH_TIME', 'Length of a dash (s)', 0.16, 0.02, 0.6, 0.02],
  [5, 'DASH_REST', 'Time until the next dash (s)', 1.8, 0.2, 4, 0.1],
  [6, 'DASH_WEIGHT', 'Weight of a dashing ball', 2, 1, 10, 0.5],
  [7, 'BOUNCE', 'Bounce of a hit', 0.85, 0, 1, 0.05],
  [8, 'GRAVITY', 'Pull downwards', 8, 2, 30, 0.5],
  [9, 'BALL', 'Size of the balls', 0.15, 0.08, 0.25, 0.005],
  [10, 'LIVES', 'Lives (from the next round)', 3, 1, 9, 1],
  [11, 'COUNTDOWN', 'Countdown (s)', 3, 1, 10, 0.5],
  [12, 'WAIT', 'Wait after a fall (s)', 1, 0.5, 5, 0.1],
  [13, 'PROTECT', 'Protection after coming back (s)', 1.8, 0.5, 6, 0.1],
  [14, 'SHRINK_AFTER', 'Platform shrinks after (s)', 50, 0, 180, 5],
  [15, 'SHRINK_SPEED', 'Speed of shrinking', 0.02, 0.005, 0.1, 0.005],
  [16, 'OVER', 'Time after a round (s)', 5, 1, 15, 0.5],
  [17, 'START_RING', 'Starting places from the middle', 0.62, 0.3, 0.8, 0.02],
  [18, 'JUMP_SPEED', 'Speed of a jump', 2.5, 1, 5, 0.1],
  [19, 'AIR_CONTROL', 'Steering in the air', 0.25, 0, 1, 0.05],
  [20, 'JUMP_REST', 'Rest after landing (s)', 0.15, 0.05, 1, 0.05],
  [21, 'HEAVY', 'Weight after coming back', 6, 1, 20, 0.5],
  [22, 'WALL_BOUNCE', 'Bounce off the lobby’s wall', 0.5, 0, 1, 0.05],
  [100, 'HILL_SIZE', 'Hill: half its width (ball radii)', 1.6, 1.2, 4, 0.05],
  [101, 'HILL_HEIGHT', 'Hill: its height (ball radii)', 1.3, 1.1, 2, 0.05],
  [102, 'HILL_GOAL', 'Hill: time alone on it to win (s)', 20, 1, 120, 1],
  [103, 'HILL_TIME', 'Hill: longest time wins (s)', 90, 5, 280, 5],
  [104, 'HILL_STAY', 'Hill: time in one place before it moves (s)', 15, 5, 60, 0.5],
  [105, 'HILL_WARN', 'Hill: warning before the next place shows (s)', 3, 0.5, 4, 0.5],
  [106, 'HILL_RISE', 'Hill: time to sink, and to rise again (s)', 0.5, 0.2, 2, 0.05],
  [800, 'GOALS_REACH', 'Goals: the phone’s way from the middle to an end (15 cm)', 1, 0.2, 4, 0.05],
  [802, 'GOALS_WIDE', 'Goals: half a paddle (share of half the goal)', 0.42, 0.15, 0.8, 0.01],
  [803, 'GOALS_FASTEST', 'Goals: top speed of a ball', 3.6, 2, 4.8, 0.1],
  [804, 'GOALS_MORE', 'Goals: time until one ball more (s)', 20, 2, 120, 1],
  [805, 'GOALS_EXACT', 'Goals: so far off the touch still hits fully (s)', 0.05, 0, 0.2, 0.01],
  [806, 'GOALS_AWAY', 'Goals: so far off a press adds nothing (s)', 0.25, 0.05, 0.5, 0.01],
];

const short = v => String(Math.round(v * 1000) / 1000);

export class Tuning {
  constructor(list, tell) {
    this.values = load('tune', {}) || {};
    this.tell = tell; // (what, value or null)
    this.rows = TUNES.map(([what, name, meaning, normal, min, max, step]) => {
      const label = document.createElement('label'), value = document.createElement('b'), input = document.createElement('input'), code = document.createElement('small');
      Object.assign(input, { type: 'range', min, max, step, id: 'tune-' + name });
      code.textContent = name;
      label.append(value, meaning, code, input);
      list.append(label);
      const show = () => {
        const v = this.values[name];
        input.value = v === undefined ? normal : v;
        value.textContent = v === undefined ? short(normal) : `${short(v)} (normal ${short(normal)})`;
        label.classList.toggle('changed', v !== undefined);
      };
      input.oninput = () => {
        const v = +input.value;
        if (v === normal) delete this.values[name]; else this.values[name] = v;
        save('tune', this.values);
        tell(what, v === normal ? null : v, normal);
        show();
      };
      show();
      return { what, name, normal, show, label };
    });
  }

  // Tells a new game about every changed number. knows(what, value): numbers this core hasn't are left out.
  apply(knows) {
    this.rows = this.rows.filter(r => { const yes = knows(r.what, r.normal); if (!yes) r.label.remove(); return yes; });
    this.rows.forEach(r => { if (this.values[r.name] !== undefined) this.tell(r.what, this.values[r.name], r.normal); });
  }

  normal() {
    this.values = {};
    save('tune', {});
    this.rows.forEach(r => { this.tell(r.what, null, r.normal); r.show(); });
  }

  // All numbers, changed or not. False when there is no server to take them.
  send() {
    const m = {};
    this.rows.forEach(r => { const v = this.values[r.name]; m[r.name] = v === undefined ? r.normal : v; });
    send('tune', m);
    return server.up;
  }
}
