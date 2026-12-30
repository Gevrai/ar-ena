// The minigames that draw or say something of their own on the page; all others work without. To add or remove one: its
// file and its line here. Nothing else on the page names a minigame. A module has
//   key                  the one in gm_about
//   says(e, me, name, g) optional: words for an event of the game, or nothing. name(slot) is a player's name, g the view.
//                        {text, ms, buzz}: shown large for ms; buzz is a pattern for navigator.vibrate. Without text only that.
//   leaves(e, leave, color)  optional: what an event leaves behind on the screen. leave(ms, (k, mark, scene) => ..) draws for so
//                        long, k going from 0 to 1. color(slot): number of that player's colour, for COLORS in skins.js
//   marks(scene, mark)   optional: marks in every picture. mark and scene: "The drawing" in docs/plan.md
//   you                  optional: a sentence for the card on how one plays, after the core's help
//   tells(s)             optional: what to say all the time, or nothing: {small, big, warn}. s: {g, me, phase, names, colors, scores,
//                        teams (or null), about, metres, clear (how far this phone is from where one may not throw), still (no AR
//                        here), lost (this phone's place isn't known), told (its own numbers from the core, `gm_told`, with the control 'pick')}
//   picks(s)             optional, with the control 'pick': the buttons for choosing now, or nothing: {buttons: up to three [text, is it on? (or
//                        null), the main one?] or null for one that isn't there, ask: true for a question}. s as for tells
//   board(box, s)        optional: fills the box that is shown in place of lives and points
//   stands(g, x, z)      optional: how far that place is from where one may not throw, below 0 there; without it the core's line counts
//   aims                 true: others see where one aims before the throw, so on one's turn the phone's place goes with every picture
//   button               optional: the word on the button for throwing
//   walks(spot, g, me, thumb, ms, way, told)  optional, without AR: where the phone of who throws counts as being, ten numbers as `spot`; thumb: the
//                        stick to the right, -1 to 1, held for ms; way: where it points on the table, as [x, z]
//   heading(g, me)       optional: from where one looks without AR, in radians around the table
// and for one that is steered in its own way:
//   steers               the phone steers: its place goes with every picture, in units of so many metres instead of half the arena
//   stick(option, still) 'sideways' for one that only slides, 'all' ways, or '' for none
//   steer(x, y, right, g, me)  what the thumb to the right and up means on the table, as [x, z]; right: that direction there
//   first, only(still)   the name of the game without an option; the one option there is here, or undefined for all
import { hill } from './hill.js';
import { bomb } from './bomb.js';
import { crown } from './crown.js';
import { tag } from './tag.js';
import { zombies } from './zombies.js';
import { hoops } from './hoops.js';
import { petanque } from './petanque.js';
import { goals } from './goals.js';
import { ringer } from './ringer.js';
import { billiard } from './billiard.js';

export const PAGES = [
  hill,
  bomb,
  crown,
  tag,
  zombies,
  hoops,
  petanque,
  goals,
  ringer,
  billiard,
];

export const pageOf = key => PAGES.find(p => p.key === key) || { key };
// The option as it can be played here.
export const optionOf = (key, option, still) => { const { only } = pageOf(key), one = only && only(still); return one === undefined ? option : one; };
