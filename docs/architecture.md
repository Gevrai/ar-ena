# Engine and game

Goal: another project takes the engine as it is and brings its own rules, looks and sounds.
Rule: **the game knows the engine, the engine never knows the game.** No word like sumo, life, hill or dash in it.

| | Engine | Game |
|---|---|---|
| Place in the room | `track/`: tracker, pose, sensors; page: camera, WebXR, placing by hand, picture sizes, tracker page | |
| Playing together | `room/`, `server/`, links (WebSocket, WebRTC), meeting by code or QR, coming back, host, forecast and corrections | what an input holds, what a wish may change |
| Simulation | fixed steps, randomness, saves, balls and solid shapes, arena shapes, players' slots | rules, modes, scores, bots, numbers of the feel |
| Page | start and joining, names, settings, telemetry, dashboard, recordings, WebGL helpers, labels, thumb controls as building blocks | drawing of arena and balls, skins, sounds, words, which buttons there are, panels for modes |

## What a game gives the engine
1. **Rules in Blood**, compiled into the page, the server and the host's phone. The engine calls only: open, close, join,
   leave, input, step, start, back to the lobby, save, load, view, events, and settings by number.
2. **A description**: name, version, most players, inputs (a stick, buttons), settings the host may change with their
   limits, looks a player can choose.
3. **A page module** that draws a view, plays events and brings its own panels.

What the engine carries for a game without understanding it: saves, inputs beyond the shared ones, settings, looks.
What both use: the phones' places around the table, the play area on the table (a game only says how it lies in it), names.

## Minigames are separate from each other
The user adds, deletes and changes them in fast iterations. So:
- **One minigame, one place**: its rules in one Blood file (tests in a second), its drawing, panel and words in one page
  module. Final folders, after the move: `games/arena/modes/<name>/`.
- **One line to add or remove it**: a list of modes, one in the core and one in the page. Deleting a minigame means
  deleting its files and its line, and nothing else breaks.
- **No minigame knows another.** What two of them need goes to the shared part (rolling balls, throwing, touching,
  teams, scores), once the second one really needs it.
- **It says for itself** its name, a sentence of explanation, players from and to, its options with limits, how it ends,
  and its numbers of the feel, so that lobby, help and tuning panel show it without being changed.
- **Its number in messages and saves stays its own**: a deleted number isn't used again.
- **Changing one leaves the others' tests alone.** Each has a few of its own: starts, ends, is fair by slot, no trap.
- A minigame in the works can be marked as a trial: playable, shown as such.

## Way there
1. New code keeps to the boundary (from now on).
2. After "Phone to phone" part 1 and king of the hill are merged: move the files into `engine/` and `games/arena/`, without
   changing behaviour. All tests stay as they are and prove it.
3. Proof: a second, tiny game in `games/` (a few dozen lines) that runs in AR with several phones and uses no line of the
   first. What it can't do without touching the engine shows what is still on the wrong side.
4. A short guide: how to begin a new game.

Not now: a repository or package of its own, promises about stable interfaces, options nobody uses yet.

## State of the split, 2026-12-29
Free of game words: `web/js/{connection,link,rtc,invite,guest,host,meet,ticker}.js`, `room/wasm/`, `track/`.
`room/room.blood` reaches the game only through `room/core.blood`.

Still mixed, to be sorted when the files move:
- `room/wire.blood`, `room/room.blood`: colour, pattern, bots, their level, lives, the counters of dash and jump in an
  input; who owns a colour, filling up with bots, presses of buttons; `Room` holds a `game.Game`.
- `web/js/remote.js`: counting dash and jump, which events are forecast and how they are matched, lives, states of balls
  and phases of a round, the layout of the numbers from `gm_view`, name, colour and pattern in wishes.
- `web/js/main.js`, `play.js`, `lobby.js`, `index.html`, `style.css`: not looked at yet.
- `game/`: `game/sim` has no rules, and `game/core` has one file for each minigame (`game/README.md`). Slots, phases, events
  and the frame of a save are still in `core`, since `room/` reaches into `game.Game`; sumo's numbers for shrinking are in
  the shared table; `game/bench.mjs` names the hill.

## Frames: how the arena lies on the table
A view (camera, WebXR, flat) gives a matrix from the table to the camera. The table's frame there is the marker's, or, placed by hand,
one with its front edge to the player. `web/js/frame.js` is the only place that turns it into the arena's frame:
1. `onTable`: by the host's `rotation`, clockwise from above; and for an arena placed by hand in a room, so that its far side
   points where everybody's does (below).
2. `inGame`: by a right angle when X is longer than Y, since the core's length is always z.

All else (drawing, thumbs, phones' places, names, throws, the ruler) uses the result. The core knows of neither.

**The compass** is read once, when the arena is placed (`compass.js`, `track/core/compass.blood`): readings of the last second against the
phone's gyroscope, for the heading of the placed far side. That number stays with the placement (`bearing` in a view's picture), so
nothing drifts, and twisting with two fingers stays one's own. The far side points to magnetic north for all; once a phone that sees the marker
and has a compass has told the room how the marker lies (`north`), it points as the marker's. Who had placed before that is turned once,
never during a round. Alone, or without a compass to believe, the front edge stays with the player.
