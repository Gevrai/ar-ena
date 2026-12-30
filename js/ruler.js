// While the play area is being set: its outline on the table, where the arena doesn't fill it, and a line with two arrows along
// two of its sides, which says which one is X and which is Y and how long it is. Lies over the picture as SVG, so it works in every view.
const NS = 'http://www.w3.org/2000/svg', AWAY = 0.09; // beside the edge by this share of the shorter side
const make = (tag, box, more = {}) => { const e = document.createElementNS(NS, tag); for (const k in more) e.setAttribute(k, more[k]); box.append(e); return e; };

export class Ruler {
  constructor(svg) {
    this.svg = svg; this.side = [1, 1];
    this.frame = make('path', svg, { class: 'area' });
    this.lines = ['X', 'Y'].map(name => {
      const g = make('g', svg, { 'data-side': name });
      return { name, g, dark: make('path', g, { class: 'dark' }), path: make('path', g), word: make('text', g, { 'text-anchor': 'middle', 'dominant-baseline': 'central' }) };
    });
  }

  hide() { if (!this.svg.hasAttribute('hidden')) this.svg.setAttribute('hidden', ''); }

  // view: from the table to the camera; port: the picture in pixels of the canvas, w wide in all; half: the area's half sides
  // in metres; cm: what the sliders say; moved: 'x_cm' or 'y_cm' while that one is dragged;
  // outlined: is the arena another one than the area?
  draw(projection, view, port, canvas, half, cm, moved, outlined) {
    this.svg.removeAttribute('hidden');
    const k = canvas.clientWidth / canvas.width, at = (x, z) => {
      const c = [0, 1, 2].map(i => view[i] * x + view[8 + i] * z + view[12 + i]), [a, b, w] = [0, 1, 3].map(i => projection[i] * c[0] + projection[4 + i] * c[1] + projection[8 + i] * c[2] + projection[12 + i]);
      return w > 0.001 ? [(port[0] + (a / w + 1) / 2 * port[2]) * k, (canvas.height - port[1] - port[3] + (1 - b / w) / 2 * port[3]) * k] : null;
    };
    // On the two sides nearer to the eye; one that is nearly the same as the other doesn't take turns with it.
    const eye = [0, 1].map(i => -(view[i * 8] * view[12] + view[i * 8 + 1] * view[13] + view[i * 8 + 2] * view[14]));
    [1, 0].forEach((axis, i) => { if (Math.abs(eye[axis]) > half[axis] * 0.3) this.side[i] = Math.sign(eye[axis]); });
    const off = Math.max(AWAY * 2 * Math.min(...half), 0.05 * Math.max(...half)), z = this.side[0] * (half[1] + off), x = this.side[1] * (half[0] + off);
    const middle = at(0, 0), ends = [[at(-half[0], z), at(half[0], z)], [at(x, -half[1]), at(x, half[1])]];
    const [a, b] = half, round = outlined ? [at(-a, -b), at(a, -b), at(a, b), at(-a, b)] : [null];
    this.frame.setAttribute('d', round.every(Boolean) ? `M${round.join('L')}Z` : '');
    this.frame.classList.toggle('on', moved === 'x_cm' || moved === 'y_cm');
    this.lines.forEach((l, i) => {
      const [p, q] = ends[i], on = moved === (i ? 'y_cm' : 'x_cm');
      l.g.style.display = p && q ? '' : 'none';
      if (!p || !q) return;
      const far = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u = [(q[0] - p[0]) / far, (q[1] - p[1]) / far], s = Math.min(12, far / 4), head = ([ax, ay], d) => `M${ax + (d * u[0] - u[1] * 0.6) * s} ${ay + (d * u[1] + u[0] * 0.6) * s}L${ax} ${ay}L${ax + (d * u[0] + u[1] * 0.6) * s} ${ay + (d * u[1] - u[0] * 0.6) * s}`;
      const d = `M${p}L${q}${head(p, 1)}${head(q, -1)}`;
      l.path.setAttribute('d', d); l.dark.setAttribute('d', d);
      l.g.setAttribute('class', on ? 'on' : '');
      const said = `${l.name} ${Math.round(cm[i])} cm`, w = this.svg.clientWidth || 360;
      if (l.word.textContent !== said) l.word.textContent = said;
      // Outside of the line, away from the area.
      const x = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2, out = middle && (u[0] * (middle[1] - y) - u[1] * (middle[0] - x)) > 0 ? 1 : -1;
      l.word.setAttribute('x', Math.min(w - 46, Math.max(46, x + out * u[1] * 48))); l.word.setAttribute('y', y - out * u[0] * 18);
    });
  }
}
