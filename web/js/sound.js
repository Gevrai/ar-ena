// The sounds of the page. Every sound is computed by the synthesizer in Blood (sound-render.js); here they only go into
// WebAudio. How the game calls this: sound/README.md.
import { Renderer, RATE } from './sound-render.js';

const MASTER = 0.7, VOICES = 12, ROLLS = 3, NONE = 255, KINDS = 64, TOP_SPEED = 1.2, KEPT = 'sound-muted';
// These are not cut off when many sounds come at once.
const HELD = new Set(['go', 'win', 'lose', 'boom', 'goal']);
const clamp = x => Math.max(0, Math.min(1, x || 0));

export class Sound {
  // only: the names of the sounds that will be played; the others are not rendered. Without it all are.
  constructor(only) {
    this.only = only;
    this.renderer = null; // made with the first theme, so that the start of the page waits for nothing
    this.about = null; this.theme = null; this.mode = 0; this.me = 0;
    this.data = []; this.buffers = []; this.voices = []; this.rolls = []; this.last = {};
    this.place = null; this.fuseAt = 0; this.count = null; this.ctx = null;
    try { this.muted = localStorage.getItem(KEPT) === '1'; } catch (e) { this.muted = false; }
    this.ready = false;
    // Browsers let a page make sound only after a touch; iOS also takes it away again (a call, another app).
    this.touched = () => this.unlock();
    this.hidden = () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend().catch(() => {}); else this.ctx.resume().catch(() => {});
    };
    for (const e of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(e, this.touched, true);
    document.addEventListener('visibilitychange', this.hidden);
  }

  // Called by itself on every touch; only from inside one does it do anything the first time.
  unlock() {
    if (document.hidden) return;
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      try { this.ctx = new Context(); } catch (e) { return; }
      this.wire();
    }
    if (this.ctx.state === 'running') return;
    this.ctx.resume().catch(() => {});
    const silence = this.ctx.createBufferSource(); // old Safari wants a sound started inside the touch
    silence.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    silence.connect(this.ctx.destination);
    silence.start(0);
  }

  // voices -> bus (mute) -> limiter -> a curve that no sample gets past -> loudspeaker
  wire() {
    const { ctx } = this, bus = this.bus = ctx.createGain(), limit = ctx.createDynamicsCompressor(), roof = ctx.createWaveShaper();
    bus.gain.value = this.muted ? 0 : MASTER;
    limit.threshold.value = -8; limit.knee.value = 4; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.15;
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) { const x = i / 512 - 1, a = Math.abs(x); curve[i] = a < 0.7 ? x : Math.sign(x) * (0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); }
    roof.curve = curve;
    bus.connect(limit); limit.connect(roof); roof.connect(ctx.destination);
    this.make();
  }

  // Renders a theme (a key of the looks; an unknown one sounds neutral). The old one plays until the new one is ready.
  // Call it when the minigame or theme is chosen, so that it is ready before the round. Resolves when it is.
  async load(theme) {
    if (theme === this.theme) return this.loading;
    this.theme = theme;
    this.loading = (async () => {
      if (!this.renderer) this.renderer = new Renderer();
      const about = this.about || await this.renderer.ask('about');
      this.about = about;
      const number = Math.max(0, about.themes.indexOf(theme)), data = [];
      // One sound at a time: a later load() stops this one.
      for (let i = 0; i < about.sounds.length; i++) {
        if (this.only && !this.only.includes(about.sounds[i].name)) { data.push([]); continue; }
        data.push(await this.renderer.ask('sound', number, i, about.sounds[i].takes));
        if (theme !== this.theme) return;
      }
      this.data = data; this.ready = true;
      this.make();
    })();
    this.loading.catch(() => { if (this.theme === theme) this.theme = null; });
    return this.loading;
  }

  // Samples into WebAudio, as soon as there are both.
  make() {
    const { ctx } = this;
    if (!ctx || !this.ready) return;
    this.buffers = this.data.map(takes => takes.map(samples => {
      const b = ctx.createBuffer(1, samples.length, RATE);
      b.getChannelData(0).set(samples);
      return b;
    }));
    for (const r of this.rolls) this.stop(r);
    this.rolls = [];
  }

  // The running minigame (its number, gm_view 10) and this phone's slot.
  game(mode, me) { this.mode = mode; this.me = me; }

  // Where the phone is, in arena units, as gm_phone takes it.
  ear(x, y, z) { this.place = [x, y, z]; }

  // Quieter with distance.
  near(where) {
    if (!this.place || !where || where.x === undefined) return 1;
    const d = Math.hypot(where.x - this.place[0], (where.y || 0) - this.place[1], where.z - this.place[2]);
    return 1 / (1 + 0.25 * Math.max(0, d - 2));
  }

  // An event of the game: `kind` as in gm_events (or a sound's name), strength 0 to 1, where: {x, y, z, slot} of the
  // event, or nothing. `where.won` says who won when it isn't just the slot (teams).
  event(kind, strength = 1, where, loud = 1) {
    if (!this.about) return;
    let name = kind;
    if (typeof kind === 'number') {
      const i = kind >= 0 && kind < KINDS ? this.about.table[this.mode * KINDS + kind] : NONE;
      if (i === NONE || i === undefined) return;
      name = this.about.sounds[i].name;
      if (name === 'win' && !(where && (where.won !== undefined ? where.won : where.slot === this.me))) name = 'lose';
    }
    this.play(name, strength, where, 1, loud);
  }

  play(name, strength = 1, where, rate = 1, share = 1) {
    const { ctx } = this;
    // While nothing can be heard nothing is queued, or it would all come at once later.
    if (!ctx || ctx.state !== 'running' || this.muted || document.hidden || !this.ready) return;
    const i = this.about.sounds.findIndex(s => s.name === name);
    if (i < 0 || !this.buffers[i] || !this.buffers[i].length) return;
    const sound = this.about.sounds[i], now = ctx.currentTime;
    let loud = this.near(where) * share;
    if (sound.physical) loud *= 0.15 + 0.85 * Math.sqrt(clamp(strength));
    // Many knocks at the same moment are one, unless a later one is much harder.
    const last = this.last[i];
    if (last && now - last.at < 0.04 && loud < last.loud * 1.5) return;
    this.last[i] = { at: now, loud };
    this.voices = this.voices.filter(v => v.end > now);
    while (this.voices.length >= VOICES - ROLLS) {
      const k = Math.max(0, this.voices.findIndex(v => !v.held));
      this.stop(this.voices.splice(k, 1)[0]);
    }
    const takes = this.buffers[i], take = takes.length > 1 ? (last ? (last.take + 1 + (Math.random() * (takes.length - 1) | 0)) % takes.length : 0) : 0;
    this.last[i].take = take;
    const voice = this.start(takes[take], loud, rate, false);
    voice.held = HELD.has(name);
    voice.end = now + takes[take].duration / rate;
    this.voices.push(voice);
  }

  start(buffer, loud, rate, loop, offset = 0) {
    const { ctx } = this, source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = loop; source.playbackRate.value = rate;
    gain.gain.value = loud;
    source.connect(gain); gain.connect(this.bus);
    source.onended = () => gain.disconnect();
    source.start(0, offset);
    return { source, gain };
  }

  stop(voice) {
    const now = this.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, 0.008); // at once would click
    voice.source.stop(now + 0.05);
  }

  // Every picture: the speed of every ball that rolls on the ground (0 or nothing: not), in half widths a second.
  // Three are heard: the ball of slot `me` if it is told, and the fastest of the others, which are then quieter. Pitch and
  // loudness follow the speed.
  roll(speeds, me = -1) {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running' || !this.ready) return;
    const i = this.about.sounds.findIndex(s => s.name === 'roll');
    if (!this.rolls.length) {
      if (!Array.from(speeds).some(v => v > 0)) return;
      const b = this.buffers[i][0];
      for (let k = 0; k < ROLLS; k++) this.rolls.push({ ...this.start(b, 0, 1, true, b.duration * k / ROLLS), loud: 0, rate: 1 });
    }
    const fast = Array.from(speeds, (v, i) => (i === me ? 0 : v || 0)).sort((a, b) => b - a), now = ctx.currentTime, told = me >= 0;
    if (told) fast.unshift(speeds[me] || 0);
    this.rolls.forEach((r, k) => {
      const v = clamp((fast[k] || 0) / TOP_SPEED), loud = (k ? (told ? 0.4 : 0.7) : 1) * Math.pow(v, 1.4), rate = (0.65 + 0.7 * v) * [1, 1.09, 0.92][k];
      if (Math.abs(loud - r.loud) > 0.01 || (!loud && r.loud)) r.gain.gain.setTargetAtTime(r.loud = loud, now, 0.05);
      if (Math.abs(rate - r.rate) > 0.01) r.source.playbackRate.setTargetAtTime(r.rate = rate, now, 0.08);
    });
  }

  // Every picture: how far the bomb's fuse has burnt, 0 to 1, or null. It ticks faster and higher towards the end.
  fuse(burnt, where) {
    if (burnt === null || burnt === undefined) { this.fuseAt = 0; return; }
    const now = performance.now(), k = clamp(burnt);
    if (now < this.fuseAt) return;
    this.fuseAt = now + 1000 - 860 * k;
    this.play('fuse', 1, where, 1 + 0.5 * k);
  }

  // Every picture: the seconds left of the countdown, or null. A tick for each whole second; "go" is the start event.
  countdown(left) {
    const n = left > 0 ? Math.ceil(left) : null;
    if (n !== null && n <= 3 && (this.count === null || n < this.count)) this.play('tick');
    this.count = n === null || this.count === null || n > this.count + 1 ? n : Math.min(n, this.count);
  }

  mute(on) {
    this.muted = !!on;
    try { localStorage.setItem(KEPT, on ? '1' : '0'); } catch (e) { /* a private window */ }
    if (this.bus) this.bus.gain.setTargetAtTime(on ? 0 : MASTER, this.ctx.currentTime, 0.01);
  }

  close() {
    for (const e of ['touchend', 'pointerup', 'click', 'keydown']) removeEventListener(e, this.touched, true);
    document.removeEventListener('visibilitychange', this.hidden);
    if (this.renderer) this.renderer.close();
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
  }
}
