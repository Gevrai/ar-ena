// The panels for playing together: code and link, players, skins, and for the host the round. All of it lies at the
// top edge, over the running arena. Names are other people's text: only ever set as textContent.
import { Minigames } from './choice.js';
import { wordsOf } from './sides.js';
import { TeamRow, known, mark } from './teams.js';
import { COLOR_NAMES, PATTERN_NAMES, css } from './skins.js';

const $ = id => document.getElementById(id);
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const LEVELS = ['easy', 'medium', 'hard'];
const PICTURE = 76; // pixels of a picture

export class Lobby {
  // act: {wish(what), set(what: of the minigame or the arena, choice.js), skin({color or pattern}), pictures(color, size),
  // night: the Night of night.js, sizing(on): the panel for the arena's size}
  constructor(act) {
    this.act = act;
    this.tab = '';
    this.strips = {};
    document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => this.open(this.tab === b.dataset.tab ? '' : b.dataset.tab); });
    const cells = (box, names, what, inside) => names.map((name, i) => {
      const b = document.createElement('button');
      b.append(inside(i));
      b.onclick = () => act.skin({ [what]: i });
      box.append(b);
      return b;
    });
    this.colorCells = cells($('colors'), COLOR_NAMES, 'color', i => { const e = document.createElement('i'); e.style.background = css(i); return e; });
    this.patternCells = cells($('patterns'), PATTERN_NAMES, 'pattern', () => { const c = document.createElement('canvas'); c.width = c.height = PICTURE; return c; });
    this.patternCells.forEach((b, i) => b.setAttribute('aria-label', PATTERN_NAMES[i]));
    $('startRound').onclick = () => act.wish({ start: true });
    this.teams = new TeamRow($('teamRow'), team => act.wish({ team }), () => act.wish({ mix: true }));
    $('roomFewer').onclick = () => this.change({ bots: this.bots - 1 });
    $('roomMore').onclick = () => this.change({ bots: this.bots + 1 });
    [...$('roomLevels').children].forEach((b, i) => { text(b, LEVELS[i]); b.onclick = () => this.change({ bot_level: i + 1 }); });
    $('livesFewer').onclick = () => this.change({ lives: this.lives - 1 });
    $('livesMore').onclick = () => this.change({ lives: this.lives + 1 });
    this.games = new Minigames($('roomGames'), 'room', act.set);
    $('copy').onclick = () => this.copy();
    $('share').hidden = !navigator.share;
    $('share').onclick = () => navigator.share({ title: 'ar-ena', text: `Join my game ${this.code}`, url: this.link() }).catch(() => {});
  }

  link() { const u = new URL(location.href); u.search = '?room=' + this.code; u.hash = ''; return u.href; }

  async copy() {
    let done = false;
    try { await navigator.clipboard.writeText(this.link()); done = true; } catch (e) {
      const t = document.createElement('textarea'); // older browsers, or no permission
      t.value = this.link();
      $('lobby').append(t);
      t.select();
      done = document.execCommand('copy');
      t.remove();
    }
    text($('copy'), done ? 'Copied' : 'Not copied');
    clearTimeout(this.said);
    this.said = setTimeout(() => text($('copy'), 'Copy link'), 1500);
  }

  // Another game: nothing of the last one stays.
  fresh(code) { this.game = null; this.open(''); clearTimeout(this.gone); this.again = false; text($('lastResult'), ''); text($('startRound'), 'Start'); text($('roomCode'), code || '····'); text($('waiting'), ''); }

  open(tab) {
    this.tab = tab;
    $('sheet').hidden = !tab || tab === 'arena'; // that one has its own, at the bottom
    this.act.sizing(tab === 'arena');
    $('lobby').classList.toggle('gaming', tab === 'game');
    $('lobby').classList.toggle('open', !!tab);
    $('lobby').classList.toggle('nighting', tab === 'night');
    $('ar').classList.toggle('nighting', tab === 'night'); // the panel is tall: the thumbs rest
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.tab === tab)));
    document.querySelectorAll('#sheet > div').forEach(d => { d.hidden = d.dataset.sheet !== tab; });
    if (tab && this.game) this.draw();
  }

  // Shown at once; the next word from the server puts it right if it can't be.
  change(what) { Object.assign(this, what); this.act.wish(what); this.numbers(); }

  // Anything about the room changed. game: a RemoteGame.
  show(game) {
    const { room } = game, me = room && room.players.find(p => p.slot === game.me);
    if (!me) return;
    this.game = game;
    this.code = 'meeting' in game.way ? game.way.meeting : game.code; // a room in a phone is found by another one
    $('ar').classList.toggle('coded', !!this.code);
    this.color = me.color; this.pattern = me.pattern;
    const bots = room.players.filter(p => p.bot), host = room.players.find(p => p.slot === room.host);
    this.bots = bots.length; this.bot_level = room.bot_level; this.lives = game.lives;
    text($('roomCode'), this.code);
    text($('peopleCount'), String(room.players.length));
    this.about = game.modes.find(m => m.mode === room.mode) || game.about;
    text($('gameName'), this.about.name); text($('gameHelp'), this.about.help);
    document.querySelectorAll('#tabs .hostOnly').forEach(b => { b.hidden = !game.isHost; });
    $('startRound').hidden = !game.isHost;
    const { night } = this.act, on = night.night, supported = known(room);
    const tab = document.querySelector('#tabs [data-tab=night]');
    tab.hidden = !supported || !(game.isHost || on);
    if (!game.isHost && ['game', 'arena'].includes(this.tab) || tab.hidden && this.tab === 'night') this.open('');
    $('roomGames').hidden = night.running; // the list says what is played
    this.teams.show(supported && !!this.about.teams, me.team, game.isHost);
    $('lobby').classList.toggle('teamed', supported && !!this.about.teams);
    const n = room.players.length, { least, most } = this.about, short = n < Math.max(2, least) ? (n < 2 ? 'Waiting for others. Or add bots.' : `${this.about.name} needs ${least} players. Add bots, or wait.`) : n > most ? `${this.about.name} is for ${most} players at most.` : game.oneSided ? 'Everybody is in the same team.' : '';
    // A night's start takes what fits, and between two of its minigames nothing stands in the way.
    const ready = !!on && on.stage === 'ready', paused = !!on && on.stage === 'pause';
    this.startWord = ready ? 'Start night' : paused ? 'Start now' : '';
    $('startRound').disabled = !ready && !paused && !!short;
    this.label();
    text($('waiting'), game.isHost ? (ready || paused ? '' : short) : host ? `Waiting for ${host.name}` : 'Waiting for the others');
    if (this.tab) this.draw();
  }

  // How the round ended. It stays for a while in the lobby, where it covers nothing.
  result(title, color) {
    text($('lastResult'), title);
    $('lastResult').style.color = color;
    this.again = true;
    this.label();
    clearTimeout(this.gone);
    this.gone = setTimeout(() => { this.again = false; text($('lastResult'), ''); this.label(); }, 17000);
  }

  label() { text($('startRound'), this.startWord || (this.again ? 'Again' : 'Start')); }

  draw() {
    const { game } = this, { room } = game;
    this.numbers();
    if (this.tab === 'people') {
      $('people').textContent = '';
      for (const p of room.players) {
        const row = document.createElement('div'), name = document.createElement('span'), more = document.createElement('small'), c = document.createElement('canvas');
        c.width = c.height = PICTURE;
        this.picture(c, p.color, p.pattern);
        name.textContent = p.name; // never as HTML
        name.dir = 'auto';
        more.textContent = [p.slot === game.me ? 'you' : '', p.slot === room.host ? 'host' : '', p.bot ? LEVELS[p.bot - 1] : '', p.here ? '' : 'away'].filter(Boolean).join(', ');
        row.classList.toggle('away', !p.here);
        row.append(c, name, more);
        if (known(room) && this.about.teams) mark(row, p, game.isHost, p.slot === game.me, this.act.wish);
        $('people').append(row);
      }
      text($('facts'), `Arena ${wordsOf({ ...room, scale: game.fits(room) || room.scale })}${this.about.score === 'lives' ? `, ${this.lives === 1 ? '1 life' : this.lives + ' lives'}` : ''}`);
    }
    if (this.tab === 'skin') {
      const taken = new Map(room.players.filter(p => !p.bot && p.slot !== game.me).map(p => [p.color, p.name])); // bots step back
      this.colorCells.forEach((b, i) => { b.disabled = taken.has(i); b.setAttribute('aria-pressed', String(i === this.color)); b.setAttribute('aria-label', COLOR_NAMES[i] + (taken.has(i) ? ', taken by ' + taken.get(i) : '')); });
      this.patternCells.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === this.pattern)); });
      if (this.painted !== this.color) { this.painted = this.color; this.patternCells.forEach((b, i) => this.picture(b.firstChild, this.color, i)); }
    }
  }

  numbers() {
    text($('roomBots'), this.bots === 1 ? '1 bot' : `${this.bots} bots`);
    text($('roomLives'), this.lives === 1 ? '1 life' : `${this.lives} lives`);
    [...$('roomLevels').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === this.bot_level)));
    $('roomFewer').disabled = this.bots <= 0; $('roomMore').disabled = this.game.room.players.length >= 16;
    $('livesFewer').disabled = this.lives <= 1; $('livesMore').disabled = this.lives >= 9;
    $('livesRow').hidden = this.about.score !== 'lives';
    this.games.show(this.game.modes, this.game.room);
  }

  // The skin as the arena draws it.
  picture(canvas, color, pattern) {
    const strip = this.strips[color] = this.strips[color] || this.act.pictures(color, PICTURE), c = canvas.getContext('2d');
    c.clearRect(0, 0, PICTURE, PICTURE);
    c.putImageData(strip, -pattern * PICTURE, 0);
  }
}
