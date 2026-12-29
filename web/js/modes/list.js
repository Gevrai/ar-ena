// The minigames that draw or say something of their own on the page; all others work without. To add or remove one: its
// file and its line here. Nothing else on the page names a minigame. A module has
//   key                  the one in gm_about
//   says(e, me, name)    optional: words for an event of the game, or nothing. name(slot) is a player's name.
//                        {text, ms, buzz}: shown large for ms; buzz is a pattern for navigator.vibrate
//   leaves(e, leave, color)  optional: what an event leaves behind on the screen. leave(ms, (k, mark, scene) => ..) draws for so
//                        long, k going from 0 to 1. color(slot): number of that player's colour, for COLORS in skins.js
//   marks(scene, mark)   optional: marks in every picture. mark and scene: "The drawing" in docs/plan.md
//   hands                optional: how many balls one player can have thrown at once, 1 if it isn't said
import { hill } from './hill.js';
import { bomb } from './bomb.js';
import { crown } from './crown.js';
import { hoops } from './hoops.js';

export const PAGES = [
  hill,
  bomb,
  crown,
  hoops,
];

export const pageOf = key => PAGES.find(p => p.key === key) || { key };
