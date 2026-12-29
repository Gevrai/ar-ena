# sound

The sounds of ar-ena, computed: a small synthesizer in Blood, no audio files. JavaScript only puts the samples into
WebAudio. **Nobody has listened to them yet**: they were checked by measuring and by looking at spectrograms.

- `synth/`, a package that knows no theme: a sound is a list of `Layer`s (a tone or filtered noise with its own start,
  pitch, glide and fading); `once` and `around` (a loop) turn them into samples, levelled to a loudness.
- `themes/`: the sounds and how loud each is (`sounds.blood`), the neutral version of each (`neutral.blood`), one file for
  each theme, the list of them (`theme.blood`), and which event plays what (`events.blood`).
- `wasm/`: the exports (`snd_render(theme, sound, variant, rate, out) -> length`, `snd_themes`, `snd_sound`, `snd_event`).
- In the page: `web/js/sound-render.js` (renders, in a worker) and `web/js/sound.js` (plays).

`./build.sh` writes `web/wasm/sound.wasm`; `blood test` tests. `node web/test/sound.mjs` measures every sound and tries
`web/sound.html` in a browser (`--models`: without one; `--measure`: prints the numbers; `--pictures <folder>`: draws
spectrograms). `web/sound.html` has a button for each sound, for ears.

## What the game has to call (not done yet)

```js
import { Sound } from './sound.js';
const sound = new Sound();   // once, when the page starts: the first touch anywhere then lets it play
```

| Where in `play.js` | Call |
|---|---|
| a theme is chosen or changes (`turnTo`), before the round | `sound.load(key)`: the look's key. Renders beside the game, about 0.1 s of work |
| the minigame or this slot is known, each picture is fine | `sound.game(g[10], source.me)` |
| `happened(e, g)` | `if (e.kind !== WON) sound.event(e.kind, e.strength, e);` |
| `won(slot, tick)`, which solo and remote games both reach | `sound.event(WON, 1, { slot })`; with teams `{ won: true or false }` |
| `frame`, where the phone's place is taken | `sound.ear(...)`: the same three numbers as `source.place` gets |
| `frame` | `sound.roll(speeds)`: for each slot `hypot(vx, vz)` while it is playing or protected and on the ground and not paused, else 0 |
| `frame` | `sound.countdown(g[1] === COUNTDOWN && !this.paused ? g[2] : null)` |
| `frame` | `sound.fuse(t)`: progress (value 9) of the thing of kind 4 with state 1 (the bomb), else `null` |
| a mute button | `sound.mute(!sound.muted)`; it is remembered |
| leaving the page for good | `sound.close()` |

- Loose balls (things of kind 2) have no velocity: for petanque take it from how far the ball with the same value 11
  moved, and put it into `speeds` too.
- `rim` (a ball against a ring) is in the list but the core tells no event for it yet; `sound.play('rim', strength, where)`.
- On an iPhone the mute switch silences WebAudio. A hidden page is silent.
- At most 12 sounds at once, three of them rolling balls; quieter with distance; a compressor and a soft ceiling behind all.
- `sound.wasm` is found by `version.js` through its `new URL(..)`; the worker is `sound-render.js` itself.

## Add

**A minigame's events**: one line in `minigame` (`themes/events.blood`), by its number in `game/core/modes.blood`. Only
its own events (10 and up) and the common ones that sound different there; hits, falls, countdown and so on come by
themselves. For a coin game number 26: `26 => [(10, POINT)],`.

**A theme**, a whole one, then `./build.sh` and `node web/test/sound.mjs --models`:

```blood
// themes/paper.blood
namespace themes

fn paper() -> Theme {
    Theme {
        key: "paper",
        ball: synth.Body { tone: [1.0, 1.7, 2.9, 4.6], gain: [1.0, 0.6, 0.3, 0.15], ring: [0.05, 0.04, 0.02, 0.01] },
        pitch: 500.0,
        click: 3800.0,
        snap: 1.0,
        bell: synth.Body { tone: [1.0, 2.0, 3.0, 5.0], gain: [1.0, 0.3, 0.1, 0.05], ring: [0.2, 0.12, 0.08, 0.05] },
        tune: 880.0,
        roll: 3000.0,
        grains: 150.0,
        own: paper_own,
    }
}

/// Only what should differ from the neutral sounds built from the values above; `nothing_own` for none.
fn paper_own(sound: u32, mut s: Vec<synth.Layer>) -> bool {
    if sound != JUMP { return false }
    s.push(synth.Layer { wave: synth.NOISE, freq: 1500.0, to: 4000.0, q: 1.5, decay: 0.15 })
    true
}
```

and one line, `paper(),` in `all()` (`themes/theme.blood`). The key is the look's; a key without a theme sounds neutral.

**A sound**: a constant and a line in `about` (`themes/sounds.blood`: name, loudness, takes, whether strength counts),
raise `SOUNDS`, add its arm to `plain` (`themes/neutral.blood`). The page and the try-out page find it by themselves.

A layer's `gain` only matters against the other layers of its sound: each sound is levelled to its loudness afterwards, so
all themes are alike.
