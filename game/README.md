# game

The core of the game, in Blood, in three layers. Each knows only the ones before it.

1. `sim/`, a package of its own that knows no rules: rolling balls, hits, arena shapes, solid blocks, randomness,
   reading and writing of saves. It gets the numbers of the feel at every step and reports hits and landings. The compiler
   keeps it apart: it doesn't depend on `game`.
2. `core/`, what all minigames share: `game.blood` (slots, lobby, countdown, dash, jump, falling, coming back, end),
   `feel.blood` (numbers), `bots.blood` (reacting, lobby, keeping off the edge), `state.blood` (view, events, saves),
   `modes.blood` (the list of minigames and the places where they differ).
3. In `core/` too, one file and one test file for each minigame: `sumo.blood`, `hill.blood`. Neither names another.

A native program uses `game.Game` with `Dep { name: "game" }`: `new`, `join`, `leave`, `shape`, `choose`, `start`, `lobby`,
`input`, `step`, `view`, `things_of`, `scores`, `take_events`, `save`, `load`, `tune`. `wasm/` holds the exports that
`docs/plan.md` describes.

## How to add a minigame
1. `core/<name>.blood` with `fn <name>() -> Mode`: begin with `plain(number)` and replace only what differs. `Mode` in
   `modes.blood` explains each place. The number is a new one up to 31, never one that was used before.
2. One line for it in `mode_of` (`modes.blood`).
3. What it must remember goes into `g.memo`, up to 24 numbers of 16 bits, and one score for each slot. Both are saved in
   a block of the mode's own at the end, so the saves of the other modes stay as they are. Data can come from other
   phones: check it in `trusts`.
4. Up to 8 numbers of its own for `gm_tune`: `numbers`, read with `g.own(k)`.
5. `core/<name>_tests.blood`. The tests in `shape_tests.blood` run every listed mode on many arenas by themselves.

To remove one, delete its two files and its line. Tried with king of the hill: 1 line outside its files, all other tests
pass; an empty third mode: 1 line and a file of 4.

- `./build.sh` writes `web/wasm/game.wasm`; `blood test` runs the tests.
- `node bench.mjs` measures speed, rounds between bots and a fuzz; `--tune 0=3.5,3=2.6` tries other numbers;
  `--svg file.svg` draws the paths of a round.
- `node bench.mjs --hills 200` measures king of the hill; `--mode 1 --option 1 --long 1.6 --corner 0.5` plays the other
  measurements in that mode and arena; `--same` only compares with the native build.
- After a wanted change of the rules or numbers, the `LongPlay` lines of the tests and those in `core/sumo_tests.blood`
  need new checksums: `bench.mjs` prints them. In sumo's, `round` covers the first round alone, without the version byte:
  it stays when only the lobby changes. They are still the numbers from before there were modes and shapes.

## What the contract leaves open
- **Lobby**: a wall on the rim, at every height, keeps the balls in; a hard touch ends a dash. It gives no event. States
  are only playing, or waiting while no place is free. Everybody shows the full number of lives. `gm_start` needs two.
- **Dropping in**: 2.5 above a free place, 0.8 s to the platform, one small bounce, 1.2 s in all. Both contacts are landing
  events, the first with strength 1. Until the second the state is playing, the slot's bit in value 7 of `gm_view` is
  set, and joystick and buttons do nothing. After a round the slots drop one shortly after the other.
- **Lobby bots** stroll at a fifth of the top speed, jump and dash 2 to 3 times a minute each, and give way to people.
  Their whims don't use the game's random numbers, so they don't change the next round.
- **Countdown**: nobody moves. **Over**: 5 s of free rolling without the wall, then the lobby by itself, or at
  once with `gm_lobby`; `gm_start` goes straight to the next round. All three take in who watched.
- **Last ones fall in the same step**: nobody wins, winner -1.
- **Fall and hit events**: `other` of a fall is who hit the ball in the last 1.5 s, or -1. `slot` of a hit brought
  more of the speed. At most 128 events wait; older ones are dropped.
- **`gm_load`** keeps waiting events. A page that goes back in time and plays on gets events twice; the tick tells.
- **A protected ball** is hard to push (HEAVY) and pushes like any other. It comes back only where there is room. When
  the platform is smaller than a ball's width and taken, who waits is out, whatever lives are left: otherwise the round
  could go on forever.
- **Jump**: only with the platform right under the ball and not during a dash; no dash in the air. In the air speed
  stays. A ball that lands on another stops falling and both slide apart. Coming back ends with a landing event too.
- **State size**: 26 bytes, 32 for each person, 37 for each bot, 5 for each changed number. King of the hill adds 17, and 2
  for each ball: 667 bytes with 16 bots. The most possible is 854 (`MAX_STATE`).
- **Changed numbers of a mode** are saved only while that mode is chosen.
- **A long platform** shrinks faster, by (1 + long) / 2, and in length further when its width has reached the least.
- **Starting places off the disc** lie on a line 0.38 from the edge, in even steps, turned so that everybody's nearest
  neighbour is about as far.
- **A dash pressed in the countdown** is forgotten, also when the button is still held at the start; so is a jump.
- **`gm_view` doesn't show a bot's level**: all 16 values of a slot are taken.
- **Steps**: at most 3600 in one `gm_step`.

## Bots
Levels 1 to 3 in `core/bots.blood` differ in time to react, aim, and how many chances to dash, step aside or jump they take.
Their balls are the same as a person's. `node bench.mjs --duels 1000` measures them with a scripted player; how it
plays stands above `person` in `bench.mjs`. Another script gives other numbers.

## Numbers for `gm_tune`
Lengths in half widths of the arena, times in seconds. 0 to 22 are shared by all modes, though 14 and 15 matter to sumo
only. Mode `m` has its own from `100 * m` on.

| What | Name | Start | Allowed | Meaning |
|---|---|---|---|---|
| 0 | ACCEL | 2.8 | 0.1 to 20.0 | push of the joystick |
| 1 | DRAG | 2.4 | 0.0 to 20.0 | how fast speed fades; top speed is ACCEL / DRAG |
| 2 | BRAKE | 2.0 | 1.0 to 5.0 | joystick straight against the movement is this much stronger; half of the extra at 90 degrees |
| 3 | DASH_SPEED | 2.3 | 0.1 to 4.5 | speed of a dash |
| 4 | DASH_TIME | 0.16 | 0.02 to 1.0 | how long a dash neither slows nor turns |
| 5 | DASH_REST | 1.8 | 0.1 to 4.0 | time until the next dash |
| 6 | DASH_WEIGHT | 2.0 | 1.0 to 10.0 | weight of a dashing ball in a hit; others 1 |
| 7 | BOUNCE | 0.85 | 0.0 to 1.0 | share of the closing speed that comes back |
| 8 | GRAVITY | 8.0 | 1.0 to 50.0 | pull downwards |
| 9 | BALL | 0.15 | 0.08 to 0.25 | ball radius with 2 players; 0.126 with 4, 0.089 with 16 |
| 10 | LIVES | 3.0 | 1.0 to 9.0 | lives, from the next round on |
| 11 | COUNTDOWN | 3.0 | 0.1 to 10.0 | before a round |
| 12 | WAIT | 1.0 | 0.1 to 10.0 | between falling and coming back |
| 13 | PROTECT | 1.8 | 0.1 to 10.0 | protection after coming back |
| 14 | SHRINK_AFTER | 50.0 | 0.0 to 600.0 | play until the platform shrinks |
| 15 | SHRINK_SPEED | 0.02 | 0.005 to 1.0 | radius lost each second |
| 16 | OVER | 5.0 | 0.1 to 60.0 | time after a round |
| 17 | START_RING | 0.62 | 0.3 to 0.8 | starting places, from the middle |
| 18 | JUMP_SPEED | 2.5 | 0.5 to 5.0 | speed upwards; 0.39 high and 0.62 s long |
| 19 | AIR_CONTROL | 0.25 | 0.0 to 1.0 | share of the joystick's push in the air |
| 20 | JUMP_REST | 0.15 | 0.02 to 1.0 | from landing to the next jump |
| 21 | HEAVY | 6.0 | 1.0 to 50.0 | weight of a protected ball for who pushes it |
| 22 | WALL_BOUNCE | 0.5 | 0.0 to 1.0 | share of the speed that comes back from the lobby's wall |
| 100 | HILL_SIZE | 1.6 | 1.2 to 4.0 | half the hill's width in ball radii, 0.45 at most in all |
| 101 | HILL_HEIGHT | 1.3 | 1.1 to 2.0 | its height in ball radii |
| 102 | HILL_GOAL | 20.0 | 1.0 to 120.0 | time alone on it that wins with 2 players; with n it is 2 / n of that, in whole seconds |
| 103 | HILL_TIME | 90.0 | 5.0 to 280.0 | after this the longest time wins |
| 104 | HILL_STAY | 15.0 | 5.0 to 60.0 | time in one place, when it moves |
| 105 | HILL_WARN | 3.0 | 0.5 to 4.0 | how long before that the next place shows |
| 106 | HILL_RISE | 0.5 | 0.2 to 2.0 | time to sink, and again to rise |

## King of the hill
- Who is over the hill is on it, also while jumping up there. Alone there scores, two or more don't.
- **Protection ends on the hill**: a ball that came back is heavy only until it gets there, and never comes back onto it.
- Everybody starts equally far from the hill, on every arena.
- **Beside something raised the joystick has its full push in the air**, or a jump from its foot wouldn't get up.
- **The hill moves** by sinking into the platform and rising elsewhere, both slowly: balls there are lifted with it. The
  next place is at least 0.8 of its half width away, about 1 if there is room, and leaves more than a ball's width to
  the edge. Without such a place it stays. On the disc it moves by 0.3 to 1.1, more with small balls.
- In the lobby the hill stands in the middle, for trying. After 5 minutes without a leader nobody wins.
