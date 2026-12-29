# game

Rules and physics of the ball sumo, in Blood. `core/` is the library (`game.Game`: `new`, `join`, `leave`, `start`,
`lobby`, `input`, `step`, `view`, `take_events`, `save`, `load`, `tune`); a native program uses it with `Dep { name: "game" }`
from the same workspace. `wasm/` holds the exports that `docs/plan.md` describes.

- `./build.sh` writes `web/wasm/game.wasm`; `blood test` runs the tests.
- `node bench.mjs` measures speed, rounds between bots and a fuzz; `--tune 0=3.5,3=2.6` tries other numbers;
  `--svg file.svg` draws the paths of a round.
- After a wanted change of the rules or numbers, `core/same_tests.blood` needs new checksums: `bench.mjs` prints them.
  `round` there covers the first round alone, without the version byte: it stays when only the lobby changes.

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
- **State size**: 21 bytes, 32 for each person, 37 for each bot, 5 for each changed number.
- **A dash pressed in the countdown** is forgotten, also when the button is still held at the start; so is a jump.
- **`gm_view` doesn't show a bot's level**: all 16 values of a slot are taken.
- **Steps**: at most 3600 in one `gm_step`.

## Bots
Levels 1 to 3 in `core/bots.blood` differ in time to react, aim, and how many chances to dash, step aside or jump they take.
Their balls are the same as a person's. `node bench.mjs --duels 1000` measures them with a scripted player; how it
plays stands above `person` in `bench.mjs`. Another script gives other numbers.

## Numbers for `gm_tune`
Lengths in starting radii of the arena, times in seconds.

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
