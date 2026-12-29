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
        number: 5, key: "clay", name: "Clay", high: 0.12,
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

## How the game uses it
`web/js/look.js` draws the whole game; `play.js` is the only one to use it, and `web/look.html` for trying:

```js
const look = new Look(gl, { theme: 'wood' });   // level: 0 to 2 to begin with; fixed: true keeps it
look.theme('ice', 'wood');                      // the first of these that there is, or neon; built beside, shown when it is ready
look.look(slot, name, color, pattern); look.event(e, now); look.leave(now, ms, draw); look.clear();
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
  camera's brightness. `phones`: as `gm_phones` gives them.
- It draws into the bound framebuffer and viewport and restores both, so WebXR works as before. `themes()` gives the list
  for a menu.
- **Kinds** (`KINDS`, `LOOKS` in `look.js`) are the core's: 1 hill, 2 loose ball (its owner's skin, rolls by its movement; ivory
  without an owner), 3 ring, 4 mark, 5 throwing line (on the table), 6 boards, 7 dome (the floor itself, curved), 8 wall,
  9 goal (open towards -z before its turn), 10 paddle. Value 11 of 8 to 10 is a turn about the upright axis, 0 so far.
  A mark's look is its state: 0 a coin, 1 bomb, 2 crown, 3 "it", 4 zombie; on its owner's nearest ball, or lying at its place.
  Unknown kinds get a plain block, unknown looks a coin. In Blood a mark's number is 64 + its state, the hill's next place is 80.
- **Levels**: 0 without a shadow map, 1 with one, 2 with a larger one and the mirror. It goes down when pictures take over
  38 ms, and up only in the lobby. A change that didn't help is taken back and not tried again.
- Models and surfaces are made in a worker, the shaders beside the game where the browser can.

## Between Blood and WebGL
`lk_build_in(theme, long, corner, detail, room)` and `lk_thing(theme, kind, detail)` give a handle, 0 for junk; `lk_build` is
the first without `room`. `lk_sizes`, `lk_corners`, `lk_indices`, `lk_effects` read it, `lk_close` ends it. `lk_picture` paints
rows of a surface, `lk_text` and `lk_numbers` give the rest of a theme. A corner has 24 bytes (`shape/mesh.blood`): its place
on the edge, an offset, a share of the height, normal, material, colour. `PLACE` in `look-shaders.js` puts it together.

An arena with 2 to 5 sides needs three things: another way around in `Arena.edge`, another `edge()` and another place in the
shader. The themes themselves use only `edge`, `sweep` and `cap`; their decoration asks `a.beyond`.
