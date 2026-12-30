# game

The core of the game, in Blood: rules and physics, the same in a phone, the room and the server. This page begins with
what is needed to add a minigame ("mode" in the code).

## Add a minigame
1. **Number and key**: the next free number up to 25, never one that was used before; 26 to 31 are for trials. Given so
   far: 0 sumo, 1 hill, 2 bomb, 3 crown, 4 tag, 5 zombies, 6 hoops, 7 petanque, 8 goals, 9 ringer, 10 billiard. Add yours here. The key is a
   short word and names the files.
2. **`core/<key>.blood`** with `fn <key>() -> Mode`: begin with `plain(number)` and replace what differs. `Mode` in
   `core/modes.blood` explains every place. All names in the file begin with the key: there is one namespace.
3. **One line** in `mode_of` (`core/modes.blood`): `2 => .Some(coins())`.
4. **`core/<key>_tests.blood`**: how it scores, starts, ends, and its events. What holds for every mode is tested by
   itself (`core/shape_tests.blood`): 16 players on twenty arenas, rounds that end, saves that go on the same.
5. `blood test`, then **`./build.sh`** and **`node bench.mjs --mode <key>`**, see "Measure". The build overwrites the
   tracked `web/wasm/game.wasm`: don't commit it unless that is the task.
6. Add `LongPlay` lines (below) with `sum: 0`, build, and `node bench.mjs --same` prints all their checksums at once,
   as `wasm N`; a test shows only the first. Put them in: `blood test` then proves that native plays the same.
7. The page shows it by itself: name, help, options, controls, scores, things by their kind. Something of its own to
   draw, a board or words for its events go to `web/js/modes/<key>.js`, with its line in `web/js/modes/list.js`, whose head
   explains every place; `petanque.js` has a board and turns, `tag.js` only words. Themes are named by their key (`theme` in
   `About`): `yard` is the schoolyard, `look/themes/theme.blood` lists them all.
8. The page's checks: `web/test/modes.mjs` plays every minigame as `round-<key>`, and as `throw-<key>` where one throws. A mode
   whose turns wait for a throw needs its key in the line of `round-` that lets a thumb throw. Then `room/build.sh`, since the
   room holds the core, and the checks over the server need a server built from this state.

Taking one out: delete its files and its line. `node check-modes.mjs`, which `build.sh` runs too, checks that no other
file names a mode; `node try.mjs --without <key>` tests the core without it.

### A whole example
Coins: roll over the coin to get a point, then it lies somewhere else. `node try.mjs` takes these two files from here and
runs them, so they are true.

```blood
// core/coins.blood
namespace game

// Coins: who rolls over the coin gets a point, and it goes somewhere else. The first with enough points wins.

fn coins() -> Mode {
    let m = plain(26)
    m.about = coins_about
    m.ball = coins_ball
    m.numbers[COINS_GOAL] = Tunable { start: 5.0, least: 1.0, most: 50.0 }
    m.memo = 2
    m.trusts = coins_trusts
    m.scores = true
    m.goal = coins_goal
    m.begin = coins_begin
    m.play = coins_play
    m.won = coins_won
    m.show = coins_show
    m.wish = coins_wish
    m
}

const COINS_GOAL: u64 = 0
/// Event: somebody got the coin.
const COINS_TAKEN: u32 = 10
const COINS_SIZE: f32 = 0.08

fn coins_about() -> About {
    About { key: "coins", name: "Coins", help: "Roll over the coin. The first with five wins.", long: 1.5, corner: 0.5, theme: "wood" }
}

/// Room to roll: balls a fifth smaller than usual.
fn coins_ball(players: u32) -> f32 { 0.8 * usual_ball(players) }

/// `memo` holds the coin's place. It may come from another phone, so nothing in it is believed.
fn coins_at(memo: [u32]) -> (f32, f32) { (sim.of_word(memo[0], sim.PLACE_GRID), sim.of_word(memo[1], sim.PLACE_GRID)) }

fn coins_trusts(memo: [u32]) -> bool {
    let (x, z) = coins_at(memo)
    x.abs() <= LARGEST && z.abs() <= LARGEST
}

fn coins_put(mut g: Game) {
    let (x, z) = g.any_place(0.15)
    g.memo[0] = sim.to_word(x, sim.PLACE_GRID)
    g.memo[1] = sim.to_word(z, sim.PLACE_GRID)
}

/// In the lobby the coin lies in the middle, where `memo` is 0.
fn coins_begin(mut g: Game) {
    if g.phase is .Countdown { coins_put(mut g) }
}

fn coins_play(mut g: Game) {
    if !(g.phase is .Play) { return }
    let (x, z) = coins_at(g.memo)
    // Beginning somewhere else in every step, so that no slot has the first grab.
    for k in 0..SLOTS {
        let i = (g.tick.to_u64() + k) % SLOTS
        let o = g.bodies[i]
        if !g.is_up(i) || o.flying || sim.length(o.x - x, o.z - z) > g.radius() + COINS_SIZE { continue }
        g.award(i, 1)
        g.tell(COINS_TAKEN, i.to_u32(), NOBODY, 1.0)
        coins_put(mut g)
        return
    }
}

fn coins_goal(g: Game) -> f32 { g.own(COINS_GOAL) }

fn coins_won(g: Game) -> Option<u32> {
    let .Some(i) = g.leader() else { return .None }
    if g.balls[i.to_u64()].score.to_f32() >= g.own(COINS_GOAL) { .Some(i) } else { .None }
}

fn coins_show(g: Game, mut things: Vec<Thing>) {
    let (x, z) = coins_at(g.memo)
    things.push(Thing { kind: MARK, state: 0, shape: sim.disc(COINS_SIZE), x, z, high: 0.02, solid: false })
}

fn coins_wish(mut g: Game, i: u64) {
    if g.keeps_off_the_edge(i) || g.hops(i) { return }
    let (x, z) = coins_at(g.memo)
    g.go_to(i, x, z)
}
```

```blood
// core/coins_tests.blood
namespace game

test "a coin gives a point and moves away; enough of them win" {
    let g = Game.new(5)
    assert g.choose(26, 0) && g.join(0) is .Some(_) && g.join(0) is .Some(_) && g.start()
    run(mut g, 180)
    for n in 1u32..=5 {
        assert g.phase is .Play
        g.events.clear()
        let (x, z) = coins_at(g.memo)
        put_ball(mut g, 0, x, z, 0.0, 0.0)
        put_ball(mut g, 1, -x, -z, 0.0, 0.0)
        run(mut g, 1)
        let (nx, nz) = coins_at(g.memo)
        assert g.balls[0].score == n && sim.length(nx - x, nz - z) > 0.0 && events_of(mut g).contains(COINS_TAKEN)
    }
    assert g.phase is .Over && g.winner == 0
}
```

## Tools
Everything is a function of the mode or a method of `Game`; each stands with an explanation in the file named.

**Hooks of a mode** (`core/modes.blood`): `begin` before every round and in the lobby, `play` at the end of every step,
`fell`, `won`, `show`, `wish` (a bot decides). In `play`, `begin` and `show` look at `g.phase`: they run in the lobby too.
What happens in several phases at once, or a round that never ends, is the usual mistake.

| Need | Tool |
|---|---|
| Out of the round | `g.put_out(i)`: no lives, off the arena, event `OUT`. The last side left wins by itself |
| Move a ball | change `g.bodies[i]` (`x y z vx vy vz`; `sx sz` is the joystick), **then `settle()`** it, or saves differ |
| Remember | `g.memo`: 24 numbers of 24 bits, 0 before every round; `m.memo` says how many, `m.trusts` checks foreign ones. `sim.to_word`, `sim.of_word` for places |
| Points | `g.award(i, n)`, `g.balls[i].score`, `g.total(i)` for a side, `g.leader()`; `m.scores`, `m.goal`, `m.score_unit` (60: seconds). Between equal scores: `m.ties`, and count in `g.balls[i].tie`, kept like the score |
| Numbers for tuning | `m.numbers`, read with `g.own(k)` |
| Another size of the arena | "The size of the arena" below; `g.wide`, `g.long`, `g.start_half()`, `g.farther(usual)` |
| Size | `m.ball`: share of today's radius for so many players, `usual_ball(n)` times something (chasing needs about 0.65, a pitch for boules 0.5); `about` has the arena's `long` and `corner` |
| Who touched whom, how hard | `for t in g.touches` in `play`: `one`, `other`, `speed` (0: softly; 0.8 is a good push, 2 a dash), each pair once a step; `when`: seconds into the step, for who was first. Two that stay together touch in every step: count a pause in `memo` |
| Something carried | its owner in `memo`, and `things.push(g.mark(i, state, progress))` in `show`. `state` is the look: 0 plain, 1 bomb, 2 crown, 3 "it", 4 zombie |
| Things | `Thing` in `show`: `kind` is what the page draws; `solid` ones are walls and platforms with `bounce` |
| Boards around, a dome | `m.walled`, `m.dome`; `m.ridge`: a roof instead, which falls to the middle of the two short sides from everywhere, `m.dome` high for each unit of half the length (its thing has state 1); `g.blocks[0].falls(x, z)` is its slope |
| Walls and clutter that a host may add | `m.allows = WALLS \| CLUTTER` in the mode's file, nothing more: the page shows the switches, `core/extras.blood` does the rest. `m.preset = WALLS` has them on until the host takes them away. Only where a round also ends when nobody falls: score or time must end it. What lies on the ground stays out of the clutter with `g.beside_pieces(..)`; a bot's own score for a direction can take `g.in_the_way(..)` off, `chase`, `flee` and `go_to` do it by themselves |
| The dotted line of a throw only when the host wants it | `AIM` in `m.allows`; without it a mode that throws always shows the line |
| A stick, but no ball of one's own | `m.controls = USES_STICK \| NO_BALL`: the joystick stays in `g.bodies[i].sx sz`, and bots' `intend` steers it too |
| A button whose moment counts | `m.controls` with `USES_HIT`, never together with the dash: the page shows one button "Hit" in the dash's place, with its rest. `m.press_rest`: seconds until the next press. `g.since_press(i)`: steps since the press, 1 in its first step, 0 when it is ready again. `g.balls[i].rest` may be made shorter after a success; `g.balls[i].tired` (60 at most, counts down) is free, for example for "it touched so long ago". Tell a success as `STRIKE` with its strength: the page forecasts that event, all others of a mode come late over the network. Bots: `g.balls[i].rest = g.press_rest() - 1` in `play`, or button 1 in `intend`. Example: `goals_meets` |
| Other lives than usual | `m.lives`, a `fn(Game) -> u32`, 9 at most |
| Throwing | `m.controls = USES_THROW` and `m.throw`: balls in hand, throws in a round, speed, lift, closed ring, bounce, rolling (`core/throw.blood`). The rest comes by itself, see "Throwing" |
| Standing over the arena | the closed ring of `clear: 0.0` already refuses a phone above the platform; below 0 it refuses none |
| Loose balls | `g.loose[k]` with the body `g.bodies[SLOTS + k]`; to take one away, set its `y` below -1 in `play`; a mode's own ball is kept in by boards only once `landed` is true; `g.add_ball(..)`, `state` for a mark of your own, `g.is_still()`. After `play` places in the list change, `id` doesn't. A state from another phone can hold any loose balls, or none: look before `g.loose[0]` |
| A ring in the air | `Thing { kind: RING, ring: true, y: .., high: tube, .. }`; `for p in g.passes`: ball `p.ball` fell through `things[p.ring]`; `for p in g.rims`: it hit that ring's tube. What stands under it is a `POST`, a solid disc with the ring's `y` as its `high`. Example: `hoops_show` |
| Turns | `g.give_turn(slot, seconds)`, `g.turn`, `g.turn_left`; with a turn given only that one can throw |
| Teams | `m.teams = true`; `g.side(i) == g.side(j)` |
| Always two sides | `m.two_sides` with `teams`: who has no team gets one for the round (`Game.take_sides`), so `g.side(i)` is 1 or 2 there |
| Buttons for choosing | `m.controls` with `USES_PICK`, never with dash, jump or hit; `m.pick(mut g, i, n)` for a press of button 1 to 3 in a round. Their words come from `picks` of the page's module |
| Options that are games of their own | `m.variant(option, mut m)` changes the mode itself for an option from 1 on, and `About.helps` has a help for each. Then `mode_as(id, option)` is the mode, not `mode_of(id)`. Example: `billiard_pool` |
| Numbers only the page's module needs | `m.told(g, mut out)`, up to 24: `gm_told` |
| Several rounds | `m.rounds = 3`, or 0: as many as players, and `g.turn` is somebody else at the start of each. Points stay, the most win in the end. `m.enough` ends a series early, `m.extra` adds rounds while the lead is shared |
| Loose balls that are played off each other | `Throw.exact`: they hit at the exact moment, so cuts are true at every speed; `Throw.cushion`: what comes back from the boards of `m.walled` |
| A table with cushions and pockets | `m.walled`, `m.rail`: how wide the rail is, `m.pockets`: pushes `g.field().pocket(sx, sz, mouth)` for each (`sim/pocket.blood`). The balls roll in `g.field()`, smaller than the platform, and bounce off cushions and jaws for any ball size. `g.pockets[k].takes(x, z)`: over the hole; `sim.rolls(..)`: how far a ball rolls straight on and into which pocket; `pocket_thing(p)` in `show`. Example: `billiard` |
| Did a ball go against a cushion in this step? | `g.bodies[SLOTS + k].railed` |
| A ball that falls in | `g.loose[k].sunk = true`: it meets nobody, and is gone after 0.3 s. Example: `billiard_count` |
| Colours for loose balls without an owner | `m.paint`, a `fn(Loose) -> u32`: 0, or 1 + colour (0 to 15 the players', 16 white, 17 black) + 32 * kind of marble, + 512 for a white one with a band in that colour |
| Loose balls of another size | `m.loose_size`: a ball's radius as a share of the others', from what the ball itself holds |
| Where one throws from | `m.may_stand(g, i)`: false counts as too near, for a line of your own; show it yourself as a thing |
| Chance | `g.random()`, `g.any_place(margin)`; nothing else, or phones disagree |
| Events | `g.tell(kind, slot, other, strength)`, `g.tell_at(..)`; 10 to 29 are the mode's own. `strength` is 0 to 1; a small count (up to 15) goes into `other` |
| Is it in play? | `g.is_up(i)` |
| Bots | `g.keeps_off_the_edge(i)` first, then one of `g.chase(i, j, dashes)`, `g.flee(i) { j => .. }`, `g.go_to(i, x, z)`, `g.hops(i)`, `g.throw_at(i, x, y, z)`; `g.nearest(i) { j => .. }`; `g.intend(..)` for anything else (`core/bots.blood`) |

Without `USES_STICK` nobody has a ball of their own: the slots wait (state 3), and all balls are loose. `trials/` has tiny
modes for touching, throwing, turns with teams, and the dome: good to copy from.

### Signatures
`i`, `j`: a slot as `u64`; `slot` in events and `owner`: `u32`, `NOBODY` for none.

| Hook or call | Signature |
|---|---|
| `about` | `fn() -> About { key, name, help, options: Vec<str>, long, corner, theme }` |
| `begin`, `play` | `fn(mut Game)` |
| `show` | `fn(Game, mut Vec<Thing>)` |
| `wish`, `fell` | `fn(mut Game, u64)` |
| `won` | `fn(Game) -> Option<u32>` |
| `goal`, `left`, `shrink` | `fn(Game) -> f32` |
| `ball`, `trusts`, `starts`, `throw` | `fn(u32) -> f32`, `fn([u32]) -> bool`, `fn(Game) -> sim.Shape`, `fn(Game) -> Throw` |
| `may_stand`, `loose_size`, `enough` | `fn(Game, u64) -> bool`, `fn(Loose) -> f32`, `fn(Game) -> bool` |
| Plain values | `least`, `most`, `controls`, `teams`, `rounds`, `extra`, `walled`, `dome`, `options`, `numbers: [Tunable; 8]` (`UNUSED` fills), `memo`, `scores`, `score_unit`, `longest` |
| `Thing` | `{ kind, state, shape, x, z, high, y, owner, progress, solid, ring, bounce }`; shapes: `sim.disc(r)`, `sim.Shape { hx, hz, corner }` |
| `g.mark` | `(i, state: u32, progress: f32) -> Thing` |
| `g.tell` | `(kind: u32, slot: u32, other: u32, strength: f32)`; `g.tell_at(.., x, y, z)` |
| `g.nearest` | `(i) { j => bool } -> u32`: nearest other ball in play that is wanted, or `NOBODY` |
| `g.chase` | `(i, j, dashes: bool)` |
| `g.flee` | `(i) { j => bool }`: from every ball that is a danger |
| `g.go_to`, `g.throw_at` | `(i, x, z)`, `(i, x, y, z) -> bool` |
| `g.keeps_off_the_edge`, `g.hops` | `(i) -> bool`: true when it did something |
| Read | `g.phase` (`.Lobby`, `.Countdown`, `.Play`, `.Over`), `g.tick`, `g.option`, `g.radius()`, `g.platform()`, `g.feel[ACCEL]`, `g.balls[i]` (`used`, `lives`, `state`, `level`, `nature`, `score`) |
| Numbers | `sim.length(x, z)`, `sim.ticks(seconds) -> u32`, `std.num.min`, `std.num.max` (`u32` has no `.min`) |

### Throwing
The same for every minigame that throws; a mode gives only the numbers of `Throw`.
- **The ball in hand** lies `HAND_FAR` of its radii, but at most `HAND_MOST` cm, in front of the phone and half-way between the middle and the lower edge
  of its picture, however the phone is turned. `Game.hand` is the one formula: the page draws the ball there, and the throw
  starts there: some 10 to 20 cm before the phone on usual arenas, and a little lower.
- **The power** rises from 0 to 1 in `charge` seconds and falls back to 0 in as many. Letting go throws with the power of that
  moment. At 0 it is a miss: event `MISS`, no throw is used, and only a new press charges again. The same without an event when
  one can no longer throw meanwhile (too near, turn over; a mode does it with `g.call_off(i)`).
- **The dotted line** (`Game.hand_of`) is the flight itself, computed ahead for `AHEAD` = 0.3 s: at full power about a third of
  the way, and shorter with less. It knows things, but no other balls: what the ball hits in that time doesn't bend the line.
- **Choosing `lift`**: 0.9 keeps the ball in sight. With more it rises over the upper edge of a phone held sideways.
- **Low and rolling** (`ringer`): `lift` 0.2, `bounce` 0.1, and `slow` more than half of `fast`. The ball starts at the height of
  the phone, so a weak throw comes down short: with `slow` 4 and `fast` 9 half of all throws fell beside the arena. Try heights
  of 25 to 60 cm and looking at the middle and at the near edge (`bench/ringer.mjs` does). With so little lift
  `g.throw_at` finds no speed that fits: set the phone with `g.set_phone`, press with `g.input(i, 0.0, 0.0, 4)`, and let go with
  `g.intend(i, steps, 0.0, 0.0, 0)`.
- **Nothing in the hand** (`billiard`): `m.strike` gets the power of a throw and does with it what the mode likes, and tells `THROW`;
  `m.aims` gives the place of the ball that would be struck and the dots of its way. `gm_hand` then tells the radius 0, and the page draws
  no ball in hand but gives the mode's module all of it (`scene.hand`). `clear` -1.0 lets one stand anywhere. `aims`, `button` and
  `walks` of a module: `web/js/modes/list.js`.
- **`throws` above 0** also tells the page to hide the button from who has no throw now: with turns give a number, 255 if any.
- **`clear` above 0** gives the line, the red wall and the warning on the page. With 0.0 or `may_stand` the core refuses and the
  page doesn't know: its module needs `stands`.
- **Rolling out**: `drag` slows less and less, so a ball creeps for long. For an even slowing down, like that of a marble,
  take a little speed away in `play`, then `settle()`. All loose balls weigh the same, whatever their size.
- **Whose ball is it**: `add_ball` gives a ball that flies; one that shall lie there needs `flying = false` and `landed = true`. A ball that
  rolls over the edge isn't `flying`, so `g.is_still()` can be true while it falls: ask `g.platform().holds(x, z)`, too.
- **`g.throw_at`** aims from the hand of the bot's phone and lets go while the power rises.
  Check how many of the bots' throws go in, not only the points: standing too near or too low spoils a throw into a ring.

### Tests
In `core/<key>_tests.blood` these are at hand: `run(mut g, steps)`, `put_ball(mut g, i, x, z, vx, vz)` (at rest on the
ground with 0, 0), `events_of(mut g) -> Vec<u32>` (kinds, and empties them), `how_many(kinds, kind)`, `bytes_of(g)`,
`check_place(g)` (nobody inside anything). A game starts with `Game.new(seed)`, `g.join(level)`, `g.choose(number,
option)`, `g.start()`, then `run(mut g, 180)` for the countdown.

```
test "native play of <key> gives the recorded numbers" {
    check_long_play(LongPlay { mode: 2, option: 0, long: 1.3, corner: 0.6, people: 3, bots: 5, sum: 0 })
    check_size_play(SizePlay { mode: 2, option: 0, x: 90.0, y: 40.0, scale: 0.7, corner: 0.5, people: 1, bots: 4, sum: 0 })
}
```

**Rules for the code**: the same steps give the same result everywhere, so no clock, no outside chance, and everything that
matters is in `memo`, scores and the core's own fields. Between steps numbers lie on the grids of the saves (`sim/pack.blood`).

## The size of the arena
The host sets the play area, the free place on the table, once for all minigames (two sides in centimetres), and the scale. A minigame
lies in the middle of it as large as fits, in the proportions and with the corners of its `about` (`long`, `corner`), and turned by a right
angle where that is larger; or for that minigame alone, as the host wants, it fills the area with round or square corners. All of that is
`fit_arena` in `core/fit.blood`, for the room and the page (`gm_fit`); `Game.size` takes the result. So a minigame's own shape is the usual
one, but **every length and all corners are still possible**. What it may count on:
- **The unit is what the scale changes**: 12 cm times the scale, `g.unit`. A ball, a speed, a jump, a hill or a pause in units
  is right at every scale and needs no thought.
- **The arena reaches from `-g.wide` to `g.wide` in x and from `-g.long` to `g.long` in z.** `wide` is 1 only at the usual size; it
  can be 0.6 to 7.5, `long` from `wide` to 7.5 (`NARROWEST`, `LARGEST`). `long` is never the shorter one: when the length
  lies along the table's x, the page turns the game by a right angle, and no minigame notices.
- **What belongs to the arena as a whole follows it**: a place across is a share of `g.wide`, one along a share of `g.long`, a goal
  as wide as the end takes `g.wide`. `g.platform()`, `g.any_place(margin)`, `g.outline(half)` and `platform.inset(margin)` do already.
- **Never 1.0 for the edge**, and `LARGEST` in `trusts`. A thing should fit at 0.6: `min` with a share of `g.wide`.
- **On a large arena everybody still has to meet**: `g.start_half()` keeps the starting line within 1.5 of the middle, a thing that
  moves should go to a place nearby (`HILL_LOOKS`), a throw gets faster by `g.farther(usual)`, 1 at the usual length.
- `core/size_tests.blood` plays whole rounds of every mode and option on fourteen sizes, among them all corners of the sliders;
  a new mode is in there by itself. `--x 150 --y 12 --scale 0.5` measures one of them.

## Measure
- `node bench.mjs --mode <key>`: rounds between bots for several numbers of players and every option: how long, who wins by
  slot (all should be near 100 / players), without a winner, points, falls, events; then time for a step, size of a save, and a fuzz.
  `--rounds 200`, `--players 2,8`, `--level 3`, `--long 1.6 --corner 0.5`, `--x 60 --y 40 --scale 1`, `--tune 100=2,3=1.5` change it.
- `node bench.mjs` does the short form for all modes, and everything that has to hold; `--same` only compares native and wasm.
- `bench/<key>.mjs`, if there is one, can export `measure({ x, fresh, events, things, points, quantile, option_list, about,
  count })`, run by `--mode <key>`, and a scripted `player(view, delay, held, miss) -> [x, z, buttons]` for `--duels 1000`.
  `x` are the `gm_` exports of `docs/plan.md`; `fresh(seed, about, option)` gives a handle `h` for `x.gm_join(h, level)`,
  `x.gm_start(h)`, `x.gm_step(h, n)`; `events(h)` lists `[kind, slot, other, strength, ..]`, 6 being the end.
- `node try.mjs`: tests, build, native against wasm and fuzz of the shared tools with the trials and the example above.
- `node bench.mjs --svg file.svg` draws the paths of a round.
- After a wanted change of the rules or numbers the `LongPlay`, `SizePlay` and `Same` lines of the tests need new checksums: the failed
  tests give them.

## For the page and the room
What `docs/plan.md` leaves to the core:
- **Charging** is the value 4 in the buttons; 16 (the bit number 4) does the same. Send `gm_phone` and `gm_hold` right before
  the `gm_input` that lets go: the ball leaves from the last known hand. Without a known phone nothing charges.
- **`gm_hold(h, slot, ux, uy, uz, low) -> u32`**, after `gm_phone`: the direction of the picture's upper edge, and the tangent of
  the angle from the phone's direction to the lower edge (0 to 4). Without it the phone counts as upright with 0.6.
- **`gm_hand(h, slot, spot: [f32], out: [f32]) -> u32`** changes nothing (radius 0: nothing is in the hand, the ball at that place is struck): for a phone with these ten numbers (`gm_phone`'s six,
  `gm_hold`'s four) it writes the ball in hand: 0 to 2 its place, 3 its radius, 4 the power 0 to 1, 5 how: 0 rising or at
  rest, 1 falling, 2 missed and still held; then up to 12 dots, 3 numbers each. `out` needs 42 numbers. Returns how many
  were written, 0 for what can't be true. Whether there is a ball in hand says `gm_view`.
- **Hitting** (`hit` in `controls`) is the value 1 in the buttons, like the dash; value 14 of a slot is how ready the button
  is, 0 to 1. Send the press at once and keep none for later: its moment counts.
- **`gm_view`**: 13 the round of a series (1 without one, 0 in the lobby), 14 how many rounds it has, 15 whose turn it is or
  -1. For a mode without `stick`: the slots stay in state 3 with no seconds left, there is nothing to draw for them, and
  value 14 of a slot is the power of its throw, 0 to 1. With `throw`, 7 is how many balls it could throw now (0 when it isn't
  its turn), 8 how many throws a round has for each side or player (0: any number), 9 how many it has used, lost ones too.
- **`gm_things`** can give up to 48: make room for 576 numbers. First the mode's, then the core's own, last the loose balls.
  Kinds: 1 hill, 2 loose ball (state: the mode's; 11: a number that stays the same while it lives), 3 ring in the air
  (half sizes: its outer edge, and half its thickness), 4 mark (bomb, crown, "it", a coin; floats over its owner), 5 the line
  around the platform behind which one throws, 6 boards around the platform, 7 dome (y half size: half its height; the
  floor is `height * (1 - (out / half width)^2)`; state 1: a roof, `roof` in web/js/game.js), 8 wall, 9 goal (state 1:
  closed; progress: lives left; half sizes: half the goal's width, and its depth), 10 paddle, 11 clutter, 12 a slim post, 13 a pocket (x half size: its radius; flat), 14 a cue (its place is the
  tip, x half size half its length; it belongs to who strikes next and is absent while balls roll). A loose ball's tenth value is its paint (`m.paint`). The twelfth value of a
  thing, but a loose ball, is its turn around the upright axis: its x half size lies along (cos, 0, sin).
- **Events**: 10 to 29 the mode's, 30 throw (strength), 31 turn of a slot, 32 a round of a series is over (slot: who won it),
  33 a press of the hit button that met something (slot: whose, strength: how well), 34 held too long, nothing thrown.
  6 comes only at the end of the series, with the most points of all rounds. Landings and hits of loose balls name the owner or -1.
- **A series** goes on by itself after the 5 s of phase 3, with a new countdown; `gm_start` goes on at once, `gm_lobby` ends it.
- **`gm_start`** gives 0 with fewer or more players than `least` and `most`, and with teams when all are on one side.
  Without a team one is a side of one's own.
- **`gm_team`** is taken in every mode and stays until the ball leaves; it counts where `teams` is true.
- A bot's phone older than a second is put back around the platform: a mode that wants it elsewhere renews it more often.
  The phones of a `LongPlay` stand at x 3, z within 1, which a line across a long arena may keep from ever throwing.
- **`gm_phone`** takes only people's slots, places up to 15.9 and any direction that isn't 0. Bots stand around the platform
  in modes with `throw`; `gm_phones` shows them too.
- **Saves** are version 8. Walls, clutter and the line are three bits in one of its bytes, the pieces follow at the end, 9 bytes each:
  without them a save is what it was.
- **`gm_extras(h, bits: u32) -> u32`**, in the lobby: 1 walls, 2 clutter, 4 the dotted line, 8 calling pockets, all at once; what the mode doesn't allow
  stays off, and outside the lobby it gives 0. `extras` in `gm_about` names those allowed. `gm_mode` of another mode begins with its `preset` (also in `gm_about`), else without any. The clutter (at most
  12 pieces) is laid anew for every round, after the starting places; the lobby has one to look at. A piece is low enough to
  jump onto; the walls hold at every height.

## Layers
1. `sim/`, a package of its own that knows no rules: rolling balls, hits, shapes, blocks, rings, chance, saves.
2. `core/`, what all minigames share: `game.blood` (slots, lobby, countdown, dash, jump, falling, end), `modes.blood` (the
   list and the places where modes differ), `about.blood`, `throw.blood` (phones, throwing, loose balls), `series.blood`
   (teams, rounds, turns), `feel.blood` (numbers), `bots.blood`, `state.blood` (view, events, saves).
3. In `core/` too, the files of each minigame. None names another.

A native program uses `game.Game` with `Dep { name: "game" }`. `wasm/` holds the exports that `docs/plan.md` describes.

## What the contract leaves open
- **Lobby**: a wall on the rim, at every height, keeps the balls in; a hard touch ends a dash. It gives no event. States
  are only playing, or waiting while no place is free. Everybody shows the full number of lives. `gm_start` needs two, or one in a minigame with `least` 1.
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
- **State size**: 34 bytes, 34 for each person, 39 for each bot (24 less without balls of their own), 5 for each changed
  number, what the mode remembers, 22 for each known phone, 23 for each loose ball. `MAX_STATE` is the most possible.
- **Changed numbers of a mode** are saved only while that mode is chosen.
- **A large platform** shrinks faster, by (wide + long) / 2, and in length further when its width has reached the least.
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
Lengths in units (half of the usual width, 12 cm at scale 1), times in seconds. 0 to 22 are shared by all modes, though 14 and 15 matter to sumo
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
| 800 | GOALS_REACH | 1.0 | 0.2 to 4.0 | phone's way to each side that covers the goal, in the unit of the places given with `gm_phone`; the page gives them in units of 15 cm there |
| 801 | GOALS_PADDLE | 2.2 | 0.5 to 4.0 | top speed of a paddle, whatever way it goes |
| 802 | GOALS_WIDE | 0.46 | 0.15 to 0.8 | half a paddle's length, as a share of half the goal's width |
| 803 | GOALS_FASTEST | 3.6 | 2.0 to 4.8 | top speed of a ball; the hardest hit has 0.95 of it |
| 804 | GOALS_MORE | 25.0 | 2.0 to 120.0 | time until there is a ball more |
| 805 | GOALS_EXACT | 0.05 | 0.0 to 0.2 | a press this far off the touch still hits with full strength |
| 806 | GOALS_AWAY | 0.25 | 0.05 to 0.5 | from here on it adds nothing |
| 900 | RINGER_TURN | 15.0 | 5.0 to 60.0 | time for a shot |
| 901 | RINGER_SLOW | 6.0 | 1.0 to 8.0 | speed of the weakest shot |
| 902 | RINGER_FAST | 10.0 | 4.0 to 11.5 | and of the strongest |
| 903 | RINGER_LIFT | 0.2 | -0.5 to 1.0 | how far above the phone's direction it goes |
| 904 | RINGER_ROUGH | 6.0 | 0.2 to 20.0 | speed a rolling marble loses in a second |
| 905 | RINGER_TURNS | 36.0 | 6.0 to 200.0 | turns in all, shared out evenly |
| 906 | RINGER_ROW | 3.0 | 1.0 to 99.0 | shots in a row at most |
| 1000 | BILLIARD_TURN | 30.0 | 5.0 to 90.0 | time for a shot |
| 1001 | BILLIARD_SLOW | 0.6 | 0.2 to 4.0 | speed of the white marble at no power |
| 1002 | BILLIARD_FAST | 9.0 | 3.0 to 11.5 | at full power; in between it grows with the square of the power |
| 1003 | BILLIARD_ROUGH | 1.6 | 0.5 to 10.0 | speed a rolling marble loses in a second |
| 1004 | BILLIARD_CUSHION | 0.75 | 0.1 to 0.95 | share of the speed that comes back from a cushion |
| 1005 | BILLIARD_POCKET | 2.4 | 1.6 to 3.5 | half a corner pocket's mouth in marble radii; up to 1.6 times larger on large tables. Holes, side pockets and the rail's width follow from it |
| 1006 | BILLIARD_TURNS | 36 | 6 to 200 | turns in all |
| 1007 | BILLIARD_ROW | 3 | 1 to 99 | shots in a row at most |

1000, 1006 and 1007 count in the points game only. 8-ball has constants in `core/billiard_frame.blood`: 60 s for a shot, 20 s for a choice, the
stalemate after 24 shots, 200 shots at most, the break 1.3 times as fast. Snooker's are in `core/billiard_snooker.blood`.

## King of the hill
- Who is over the hill is on it, also while jumping up there. Alone there scores, two or more don't.
- **Protection ends on the hill**: a ball that came back is heavy only until it gets there, and never comes back onto it.
- Everybody starts equally far from the hill, on every arena.
- **Beside something raised the joystick has its full push in the air**, or a jump from its foot wouldn't get up.
- **The hill moves** by sinking into the platform and rising elsewhere, both slowly: balls there are lifted with it. The
  next place is at least 0.8 of its half width away, about 1 if there is room, and leaves more than a ball's width to
  the edge. Without such a place it stays. On the disc it moves by 0.3 to 1.1, more with small balls.
- In the lobby the hill stands in the middle, for trying. After 5 minutes without a leader nobody wins.

## Goals
- **Hit**: pressed at the touch the ball leaves at nearly its top speed; less and less down to a normal return at 0.25 s off,
  early or late. A press after the touch speeds up the ball that is already on its way. The best moment is one step after
  the touch, since a thumb answers to what it sees. After a press into the air the button rests for 1.2 s, after a hit
  for 0.4 s: mashing gives the best hit one time in four, and wins no more than never pressing.
- The better the hit, the surer it goes into the other goal and not against the boards beside it.
- **The floor** falls to the goals from everywhere: 0.14 along the length, and from the sides to the middle, the steeper the farther
  to the side. From any place a ball at rest is at a goal within 2 s on an arena up to 1.5 long; on longer ones it takes as much
  longer as `goals_pace` says. Its height has one formula in three places, which must stay equal: `Block.roof` in `sim/shape.blood`, `roof`
  in `web/js/game.js`, `rise` in `web/js/look-shaders.js`.
- **A normal return** always gets over the middle (0.14 of half the length high) and takes about 1.4 s to the other end, the hardest
  hit 0.9 s. Boards beside a goal give a hard shot back the same way, and send a slower ball in front of the goal.
- **The paddle comes out**, to about a third of the way to the middle, and there a little further to the sides. The phone moved
  forward does it, about as far as to the side for the same way, after 2 cm of play; the thumb held forward too, and let go it goes home.
  Behind it the goal is open. It takes only balls that come from the field and that it doesn't draw away from, so on its way home it
  goes past what is behind it. Moving out adds 0.35 of its speed to a return.
- **A goal has a side** (`GoalsSide`), and paddle, phone, thumb and boards know only that. For 3 to 5 sides: `goals_sides`, `goals_side`,
  `goals_onwards`, `goals_aimed`, `goals_wide`, `goals_out`, and a floor that falls to more than two ends.
- `node bench.mjs --mode goals --quiet 1` measures how much of a round no ball is fast, and the longest such stretch.
- `node bench.mjs --mode goals --person 1` measures a scripted person who only returns, hits well, mashes, or comes out for slow balls.
