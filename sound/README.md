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

## In the game

**The game plays only the 3-2-1 before a round and its "go"** (`tick`, `go`): the user found all others annoying, and they
would come from every phone at once. The rest stays here and in `web/sound.html`. `HEARD` and
`EVENTS` in `web/js/sound-game.js` list what is rendered and which events play; `roll` and `fuse` also need their calls
in `picture` to come back.

`web/js/sound-game.js` is between `play.js` and `sound.js`; `play.js` only tells it what happens:

| From `play.js` | What it does |
|---|---|
| the look shows a theme (`drawing.onshow`) | `theme(key)`: renders the sounds of `HEARD` in the worker |
| every picture, before its events | `picture(..)`: minigame and countdown |
| an event (`happened`) | `event(e)`: none of a time in which the page was hidden |
| the AR view closes | `hush()` |

- The mute button is `#mute` in `index.html`; what it says is remembered on the phone. Without WebAudio it stays hidden.
- `rim` (a ball against a ring) is in the list but the core tells no event for it yet.
- On an iPhone the mute switch silences WebAudio. A hidden page is silent.
- At most 12 sounds at once, three of them rolling balls (one's own louder); quieter with distance; a compressor and a
  soft ceiling behind all.
- `sound.wasm` is found by `version.js` through its `new URL(..)`; the worker is `sound-render.js` itself.

## Add

**A minigame's events**: one line in `minigame` (`themes/events.blood`), by its number in `game/core/modes.blood`. Only
its own events (10 and up) and the common ones that sound different there; hits, falls, countdown and so on come by
themselves. For a coin game number 26: `26 => [(10, POINT)],`.

**A theme**, a whole one, then `./build.sh` and `node web/test/sound.mjs --models`:

```blood
// themes/sand.blood
namespace themes

fn sand() -> Theme {
    Theme {
        key: "sand",
        ball: synth.Body { tone: [1.0, 1.7, 2.9, 4.6], gain: [1.0, 0.6, 0.3, 0.15], ring: [0.05, 0.04, 0.02, 0.01] },
        pitch: 500.0,
        click: 3800.0,
        snap: 1.0,
        bell: synth.Body { tone: [1.0, 2.0, 3.0, 5.0], gain: [1.0, 0.3, 0.1, 0.05], ring: [0.2, 0.12, 0.08, 0.05] },
        tune: 880.0,
        roll: 3000.0,
        grains: 150.0,
        own: sand_own,
    }
}

/// Only what should differ from the neutral sounds built from the values above; `nothing_own` for none.
fn sand_own(sound: u32, mut s: Vec<synth.Layer>) -> bool {
    if sound != JUMP { return false }
    s.push(synth.Layer { wave: synth.NOISE, freq: 1500.0, to: 4000.0, q: 1.5, decay: 0.15 })
    true
}
```

and one line, `sand(),` in `all()` (`themes/theme.blood`). The key is the look's; a key without a theme sounds neutral.

**A sound**: a constant and a line in `about` (`themes/sounds.blood`: name, loudness, takes, whether strength counts),
raise `SOUNDS`, add its arm to `plain` (`themes/neutral.blood`). The page and the try-out page find it by themselves.

A layer (`synth/layer.blood`) is a tone or noise from `at` seconds on: `freq` (gliding to `to`), `attack`, `hold`, `decay`,
for noise the filter (`pass`, `q`) and `grains`, and a sway `rate` times a second of loudness (`wobble`) or pitch
(`bend`). `plain(neutral(), sound, mut s)` adds to the neutral sound instead of replacing it. **A sound has to be heard
within 5 ms** (the test says "starts late"): before a slow swell put a short `synth.puff`. Phones give little below
300 Hz.

A layer's `gain` only matters against the other layers of its sound: each sound is levelled to its loudness afterwards, so
all themes are alike.
