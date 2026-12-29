# look

How the arena looks: themes, in Blood. Blood builds the models and calculates the surfaces; JavaScript (`web/js/look.js`)
only hands the bytes to WebGL; shaders are GLSL.

- `shape/`, a package that knows no theme: a mesh builder (`lathe`, `prism`, `box`, `ball`, `tube`, `card`, and `sweep`,
  `bar`, `cap` along an edge) and calculated surfaces (`Grain`, `Chance`).
- `themes/`: one file for each theme, the list of them (`theme.blood`), plain shapes for all kinds of things (`plain.blood`).
- `wasm/`: the exports. `./build.sh` writes `web/wasm/look.wasm`; `blood test` tests `shape`.

`web/look.html` tries everything by hand, also on a phone. `node web/test/look.mjs` tests every listed theme by itself
(`--models`: without a browser); `node web/test/look-shoot.mjs <folder> "name=theme=ice&long=2&things=goals&dark=1"` takes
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
vec3 surface(int m, vec3 N, vec3 v) { return lit(c * (.7 + .5 * tile(p.xz * .5).r), N, sun(p, N), open(p)); }
vec3 spill(vec2 p) { return vec3(0.); }
"#
```

- **Lengths**: 1 is half the arena's width, y = 0 the platform's top. The table is at `-high`.
- **The edge**: what `sweep`, `bar` and `cap` build hangs on the edge, and the graphics chip moves it while the arena
  shrinks. The visible outside must lie at `out` 0, because there a ball falls. `step` gives a place beyond the edge,
  `high_step` one on a thing, at a share of its half height. Everything else stays where it is.
- **Around it**: below `LOW`, within `a.room` beyond the full size. What stands lower than the platform may use the
  corners of a round arena.
- **Things**: `thing(kind, m)` builds the kinds it wants and returns `false` for the others, which get a plain shape in the
  theme's `main`, `trim` and `glow`. A thing is built once and fits every size: use `m.edge()`.
- **Materials**: `MATT`, `GLOSS`, `GLOW`, `OWNER` (glowing in the owner's colour, or a clock), `OWNED` (solid in that
  colour), `HALO`, `CLEAR`, and own ones from `OWN` on, in `surface`. `CLEAR_PART` holds what is see-through.
- **The floor** is the theme's first own material, `OWN`: a dome is built from it.
- **Detail**: `m.pick(weak phone, normal, strong)` for the number of sides.
- **In the shader**: `p` place, `c` colour, `e` extra number, `N` normal, `v` to the eye; `tile(p)`, `grain(p)`, `sun(p, N)`,
  `open(p)`, `lit(colour, N, sun, open)`, `window(r)`, `fres(N, v)`, `edge(p.xz)`, `S(colour)`, `dark`, `time`.
- Balls, names, ring and arrow are drawn the same in all themes; a theme gives only `mirror` and `bounce`.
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

## How the game uses it
`Look` stands in for `Arena` (`arena.js`), with the same `look`, `event`, `clear`, `pictures` and `draw`:

```js
const look = new Look(gl, { theme: 'wood' });   // level: 0 to 2 to begin with; fixed: true keeps it
look.theme('ice');                              // built beside the running game, shown when it is ready
look.arena(3, 0.1);                             // the shape at the start of a round; without it, it is read from the view
look.draw(proj, view, strength, metres, g, me, now, aim, { things, n, walls, dark });
```

- `things`: what `gm_things` wrote, `n` of them, 12 values each, up to 48. `walls`: true when the lobby's wall shall stay in a
  round; where the core puts boards (6), these alone are drawn, at any time. `dark`: 0 in a bright room, 1 in a dark one, from the
  camera's brightness. `phones`: `[{ slot, x, y, z, ax, ay, az }]`, the other players' phones to be shown.
- It draws into the bound framebuffer and viewport and restores both, so WebXR works as before. `themes()` gives the list
  for a menu.
- **Kinds** (`KINDS`, `LOOKS` in `look.js`) are the core's: 1 hill, 2 loose ball (its owner's skin, rolls by its movement; ivory
  without an owner), 3 ring, 4 mark, 5 throwing line (on the table), 6 boards, 7 dome (the floor itself, curved), 8 wall,
  9 goal (open towards -z before its turn), 10 paddle. Value 11 of 8 to 10 is a turn about the upright axis, 0 so far.
  A mark's look is its state: 0 a coin, 1 bomb, 2 crown, 3 "it", 4 zombie; on its owner's nearest ball, or lying at its place.
  Unknown kinds get a plain block, unknown looks a coin. In Blood a mark's number is 64 + its state, the hill's next place is 80.
- **Levels**: 0 without a shadow map, 1 with one, 2 with a larger one and the mirror. It goes down when pictures take over
  38 ms, and up only in the lobby.
- Models and surfaces are made in a worker, the shaders beside the game where the browser can.

## To do for whoever puts it in place of `Arena`
1. `play.js`: `new Look(gl, { theme })`; `look`, `event`, `clear`, `pictures`, `calls`, `triangles`, `high`, `radius` stay as they are.
2. The page branch (49272c9) calls `draw(f, metres, scene)`; here it is `draw(f.projection, f.view, f.strength, metres, g, me, now,
   aim, { things, n, walls, dark, phones })`. Its `g` holds the things behind the balls: pass that part and their number.
3. `arena.wear(key)` becomes `look.theme(about.theme)`. An unknown key gives the first theme.
4. That branch changed `Labels` (`begin`, `add`, a shorter `draw`): change the one call at the end of `Look.draw`, and give names
   and badges there. Names of phones are drawn only by the new `Labels`. Its `event` gets the colours as a third value: here
   they come from `look()`, so call that for every slot that changes, before the event.
5. `page.marks(scene, mark)` of a minigame's module: call it at the end of `Look.fill`; `mark` here is
   `(x, y, z, size, colour, alpha, kind, param)`, without `dim`.
6. Call `look.arena(long, corner)` when the host changes the shape (or joins during a shrunken round).
7. `HIGH` (0.1) becomes `look.tall`, different in each theme: the phone's place in the arena, `game.mjs` and `run.mjs` use it.
8. Until `look.ready`, some frames, only balls and marks are drawn. Tests that count calls or look for cyan at the rim must wait
   for it, and use `theme: 'neon', level: 1, fixed: true`.
9. Call `look.close()` when the page is left. The service worker's list is filled when publishing.

## Between Blood and WebGL
`lk_build_in(theme, long, corner, detail, room)` and `lk_thing(theme, kind, detail)` give a handle, 0 for junk; `lk_build` is
the first without `room`. `lk_sizes`, `lk_corners`, `lk_indices`, `lk_effects` read it, `lk_close` ends it. `lk_picture` paints
rows of a surface, `lk_text` and `lk_numbers` give the rest of a theme. A corner has 24 bytes (`shape/mesh.blood`): its place
on the edge, an offset, a share of the height, normal, material, colour. `PLACE` in `look-shaders.js` puts it together.

An arena with 2 to 5 sides needs three things: another way around in `Arena.edge`, another `edge()` and another place in the
shader. The themes themselves use only `edge`, `sweep` and `cap`; their decoration asks `a.beyond`.
