// Game night on the page: the host's list, what runs, the points between two minigames and at the end. The room does the
// rest ("Game night and teams" in docs/plan.md); this shows its night message and sends wishes. Nothing of it is kept here
// but the list the host is building. Names are other people's text: only ever set as textContent.
import { pageOf, optionOf } from './modes/list.js';
import { wordCss } from './skins.js';
import { load, save } from './net.js';
import { allowed, extrasOf, named } from './extras.js';
import { formOf } from './game.js';

const $ = id => document.getElementById(id);
const make = (tag, box, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };
const button = (box, text, act, className) => { const b = make('button', box, className, text); b.onclick = act; return b; };
const set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const LEAST = 2, MOST = 10;

const running = n => !!n && (n.stage === 'play' || n.stage === 'pause');
// Why so many can't play it, or ''.
export const unfit = (about, balls) => {
  const least = Math.max(1, about.least), { most } = about;
  if (balls >= least && balls <= most) return '';
  return least === most ? `needs exactly ${least} players` : balls < least ? `needs ${least} players or more` : `is for ${most} players at most`;
};
export const winners = (table, me) => {
  const first = table.filter(r => r.place === 1).sort((a, b) => (b.slot === me) - (a.slot === me)), names = first.map(r => (r.slot === me ? 'You' : r.name));
  if (!names.length) return 'The night is over';
  if (names.length === 1) return `${names[0]} ${first[0].slot === me ? 'win' : 'wins'} the night!`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} share the night!`;
};

// End night takes a second tap.
const ending = (box, wish) => {
  let sure = 0;
  const b = button(box, 'End night', () => {
    if (sure) { clearTimeout(sure); sure = 0; b.textContent = 'End night'; wish({ night_end: true }); return; }
    b.textContent = 'Tap again to end';
    sure = setTimeout(() => { sure = 0; b.textContent = 'End night'; }, 3000);
  });
  return b;
};

export class Night {
  // act: {wish(what), build(): open the panel where a list is made, close(): that panel, still(): without AR}
  constructor(act) {
    this.act = act;
    this.game = null;
    this.draft = load('night', []);
    this.chance = load('nightChance', false);
    this.count = Math.min(MOST, Math.max(LEAST, load('nightGames', 4) | 0));
    this.closed = this.stage = '';
    this.menu = this.controls($('menuNight'));
    this.card();
  }

  // The night as the room last said, or null.
  get night() { const n = this.game && this.game.night; return n && n.on ? n : null; }
  get running() { return running(this.night); }
  // The card lies over the arena: between two minigames, and at the end.
  get covers() { const n = this.night; return !!n && (n.stage === 'pause' || n.stage === 'over' && this.closed !== 'over'); }

  // Anything about the room or the night changed. game: a RemoteGame, or null when playing alone.
  show(game) {
    this.game = game && game.room ? game : null;
    const n = this.night, stage = n ? n.stage : '';
    if (stage !== this.stage) { this.stage = stage; this.closed = ''; }
    this.sheet();
    this.list(this.menu);
    this.draw();
  }

  about(mode, option = 0) { return formOf(this.game.modes.find(m => m.mode === mode), option) || { mode, key: '', name: 'Unknown', help: '', least: 1, most: 16 }; }
  // The name of a minigame with its option and extras.
  title(e) {
    const a = this.about(e.mode), more = [e.option ? (a.options || [])[e.option - 1] : '', ...named(e)].filter(Boolean).join(', ');
    return more ? `${a.name} (${more})` : a.name;
  }
  get balls() { return this.game.room.players.length; }

  // ---- The list of the night, in the lobby's panel and in the menu
  controls(box) {
    const all = make('div', box, 'nightRun'), list = make('ol', all, 'nightList'), why = make('p', all, 'quiet'), row = make('div', all, 'nightButtons');
    const wish = w => this.act.wish(w);
    return {
      all, list, why,
      start: button(row, 'Start now', () => wish({ start: true }), 'main'),
      skip: button(row, 'Skip', () => wish({ skip: this.night.at })),
      end: ending(row, wish),
      discard: button(row, 'Discard', () => wish({ night_end: true })),
      done: button(row, 'Done', () => wish({ night_end: true }), 'main'),
    };
  }

  list(c) {
    const n = this.night;
    c.all.hidden = !n;
    if (!n) return;
    const { isHost: host } = this.game, ready = n.stage === 'ready', fits = n.list.some(e => !unfit(this.about(e.mode), this.balls));
    const key = JSON.stringify([n.list, n.at, n.stage, n.random && ready, this.balls, this.game.modes.length]);
    if (key !== c.shown) {
      c.shown = key;
      c.list.textContent = '';
      n.list.forEach((e, i) => {
        const on = i === n.at && running(n), li = make('li', c.list, on ? 'on' : e.done ? 'done' : ''), no = ready && !n.random ? unfit(this.about(e.mode), this.balls) : '';
        make('span', li, '', this.title(e));
        make('small', li, '', e.done === 1 ? 'played' : e.done === 2 ? 'skipped' : on ? (n.stage === 'play' ? 'on now' : 'next') : no ? `${no}: skipped` : '');
      });
    }
    set(c.why, ready ? (fits || n.random ? (host ? '' : 'The host starts the night.') : `Nothing here can be played by ${this.balls}.`) : n.stage === 'over' ? winners(n.table, this.game.me) : '');
    c.why.hidden = !c.why.textContent;
    c.start.hidden = !host || !(ready || n.stage === 'pause');
    set(c.start, ready ? 'Start night' : 'Start now');
    c.start.disabled = ready && !n.random && !fits;
    c.skip.hidden = c.end.hidden = !host || !running(n);
    c.discard.hidden = !host || !ready;
    c.done.hidden = !host || n.stage !== 'over';
  }

  // ---- The lobby's panel: the running list, or for the host the one he builds
  sheet() {
    const box = $('nightSheet');
    if (!this.run) { this.build = make('div', box, 'nightBuild'); this.run = this.controls(box); }
    this.list(this.run);
    this.build.hidden = !this.game || !this.game.isHost || !!this.night;
    if (!this.build.hidden) this.builder();
  }

  keep() { save('night', this.draft); save('nightChance', this.chance); save('nightGames', this.count); this.sheet(); }

  builder() {
    const { game, balls } = this, { modes } = game, still = this.act.still();
    // One may have been removed since. The same array otherwise: the buttons hold on to it.
    for (let i = this.draft.length - 1; i >= 0; i--) if (!modes.some(m => m.mode === this.draft[i].mode)) this.draft.splice(i, 1);
    const key = JSON.stringify([this.chance, this.count, this.draft, balls, modes.length]);
    if (key === this.built) return;
    this.built = key;
    const box = this.build, at = box.querySelector('.nightAdd'), scrolled = at ? at.scrollLeft : 0;
    box.textContent = '';
    const kind = make('div', box, 'nightKind');
    for (const [chance, word] of [[false, 'My list'], [true, 'Random']]) button(kind, word, () => { this.chance = chance; this.keep(); }).setAttribute('aria-pressed', String(chance === this.chance));
    let problem = '';
    if (this.chance) {
      const row = make('div', box, 'nightCount'), change = d => () => { this.count += d; this.keep(); };
      const fewer = button(row, '−', change(-1)); make('span', row, '', `${this.count} minigames`); const more = button(row, '+', change(1));
      fewer.disabled = this.count <= LEAST; more.disabled = this.count >= MOST;
      fewer.setAttribute('aria-label', 'Fewer minigames'); more.setAttribute('aria-label', 'More minigames');
      const out = modes.filter(m => !m.trial && unfit(m, balls));
      if (out.length) make('p', box, 'quiet', `Left out with ${balls} ${balls === 1 ? 'player' : 'players'}: ${out.map(m => m.name).join(', ')}.`);
      if (!modes.some(m => !m.trial && !unfit(m, balls))) problem = 'No minigame fits. Add players or bots.';
    } else {
      const list = make('ol', box, 'nightDraft'), { draft } = this;
      draft.forEach((e, i) => {
        const a = this.about(e.mode, e.option), li = make('li', list), name = make('span', li, 'name', a.name), no = unfit(a, balls), { only, first } = pageOf(a.key);
        li.dataset.mode = e.mode;
        if (no) { li.classList.add('unfit'); make('small', name, '', `${no}: would be skipped`); }
        const options = a.options || [];
        for (const [k] of allowed(a)) e[k] = !!(e[k] ?? extrasOf(a, load('extras', {}))[k]); // a list kept from before may not say
        if (options.length) {
          const o = button(li, e.option ? options[e.option - 1] : first || 'Usual', () => { e.option = (e.option + 1) % (options.length + 1); this.keep(); }, 'option');
          o.disabled = !!only && only(still) !== undefined;
          o.setAttribute('aria-label', `Variant of ${a.name}: ${o.textContent}. Tap to change.`);
        }
        const extras = allowed(a), more = extras.length ? make('div', li, 'extras') : null; // a line of their own, below
        for (const [k, word] of extras) {
          const b = button(more, word, () => { e[k] = !e[k]; this.keep(); }, 'option');
          b.dataset.extra = k;
          b.setAttribute('aria-pressed', String(!!e[k]));
          b.setAttribute('aria-label', `${word} in ${a.name}`);
        }
        const move = (to, sign, word) => {
          const b = button(li, sign, () => { draft.splice(i, 1); if (to >= 0) draft.splice(to, 0, e); this.keep(); }, 'move');
          b.setAttribute('aria-label', `${word} ${a.name}`);
          return b;
        };
        move(i - 1, '↑', 'Earlier:').disabled = !i;
        move(i + 1, '↓', 'Later:').disabled = i === draft.length - 1;
        move(-1, '×', 'Remove');
      });
      make('p', box, 'quiet', draft.length < MOST ? 'Tap to add:' : 'The list is full.');
      const add = make('div', box, 'nightAdd');
      for (const m of modes) {
        const b = button(add, m.name + (m.trial ? ' (trial)' : ''), () => { draft.push({ mode: m.mode, option: optionOf(m.key, 0, still), ...extrasOf(m, load('extras', {})) }); this.keep(); });
        b.dataset.mode = m.mode;
        b.disabled = draft.length >= MOST;
        if (unfit(m, balls)) b.classList.add('unfit');
      }
      add.scrollLeft = scrolled;
      if (draft.length < LEAST) problem = `Pick at least ${LEAST}.`;
      else if (draft.every(e => unfit(this.about(e.mode), balls))) problem = `Nothing in the list can be played by ${balls}.`;
    }
    const foot = make('div', box, 'nightFoot');
    if (problem) make('p', foot, 'quiet', problem);
    const row = make('div', foot, 'nightButtons');
    const go = button(row, 'Start night', () => { this.act.wish({ ...(this.chance ? { night_random: this.count } : { night: this.draft }), start: true }); this.act.close(); }, 'main');
    go.id = 'nightStart';
    go.disabled = !!problem;
    button(row, 'Discard', () => { this.draft.length = 0; this.chance = false; this.keep(); }).disabled = !this.draft.length && !this.chance;
  }

  // ---- The card between two minigames and at the end. It is built once, so that no button moves away under a finger
  // while the seconds run.
  card() {
    const box = $('nightCard'), wish = w => this.act.wish(w);
    this.head = make('b', box, 'nightTitle');
    this.table = make('div', box, 'nightTable');
    const next = this.next = make('div', box, 'nightNext');
    this.when = make('b', next); this.help = make('p', next, 'quiet');
    this.wait = make('p', box, 'quiet');
    const row = make('div', box, 'nightButtons');
    this.now = button(row, 'Start now', () => wish({ start: true }), 'main');
    this.skip = button(row, 'Skip', () => wish({ skip: this.night.at }));
    this.stop = ending(row, wish);
    this.done = button(row, 'Done', () => wish({ night_end: true }), 'main');
    this.again = button(row, 'New night', () => { wish({ night_end: true }); this.act.build(); });
    this.close = button(row, 'Close', () => { this.closed = 'over'; this.draw(); });
  }

  draw() {
    const n = this.night, box = $('nightCard');
    box.hidden = !this.covers;
    $('game').classList.toggle('nightcard', this.covers);
    if (box.hidden) return;
    const over = n.stage === 'over', { me, isHost: host } = this.game, last = n.list[n.at - 1], played = !over && !!last && last.done === 1;
    set(this.head, over ? winners(n.table, me) : last ? `${this.about(last.mode).name} ${played ? 'is done' : 'skipped'}` : 'Game night');
    const key = JSON.stringify([n.table, over, played, me]);
    if (key !== this.tabled) {
      this.tabled = key;
      this.table.textContent = '';
      const head = make('div', this.table, 'head');
      for (const [c, t] of [['place', ''], ['name', over ? 'Final standing' : 'Standing'], ['last', played ? 'Now' : ''], ['wins', over ? 'Won' : ''], ['points', 'Points']]) make(c === 'points' ? 'b' : 'span', head, c, t);
      for (const r of n.table) {
        const row = make('div', this.table, (r.slot === me ? 'me' : '') + (over && r.place === 1 ? ' first' : '') + (r.slot < 0 || !r.here ? ' away' : ''));
        make('span', row, 'place', `${r.place}.`);
        const name = make('span', row, 'name', r.name);
        name.dir = 'auto';
        name.style.color = wordCss(r.color);
        if (r.slot === me) make('small', row, 'you', 'you');
        make('span', row, 'last', played ? `+${r.last}` : '');
        make('span', row, 'wins', over ? String(r.wins) : '');
        make('b', row, 'points', String(r.points));
      }
    }
    this.next.hidden = over;
    if (!over) {
      const e = n.list[n.at];
      set(this.when, `Next in ${n.wait} s: ${this.title(e)}`);
      const no = !n.random && unfit(this.about(e.mode), this.balls);
      set(this.help, no ? `It ${no}: it is skipped unless that changes.` : this.about(e.mode, e.option).help);
    }
    const boss = this.game.room.players.find(p => p.slot === this.game.room.host);
    set(this.wait, host ? '' : over ? '' : boss ? `${boss.name} can start it sooner.` : '');
    this.wait.hidden = !this.wait.textContent;
    this.now.hidden = this.skip.hidden = this.stop.hidden = !host || over;
    this.done.hidden = this.again.hidden = !host || !over;
    this.close.hidden = host || !over;
  }

  // The one small line while a minigame of the night is played.
  line(on) {
    const n = this.night, e = $('nightLine'), show = on && !!n && n.stage === 'play';
    if (show) {
      const mine = n.table.find(r => r.slot === this.game.me);
      set(e, `Game ${n.at + 1} of ${n.list.length}${mine ? `, you have ${mine.points} ${mine.points === 1 ? 'point' : 'points'}` : ''}`);
    }
    if (e.hidden === !show) return false;
    e.hidden = !show;
    $('game').classList.toggle('nightline', show);
    return true;
  }
}
