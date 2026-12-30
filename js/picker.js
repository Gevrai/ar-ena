// Choosing one's marble: 16 colours and 16 kinds, as the arena draws them. Used in the lobby and alone.
import { COLORS, COLOR_NAMES, css } from './skins.js';

const PICTURE = 100; // pixels of a picture

// Pictures of marbles, one strip for each colour asked for.
export class Pictures {
  // paint(color, size): Look.pictures
  constructor(paint) { this.paint = paint; this.strips = {}; }
  // They are painted anew the next time.
  forget() { this.strips = {}; }
  canvas() { const c = document.createElement('canvas'); c.width = c.height = PICTURE; return c; }
  put(canvas, color, pattern) {
    const strip = this.strips[color] = this.strips[color] || this.paint(color, PICTURE), c = canvas.getContext('2d');
    c.clearRect(0, 0, PICTURE, PICTURE);
    c.putImageData(strip, -pattern * PICTURE, 0);
  }
}

export class Picker {
  // act({color or pattern}): one was chosen
  constructor(colors, patterns, pictures, act) {
    this.pictures = pictures;
    const cells = (box, what, inside) => COLORS.map((_, i) => {
      const b = document.createElement('button');
      b.append(inside(i));
      b.onclick = () => act({ [what]: i });
      box.append(b);
      return b;
    });
    this.colorCells = cells(colors, 'color', i => { const e = document.createElement('i'); e.style.background = css(i); return e; });
    this.patternCells = cells(patterns, 'pattern', () => pictures.canvas());
  }

  // The names of the kinds, for screen readers; they come with the kinds.
  named(names) { this.patternCells.forEach((b, i) => b.setAttribute('aria-label', names[i])); }

  // taken: a map from colours to the names of those who have them.
  show(color, pattern, taken = new Map()) {
    this.colorCells.forEach((b, i) => { b.disabled = taken.has(i); b.setAttribute('aria-pressed', String(i === color)); b.setAttribute('aria-label', COLOR_NAMES[i] + (taken.has(i) ? ', taken by ' + taken.get(i) : '')); });
    this.patternCells.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === pattern)); });
    const { strips } = this.pictures;
    if (this.painted && this.painted === strips[color]) return;
    this.patternCells.forEach((b, i) => this.pictures.put(b.firstChild, color, i));
    this.painted = this.pictures.strips[color];
  }
}
