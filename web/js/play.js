// The game on the screen: joins a source of the game (game.js), the thumbs, the drawing and the words around them.
import { LocalGame, HEAD, EACH, SLOTS, LOBBY, COUNTDOWN, PLAY, OVER, PLAYING, PROTECTED, HIT, DASH, FALL, GONE, WON, START, JUMP, LAND, DASH_BIT, JUMP_BIT, JUMP_SPEED } from './game.js';
import { Controls, Heading } from './controls.js';
import { Arena } from './arena.js';
import { RemoteGame } from './remote.js';
import { Lobby } from './lobby.js';
import { css, wordCss } from './skins.js';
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
  // on: {refused(code), gone(), seat(room, token), room()}: what the page has to do when playing with others.
  constructor(gl, root, on = {}) {
    this.root = root;
    this.on = on;
    this.arena = new Arena(gl);
    this.heading = new Heading();
    this.controls = new Controls($('pad'), $('stick'), [$('dashButton'), $('jumpButton')]);
    this.tuning = new Tuning($('tuneList'), (what, v, normal) => { if (this.local) { if (v === null) this.local.tune(what, normal); this.local.tune(what, v); } });
    this.steps = []; this.draws = [];
    this.bots = Math.min(7, Math.max(1, load('bots', 3)));
    this.level = Math.min(3, Math.max(1, load('level', 1)));
    this.hand(load('left', false));
    $('fewer').onclick = () => this.choose(this.bots - 1);
    $('more').onclick = () => this.choose(this.bots + 1);
    [...$('levels').children].forEach((b, i) => { b.onclick = () => this.choose(this.bots, i + 1); });
    $('go').onclick = () => { if (this.remote) this.remote.wish({ start: true }); else this.start(); };
    $('toLobby').onclick = () => this.remote.wish({ lobby: true });
    this.skin = { color: Math.min(15, Math.max(0, load('color', 0) | 0)), pattern: Math.min(15, Math.max(0, load('pattern', 0) | 0)) };
    this.names = new Array(SLOTS).fill(''); this.colors = Array.from({ length: SLOTS }, (_, i) => i);
    this.lobby = new Lobby({ wish: w => this.remote.wish(w), skin: w => this.dress(w), pictures: (c, size) => this.arena.pictures(c, size) });
    document.addEventListener('visibilitychange', () => { if (this.remote) { if (document.hidden) this.remote.sleep(); else this.remote.wake(); } });
    $('left').onchange = () => { save('left', $('left').checked); this.hand($('left').checked); };
    $('tuneOpen').onclick = () => { text($('tuneText'), ''); $('panel').hidden = true; $('tune').hidden = false; };
    $('tuneClose').onclick = () => { $('tune').hidden = true; };
    $('tuneNormal').onclick = () => { this.tuning.normal(); text($('tuneText'), 'All numbers are back to normal.'); };
    $('tuneSend').onclick = () => text($('tuneText'), this.tuning.send() ? 'Sent.' : 'Not sent: the test server isn’t there.');
    for (let i = 0; i < SLOTS; i++) {
      const e = document.createElement('span');
      $('others').append(e);
    }
  }

  // goOn: the AR view was closed in between; the round waits where it was, or went on with the others.
  // seat: to play with others, {way (link.js), phone: is it to a phone?, code: '' for a new game, token, name, first: what a new game starts with}.
  async open(goOn, seat) {
    this.seen = this.lastFrame = 0;
    this.shown = '';
    $('game').hidden = false;
    $('tune').hidden = true;
    // The way to a phone can't be found again by itself, so it also stays when only the AR view didn't start.
    if (this.source && (goOn || seat && seat.phone && this.remote && this.remote.way === seat.way)) return;
    this.leaveRoom();
    this.root.classList.toggle('together', !!seat);
    this.root.classList.toggle('phone', !!seat && !!seat.phone);
    if (seat) {
      this.lobby.fresh(seat.code);
      const r = await RemoteGame.load();
      this.end();
      this.reset();
      this.source = this.remote = r;
      $('jumpButton').hidden = !r.knows(JUMP_SPEED, 2);
      let first = seat.code ? null : seat.first;
      r.onRoom = () => {
        if (first && r.isHost) { const w = first; first = null; r.wish({ diameter_cm: w.diameter_cm }); r.wish({ tag_mm: w.tag_mm }); r.wish({ bots: w.bots, bot_level: w.bot_level, lives: w.lives }); }
        this.dressed();
      };
      r.onSeat = (room, token) => this.on.seat(room, token);
      r.onRefused = code => this.on.refused(code);
      r.onStatus = s => { this.shown = ''; if (s === 'gone') this.on.gone(r.sat); if (s === 'on') this.lobby.show(r); };
      r.open(seat.way, seat.code, { name: seat.name, ...this.skin }, seat.token);
      return;
    }
    if (!this.local) { const s = await LocalGame.load(); this.local = s; this.tuning.apply((what, v) => s.knows(what, v)); }
    this.source = this.local;
    $('jumpButton').hidden = !this.local.knows(JUMP_SPEED, 2);
    this.end();
    this.source.open(this.bots, this.level);
    this.dressBots();
    this.reset();
  }

  // The AR view closes. A game with others goes on meanwhile; leaveRoom() leaves it.
  close() {
    if (this.count) this.end();
    this.controls.reset();
    this.controls.enabled = false;
    if (this.remote) this.remote.sleep();
    $('game').hidden = $('tune').hidden = true;
    this.root.classList.remove('arena', 'lobby');
  }

  leaveRoom() {
    if (!this.remote) return;
    this.remote.end();
    this.remote = this.source = null;
    this.root.classList.remove('together', 'phone', 'hosting', 'lobby');
  }

  // ---- Names and skins
  look(slot, name, color, pattern) {
    this.names[slot] = name; this.colors[slot] = color;
    this.arena.look(slot, name, color, pattern);
    $('others').children[slot].style.color = wordCss(color);
    if (this.source && slot === this.source.me) $('mine').style.color = wordCss(color);
  }

  // Alone against bots: they take the other colours in turn.
  dressBots() {
    const { me } = this.source, free = this.colors.map((_, i) => i).filter(i => i !== this.skin.color);
    for (let i = 0, k = 0; i < SLOTS; i++) if (i === me) this.look(i, load('name', '') || 'You', this.skin.color, this.skin.pattern); else { this.look(i, `Bot ${++k}`, free[k - 1], k % 16); }
  }

  // The list of players arrived.
  dressed() {
    const { remote } = this, { players } = remote.room;
    for (const p of players) this.look(p.slot, p.name, p.color & 15, p.pattern & 15);
    this.root.classList.toggle('hosting', remote.isHost);
    this.lobby.show(remote);
    this.shown = '';
    this.on.room();
  }

  // Remembered as wished; if somebody else was faster, the list of players tells the colour it became.
  dress(what) { Object.assign(this.skin, what); for (const k in what) save(k, what[k]); this.remote.wish(what); }

  hand(left) { $('left').checked = this.controls.left = left; $('game').classList.toggle('left', left); }

  choose(n, level = this.level) {
    this.bots = Math.min(7, Math.max(1, n));
    this.level = level;
    save('bots', this.bots);
    save('level', level);
    if (!this.result) { this.source.crowd(this.bots, level); this.dressBots(); } // they drop in at once
    this.shown = '';
  }

  reset() {
    this.arena.clear();
    this.count = { falls: 0, hits: 0, dashes: 0, jumps: 0 };
    this.wish = 0; // until when a dash is still wanted
    this.result = null; // {place, title} once it is over for this player
    this.phase = LOBBY;
    this.watching = this.told = false;
    this.alive = 0;
    this.paused = this.from = this.until = 0;
    this.why = this.word = '';
    this.shown = '';
  }

  start() {
    this.end();
    this.reset();
    this.playLevel = this.level;
    this.source.start(this.bots, this.level);
    this.dressBots();
    this.controls.reset();
  }

  // One batch for each round that is over for this player, at its end or when leaving it.
  end() {
    if (!this.result || this.told) return;
    this.told = true;
    send('round', { seconds: ((this.ended || this.tick) - this.from) / 60, place: this.result.place, ...this.count, bots: this.remote ? this.lobby.bots : this.playing, bot_level: this.remote ? this.lobby.bot_level : this.playLevel, people: this.remote ? this.remote.people : undefined });
  }

  say(word, ms) { this.word = word; this.wordUntil = this.now + ms; }

  happened(e, g) {
    const { me } = this.source, mine = e.slot === me;
    this.arena.event(e, this.now);
    if (e.kind === START) { this.began(e.tick, g); this.say('Go!', 700); }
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
    if (this.remote) return; // there an event can get lost; follow() sees the same in the states
    if (e.kind === GONE && mine) this.isOut(g);
    if (e.kind === WON) this.won(e.slot, e.tick);
  }

  began(tick, g) { this.from = tick; this.told = false; this.ended = 0; this.playing = this.used(g, true) - 1; }

  isOut(g) {
    this.result = { place: Math.max(1, this.used(g, true)) + 1, title: 'You are out' };
    this.say('Out', 1500);
  }

  won(slot, tick) {
    this.ended = tick;
    const won = slot === this.source.me;
    if (won) { this.result = { place: 1 }; buzz([60, 60, 60, 60, 200]); }
    if (!this.result) this.result = { place: this.watching ? 0 : 2 };
    this.result.title = won ? 'You win!' : slot < 0 ? 'Nobody wins' : `${this.names[slot]} wins`;
    this.result.color = slot < 0 ? '' : wordCss(this.colors[slot]);
    if (this.watching) this.told = true; // nothing to report of a round only watched
    this.end();
  }

  // With others: what the round does to this player, read from the states.
  follow(g, before) {
    const { phase } = this, lives = g[HEAD + this.source.me * EACH + 2], playing = phase === COUNTDOWN || phase === PLAY;
    if (!g[HEAD + this.source.me * EACH]) return; // no state yet
    if (playing && before !== COUNTDOWN && before !== PLAY || phase === LOBBY && before !== LOBBY) {
      const tick = g[0];
      this.end();
      this.reset();
      this.phase = phase;
      this.controls.reset();
      if (playing) { this.began(tick, g); this.watching = !lives; }
    }
    if (playing) { if (lives) { this.alive = lives; this.watching = false; } else if (this.alive && !this.result) this.isOut(g); }
    if (phase === OVER && before !== OVER) { this.won(g[3], g[0]); this.lobby.result(this.result.title, this.result.color); }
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
    // With others the balls also roll in the lobby.
    controls.enabled = !this.result && !this.watching && (this.phase === COUNTDOWN || this.phase === PLAY || (!!this.remote && this.phase === LOBBY && this.there));
    if (!this.paused) {
      const c = controls.read();
      if (controls.enabled) this.act(c); else source.input(0, 0, 0);
    } else { controls.rest(); this.wish = 0; }
    const g = source.view(f.t), list = source.events();
    const before = this.phase;
    this.phase = g[1]; this.tick = g[0];
    if (this.remote) this.follow(g, before);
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
    const play = this.phase !== COUNTDOWN, { now } = this;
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
    } else if (this.remote && this.remote.status !== 'on') small = this.remote.way.away ? 'The host is away. The game goes on when they are back.' : this.remote.status === 'joining' ? 'Joining…' : 'Connection lost. Trying again…';
    else if (this.remote && this.remote.way.away && phase === LOBBY) small = 'The host is away.';
    else if (this.watching && round && phase !== OVER) small = 'You watch this round and play in the next one.';
    else if (this.remote && this.result && phase === PLAY && now >= this.wordUntil) small = `You are out: place ${this.result.place} of ${this.playing + 1}`;
    if (this.paused) { /* said above */ } else if (phase === COUNTDOWN) big = String(Math.ceil(g[2])); else if (now < this.wordUntil) big = this.word;
    text($('big'), big);
    $('big').classList.toggle('word', big.length > 6);
    text($('small'), small);

    const card = this.remote ? phase === OVER && !!this.result : this.there && !this.paused && (!round || !!this.result), lobby = !!this.remote && phase === LOBBY, host = !!this.remote && this.remote.isHost;
    const lives = [];
    if (round) for (let i = 0; i < SLOTS; i++) lives.push(g[HEAD + i * EACH] ? g[HEAD + i * EACH + 2] : -1);
    const key = [phase, round, card, this.there, this.paused, this.controls.enabled, this.level, this.result && this.result.title, lobby, host, ...lives].join();
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('arena', this.there);
    $('pad').classList.toggle('off', !this.controls.enabled || (!!this.paused && !this.until));
    $('mine').hidden = $('others').hidden = !round;
    $('mine').style.color = wordCss(this.colors[me]);
    this.root.classList.toggle('lobby', lobby);
    $('lobby').hidden = !lobby;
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
    $('go').hidden = !!this.remote && !host;
    $('toLobby').hidden = !host;
    text($('go'), this.remote ? 'Again' : this.result ? 'Play again' : 'Start');
    if (this.remote && !host) { const h = this.remote.room && this.remote.room.players.find(p => p.slot === this.remote.room.host); text($('place'), $('place').textContent + (h ? `${$('place').textContent ? '. ' : ''}Waiting for ${h.name}` : '')); }
  }

  get running() { return !!this.source && !this.result && (this.phase === COUNTDOWN || this.phase === PLAY); }

  // For the telemetry, once a second.
  metrics() { return { game_phase: this.paused ? PAUSED : this.phase, game_ms_p95: p95(this.steps), draw_ms_p95: p95(this.draws), balls: this.balls, lives: this.lives, ...(this.remote ? this.remote.metrics() : {}), ...(this.remote && this.remote.way.metrics ? this.remote.way.metrics() : {}) }; }
}
