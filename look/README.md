# look

How the arena and the balls look: themes and marbles, in Blood. Blood builds the models and calculates the surfaces; JavaScript (`web/js/look.js`)
only hands the bytes to WebGL; shaders are GLSL.

- `shape/`, a package that knows no theme: a mesh builder (`lathe`, `prism`, `box`, `ball`, `tube`, `card`, and `sweep`,
  `bar`, `cap` along an edge) and calculated surfaces (`Grain`, `Chance`).
- `shape/scatter.blood`: strews decoration around the arena as by chance, see "Around the arena".
- `marbles/`: the balls, 16 kinds of marble. `kinds.blood` is the list, `pattern.blood` what their pictures are made of.
- `themes/`: one file for each theme, the list of them (`theme.blood`), plain shapes for all kinds of things (`plain.blood`).
- `wasm/`: the exports. `./build.sh` writes `web/wasm/look.wasm`; `blood test` tests `shape`.

The themes: Wooden toy, Garden court, Ice stadium, Neon, Birthday cake, Pop-up book, Haunted night, Schoolyard, Real world, Billiard table.

`web/look.html` tries everything by hand, also on a phone. `node web/test/look.mjs` tests every listed theme by itself
(`--models`: without a browser, `--drawn`: only with one), `node web/test/look-cost.mjs` what it costs; `node web/test/look-shoot.mjs <folder> "name=theme=ice&long=2&things=goals&dark=1"` takes
pictures.

## How to add a theme
1. `themes/<key>.blood` with `fn <key>() -> Theme`. `Theme` in `theme.blood` explains each value.
2. One line in `all()` (`theme.blood`). Then `./build.sh`, `node web/test/look.mjs`, and look at it.

A whole theme, a slab of clay:

```blood
namespace themes

const CLAY: u32 = shape.OWN

fn clay() -> Theme {
    let light = Light { sun: shape.WHITE, sky: shape.color(0x8890a0), ground: shape.color(0x605040) }
    Theme {
        number: 8, key: "clay", name: "Clay", high: 0.12,
        sun: shape.at(-0.7, 1.0, -0.4), bright: light, dark: light,
        main: shape.color(0xb5522f), trim: shape.color(0xe0a070), glow: shape.color(0xffd9a0), bounce: shape.color(0x331a10),
        shader: CLAY_SHADER, tile: shape.bumps, arena: clay_arena, thing: no_things,
    }
}

fn clay_arena(a: shape.Arena, mut m: shape.Mesh) {
    let edge = a.edge(m)
    m.ink(shape.color(0xb5522f), CLAY, 0.0)
    m.sweep(edge, [shape.step(0.0, -0.12), shape.step(0.0, 0.0)], false)
    m.cap(edge, shape.step(0.0, 0.0))
}

const CLAY_SHADER: str = r#"
vec4 paint(vec2 p) { return vec4(S(.71, .32, .18) * (.7 + .5 * tile(p * .5).r), 1.); }
vec3 shine(vec4 k, vec3 N, vec3 v) { return lit(k.rgb, N, sun(p, N), open(p)); }
vec3 surface(int m, vec3 N, vec3 v) { return lit(c * (.7 + .5 * tile(p.xz * .5).r), N, sun(p, N), open(p)); }
vec3 spill(vec2 p) { return vec3(0.); }
"#
```

- **Lengths**: in the game's unit, 12 cm at scale 1; y = 0 is the platform's top. The arena is `a.wide` and `a.long` in half sizes
  (0.6 to 7.5; `wide` 1 at the usual size), so never 1.0 for its edge. `a.around(step)` and `a.coarse()` take longer steps on a large
  arena, which keeps its decoration as cheap as on a small one. The table is at `-high`.
- **The edge**: what `sweep`, `bar` and `cap` build hangs on the edge, and the graphics chip moves it while the arena
  shrinks. The visible outside must lie at `out` 0, because there a ball falls. `step` gives a place beyond the edge,
  `high_step` one on a thing, at a share of its half height. Everything else stays where it is.
- **Around it**: below `LOW`, within `a.room` beyond the full size. What stands lower than the platform may use the
  corners of a round arena. How to fill it: "Around the arena".
- **Things**: `thing(kind, m)` builds the kinds it wants and returns `false` for the others, which get a plain shape in the
  theme's `main`, `trim` and `glow`. A thing is built once and fits every size: use `m.edge()`.
- **Materials**: `MATT`, `GLOSS`, `GLOW`, `OWNER` (glowing in the owner's colour, or a clock), `OWNED` (solid in that
  colour), `HALO`, `CLEAR`, and own ones from `OWN` (8) to 26, in `surface`. `CLEAR_PART` holds what is see-through.
- **The floor** is the theme's first own material, `OWN`: a dome is built from it. It has two functions of its own instead of a
  piece in `surface`, see "What it costs".
- **Detail**: `m.pick(weak phone, normal, strong)` for the number of sides.
- **In the shader**: `p` place, `c` colour, `e` extra number, `N` normal, `v` to the eye; `tile(p)`, `grain(p)`, `sun(p, N)`,
  `open(p)`, `lit(colour, N, sun, open)`, `window(r)`, `fres(N, v)`, `edge(p.xz)`, `S(colour)`, `dark`, `time`.
- Balls (below, "How to add a kind of marble"), names, ring and arrow are drawn the same in all themes; a theme gives only `mirror` and `bounce`.
- **Builders** (`m.ink(colour, material, extra)` first): `prism(outline, x, z, shape.Block { low, high, bevel, side })`,
  `box(foot, size, bevel)`, `lathe([shape.ring(radius, y)], around, dents)`, `ball(middle, radius, around, dents)`,
  `tube(points, from, to, sides)`, `card(outline, thick, edge colour)` (upright, facing z, the outline may have dents),
  `quad(a, b, c, d)`; `sweep(edge, [shape.step(out, y)], counts)`, `bar(edge, step, thick, sides, counts)`, `cap(edge, step)`.
  `place(shape.Frame { move_by, turn, lean, scale })` moves the free ones; `turn = atan2(nx, nz)` turns z to `(nx, nz)`. An
  outline written `let x: Vec<shape.Flat> = [...]` needs that type.
- **One namespace** for all themes: give constants and functions the theme's prefix; `full_size`, `warning` (cake) and the
  plain `bomb`, `crown`, `on_crown`, `collar` can be called. Marks: `BOMB`, `CROWN`, `IT`, `ZOMBIE` (65 to 68), built on
  the ball by shares of its radius (`plain.blood`).
- **A mark of one's own**: under `m.place(shape.Frame { scale: 0.12 })` the free shapes are in radii of its ball.
- **Tubes**: keep all pieces of one `tube` steeper than about 64 degrees, or none; else it twists where it changes over.
  Blood stores no closure that captures: write a function or a method.
- **Effects**: `m.effects.push(shape.Effect { kind, place, color, size, strength })`: `SHINE`, `PUFF` (with `rise`, `time`),
  `FLAME`.
- **Along the edge**, in a shader (the concertina of `paper.blood`): `d = abs(p.xz) - (arena.xy - arena.z)`, `r = length(d)`,
  `w = d.x > 0 && d.y > 0 ? atan(d.y, d.x) * r : d.x > 0 ? d.y : 1.5708 * d.y - d.x`. The material `shape.STRIPES` does
  stripes of its colour and white by itself.
- **Checks**: what stands above y -0.03 within 0.02 beyond the edge counts as the platform, so keep decoration farther out.
  Stored normals must agree with the winding. Behind the far edge only what reaches above about `-distance` is seen.
- **Pictures**: the settings are the names of the controls in `look.html` (`theme`, `long`, `corner`, `things` as listed
  there, `dark`, `shrink`, `walls`, `balls`, `size`), and `yaw`, `pitch`, `dist`, `room` (metres), `aim`, `wide`.

## Around the arena
The user wants arenas that belong to the real table: not arranged, not much of it, rather three good spots than twenty dots.
- **`a.scatter(shape.Scatter { seed, from, room, apart, most }, kinds, taken)`** gives the places: a cluster for every `apart` of
  edge with up to `most` things, unequal gaps, and the same for the same seed on every phone. It fits every shape: a longer
  edge gets more, a large arena wider gaps (`a.coarse()`) and so no dearer picture. `round` for a plate, which has no corners to fill. `from` to `room` is the free table beyond the edge (after a tray; before a rim), `taken` are circles where
  something stands. What finds no room is made smaller, below 0.4 of its size it is left out.
- **A `shape.Kind`** has the caller's number `what`, its radius `reach`, how `often`, the `most` of it, whether it `leads` (is
  large enough to begin a cluster), and how often it `leans` on the slab or a neighbour, lies half `under` the slab, or on
  its `rim`. Never place decoration in even steps; `a.walk(apart)` is only for lines, such as a fence, and those have gaps.
- **For each place** `m.lay(a, l, y)`, then build around 0 with `l.size` and the turn done, then `m.place_back()`. `l.way` is
  `FREE`, `LEANS` (on the slab, which is at `-z`), `ON_THING` (the thing is at `-z`), `UNDER`, or `RIM` (give the platform's height
  as `y`). What leans on the slab or lies on its rim goes with it while the arena shrinks. `l.odd` is a number for colours.
- **What touches the table** gets `m.shade(hx, hz, strength)`, a soft shadow at its foot, and `m.stain(colour, x, z, hx, hz,
  strength)`, a patch of dust or earth. Both are painted into the picture of the table beforehand, so they cost nothing later.
- **`vec4 strew(vec2 p)`** in the shader, if there is one: dust, crumbs or frost on the table, colour and cover, lit as the room
  is. `thin(p, d, far)` gives a cover that thins out unevenly; `beyond(p)` is the distance from the arena at its full size,
  `outside(p, half sizes, corner)` that from any plate, `full` is half the full width and length, the corner and the free table.
  **`float foot(vec2 p)`**, if there is one: the distance from what stands on the table (a plate, a block), for the shadow at its foot.
- **In a dark room** `lit` makes all that lies below the platform's top as dark as the table. Only lamps and neon may shine there:
  add their light to what `lit` gives, and keep `spill` for them.
- `look.html#table=1` puts a computed wooden table under it, `table=2` a white cloth with a pattern. Look from above, from a player's eye and close up, light and dark.

## Without an arena
`bare: true` with `high: 0.0` (Real world, `real.blood`): the balls roll on the user's own table, y = 0 is the tracker's plane.
- The floor's material is **not drawn over a camera picture**; it is the table one sees without AR (`more.still`). It is built free
  (`real_top`) and painted once, so it stays while the arena shrinks. Only what `sweep` and `bar` build goes with the edge.
- The table catches live shadows of all that moves (`LIVE_FS`, levels 1 and 2). At level 0 there is no shadow map: marks for the
  balls, and `SOFT` strips at the foot of things (`real_soft`, `real_foot`), a shadow as dark as the extra number, in the clear part.
- In a dark room `lit` makes everything there darker but the balls.
- Who is over the edge is drawn on the table and fades by how far the core has let it fall. The core knows nothing of it.
- Things keep their true size: the page leaves 4 cm of free table, so `a.room` tells how long a unit is (`REAL_ROOM`).
- Without a platform decoration may be 0.21 high, as high above the table as elsewhere.

**The slate with the score** (`web/js/slate.js`, thing 83, material `SLATE`): any theme gets it with `score: 1.0` (0 to 1: how clearly
it is written). It lies flat below the marks, so balls roll over it. It covers the printed card (85 x 55 mm) or, for a tracker that isn't
41 mm, an upright phone, and is larger on a large arena. A field in each player's colour with lives or points, one's own with a
white frame, in as many columns as make the numbers largest, up to 16; the time above. The writing turns in quarters to whoever
looks. While a hill or at least three loose balls without an owner stand on its middle, the writing keeps to its two ends; under a
curved floor there is no slate. Written again only when something on it changes.

**Clutter by its shape**: the page asks for 84 (disc), 85 (long with round ends) and 86 (with corners); a theme that builds only
`PIECE` (11) gets that for all three.

## How to add a kind of marble
One entry in `all()` of `marbles/kinds.blood`. There are always 16, and the place in the list is the number in messages and in
what phones remember: so a new kind takes the place of an old one. Then `./build.sh`, `blood test`, and look at it.

```blood
Marble { name: "Belt", inside: belt },

fn belt(p: shape.Point) -> Spot { Spot { white: cut(0.25 - std.f32.abs(p.y)) } }
```

- `inside` gets a direction from the middle (length 1) and says how much of the **second** colour and of **white** is there, the
  **shade** (0.5: as it is) and how **solid** it is. The rest is the player's colour, which has to fill most of the ball; a test
  counts at least 55 of 100. It is painted once into a small picture in the worker, so it may be rich.
- `cut(d)`: 1 where `d` (in radii) is above 0, with an edge that the shader makes sharp at every size. For clouds, which have no
  edge, set `crisp: false`. Also there: `cloud`, `bump`, `dots`, `near` (cells), `around`, `wide`.
- `glass: true`: one sees through what isn't solid, down to the far side of the picture, and the sun makes a patch of light in the
  shadow. `deep` (0.7 to 1) is how far from the middle the picture lies; the shader bends the look, so it moves against the surface.
- `vanes: 2` to `4` are blades around the upright axis instead of a picture (`inside: plain`), with `bend`; `turns` gives every
  other one the second colour.
- `second` is replaced by `other` for a player whose own colour is too much like it. `shimmer`, `sparkle`, `metal`: 0 to 1.
- From every side about a third of the ball shows the player's colour (a test counts it): little white over all, and with
  `vanes` a `tint` of at least 0.9, because from above one sees nearly only glass.
- Rolling has to show from every side: no kind without marks.
- The own ball has a white rim, whatever its kind; a heavy one a cage of steel. `BALL_FS` in `look-shaders.js` does that.

## What it costs
Pixels cost, not triangles or draw calls: the arena fills most of the picture, and phones have many pixels. So:
- **`vec4 paint(vec2 p)`**, the floor's colours, may be as rich as you like. It is painted into a texture, a few pieces in each
  frame, and again only when the arena's shape has changed. It knows `tile`, `bumps`, `grain`, `edge(p)`, `arena`, `S`, `fwidth`,
  but no light: not `sun`, `open`, `time`, `dark`, `eye`. The result's fourth number, 0 to 1, is free for `shine`.
- **`vec3 shine(vec4 k, vec3 N, vec3 v)`** is worked out for every dot of the floor in every picture: `lit` with `sun` and
  `open`, at most a `window` and `fres`, no `tile`. `k` is what `paint` gave.
- **`spill(p)`** and all shadows on the table are painted beforehand, too. If it uses `time`, it drifts at levels 1 and 2, in
  steps of a tenth of a second or more, and stands still at level 0.
- **`surface`** is for the rest. Every material becomes a program of its own, in which `m == 9` is already decided: so write
  `if (m == 9) { .. return ..; }`, with `==` and a number. What fills much of the picture (a block or plate around the arena)
  should do with one or two `tile`. `sun` reads the shadow map four times, so call it once.
- `S(.8, .5, .3)` with plain numbers costs nothing; `S` of something calculated is three powers.
- **`#if LEVEL == 0`** gives a weak phone something simpler. There `fres` is 0 but on balls, the floor has no `window`, and only
  the platform throws a shadow. `paint` has to give the same at every level.
- The solid faces of the arena and its decoration are drawn from their outside only: a sheet seen from both sides needs both.
  What is higher is drawn first and hides the rest, so nothing may lie in the very same place as something else.
- No `discard`, no loops in what is worked out for every picture. The only ones are the gaps at pockets (`CUT`, `POCKET`), in programs of
  their own that no other minigame needs.
- `node web/test/look-cost.mjs [theme ...]` compares every theme with a fixed drawing and fails when one costs far more.

## How the game uses it
`web/js/look.js` draws the whole game; `play.js` is the only one to use it, and `web/look.html` for trying:

```js
const look = new Look(gl, { theme: 'wood' });   // level: 0 to 2 to begin with, else as this phone had it; fixed: true keeps it
look.theme('ice', 'wood');                      // the first of these that there is, or neon; built beside, shown when it is ready
look.look(slot, name, color, pattern /* the kind of marble */); look.event(e, now); look.leave(now, ms, draw); look.clear();
look.draw(proj, view, strength, metres, g, me, now, aim, { things, n, walls, dark, scores, phones, page, hand, port });
```

- The arguments are explained at `draw`, the modules of minigames in `web/js/modes/list.js`, the marks they may draw in
  `docs/plan.md`, "The drawing". `look.tall` is the platform's height above the table, different in each theme;
  `look.clearance` how far this phone is outside the throwing line; `look.onshow` hears which theme is seen now.
- Until `look.ready`, some frames, only balls and marks are drawn.
- The page's buttons get their colours from `main` and `glow` of the theme (`web/js/dress.js`), made dark or light enough to be
  read. A theme does nothing for that.
- `things`: what `gm_things` wrote, `n` of them, 12 values each, up to 48. `walls`: true when the lobby's wall shall stay in a
  round; where the core puts boards (6), these alone are drawn, at any time. `dark`: 0 in a bright room, 1 in a dark one, from the
  camera's brightness. `phones`: as `gm_phones` gives them. `hand`: the ball to throw with its dots, from `gm_hand`.
- It draws into the bound framebuffer and viewport and restores both, so WebXR works as before. `themes()` gives the list
  for a menu.
- **Kinds** (`KINDS`, `LOOKS` in `look.js`) are the core's: 1 hill, 2 loose ball (its owner's skin, rolls by its movement; ivory
  without an owner), 3 ring, 4 mark, 5 throwing line (on the table), 6 boards, 7 dome (the floor itself, curved), 8 wall,
  9 goal (open towards -z before its turn), 10 paddle, 11 clutter (`PIECE`; `stump` in `plain.blood` makes one of two colours), 12 a slim striped post (it holds up a ring). Value 11 of 8 to 10 is a turn about the upright axis.
  13 a pocket and 14 a cue: see below.
  State 1 of a wall is a line on the ground (`CHALK`, 81), of a dome a roof that falls to the middle of its two short sides (`RIDGE`, 82); boards rise with it.
  A mark's look is its state: 0 a coin, 1 bomb, 2 crown, 3 "it", 4 zombie; on its owner's nearest ball, or lying at its place.
  Unknown kinds get a plain block, unknown looks a coin. In Blood a mark's number is 64 + its state, the hill's next place is 80.
- **Paint** of a loose ball (2) is its value 9: 0 for none (its owner's skin, or ivory), else **1 + colour + 32 * kind of marble**, whoever owns
  it. Colours 0 to 15 are the players' (`COLORS` in `skins.js`), 16 white, 17 black, and 18 to 28 eleven that can be told apart on green cloth:
  yellow, blue, red, purple, orange, green, brown, light blue, pink, and snooker's bright green and its brown. An unknown colour is no paint. The kinds are the 16 of `marbles/`.
  **+ 512**: a white marble with a band in that colour, around it so that one sees it from above (`l.z` 2 in `BALL_FS`). Marks lying
  on the ground (a bomb) are kind 4 and have no paint.
- **Boards of state 1** (6) are the rail of a billiard table (`RAIL`, 87): the box is the playing field, whose edge is the cushions' nose, and
  value 9 is how wide cushion and wood are together, outwards from there. Offsets in its mesh are for a width of 0.25. The shaders get
  `nose`, how far the field ends inside the arena's edge (0 without a rail), and `rail`, that width; `baulk` is their value 11: where a snooker table has its line and D, as a share of the field's half length, else 0. Other boards stay closed.
- **A pocket** (13), all twelve values: 13, 0, x, 0, z, from the line between the noses to the hole's farther side, 0, half the mouth
  between the noses, -1, 0, the hole's radius, its turn: (cos, sin) in x and z points into the field. x and z are the hole's middle, which lies
  in the rail; the jaws run from the noses straight to the hole's sides beside its middle. At most 8 are used. The rail and what stands on the arena's
  edge get a gap of that shape (`CUT`), the thing itself brings the shaft, the cushions' ends and the metal behind (`pocket` and `rail` in
  `plain.blood`; a theme gives its colours as a `Rail`). A loose ball whose middle is lower than 0.9 of its radius, within the hole's radius
  + 0.3 of its own from its middle, is drawn as falling in: its y goes below 0, it is seen through the opening and gets darker, at -0.6
  hardly to be seen. The drawing keeps it inside the shaft. Not on a curved floor.
- **A cue** (14): 14, 0, x, y, z of the **tip**, half its length, its radius, its radius, owner, 0, 0, turn. It strikes along
  (cos turn, sin turn) in x and z, so `turn = atan2(dz, dx)` from the tip towards the ball, as `game/README.md` has the x side of a thing. A ring on
  it has the owner's colour. The core gives only the tip: the drawing raises the butt as far as needed to clear the boards.
- **Levels**: 0 without a shadow map, 1 with one, 2 with a larger one and the mirror. A phone begins with 0, later with what it
  managed the last time (`ar-ena.detail` in the browser's storage). It goes up only in the lobby or after a round, after two
  steady stretches of 0.7 s, and down when pictures take over 38 ms for 0.7 s; that needs only other shaders, which are there
  already. What was too slow is tried again after 5 minutes, then 10, and on another day. `?look=0` (to 2) keeps one level.
- **A new theme** is built, painted and drawn once unseen beside the running game, a little in each frame, then shown.
- Models and surfaces are made in a worker, the shaders beside the game where the browser can.

## Between Blood and WebGL
`lk_build_in(theme, wide, long, corner, detail, room)` and `lk_thing(theme, kind, detail)` give a handle, 0 for junk; `lk_build` is
the first without `room`, for an arena with `wide` 1. `lk_sizes`, `lk_corners`, `lk_indices`, `lk_effects` read it, `lk_close` ends it. `lk_picture` paints
rows of a surface, `lk_text` and `lk_numbers` give the rest of a theme. `lk_marble_name`,
`lk_marble_numbers` and `lk_marble` give a kind of marble: 0 for one that doesn't exist. A corner has 24 bytes (`shape/mesh.blood`): its place
on the edge, an offset, a share of the height, normal, material, colour. `PLACE` in `look-shaders.js` puts it together.

An arena with 2 to 5 sides needs three things: another way around in `Arena.edge`, another `edge()` and another place in the
shader. The themes themselves use only `edge`, `sweep` and `cap`; their decoration asks `a.beyond`.
