// The game on the screen: joins a source of the game (game.js), the thumbs, the drawing and the words around them.
import { LocalGame, HEAD, EACH, SLOTS, LOBBY, COUNTDOWN, PLAY, OVER, PLAYING, PROTECTED, HIT, DASH, FALL, GONE, WON, START, JUMP, LAND, DASH_BIT, JUMP_BIT, JUMP_SPEED } from './game.js';
import { Controls, Heading } from './controls.js';
import { Arena, css } from './arena.js';
import { Tuning } from './tune.js';
import { load, save, send } from './net.js';

const $ = id => document.getElementById(id);
const LOST = 2000;    // ms without an arena until the round pauses
const RETURN = 1800;  // ms of countdown before it goes on
const EARLY = 150;    // ms a dash pressed too early is kept
const PAUSED = 4;     // game_phase in the telemetry, next to the four of the core
const WHY = {
  lost: 'The arena is lost. Look at the tracker.', away: 'The arena is out of the picture.', hand: 'First place the arena.',
  gap: 'The picture stood still.', menu: 'The menu is open.',
};

const LEVELS = ['easy', 'medium', 'hard'];

const p95 = a => { const s = a.splice(0).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : undefined; };
const buzz = ms => { if (navigator.vibrate && !(navigator.userActivation && !navigator.userActivation.hasBeenActive)) navigator.vibrate(ms); };
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };

// Is any part of the arena in the picture? Asked at its middle and eight places of its rim.
export const inPicture = (proj, view, radius) => {
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI / 4, x = i < 8 ? radius * Math.cos(a) : 0, z = i < 8 ? radius * Math.sin(a) : 0;
    const [cx, cy, cz] = [0, 1, 2].map(k => view[k] * x + view[8 + k] * z + view[12 + k]), w = -cz;
    if (w > 0 && Math.abs(proj[0] * cx + proj[8] * cz) < w && Math.abs(proj[5] * cy + proj[9] * cz) < w) return true;
  }
  return false;
};

export class GameScreen {
  constructor(gl, root) {
    this.root = root;
    this.arena = new Arena(gl);
    this.heading = new Heading();
    this.controls = new Controls($('pad'), $('stick'), [$('dashButton'), $('jumpButton')]);
    this.tuning = new Tuning($('tuneList'), (what, v, normal) => { if (this.source) { if (v === null) this.source.tune(what, normal); this.source.tune(what, v); } });
    this.steps = []; this.draws = [];
    this.bots = Math.min(7, Math.max(1, load('bots', 3)));
    this.level = Math.min(3, Math.max(1, load('level', 1)));
    this.hand(load('left', false));
    $('fewer').onclick = () => this.choose(this.bots - 1);
    $('more').onclick = () => this.choose(this.bots + 1);
    [...$('levels').children].forEach((b, i) => { b.onclick = () => this.choose(this.bots, i + 1); });
    $('go').onclick = () => this.start();
    $('left').onchange = () => { save('left', $('left').checked); this.hand($('left').checked); };
    $('tuneOpen').onclick = () => { text($('tuneText'), ''); $('panel').hidden = true; $('tune').hidden = false; };
    $('tuneClose').onclick = () => { $('tune').hidden = true; };
    $('tuneNormal').onclick = () => { this.tuning.normal(); text($('tuneText'), 'All numbers are back to normal.'); };
    $('tuneSend').onclick = () => text($('tuneText'), this.tuning.send() ? 'Sent.' : 'Not sent: the test server isn’t there.');
    for (let i = 0; i < SLOTS; i++) {
      const e = document.createElement('span');
      e.style.color = css(i);
      $('others').append(e);
    }
  }

  // goOn: the AR view was closed in between; the round waits where it was.
  async open(goOn) {
    this.seen = this.lastFrame = 0;
    this.shown = '';
    $('game').hidden = false;
    $('tune').hidden = true;
    if (goOn && this.source) return;
    if (!this.source) { const s = await LocalGame.load(); this.source = s; this.tuning.apply((what, v) => s.knows(what, v)); $('jumpButton').hidden = !s.knows(JUMP_SPEED, 2); }
    this.end();
    this.source.open(this.bots, this.level);
    this.reset();
  }

  close() {
    if (this.count) this.end();
    this.controls.reset();
    this.controls.enabled = false;
    $('game').hidden = $('tune').hidden = true;
    this.root.classList.remove('arena');
  }

  hand(left) { $('left').checked = this.controls.left = left; $('game').classList.toggle('left', left); }

  choose(n, level = this.level) {
    this.bots = Math.min(7, Math.max(1, n));
    this.level = level;
    save('bots', this.bots);
    save('level', level);
    if (!this.result) this.source.open(this.bots, level); // the platform shows them already
    this.shown = '';
  }

  reset() {
    this.arena.clear();
    this.count = { falls: 0, hits: 0, dashes: 0, jumps: 0 };
    this.wish = 0; // until when a dash is still wanted
    this.result = null; // {place, title} once it is over for this player
    this.phase = LOBBY;
    this.paused = this.from = this.until = 0;
    this.why = this.word = '';
    this.shown = '';
  }

  start() {
    this.end();
    this.reset();
    this.playLevel = this.level;
    this.source.start(this.bots, this.level);
    this.controls.reset();
  }

  // One batch for each round that is over for this player, at its end or when leaving it.
  end() {
    if (!this.result || this.told) return;
    this.told = true;
    send('round', { seconds: ((this.ended || this.tick) - this.from) / 60, place: this.result.place, ...this.count, bots: this.playing, bot_level: this.playLevel });
  }

  say(word, ms) { this.word = word; this.wordUntil = this.now + ms; }

  happened(e, g) {
    const { me } = this.source, mine = e.slot === me;
    this.arena.event(e, this.now);
    if (e.kind === START) { this.from = e.tick; this.told = false; this.ended = 0; this.playing = this.used(g) - 1; this.say('Go!', 700); }
    if (e.kind === HIT && (mine || e.other === me)) { this.count.hits++; buzz(Math.round(15 + 45 * e.strength)); }
    if (e.kind === DASH && mine) this.count.dashes++;
    if (e.kind === JUMP && mine) this.count.jumps++;
    if (e.kind === LAND && mine) buzz(Math.round(8 + 14 * e.strength));
    if (e.kind === FALL && mine && this.phase !== LOBBY) {
      this.count.falls++;
      buzz([70, 50, 130]);
      const left = g[HEAD + me * EACH + 2];
      if (left) this.say(left === 1 ? 'Last life' : `${left} lives left`, 1300);
    }
    if (e.kind === GONE && mine) {
      this.result = { place: Math.max(1, this.used(g, true)) + 1, title: 'You are out' };
      this.say('Out', 1500);
    }
    if (e.kind === WON) {
      this.ended = e.tick;
      const won = e.slot === me;
      if (won) { this.result = { place: 1 }; buzz([60, 60, 60, 60, 200]); }
      if (!this.result) this.result = { place: 2 };
      this.result.title = won ? 'You win!' : e.slot < 0 ? 'Nobody wins' : `Bot ${e.slot < me ? e.slot + 1 : e.slot} wins`;
      this.result.color = e.slot < 0 ? '' : css(e.slot);
      this.end();
    }
  }

  // How many take part, or still have lives.
  used(g, alive) { let n = 0; for (let s = HEAD; s < HEAD + SLOTS * EACH; s += EACH) if (g[s] && (!alive || g[s + 2])) n++; return n; }

  // f: a picture from any of the views (camera, WebXR, flat). size: the arena's diameter in metres.
  frame(f, size) {
    const { source, controls } = this, now = this.now = performance.now();
    if (!source || !this.count) return;
    const metres = size / 2, placing = !$('hand').hidden;
    const there = !!f.view && f.state > 0, seen = there && inPicture(f.projection, f.view, metres);
    const gap = this.lastFrame !== undefined && now - this.lastFrame > LOST;
    this.lastFrame = now;
    if (seen) this.seen = now;
    if (there) this.heading.look(f.view);
    this.there = there && !placing;

    const menu = !$('panel').hidden || !$('tune').hidden;
    const why = menu ? 'menu' : placing ? 'hand' : gap ? 'gap' : now - this.seen > LOST ? (there ? 'away' : 'lost') : '';
    if (source.canPause && (this.phase === COUNTDOWN || this.phase === PLAY)) this.pause(why, seen && !placing);

    // Presses in the countdown and while paused don't count; what the joystick holds counts again when it goes on.
    controls.enabled = !this.result && (this.phase === COUNTDOWN || this.phase === PLAY);
    if (!this.paused) {
      const c = controls.read();
      if (controls.enabled) this.act(c); else source.input(0, 0, 0);
    } else { controls.rest(); this.wish = 0; }
    const g = source.view(f.t), list = source.events();
    this.phase = g[1]; this.tick = g[0];
    list.forEach(e => this.happened(e, g));
    const t = performance.now();
    this.steps.push(t - now);
    if (f.view) {
      this.arena.draw(f.projection, f.view, f.strength, metres, g, source.me, now, controls.enabled ? this.aim : null);
      this.draws.push(performance.now() - t);
    }
    this.balls = this.used(g); this.lives = g[HEAD + source.me * EACH + 2];
    this.show(g);
  }

  // Passes on what the thumbs want.
  act(c) {
    const play = this.phase === PLAY, { now } = this;
    if (c.pressed[0] && play) this.wish = now + EARLY;
    // Pressed a little too early, before it is ready or just before landing: it waits here.
    const dash = this.wish > now && this.ready === 1 && !this.air;
    if (dash) { this.wish = 0; this.aimed = now + EARLY; }
    // The core looks at the joystick at the moment of the dash, and takes a small push for none: then the ball would
    // dash along its movement and not where the thumb points. So the direction counts in full for that moment.
    const full = this.aimed > now, [x, z] = this.heading.turn(full ? c.dx : c.x, full ? c.dy : c.y);
    this.aim = c.dx || c.dy ? this.heading.turn(c.dx, c.dy) : null;
    this.source.input(x, z, (dash ? DASH_BIT : 0) | (c.pressed[1] && play ? JUMP_BIT : 0));
  }

  pause(why, seen) {
    if (why && (!this.paused || this.until)) { this.paused = 1; this.until = 0; this.source.pause(true); }
    if (why) { this.why = why; return; }
    if (!this.paused) return;
    if (!this.until && seen) this.until = this.now + RETURN;
    if (this.until && this.now >= this.until) { this.paused = this.until = 0; this.source.pause(false); this.say('Go!', 500); }
  }

  // The words and buttons. The page is touched only when something changed.
  show(g) {
    const { me } = this.source, { now, phase } = this, round = phase === COUNTDOWN || phase === PLAY || phase === OVER;
    const own = HEAD + me * EACH, there = g[own + 3] === PLAYING || g[own + 3] === PROTECTED;
    const air = !there || g[own + 5] > g[5] + 0.03, ready = Math.floor(g[own + 14] * 40) / 40;
    if (air !== this.air) { this.air = air; $('jumpButton').classList.toggle('ready', !air); } // neither works in the air
    const can = ready === 1 && !air;
    if (can !== this.can) { this.can = can; $('dashButton').classList.toggle('ready', can); }
    if (ready !== this.ready) { this.ready = ready; $('dashButton').style.setProperty('--k', ready * 360 + 'deg'); }

    let big = '', small = '';
    if (this.paused) {
      big = this.until ? String(Math.ceil((this.until - now) / RETURN * 3)) : 'Paused';
      small = this.until ? '' : WHY[this.why];
    } else if (phase === COUNTDOWN) big = String(Math.ceil(g[2])); else if (now < this.wordUntil) big = this.word;
    text($('big'), big);
    $('big').classList.toggle('word', big.length > 6);
    text($('small'), small);

    const card = this.there && !this.paused && (!round || !!this.result);
    const lives = [];
    if (round) for (let i = 0; i < SLOTS; i++) lives.push(g[HEAD + i * EACH] ? g[HEAD + i * EACH + 2] : -1);
    const key = [phase, round, card, this.there, this.paused, this.controls.enabled, this.level, this.result && this.result.title, ...lives].join();
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('arena', this.there);
    $('pad').classList.toggle('off', !this.controls.enabled || (!!this.paused && !this.until));
    $('mine').hidden = $('others').hidden = !round;
    $('mine').style.color = css(me);
    text($('myLives'), String(Math.max(0, lives[me] || 0)));
    text($('myLivesWord'), lives[me] === 1 ? 'life' : 'lives');
    [...$('others').children].forEach((e, i) => {
      e.hidden = i === me || !(lives[i] >= 0);
      text(e, String(lives[i]));
      e.classList.toggle('gone', lives[i] === 0);
    });
    $('card').hidden = !card;
    text($('title'), this.result ? this.result.title : 'Push the others off');
    $('title').style.color = (this.result && this.result.color) || '';
    text($('place'), this.result ? (this.result.place > 1 ? `Place ${this.result.place} of ${this.playing + 1}` : '') : 'You are the ball under the arrow');
    text($('botCount'), this.bots === 1 ? '1 bot' : `${this.bots} bots`);
    [...$('levels').children].forEach((b, i) => { b.setAttribute('aria-pressed', String(i + 1 === this.level)); text(b, LEVELS[i]); });
    $('fewer').disabled = this.bots <= 1;
    $('more').disabled = this.bots >= 7;
    text($('go'), this.result ? 'Play again' : 'Start');
  }

  get running() { return !!this.source && !this.result && (this.phase === COUNTDOWN || this.phase === PLAY); }

  // For the telemetry, once a second.
  metrics() { return { game_phase: this.paused ? PAUSED : this.phase, game_ms_p95: p95(this.steps), draw_ms_p95: p95(this.draws), balls: this.balls, lives: this.lives }; }
}
