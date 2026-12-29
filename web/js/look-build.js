// Runs the Blood models (wasm/look.wasm) in a worker, so that building never holds up a game: this file is both the
// worker and what the page uses to talk to it. Only moves bytes. Contract: look/README.md.

const URL_WASM = new URL('../wasm/look.wasm', import.meta.url);
export const CORNER = 24, EFFECT = 11; // bytes of a corner, numbers of an effect

// Every material has a program, so the triangles of a part are put in that order. Returns [material, the first index, how
// many] for each.
const sorted = (corners, all, from, n) => {
  const part = all.subarray(from, from + n), piles = new Map();
  for (let i = 0; i < n; i += 3) {
    const k = corners[part[i] * CORNER + 19] & 31;
    if (!piles.has(k)) piles.set(k, []);
    piles.get(k).push(part[i], part[i + 1], part[i + 2]);
  }
  let at = 0;
  return [...piles].map(([k, list]) => { part.set(list, at); at += list.length; return [k, from + at - list.length, list.length]; });
};

export class Models {
  static async load(bytes) {
    if (!bytes) {
      const r = await fetch(URL_WASM);
      if (!r.ok) throw new Error('The looks (look.wasm) are missing on this server.');
      bytes = await r.arrayBuffer();
    }
    return new Models((await WebAssembly.instantiate(bytes, {})).instance.exports);
  }

  constructor(x) { this.x = x; if (x.__wasm_call_ctors) x.__wasm_call_ctors(); }

  // Calls f(pointer) with room for n values of a kind, and returns the first ones as a copy: as many as f says.
  read(Kind, n, f, each = 1) {
    const { x } = this, size = Math.max(1, n) * Kind.BYTES_PER_ELEMENT, p = x.blood_alloc(size, 16) >>> 0;
    if (!p) throw new Error('Out of memory while building a look.');
    try {
      const got = Math.min(n, (f(p) >>> 0) * each);
      return new Kind(x.memory.buffer, p, got).slice();
    } finally { x.blood_free(p, size); }
  }

  themes() {
    return Array.from(this.read(Uint32Array, 64, p => this.x.lk_themes(p, 64)), number => ({ number, key: this.text(number, 0), name: this.text(number, 1), colors: Array.from(this.about(number).numbers.slice(27, 36)) }));
  }
  text(theme, what) { const n = this.x.lk_text(theme, what, 0, 0) >>> 0; return new TextDecoder().decode(this.read(Uint8Array, n, p => this.x.lk_text(theme, what, p, n))); }
  about(theme) { return { numbers: this.read(Float32Array, 36, p => this.x.lk_numbers(theme, p, 36)), shader: this.text(theme, 2) }; }

  arena(theme, long, corner, detail, room) { return this.mesh(this.x.lk_build_in(theme, long, corner, detail, room)); }
  thing(theme, kind, detail) { return this.mesh(this.x.lk_thing(theme, kind, detail)); }

  mesh(h) {
    if (!h) return null;
    const { x } = this;
    try {
      const [bytes, a, b, c, effects] = this.read(Uint32Array, 5, p => x.lk_sizes(h, p, 5)), n = a + b + c;
      const corners = this.read(Uint8Array, bytes, p => x.lk_corners(h, p, bytes)), indices = this.read(Uint16Array, n, p => x.lk_indices(h, p, n));
      return { parts: [a, b, c], solid: sorted(corners, indices, a, b), clear: sorted(corners, indices, a + b, c), corners, indices,
        effects: this.read(Float32Array, effects * EFFECT, p => x.lk_effects(h, p, effects * EFFECT), EFFECT) };
    } finally { x.lk_close(h); }
  }

  picture(theme, size) { return this.read(Uint8Array, size * size * 4, p => this.x.lk_picture(theme, size, 0, p, size * size * 4), size * 4); }
}

const buffers = r => r && typeof r === 'object' ? Object.values(r).filter(v => ArrayBuffer.isView(v)).map(v => v.buffer).concat(ArrayBuffer.isView(r) ? [r.buffer] : []) : [];
const answer = async (models, { job, args }) => (await models)[job](...args);

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const models = Models.load();
  models.catch(() => {}); // each job reports it
  self.onmessage = async ({ data }) => {
    try { const result = await answer(models, data); self.postMessage({ id: data.id, result }, buffers(result)); } catch (e) { self.postMessage({ id: data.id, error: e.message || String(e) }); }
  };
}

// The same jobs, answered by a promise. Without a worker they run on the page itself.
export class Builder {
  constructor() {
    this.waiting = new Map(); this.n = 0;
    try {
      this.worker = new Worker(import.meta.url, { type: 'module' });
      this.worker.onmessage = ({ data }) => { const w = this.waiting.get(data.id); if (!w) return; this.waiting.delete(data.id); data.error ? w.no(new Error(data.error)) : w.ok(data.result); };
      this.worker.onerror = e => { e.preventDefault(); this.alone(); };
    } catch (e) { this.alone(); }
  }
  alone() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.models = this.models || Models.load();
    const old = [...this.waiting.values()];
    this.waiting.clear();
    old.forEach(w => answer(this.models, w.what).then(w.ok, w.no));
  }
  ask(job, ...args) {
    const what = { id: ++this.n, job, args };
    if (!this.worker) return answer(this.models, what);
    return new Promise((ok, no) => { this.waiting.set(what.id, { ok, no, what }); this.worker.postMessage(what); });
  }
  close() { if (this.worker) this.worker.terminate(); }
}
