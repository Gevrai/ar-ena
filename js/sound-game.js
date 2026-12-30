// The game's ears: what play.js tells here becomes sound (sound.js). The user wants only the 3-2-1 before a round and its
// "go"; the synthesizer has many more, see /sound.html. To bring one back: its name into HEARD and its
// event into EVENTS; for what isn't an event (rolling, the fuse) picture() has to call sound.roll or sound.fuse.
import { Sound } from './sound.js';
import { COUNTDOWN, START } from './game.js';

const HEARD = ['tick', 'go']; // what is rendered
const EVENTS = [START];       // a minigame may use the sound of the count for something of its own
const GAP = 500; // ms without a picture: what happened meanwhile is not played
const OLD = 60;  // steps; an event from longer ago is not played

// null where there is no sound at all; then nothing is rendered and there is no button.
export const sound = typeof document !== 'undefined' && (window.AudioContext || window.webkitAudioContext) ? new Sound(HEARD) : null;

const button = sound && document.getElementById('mute');
if (button) {
  const show = () => { button.setAttribute('aria-pressed', String(sound.muted)); button.setAttribute('aria-label', sound.muted ? 'Sound is off: turn it on' : 'Turn the sound off'); };
  button.hidden = false;
  button.onclick = () => { sound.mute(!sound.muted); show(); };
  show();
}

let source = null, tick = 0, floor = 0, last = 0, wake = false;
if (sound) document.addEventListener('visibilitychange', () => { if (document.hidden) { for (const v of sound.voices.splice(0)) sound.stop(v); } else wake = true; });

// The theme that is shown now, by the look's key; one without sounds of its own sounds neutral.
// The look Ice is the ice stadium: it has the whistle.
export const theme = key => { if (sound) sound.load(key === 'ice' ? 'stadium' : key).catch(() => {}); }; // a phone without its sounds plays on

// The AR view closes, or goes to the background.
export const hush = () => { if (!sound) return; sound.countdown(null); wake = true; };

// Every picture, before its events. from: the source of the game; g: its view.
export const picture = (from, g, now, paused) => {
  if (!sound) return;
  if (from !== source || g[0] + 4 * OLD < tick) { source = from; floor = 0; } // another game, or one begun anew
  if (wake || last && now - last > GAP) { floor = g[0]; wake = false; }
  last = now; tick = g[0];
  sound.game(g[10], from.me);
  sound.countdown(g[1] === COUNTDOWN && !paused ? g[2] : null);
};

// An event of the game, as happened() in play.js gets it.
export const event = e => {
  if (!sound || !source || !EVENTS.includes(e.kind) || e.tick <= floor || tick - e.tick > OLD) return;
  sound.event(e.kind, e.strength, { slot: e.slot });
};
