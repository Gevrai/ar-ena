// The game's ears: what play.js tells here becomes sound (sound.js). An event sounds once, nothing of the time in which the
// page was hidden or stood still is played afterwards, and what concerns others is quieter than what concerns oneself.
import { Sound } from './sound.js';
import { HEAD, EACH, SLOTS, COUNTDOWN, PLAY, LOBBY, PLAYING, PROTECTED, WON, ROUND, THINGS, THING, LOOSE, MARK, floorAt } from './game.js';

const GAP = 500;    // ms without a picture: what happened meanwhile is not played
const QUIET = 1000; // ms after that in which a round's end is not played either
const OLD = 60;     // steps; an event from longer ago is not played
const SAME = 8;     // steps between two reports of one event
// How loud what happens to others is: knocks of their balls, and the news of the minigames.
const THEIRS = { 1: 0.4, 2: 0.4, 3: 0.55, 4: 0.4, 8: 0.35, 9: 0.35, 30: 0.4, 31: 0.5 }, NEWS = 0.7, IN_LOBBY = 0.6;

// null where there is no sound at all; then nothing is rendered and there is no button.
export const sound = typeof document !== 'undefined' && (window.AudioContext || window.webkitAudioContext) ? new Sound() : null;

const button = sound && document.getElementById('mute');
if (button) {
  const show = () => { button.setAttribute('aria-pressed', String(sound.muted)); button.setAttribute('aria-label', sound.muted ? 'Sound is off: turn it on' : 'Turn the sound off'); };
  button.hidden = false;
  button.onclick = () => { sound.mute(!sound.muted); show(); };
  show();
}

let source = null, about = null, tick = 0, phase = LOBBY, floor = 0, last = 0, wake = false, quiet = 0, seen = [];
const rolled = new Float32Array(SLOTS + 48), loose = new Map();
if (sound) document.addEventListener('visibilitychange', () => { if (document.hidden) { for (const v of sound.voices.splice(0)) sound.stop(v); sound.roll([]); } else wake = true; });

// The theme that is shown now, by the look's key; one without sounds of its own sounds neutral.
// The look Ice is the ice stadium: it has the whistle and the crowd.
export const theme = key => { if (sound) sound.load(key === 'ice' ? 'stadium' : key).catch(() => {}); }; // a phone without its sounds plays on

// The AR view closes, or goes to the background.
export const hush = () => { if (!sound) return; sound.roll([]); sound.fuse(null); sound.countdown(null); wake = true; };

// Every picture, before its events. from: the source of the game; g: its view; ear: three numbers or null.
export const picture = (from, g, now, ear, paused) => {
  if (!sound) return;
  if (from !== source || g[0] + 4 * OLD < tick) { source = from; floor = 0; seen = []; loose.clear(); } // another game, or one begun anew
  if (wake || last && now - last > GAP) { floor = g[0]; quiet = now + QUIET; loose.clear(); wake = false; }
  const passed = now - last;
  last = now; tick = g[0]; phase = g[1]; about = from.about;
  sound.game(g[10], from.me);
  if (ear) sound.ear(ear[0], ear[1], ear[2]);
  sound.countdown(phase === COUNTDOWN && !paused ? g[2] : null);
  // Rolling: the balls on the ground, and loose balls by how far they got.
  rolled.fill(0);
  for (let i = 0, s = HEAD; i < SLOTS; i++, s += EACH) {
    if (!paused && g[s] && (g[s + 3] === PLAYING || g[s + 3] === PROTECTED) && g[s + 5] <= g[5] + floorAt(g, g[s + 4], g[s + 6]) + 0.03) rolled[i] = Math.hypot(g[s + 7], g[s + 9]);
  }
  if (loose.size > 200) loose.clear(); // those that are gone
  let n = SLOTS, fuse = null, at = null;
  for (let k = 0, s = THINGS + 1; k < g[THINGS]; k++, s += THING) {
    if (g[s] === LOOSE) {
      const was = loose.get(g[s + 11]), x = g[s + 2], y = g[s + 3], z = g[s + 4];
      if (was && !paused && passed > 0 && passed < 100 && y - g[s + 6] - floorAt(g, x, z) < 0.03) rolled[n++] = Math.hypot(x - was[0], z - was[1]) * 1000 / passed;
      if (was) { was[0] = x; was[1] = z; } else loose.set(g[s + 11], [x, z]);
    } else if (g[s] === MARK && g[s + 1] === 1 && about.key === 'bomb' && !paused && phase === PLAY) { fuse = g[s + 9]; at = { x: g[s + 2], y: g[s + 3], z: g[s + 4] }; }
  }
  sound.roll(rolled, from.me);
  sound.fuse(fuse, at);
};

// Are two slots on one side? Only where teams count.
const together = (a, b) => {
  const { x, h, textPtr } = source;
  if (a === b) return true;
  if (!about.teams || !x.gm_teams(h, textPtr, SLOTS)) return false;
  const teams = new Uint32Array(x.memory.buffer, textPtr, SLOTS);
  return !!teams[a] && teams[a] === teams[b];
};

// An event of the game, as happened() in play.js gets it.
export const event = e => {
  if (!sound || !source || e.kind === WON) return; // won() says it, for both kinds of games
  if (e.tick <= floor || tick - e.tick > OLD) return;
  if (seen.some(o => o.kind === e.kind && Math.abs(o.tick - e.tick) <= SAME && (o.slot === e.slot && o.other === e.other || o.slot === e.other && o.other === e.slot))) return;
  seen.push(e);
  if (seen.length > 64) seen.shift();
  const { me } = source, mine = e.slot === me || e.other === me;
  let loud = mine || e.kind === ROUND ? 1 : THEIRS[e.kind] || NEWS;
  if (phase === LOBBY && !mine) loud *= IN_LOBBY;
  sound.event(e.kind, e.strength, e.kind === ROUND ? { won: e.slot >= 0 && e.slot < SLOTS && together(e.slot, me) } : e, loud);
};

// The end of a round, or of its series. watched: by one who took no part, and so neither won nor lost.
export const won = (slot, watched) => {
  if (!sound || !source || watched || last < quiet) return;
  sound.event(WON, 1, { won: slot >= 0 && slot < SLOTS && together(slot, source.me) });
};
