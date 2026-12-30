// The game on the screen: joins a source of the game (game.js), the thumbs, the drawing and the words around them.
import { LocalGame, formOf, HEAD, EACH, SLOTS, LOBBY, COUNTDOWN, PLAY, OVER, PLAYING, PROTECTED, HIT, DASH, FALL, GONE, WON, START, JUMP, LAND, MISS, DASH_BIT, JUMP_BIT, CHARGE_BIT, TURN, ROUND, THINGS, THING, LOOSE, PLACE, floorAt } from './game.js';
import { Controls, Heading } from './controls.js';
import { Look } from './look.js';
import { dress } from './dress.js';
import { Minigames, Sizes } from './choice.js';
import { follow, change, kept, remembered, pick, wordsOf, differs } from './sides.js';
import { Ruler } from './ruler.js';
import { onTable, inGame, isAcross } from './frame.js';
import { pageOf, optionOf } from './modes/list.js';
import { EXTRAS, extrasOf, freshWalls } from './extras.js';
import { RemoteGame } from './remote.js';
import { Lobby } from './lobby.js';
import { Picker, Pictures } from './picker.js';
import { Night } from './night.js';
import { TeamRow } from './teams.js';
import { wordCss } from './skins.js';
import * as hear from './sound-game.js';
import { Tuning } from './tune.js';
import { load, save, send } from './net.js';


const $ = id => document.getElementById(id);
const LOST = 2000;    // ms without an arena until the round pauses
const RETURN = 1800;  // ms of countdown before it goes on
const EARLY = 150;    // ms a dash pressed too early is kept
const PLACED = 90;    // ms between two places of this phone: every third picture at 30 a second
const SHAKE = 550;    // ms the ball in hand shakes when it was held too long
const PAUSED = 4;     // game_phase in the telemetry, next to the four of the core
const WHY = {
  lost: 'The arena is lost. Look at the tracker.', away: 'The arena is out of the picture.', hand: 'First place the arena.',
  gap: 'The picture stood still.', menu: 'The menu is open.',
};

const LEVELS = ['easy', 'medium', 'hard'];

const p95 = a => { const s = a.splice(0).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : undefined; };
const buzz = ms => { if (navigator.vibrate && !(navigator.userActivation && !navigator.userActivation.hasBeenActive)) navigator.vibrate(ms); };
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };

// Is any part of the arena in the picture? Asked at its middle and eight places of its rim. hx, hz: half its sides.
export const inPicture = (proj, view, hx, hz) => {
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI / 4, x = i < 8 ? hx * Math.cos(a) : 0, z = i < 8 ? hz * Math.sin(a) : 0;
    const [cx, cy, cz] = [0, 1, 2].map(k => view[k] * x + view[8 + k] * z + view[12 + k]), w = -cz;
    if (w > 0 && Math.abs(proj[0] * cx + proj[8] * cz) < w && Math.abs(proj[5] * cy + proj[9] * cz) < w) return true;
  }
  return false;
};

// Where the phone is and looks, from the pose of the table: six numbers in the arena's unit, 0 high at the platform's top,
// which is `tall` above the table.
export const placeOf = (view, metres, tall) => {
  const at = k => -(view[k * 4] * view[12] + view[k * 4 + 1] * view[13] + view[k * 4 + 2] * view[14]) / metres;
  return [at(0), at(1) - tall, at(2), -view[2], -view[6], -view[10]];
};

// For who throws, then how the phone is held: its upper edge, and the picture's lower edge as a tangent (gm_hold).
const heldAt = (view, proj, metres, tall) => [...placeOf(view, metres, tall), view[1], view[5], view[9], (1 - proj[9]) / proj[5]];

// What a score is called. n: for one or many.
const UNIT = { seconds: () => 's', points: n => (n === 1 ? 'point' : 'points') };

export class GameScreen {
  // on: {refused(code), gone(), seat(room, token), room(), bearing(view)}: what the page has to do when playing with others;
  // tag(): the tracker's size in metres.
  constructor(gl, root, on = {}) {
    this.root = root;
    this.on = on;
    this.canvas = gl.canvas;
    // ?look=0 to 2 keeps one level of detail, for comparing on a phone and for tests.
    const level = /[?&]look=([0-2])/.exec(location.search);
    this.drawing = new Look(gl, level ? { level: +level[1], fixed: true } : {});
    this.drawing.onshow = theme => { dress(root, theme); hear.theme(theme.key); };
    this.drawing.themes().then(list => { this.themes = list; this.soloGames.themed(list); this.lobby.games.themed(list); this.panels(); }).catch(() => {}); // the drawing tells what is wrong
    this.heading = new Heading();
    this.controls = new Controls($('pad'), $('stick'), [$('dashButton'), $('jumpButton'), $('throwButton')]);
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
    // What this player chose last, alone or as the host: the start of the next game.
    freshWalls(load, save); // before these and the list of a night are read
    this.extras = load('extras', {}); // walls, clutter and the line for aiming, for each minigame by its key
    this.fills = load('fills', {}); // minigames that fill the play area instead of lying in it in their own shape, by their keys
    this.choice = { mode: load('mode', 0), option: load('option', 0), theme: load('theme', ''), ...remembered(load('arena', undefined), load('size', 0)), fill: 0 };
    save('arena', kept(this.choice)); // from before there were play areas: without the corners
    const set = w => this.set(w);
    this.soloGames = new Minigames($('soloGames'), 'solo', set); 
    this.sizes = new Sizes($('arenaSheet'), 'arena', set, a => (this.source ? [this.source.fit(a), this.source.fits(a), this.source.modes.find(m => m.mode === a.mode).name] : []), () => { if (this.remote) this.lobby.open(''); else this.sizing(false); });
    this.ruler = new Ruler($('ruler'));
    $('resize').onclick = () => this.sizing(true);
    $('menuArena').onclick = () => { $('panel').hidden = true; if (this.remote) this.lobby.open('arena'); else this.sizing(true); };
    $('choose').onclick = () => this.choosing($('soloSheet').hidden);
    $('figures').checked = load('figures', true);
    $('figures').onchange = () => save('figures', $('figures').checked);
    this.night = new Night({ wish: w => this.remote.wish(w), build: () => this.lobby.open('night'), close: () => this.lobby.open(''), still: () => this.still });
    this.pictures = new Pictures((c, size) => this.drawing.pictures(c, size));
    this.lobby = new Lobby({ wish: w => this.remote.wish(w), set, skin: w => this.dress(w), pictures: this.pictures, night: this.night, sizing: on => this.sizing(on) });
    this.soloSkin = new Picker($('soloColors'), $('soloPatterns'), this.pictures, w => this.dress(w));
    this.drawing.marbles().then(names => { for (const p of [this.lobby.picker, this.soloSkin]) p.named(names); }).catch(() => {});
    this.drawing.onmarbles = () => { this.pictures.forget(); if (this.remote && this.remote.room && this.lobby.tab) this.lobby.draw(); else if (!$('soloSheet').hidden) this.soloSkin.show(this.skin.color, this.skin.pattern); };
    this.soloTeam = new TeamRow($('soloTeams'), team => { this.local.join(team); save('team', team); this.shown = ''; });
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
    this.choosing(false);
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
      let first = seat.code ? null : seat.first;
      r.onRoom = () => {
        if (first && r.isHost) { const w = first; first = null; this.begin(r, w); }
        this.dressed();
      };
      r.onSeat = (room, token) => this.on.seat(room, token);
      r.onNight = () => { this.night.show(r); if (r.room) this.lobby.show(r); this.shown = ''; };
      r.onRefused = code => this.on.refused(code);
      r.onStatus = s => { this.shown = ''; if (s === 'gone') this.on.gone(r.sat); if (s === 'on') this.lobby.show(r); };
      r.open(seat.way, seat.code, { name: seat.name, ...this.skin }, seat.token);
      return;
    }
    if (!this.local) { const s = await LocalGame.load(); this.local = s; s.team = load('team', 0); this.known(s); this.tuning.apply((what, v) => s.knows(what, v)); }
    this.source = this.local;
    this.end();
    this.local.choose(this.ofChoice());
    this.source.open(this.bots, this.level);
    this.reset();
    this.choose(this.bots);
    this.dressBots();
  }

  // ---- The minigame and the arena
  // The first wishes in a new room.
  begin(r, w) {
    const { choice: c } = this;
    this.known(r);
    r.wish({ mode: c.mode, option: this.option, theme: c.theme, ...this.added(r) });
    const size = kept(c), fills = r.modes.filter(m => this.fills[m.key]).map(m => ({ mode: m.mode, fill: this.fills[m.key] }));
    if (fills.length) r.wish({ fills });
    if (size) r.wish(size);
    r.wish({ tag_mm: w.tag_mm });
    r.wish({ bots: w.bots, bot_level: w.bot_level, lives: w.lives });
  }

  // The remembered minigame may have been removed since.
  known(source) {
    const { choice: c } = this, about = source.modes.find(m => m.mode === c.mode) || source.modes[0];
    if (c.mode !== about.mode || c.option > (about.options || []).length) { c.mode = about.mode; c.option = 0; }
    c.fill = this.fills[about.key] || 0;
    Object.assign(c, follow(c, source.fit(c)));
  }

  ofChoice() { const f = this.local.fit(this.choice); return { mode: this.choice.mode, option: this.option, size: [f.x, f.y, this.choice.scale, f.corners], quarter: f.quarter, extras: this.added(this.local) }; }

  // Walls, clutter, the line for aiming and calling, for the chosen minigame.
  added(source) { return extrasOf(formOf(source.modes.find(m => m.mode === this.choice.mode), this.option), this.extras); }

  // The chosen option as it can be played here. Without AR (flat) some play only one; the choice itself stays remembered.
  get still() { return this.root.dataset.what === 'flat'; }
  get option() { const { mode, option } = this.choice, about = (this.remote || this.local).modes.find(m => m.mode === mode); return about ? optionOf(about.key, option, this.still) : option; }

  // From one of the panels, in the words of the room's wishes; with others only the host's count.
  set(what) {
    const { choice: c, remote } = this;
    if (remote && !remote.isHost) return;
    if (remote) { Object.assign(c, { mode: remote.room.mode, option: remote.room.option, theme: remote.room.theme || '', ...pick(remote.room) }); }
    const add = EXTRAS.filter(([k]) => k in what), source = remote || this.local;
    if (!add.length) { const { fill, ...more } = change(what); Object.assign(c, more); }
    this.known(source);
    if ('fill' in what) {
      this.fills[source.modes.find(m => m.mode === c.mode).key] = what.fill;
      save('fills', this.fills);
      this.known(source);
    }
    if (add.length) {
      const { key } = source.modes.find(m => m.mode === c.mode);
      this.extras[key] = { ...this.extras[key], ...Object.fromEntries(add.map(([k]) => [k, what[k]])) };
      save('extras', this.extras);
    }
    if (remote) remote.wish('mode' in what || 'option' in what ? { ...what, option: this.option, ...('mode' in what || 'option' in what ? this.added(remote) : {}) } : what);
    save('mode', c.mode); save('option', c.option); save('theme', c.theme);
    save('arena', kept(c));
    if (remote) { this.lobby.show(remote); this.on.room(); } else { this.local.choose(this.ofChoice()); this.choose(this.bots); }
    this.themed();
    this.panels();
  }

  // The theme that the host has chosen, or else the minigame's own. During a round it stays.
  themed() {
    if (!this.about || this.phase === COUNTDOWN || this.phase === PLAY) return;
    this.wear();
  }
  wear() { const { remote } = this; this.drawing.theme((remote ? remote.room && remote.room.theme : this.choice.theme) || '', this.about.theme); }

  // The arena as it is set, for the next round if one is running (sides.js).
  get sides() { return (this.remote && this.remote.room) || this.choice; }

  panels() {
    const { remote, local, choice } = this;
    if (!this.source) return;
    if (this.sizing_) this.sizes.show(this.sides);
    $('menuArena').hidden = !this.maySize;
    text($('menuSize'), `The arena is ${wordsOf(this.sides, this.source.fit(this.sides), this.source.fits(this.sides) || 1)}.`);
    if (remote || !local) return;
    this.soloGames.show(local.modes, { ...choice, ...this.added(local) });
  }

  // The size can be set while no round is running, with others only by the host.
  get maySize() { const { remote, phase } = this; return remote ? remote.isHost && phase === LOBBY && !this.night.covers : phase === LOBBY || !!this.result; }

  // The panel for the arena's size, at the bottom: the arena stays in sight and follows.
  sizing(on) {
    on = !!on && this.maySize;
    if (on === !!this.sizing_) return;
    this.sizing_ = on;
    $('arenaSheet').hidden = !on;
    this.root.classList.toggle('sizing', on);
    if (on) { this.choosing(false); $('card').hidden = true; } else this.ruler.hide();
    // Alone after a round: back before the next one, or the arena would keep its shape until then.
    if (on && !this.remote && this.result) { this.end(); this.reset(); this.local.open(this.bots, this.level); this.dressBots(); }
    this.shown = '';
    if (on) this.panels();
  }

  // What has to be in sight on the table, along the play area's X and Y: half the sides in metres of the arena as it is now, or
  // of the area while that is being set.
  get half() {
    const { sides, source } = this;
    if (!source || this.sizing_) return [sides.x_cm / 200, sides.y_cm / 200];
    const [unit, , wide, long] = source.arena, a = wide * unit / 100, b = long * unit / 100;
    return this.across ? [b, a] : [a, b];
  }

  // The shares of the screen's height that panels take from its top and bottom, while the size is being set; above the lower
  // one there is a word more.
  get covered() {
    if (!this.sizing_) return [0, 0];
    const h = window.innerHeight, bar = $('lobby').hidden ? 0 : $('bar').getBoundingClientRect().bottom;
    return [Math.min(0.4, bar / h), Math.min(0.5, 1 - ($('arenaSheet').getBoundingClientRect().top - 24) / h)];
  }

  choosing(on) { $('soloSheet').hidden = !on; $('choose').setAttribute('aria-expanded', String(on)); $('card').classList.toggle('choosing', on); if (on) { this.panels(); this.soloSkin.show(this.skin.color, this.skin.pattern); } }

  // Without AR: from where this player looks, in radians around the table. Where the minigame doesn't mind, and while the size
  // is being set, X lies across the screen.
  get side() { const { page, source } = this; return page && page.heading && source && this.g && !this.sizing_ ? page.heading(this.g, source.me) + (this.across ? Math.PI / 2 : 0) - this.turn : 0; }

  // Does the length of the arena lie along the play area's X?
  get across() { return isAcross(this.source.arena, this.source.quarter); }

  // How far the play area is turned clockwise on the table, in radians.
  get turn() { return (this.sides.rotation || 0) * Math.PI / 180; }

  // Another minigame: its buttons, its look, its module.
  turnTo(about, option) {
    if (about !== this.about) { this.about = about; this.wear(); }
    this.page = pageOf(about.key);
    this.variant = option;
    const has = c => about.controls.includes(c), { page } = this;
    this.hits = has('hit'); // the same button and the same bit as the dash, but the moment counts: nothing is kept for later
    this.picking = has('pick'); this.picked = 0;
    this.controls.offer(page.stick ? page.stick(option, this.still) : has('stick'), [has('dash') || this.hits, has('jump'), has('throw')]);
    text($('dashButton').firstElementChild, this.hits ? 'Hit' : 'Dash');
    text($('throwButton').firstElementChild, page.button || 'Throw');
    $('pad').classList.toggle('nodash', !has('dash') && !this.hits);
    this.shown = '';
  }

  // The AR view closes. A game with others goes on meanwhile; leaveRoom() leaves it.
  close() {
    if (this.count) this.end();
    this.controls.reset();
    this.controls.enabled = false;
    this.charged = false;
    this.keepOff(false);
    if (this.remote) this.remote.sleep();
    hear.hush();
    $('game').hidden = $('tune').hidden = true;
    this.root.classList.remove('arena', 'lobby');
  }

  leaveRoom() {
    if (!this.remote) return;
    this.remote.end();
    this.remote = this.source = null;
    this.night.show(null);
    this.night.line(false);
    this.root.classList.remove('together', 'phone', 'hosting', 'lobby');
  }

  // ---- Names and skins
  look(slot, name, color, pattern) {
    this.names[slot] = name; this.colors[slot] = color; this.drawing.look(slot, name, color, pattern);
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
    this.night.show(remote);
    this.lobby.show(remote);
    this.themed();
    this.panels();
    this.shown = '';
    this.on.room();
  }

  // Remembered as wished; if somebody else was faster, the list of players tells the colour it became.
  dress(what) { Object.assign(this.skin, what); for (const k in what) save(k, what[k]); if (this.remote) this.remote.wish(what); else { this.dressBots(); this.soloSkin.show(this.skin.color, this.skin.pattern); this.shown = ''; } }

  hand(left) { $('left').checked = this.controls.left = left; $('game').classList.toggle('left', left); }

  choose(n, level = this.level) {
    const { least, most } = this.source.about;
    this.bots = Math.min(7, most - 1, Math.max(1, least - 1, n));
    this.level = level;
    save('bots', this.bots);
    save('level', level);
    if (!this.result) { this.source.crowd(this.bots, level); this.dressBots(); } // they drop in at once
    this.shown = '';
  }

  reset() {
    this.drawing.clear();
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
    this.sizing(false);
    this.end();
    this.reset();
    this.choosing(false);
    this.playLevel = this.level;
    this.themed();
    this.source.start(this.bots, this.level);
    this.dressBots();
    this.controls.reset();
  }

  // One batch for each round that is over for this player, at its end or when leaving it.
  end() {
    if (!this.result || this.told) return;
    this.told = true;
    send('round', { seconds: ((this.ended || this.tick) - this.from) / 60, place: this.result.place, minigame: this.about.mode, ...this.count, bots: this.remote ? this.lobby.bots : this.playing, bot_level: this.remote ? this.lobby.bot_level : this.playLevel, people: this.remote ? this.remote.people : undefined });
  }

  say(word, ms) { this.word = word; this.wordUntil = this.now + ms; }

  happened(e, g) {
    const { me } = this.source, mine = e.slot === me;
    this.drawing.event(e, this.now);
    hear.event(e);
    if (this.page.leaves) this.page.leaves(e, (ms, draw) => this.drawing.leave(this.now, ms, draw), i => this.colors[i]);
    const words = this.page.says && this.phase !== LOBBY && !this.result ? this.page.says(e, me, i => this.names[i], g) : null;
    if (words) { if (words.text) this.say(words.text, words.ms); if (words.buzz) buzz(words.buzz); }
    if (e.kind === TURN && !words && this.phase !== LOBBY) this.say(mine ? 'Your turn' : `${this.names[e.slot]}’s turn`, 1300);
    if (e.kind === ROUND && !words && g[13] < g[14]) this.say(e.slot >= 0 && e.slot < SLOTS ? `Round ${g[13]} of ${g[14]}: ${this.names[e.slot]}` : `Round ${g[13]} of ${g[14]}`, 4000);
    if (e.kind === START) { this.began(e.tick, g); this.say('Go!', 700); }
    if (e.kind === HIT && (mine || e.other === me)) { this.count.hits++; buzz(Math.round(15 + 45 * e.strength)); }
    if (e.kind === MISS && mine) { this.missedAt = this.now; buzz([30, 40, 30, 40, 30]); }
    if (e.kind === DASH && mine) this.count.dashes++;
    if (e.kind === JUMP && mine) this.count.jumps++;
    if (e.kind === LAND && mine) buzz(Math.round(8 + 14 * e.strength));
    if (e.kind === FALL && mine && this.phase !== LOBBY) {
      this.count.falls++;
      buzz([70, 50, 130]);
      const left = g[HEAD + me * EACH + 2];
      if (left && this.about.score === 'lives') this.say(left === 1 ? 'Last life' : `${left} lives left`, 1300);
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
    const { scores } = this.source, list = this.about.score === 'lives' ? [] : this.slots.map(i => [i, Math.floor(scores[i] + 0.001), scores[i]]).sort((a, b) => (b[0] === slot) - (a[0] === slot) || b[2] - a[2]);
    if (!this.result) this.result = { place: this.watching ? 0 : Math.max(2, list.findIndex(([i]) => i === this.source.me) + 1) };
    this.result.list = list;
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
    if (phase === OVER && before !== OVER && !(g[13] < g[14])) { this.won(g[3], g[0]); this.lobby.result(this.result.title, this.result.color); }
  }

  // How many take part, or still have lives.
  used(g, alive) { let n = 0; for (let s = HEAD; s < HEAD + SLOTS * EACH; s += EACH) if (g[s] && (!alive || g[s + 2])) n++; return n; }

  // f: a picture from any of the views (camera, WebXR, flat).
  frame(picture) {
    const { source, controls } = this, now = this.now = performance.now();
    if (!source || !this.count) return;
    const table = onTable(picture, this.sides.rotation || 0, this.agreed());
    let f = inGame(table, source.arena, source.quarter), metres = source.arena[0] / 100; // of the game's unit
    const placing = !$('hand').hidden;
    const there = !!f.view && f.state > 0, seen = there && inPicture(f.projection, f.view, metres * source.arena[2], metres * source.arena[3]);
    const gap = this.lastFrame !== undefined && now - this.lastFrame > LOST;
    this.lastFrame = now;
    if (seen) this.seen = now;
    if (there) this.heading.look(f.view);
    this.tellNorth(picture);
    this.there = there && !placing;
    // Others see it, and a minigame may need it. Only while the arena really is where it is drawn.
    // A throw starts where the phone is at that moment: while charging and when letting go it goes with every picture.
    // Without AR there is no true place, only the one a throw needs.
    const throws = source.about.controls.includes('throw'), page = pageOf(source.about.key), unit = page.steers || metres;
    let spot = throws && f.view ? heldAt(f.view, f.projection, metres, this.drawing.tall) : null;
    if (spot && f.flat && page.walks && this.g) spot = page.walks(spot, this.g, source.me, this.thumb || 0, now - (this.drawnAt || now), this.way || [0, 0], source.told);
    if (this.charging || this.charged || page.steers || (page.aims && this.g && this.g[15] === source.me) || now - (this.placedAt || 0) >= PLACED) {
      this.placedAt = now;
      if (this.there && f.state === 1 && (!f.flat || throws)) { this.knownAt = now; source.place(spot || placeOf(f.view, unit, this.drawing.tall * metres / unit)); } else if (this.remote) source.place(null);
    }

    const menu = !$('panel').hidden || !$('tune').hidden;
    const why = menu ? 'menu' : placing ? 'hand' : gap ? 'gap' : now - this.seen > LOST ? (there ? 'away' : 'lost') : '';
    if (source.canPause && (this.phase === COUNTDOWN || this.phase === PLAY)) this.pause(why, seen && !placing);

    // Presses in the countdown and while paused don't count; what the joystick holds counts again when it goes on.
    // With others the balls also roll in the lobby.
    controls.enabled = !this.result && !this.watching && !this.night.covers && (this.phase === COUNTDOWN || this.phase === PLAY || (!!this.remote && this.phase === LOBBY && this.there));
    if (!this.paused) {
      const c = controls.read();
      this.charging = c.held[2];
      this.thumb = controls.enabled ? c.x : 0;
      this.way = controls.enabled ? this.heading.turn(c.x, c.y) : null;
      if (controls.enabled) this.act(c); else source.input(0, 0, 0);
    } else { controls.rest(); this.wish = this.thumb = 0; }
    // A thrown ball starts where it was seen in the hand.
    const g = this.g = source.view(f.t), held = spot && source.hand(spot);
    source.release(g, Math.min(1000, now - this.drawnAt || 0), this.charged ? held : null);
    this.drawnAt = now;
    const list = source.events();
    f = inGame(table, source.arena, source.quarter); metres = source.arena[0] / 100; // it may have another size now
    const before = this.phase, { about } = source;
    hear.picture(source, g, now, this.paused);
    this.phase = g[1]; this.tick = g[0];
    if (about !== this.about || g[11] !== this.variant) this.turnTo(about, g[11]);
    this.slots = this.taken(g);
    if (this.phase !== before && this.phase === LOBBY) this.themed();
    if (this.sizing_ && !this.maySize) { if (this.remote) this.lobby.open(''); else this.sizing(false); }
    if (this.remote) this.follow(g, before);
    else if (before === OVER && this.phase === COUNTDOWN) { this.reset(); this.phase = COUNTDOWN; } // the next round of a series
    list.forEach(e => this.happened(e, g));
    const teams = source.teams, eye = page.stands && this.there ? placeOf(f.view, metres, 0) : null;
    this.clear = eye ? page.stands(g, eye[0], eye[2]) : Infinity;
    const t = performance.now();
    this.steps.push(t - now);
    const hand = throws ? this.inHand(g, held) : null;
    this.charged = !!hand && hand.power > 0;
    this.falls = !!hand && hand.falls;
    if (f.view) {
      this.drawing.draw(f.projection, f.view, f.strength, metres, g, source.me, now, controls.enabled && about.controls.includes('dash') ? this.aim : null, {
        things: g.subarray(THINGS + 1), n: g[THINGS], arena: source.arena, hand: hand && hand.r > 0 ? hand : null, aimed: hand, port: f.port, still: f.flat, tag: this.on.tag ? this.on.tag() : undefined, turn: this.turn - (source.quarter ? Math.PI / 2 : 0),
        scores: about.score === 'lives' ? null : source.scores, phones: $('figures').checked ? this.places(source.phones, unit / metres) : null, page: this.page, teams, told: this.picking ? source.told : null });
      this.draws.push(performance.now() - t);
      this.keepOff(throws && this.drawing.clearance < 0 && this.there);
    }
    if (this.sizing_) { if (table.view && this.there) { const { sides } = this; this.ruler.draw(table.projection, table.view, table.port, this.canvas, this.half, [sides.x_cm, sides.y_cm], this.sizes.dragged, differs(sides, source.fit(sides))); } else this.ruler.hide(); }
    this.balls = this.used(g); this.lives = g[HEAD + source.me * EACH + 2];
    this.show(g, teams, metres);
  }

  // ---- The compass, for those who placed the arena by hand in a room (frame.js)
  // Where the arena's far side points for all: north, or as the marker lies once a phone has told it. During a round nothing
  // turns.
  agreed() {
    const { remote, phase } = this;
    if (!remote || !remote.room) return null;
    if (this.northOf !== remote || (phase !== COUNTDOWN && phase !== PLAY)) { this.northOf = remote; this.north = remote.room.north || 0; }
    return this.north;
  }

  // This phone sees the marker and has a compass: the first one tells the others how the marker lies. The room takes one answer.
  tellNorth(f) {
    const { remote, now } = this;
    if (!remote || !remote.room || remote.status !== 'on' || typeof remote.room.north === 'number' || f.flat || f.byHand || f.state !== 1 || now - (this.toldAt || 0) < 2000) return;
    this.toldAt = now;
    const north = this.on.bearing(f.view);
    if (north !== null) remote.wish({ north });
  }

  // The phones' places in the arena's unit.
  places(phones, k) { return k === 1 ? phones : phones.map((v, i) => (i % PLACE < 3 ? v * k : v)); }

  // The ball in hand, for as long as this player may throw it.
  inHand(g, held) {
    const { me } = this.source, may = this.controls.enabled && this.there && this.drawing.clearance >= 0 && this.clear >= 0;
    let n = g[HEAD + me * EACH + 7];
    if (this.about.controls.includes('stick')) { // there the core says a speed in that place
      n = (this.phase === PLAY || this.phase === LOBBY) && !(g[15] >= 0 && g[15] !== me) ? 1 : 0;
      for (let k = 0, s = THINGS + 1; k < g[THINGS]; k++, s += THING) if (g[s] === LOOSE && g[s + 8] === me) n--;
    }
    if (!may || !(n > 0) || !held) return null;
    held.shake = held.power > 0 ? 0 : Math.max(0, 1 - (this.now - this.missedAt) / SHAKE || 0);
    return held;
  }

  // Too near to throw: the core lets nobody, and here the screen says it.
  keepOff(near) {
    if (near === this.near) return;
    this.near = near;
    $('tooNear').hidden = !near;
    if (near) buzz([60, 60, 60]);
  }

  taken(g) { const list = []; for (let i = 0; i < SLOTS; i++) if (g[HEAD + i * EACH]) list.push(i); return list; }

  // The buttons for choosing (`USES_PICK` in the core), as the minigame's module words them: [text, is it on?, is it the main one?], up
  // to three; null in place of one that isn't there now. The number of the button is the pick.
  offerPicks(list) {
    const box = $('picks'), key = JSON.stringify(list);
    if (key === this.offered) return;
    this.offered = key;
    this.picked = 0;
    box.hidden = !list;
    box.textContent = '';
    box.classList.toggle('ask', !!list && !!list.ask);
    if (list) list.buttons.forEach((b, i) => {
      if (!b) return;
      const e = document.createElement('button');
      e.textContent = b[0]; e.dataset.pick = i + 1;
      if (b[1] !== undefined && b[1] !== null) e.setAttribute('aria-pressed', String(!!b[1]));
      e.classList.toggle('main', !!b[2]);
      e.onclick = () => { this.picked = i + 1; };
      box.append(e);
    });
  }

  // Passes on what the thumbs want.
  act(c) {
    const play = this.phase !== COUNTDOWN, { now } = this;
    const hit = this.hits && c.pressed[0] && play;
    if (c.pressed[0] && play && !hit) this.wish = now + EARLY;
    // Pressed a little too early, before it is ready or just before landing: it waits here.
    const dash = this.wish > now && this.ready === 1 && !this.air;
    if (dash) { this.wish = 0; this.aimed = now + EARLY; }
    // The core looks at the joystick at the moment of the dash, and takes a small push for none: then the ball would
    // dash along its movement and not where the thumb points. So the direction counts in full for that moment.
    const full = this.aimed > now, { page } = this, [x, z] = page && page.steer ? page.steer(c.x, c.y, this.heading.turn(1, 0), this.g, this.source.me) : this.heading.turn(full ? c.dx : c.x, full ? c.dy : c.y);
    this.aim = c.dx || c.dy ? this.heading.turn(c.dx, c.dy) : null;
    this.source.input(x, z, (dash || hit ? DASH_BIT : 0) | (c.pressed[1] && play ? JUMP_BIT : 0) | ((c.held[2] || c.pressed[2]) && play ? CHARGE_BIT : 0) | (play ? this.picked : 0));
    this.picked = 0;
  }

  pause(why, seen) {
    if (why && (!this.paused || this.until)) { this.paused = 1; this.until = 0; this.source.pause(true); }
    if (why) { this.why = why; return; }
    if (!this.paused) return;
    if (!this.until && seen) this.until = this.now + RETURN;
    if (this.until && this.now >= this.until) { this.paused = this.until = 0; this.source.pause(false); this.say('Go!', 500); }
  }

  // The words and buttons. The page is touched only when something changed.
  show(g, teams, metres) {
    const { me } = this.source, { now, phase, about } = this, round = phase === COUNTDOWN || phase === PLAY || phase === OVER;
    const own = HEAD + me * EACH, there = g[own + 3] === PLAYING || g[own + 3] === PROTECTED;
    const air = !there || g[own + 5] > g[5] + floorAt(g, g[own + 4], g[own + 6]) + 0.03, ready = Math.floor(g[own + 14] * 40) / 40;
    if (air !== this.air) { this.air = air; $('jumpButton').classList.toggle('ready', !air); } // neither works in the air
    const can = ready === 1 && (this.hits || !air);
    if (can !== this.can) { this.can = can; $('dashButton').classList.toggle('ready', can); }
    if (ready !== this.ready) { this.ready = ready; $('dashButton').style.setProperty('--k', ready * 360 + 'deg'); }

    if (about.controls.includes('throw') && !about.controls.includes('stick')) {
      $('throwButton').style.setProperty('--k', ready * 360 + 'deg');
      // Where throws are counted, only who has one now sees the button. A forecast that was wrong for a moment doesn't take it
      // from under the thumb.
      if (phase === LOBBY || !(g[own + 8] > 0) || g[own + 7] > 0) this.mayAt = now;
      this.controls.give(2, now - (this.mayAt || 0) < 400);
      $('throwButton').classList.toggle('no', !!this.near || this.clear < 0);
      $('throwButton').classList.toggle('falls', !!this.falls);
    }
    const alike = !!this.remote && phase === LOBBY && this.remote.oneSided;
    if (alike !== this.alike) { this.alike = alike; if (this.remote) this.lobby.show(this.remote); }

    let big = '', small = '', warn = false;
    if (this.paused) {
      big = this.until ? String(Math.ceil((this.until - now) / RETURN * 3)) : 'Paused';
      small = this.until ? '' : WHY[this.why];
    } else if (this.remote && this.remote.status !== 'on') small = this.remote.way.away ? 'The host is away. The game goes on when they are back.' : this.remote.status === 'joining' ? 'Joining…' : 'Connection lost. Trying again…';
    else if (this.remote && this.remote.way.away && phase === LOBBY) small = 'The host is away.';
    else if (this.watching && round && phase !== OVER) small = 'You watch this round and play in the next one.';
    else if (this.remote && this.result && phase === PLAY && now >= this.wordUntil) small = `You are out: place ${this.result.place} of ${this.playing + 1}`;
    if (this.paused) { /* said above */ } else if (phase === COUNTDOWN) big = String(Math.ceil(g[2])); else if (now < this.wordUntil) big = this.word;
    const { page } = this, said = { g, me, phase, names: this.names, colors: this.colors, scores: this.source.scores, teams, about, metres, clear: this.clear, still: this.still, lost: now - (this.knownAt || 0) > 400, told: this.picking ? this.source.told : null };
    this.offerPicks(phase === PLAY && this.controls.enabled && !this.paused && page.picks ? page.picks(said) : null);
    const tells = page.tells && round && !this.paused && !small && !this.result && !this.watching ? page.tells(said) : null;
    if (tells) { small = tells.warn || now >= this.wordUntil ? tells.small || '' : ''; big = big || tells.big || ''; warn = !!tells.warn; }
    $('small').classList.toggle('warn', warn);
    text($('big'), big);
    $('big').classList.toggle('word', big.length > 6); $('big').classList.toggle('long', big.length > 24);
    const before = phase === COUNTDOWN && !this.paused;
    if (before && !small) small = `${about.name}: ${about.help}${page.you && about.controls.includes('throw') ? page.you : ''}`; // what it is about, for the last time
    text($('small'), small);

    const covered = !!this.remote && this.night.covers, between = phase === OVER && g[13] < g[14], card = this.remote ? !covered && phase === OVER && !!this.result && !between : this.there && !this.paused && (!round || !!this.result && !between), lobby = !!this.remote && phase === LOBBY && !covered, host = !!this.remote && this.remote.isHost;
    const counts = about.score === 'lives', scores = this.source.scores, goal = Math.round(scores[SLOTS]), left = phase === PLAY && g[12] > 0 ? Math.ceil(g[12]) : 0, choosing = !$('soloSheet').hidden;
    const lives = []; // or scores
    if (round) for (let i = 0; i < SLOTS; i++) lives.push(g[HEAD + i * EACH] ? (counts ? g[HEAD + i * EACH + 2] : Math.floor(scores[i] + 0.001)) : -1);
    const key = [phase, round, card, this.there, this.paused, this.controls.enabled, this.level, this.result && this.result.title, lobby, host, left, goal, choosing, this.sizing_, about.key, this.variant, this.bots, covered, this.local && this.local.team, ...lives].join();
    $('board').hidden = !round || !page.board;
    if (page.board && round) {
      page.board($('board'), said);
      // The words stand below it, sideways beside it.
      if ($('board').lastChild !== this.boarded) { this.boarded = $('board').lastChild; const r = $('board').getBoundingClientRect(); $('game').style.setProperty('--board-low', `${Math.round(r.bottom)}px`); $('game').style.setProperty('--board-right', `${Math.round(r.right)}px`); }
    }
    $('game').classList.toggle('boarded', round && !!page.board);
    // The line stands above the board, which moves down by it.
    if (this.night.line(round && !this.night.covers)) this.boarded = null;
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('arena', this.there);
    $('pad').classList.toggle('off', !this.controls.enabled || (!!this.paused && !this.until));
    $('mine').hidden = $('others').hidden = !round || !!page.board;
    $('mine').style.color = wordCss(this.colors[me]);
    this.root.classList.toggle('lobby', lobby);
    $('lobby').hidden = !lobby;
    text($('myLives'), String(Math.max(0, lives[me] || 0)));
    text($('myLivesWord'), counts ? (lives[me] === 1 ? 'life' : 'lives') : `${goal ? `of ${goal} ` : ''}${(UNIT[about.score] || UNIT.points)(goal || lives[me])}`);
    $('clock').hidden = !left || !!page.board;
    text($('clock'), `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    [...$('others').children].forEach((e, i) => {
      e.hidden = i === me || !(lives[i] >= 0);
      text(e, String(lives[i]));
      e.classList.toggle('gone', counts && lives[i] === 0);
    });
    $('card').hidden = !card || !!this.sizing_;
    if (!card || this.remote || this.sizing_) this.choosing(false);
    $('menuArena').hidden = !this.maySize;
    text($('title'), this.result ? this.result.title : about.name);
    $('title').style.color = (this.result && this.result.color) || '';
    text($('place'), this.result ? (this.result.place > 1 ? `Place ${this.result.place} of ${this.playing + 1}` : '') : `${about.help}${page.you || (about.controls.includes('stick') ? ' You are the ball under the arrow.' : '')}`);
    const list = (this.result && this.result.list) || [];
    $('scores').hidden = !list.length;
    $('scores').textContent = '';
    for (const [i, n] of list) { const e = document.createElement('span'), b = document.createElement('b'); e.textContent = this.names[i]; e.dir = 'auto'; e.style.color = wordCss(this.colors[i]); b.textContent = `${n} ${(UNIT[about.score] || UNIT.points)(n)}`; const row = document.createElement('div'); row.append(e, b); $('scores').append(row); }
    text($('choose'), this.result ? 'Another minigame or marble' : 'Minigame, marble');
    this.soloTeam.show(!this.remote && !!about.teams, this.local ? this.local.team : 0);
    $('card').classList.toggle('teamed', !this.remote && !!about.teams);
    text($('botCount'), this.bots === 1 ? '1 bot' : `${this.bots} bots`);
    [...$('levels').children].forEach((b, i) => { b.setAttribute('aria-pressed', String(i + 1 === this.level)); text(b, LEVELS[i]); });
    $('fewer').disabled = this.bots <= Math.max(1, about.least - 1);
    $('more').disabled = this.bots >= Math.min(7, about.most - 1);
    $('go').hidden = !!this.remote && !host;
    $('toLobby').hidden = !host;
    text($('go'), this.remote ? 'Again' : this.result ? 'Play again' : 'Start');
    if (this.remote && !host) { const h = this.remote.room && this.remote.room.players.find(p => p.slot === this.remote.room.host); text($('place'), $('place').textContent + (h ? `${$('place').textContent ? '. ' : ''}Waiting for ${h.name}` : '')); }
  }

  get running() { return !!this.source && !this.result && (this.phase === COUNTDOWN || this.phase === PLAY); }

  // For the telemetry, once a second.
  metrics() { return { game_phase: this.paused ? PAUSED : this.phase, game_ms_p95: p95(this.steps), draw_ms_p95: p95(this.draws), ...this.drawing.metrics(), balls: this.balls, lives: this.lives, ...(this.remote ? this.remote.metrics() : {}), ...(this.remote && this.remote.way.metrics ? this.remote.way.metrics() : {}) }; }
}
