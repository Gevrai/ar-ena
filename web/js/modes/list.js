// The minigames that draw or say something of their own on the page; all others work without. To add or remove one: its
// file and its line here. Nothing else on the page names a minigame. A module has
//   key                  the one in gm_about
//   says(e, me, name)    optional: words for an event of the game, or nothing. name(slot) is a player's name.
//                        {text, ms, buzz}: shown large for ms; buzz is a pattern for navigator.vibrate
//   marks(scene, mark)   optional: flat marks on the arena, as in Arena.mark(): see "The drawing" in docs/plan.md
import { hill } from './hill.js';

export const PAGES = [
  hill,
];

export const pageOf = key => PAGES.find(p => p.key === key) || { key };
