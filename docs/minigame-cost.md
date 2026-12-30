# What a minigame costs

Measured for each one while it is built. Time is a worker's time from its brief to green tests; checking by the orchestrator
and trying it with real people come on top.

| Minigame | Built on | Worker's time | Tokens | Blood, code / tests | Page | Lines outside its files |
|---|---|---|---|---|---|---|
| King of the hill (with the frame for modes and arena shapes) | sumo only | 39 min | 306,000 | whole change: 2,821 / 2,090 lines now in `game/`, 1,620 / 1,433 before | not yet | 1 in the core |
| Hot bomb | the guide | 23 min, half of it waiting for the computer | 130,000 | 256 / 133 | nothing of its own | 2: the list, and the number in the guide |
| Crown | the guide | 36 min, much of it waiting for the computer | 142,000 | 330 / 119 | nothing of its own | 2: the list, and the number in the guide |
| Hoops | the guide | 36 min, 24 of them waiting for the computer: 12 min of work | 170,000 | 211 / 174 | nothing of its own yet | 3 in lists; about 10 shared, so that one player alone can play |
| Tag | the guide, improved | 54 min, 37 of them waiting: 17 min of work | 113,000 | 235 / 87 | nothing of its own | 2 in lists |
| Zombies, first version | the guide, improved | 55 min, 45 of them waiting: 10 min of work | 142,000 | 381 / 163 | nothing of its own | 2 in lists |
| Petanque, first version | the guide, improved | 46 min, 27 of them waiting: 19 min of work | 179,000 | 369 / 193 | nothing of its own | 41 shared for three hooks (size of loose balls, where one may stand, early end), 1 in a list |
| Goals, first step for 2 players (high effort) | the guide and more of the core | 24 min, 2.5 of them waiting | 256,000 | 580 / 388 | nothing of its own yet | 95 shared (dome that falls to the ends, and what paddles need), 1 in a list |
| Ringer | the guide with the new throwing; more of the core read than needed, to decide how to shoot low | 76 min, about 40 of them waiting for the computer: about 36 min of work, page and its tests included (estimated) | not known to the worker | 394 / 278 | 65, and 77 to measure | 1 in the core's list, 2 in the page's; 1 old test that used number 9; 65 in the page's tests |

Walls and clutter, options for five minigames (Opus): 2026-12-29, 21:37 to 21:56 UTC, waiting for the computer included and not measured
apart; tokens not known to the worker. 195 lines and 252 of tests in `game/core/extras*.blood`; one word in the file of each minigame
that allows them. 5.0 kB more to download in game.wasm, 0.6 in look.wasm.

Hoops anew with one ring, and Ringer's switch for the dotted line (Opus): 2026-12-29, 21:59 to 22:27 UTC, waiting for the computer
included and not measured apart; tokens not known to the worker. Hoops is about 200 lines and 190 of tests now; shared: 20 lines so that a mode
learns that a ball hit a ring's tube, and one new kind of thing, a post.

Petanque from one side, and Goals with a floor that falls from the sides and paddles that come out (Opus): 2026-12-29, 22:04 to
22:47 UTC, Petanque done at 22:07, about 12 min of it waiting for the computer; tokens not known to the worker. About 280 lines of Blood and 160 of tests more.

Billiards, first version (Opus): 2026-12-30, 03:47 to 04:15 UTC, waiting for the computer included and not measured apart; tokens not known to
the worker. 735 lines in the core and 399 of tests, 48 to measure, 97 for the page and 60 of its tests; about 130 shared: striking without a
ball in the hand, exact hits, cushions, a ball that sinks, paint for balls without an owner. What the guide lacked, now in it: all of
those, and that a mode with `throws` is in the tests of the ball in hand. Half of the work went into speeds, pocket size, bots and who begins.

8-ball as an option of Billiards, by the official rules (Opus): 2026-12-30; time and tokens not measured apart, a good part went into reading the
rules. 662 lines in the core shared with a later snooker, 357 for 8-ball, 440 of tests; 125 for the page, 80 of its tests; about 170 shared: options
that are games of their own, two sides, buttons for choosing, `gm_told`, a band on marbles. 17.6 kB more to download in game.wasm.

Snooker with 15 and 6 reds, as two options more (Opus): 2026-12-30; time and tokens not measured apart. 876 lines in the core, 581 of tests, 106 for the
page, 130 of its tests; about 40 shared: line, D and spots of the table, two colours, smaller type for sentences. What was slow: misses and free balls.
Page tests don't play that far: states are made in Node by a scripted player in some seconds and given to the page.

Groundwork, once: core tools and guide 54 min and 316,000 tokens; four themes with their tools in Blood 82 min and 346,000
tokens. A further theme: Birthday cake took 24 min, 15 of them waiting, so 9 min of work, 158,000 tokens, one file of 293 lines, 1 line
in the list and 4 shared; 4.5 kB more to download. Pop-up book: 35 min, 17 of them waiting, 173,000 tokens, 433 lines and 1 in the
list, 7.0 kB more. Haunted night: 20 min, 6 of them waiting, 167,000 tokens, 462 lines and 1 in the list,
6.9 kB more. Schoolyard: about 25 min of work and some waiting for the browser, tokens not counted, 473 lines and 1 in the
list, 6.6 kB more.

Real world, a theme without an arena, with the slate for the score (Opus): 2026-12-29, 21:59 to 22:27 UTC; waiting for the computer
included (the base tests alone took 4 of them), tokens not known to the worker. 399 lines in `look/themes/real.blood`, 110 in `web/js/slate.js`, about 60 shared in the
drawing. 6.5 kB more to download in look.wasm.

Billiard table, a theme, with pockets and a cue for all themes and the paint of loose balls (Opus): 2026-12-30, 03:47 to 04:26 UTC, waiting
for the computer included and not measured apart; tokens not known to the worker. 246 lines in `look/themes/billiard.blood`, 67 in `plain.blood`, about 85 shared in the
drawing. 4.7 kB more to download in look.wasm, 2.4 in the page.

The page, afterwards: Petanque and Goals together (turn board, line, steering by phone or thumb, tests of whole rounds) took
111 min including waiting and 280,000 tokens; 195 lines in their two files, and hooks in the page's shared files. Both need a
control or a board of their own; Tag and Zombies needed only a word file of 13 and 15 lines. So a minigame that uses the stick
is cheap on both sides, and one with a new way of playing costs more in the page than in the core.

What the guide lacked for Ringer, now in it: the page's line in `list.js` and its checks; how to shoot low, and that `g.throw_at` can't;
that `throws` and `clear` also decide what the page shows; that `strength` ends at 1; how to lay down a loose ball; balls that creep; the
names of the themes. Half of the work went into numbers: landing, length of a round, and the advantage of whoever begins.
