// The synthesizer in Blood (sound/) from JavaScript: the samples of every sound of a theme. This file is also its own
// worker, so that no picture waits for a sound.
export const RATE = 32000;
const NAMES = 64, MOST = RATE * 4, MODES = 32, KINDS = 64;

export class Synth {
  static async load(bytes) {
    bytes = bytes || await (await fetch(new URL('../wasm/sound.wasm', import.meta.url))).arrayBuffer();
    const x = (await WebAssembly.instantiate(bytes, {})).instance.exports;
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    return new Synth(x);
  }

  constructor(x) {
    this.x = x;
    // One room for every answer: the longest sound, then a name and two numbers.
    this.samples = x.blood_alloc(MOST * 4 + NAMES + 8, 16) >>> 0;
    this.name = this.samples + MOST * 4;
    this.facts = this.name + NAMES;
  }

  text(length) { return String.fromCharCode(...new Uint8Array(this.x.memory.buffer, this.name, length)); }

  // What there is, and for every minigame which event plays which sound (255: none).
  about() {
    const { x } = this, themes = [], sounds = [], table = new Uint8Array(MODES * KINDS);
    for (let i = 0, n; (n = x.snd_themes(i, this.name, NAMES)); i++) themes.push(this.text(n));
    for (let i = 0, n; (n = x.snd_sound(i, this.name, NAMES, this.facts, 2)); i++) {
      const [takes, physical] = new Uint32Array(x.memory.buffer, this.facts, 2);
      sounds.push({ name: this.text(n), takes, physical: !!physical });
    }
    for (let m = 0; m < MODES; m++) for (let k = 0; k < KINDS; k++) table[m * KINDS + k] = x.snd_event(m, k);
    return { themes, sounds, table };
  }

  render(theme, sound, take = 0, rate = RATE) {
    const n = this.x.snd_render(theme, sound, take, rate, this.samples, MOST);
    return new Float32Array(this.x.memory.buffer, this.samples, n <= MOST ? n : 0).slice();
  }
}

// The jobs of the worker.
const jobs = {
  about: s => s.about(),
  sound: (s, theme, sound, takes) => Array.from({ length: takes }, (_, take) => s.render(theme, sound, take)),
};

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const synth = Synth.load();
  synth.catch(() => {}); // each job reports it
  self.onmessage = async ({ data: { id, job, args } }) => {
    try {
      const result = jobs[job](await synth, ...args);
      self.postMessage({ id, result }, job === 'sound' ? result.map(a => a.buffer) : []);
    } catch (e) { self.postMessage({ id, error: e.message || String(e) }); }
  };
}

// The same jobs, answered by a promise. Without a worker they run on the page itself, one sound at a time with room for
// pictures between.
export class Renderer {
  constructor() {
    this.waiting = new Map(); this.n = 0;
    try {
      this.worker = new Worker(import.meta.url, { type: 'module' });
      this.worker.onmessage = ({ data }) => { const w = this.waiting.get(data.id); if (!w) return; this.waiting.delete(data.id); data.error ? w.no(new Error(data.error)) : w.ok(data.result); };
      this.worker.onerror = e => { e.preventDefault(); this.alone(); };
    } catch (e) { this.alone(); }
  }
  here(job, args) {
    this.synth = this.synth || Synth.load();
    return new Promise(ok => setTimeout(ok, 8)).then(() => this.synth).then(s => jobs[job](s, ...args));
  }
  alone() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    const old = [...this.waiting.values()];
    this.waiting.clear();
    old.forEach(w => this.here(w.job, w.args).then(w.ok, w.no));
  }
  ask(job, ...args) {
    if (!this.worker) return this.here(job, args);
    const id = ++this.n;
    return new Promise((ok, no) => { this.waiting.set(id, { ok, no, job, args }); this.worker.postMessage({ id, job, args }); });
  }
  close() { if (this.worker) this.worker.terminate(); this.worker = null; }
}
