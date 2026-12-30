# Plan

1. **Tracking demo** (works, being improved): a phone shows a neon arena fixed on the tracker; live metrics reach this server.
2. **Game** (now): rules and physics in Blood, one phone, joystick, dash, bots, lives.
3. **Multiplayer** (through the server: done; phone to phone: next): the same Blood game on the dedicated server, then inside a host phone (P2P),
   lobby, QR.
4. GitHub Pages and PWA.

## Tracking demo: parts and contracts

| Part | Folder | Content |
|---|---|---|
| track | `track/` | Blood, to WebAssembly: detector, pose, gyroscope fusion |
| server | `server/` | Blood, native: HTTPS, static files, metrics, live dashboard data |
| web | `web/` | plain JavaScript modules, no build step, no framework: camera, sensors, WebXR, drawing, pages |

### Coordinates
Metres, right-handed. Table frame: origin at the tracker's centre, +Y up from the table, +X to the tracker's right,
+Z to its bottom edge. Camera frame: OpenGL (+X right, +Y up, looking along -Z). `view` is table to camera, 4x4,
column-major `f32`. Pixels: origin at the top left of the image, y down. Times are milliseconds (`f64`,
`performance.now()` clock).

### The tracker
Square, 6x6 modules: a border of one black module around 4x4 data modules, with a white margin of at least one
module. `tag size` is the outer edge of the black border. Two ids, far apart in all four rotations and from each other's mirror image. The web page
draws it from `trk_tag_bits`.

### `web/wasm/track.wasm` (built by `track/build.sh`, no imports, no SIMD, handles are `u64`, so BigInt in JS)
- `trk_open() -> u64` (0 on failure), `trk_close(h: u64)`
- `trk_tag_bits(id: u32) -> u32`: 16 bits, row by row from the top left, highest bit (bit 15) first, 1 = white.
- `trk_imu(h, t_ms: f64, gx, gy, gz: f32, ax, ay, az: f32)`: rotation rate in rad/s and acceleration including
  gravity in m/s² (pointing up when at rest), both already in camera axes.
- `trk_frame(h, gray: [u8], w: u32, height: u32, fx, fy, cx, cy, tag_m: f32, t_ms: f64, mut out: [f32]) -> u32`:
  returns 1 when the tracker is found. `out` has 32 values: 0 id, 1-8 corners x,y (tracker's top left, top right,
  bottom right, bottom left), 9 reprojection error px, 10 mean brightness 0-255, 11 share of pixels at 250 or more,
  12 contrast between black and white modules 0-255, 13 candidate squares looked at, 14 fx that stayed within 3% for 1.5 s (0 if none),
  15 reserved, 16-31 raw `view`.
- `trk_pose(h, t_ms: f64, mut out: [f32]) -> u32`: the smoothed `view` (16 values) for drawing at that time.
  Returns 0 none, 1 tracker seen recently, 2 predicted from the sensors.
- `trk_hint(h, what: u32, value: f32)`: 0 delay of the pictures in ms to start from, 1 follow a blurred tracker near its
  predicted place (camera mode only). `out[15]` is 1 for such a find.
- `trk_value(h, what: u32) -> f32`: 0 delay in ms, 1 its error, 2 lens (focal length / long side), 3 its error.
- `trk_bearing(readings: [f32], view: [f32], angle: f32, out: [f32]) -> u32`: where the table's far side (-z) points by the compass.
  `readings`: 7 values each, oldest first, degrees, NaN where missing: alpha, beta, gamma against the Earth, the heading of the phone's
  upper edge (iPhone), alpha, beta, gamma against any fixed direction. `angle`: of the screen. `out`: heading clockwise from north, spread of the
  readings, how many. 1 if it is to be believed: 3 or more, a spread of 8 degrees at most, and both agree about up.
- `trk_place(h, view: [f32], t_ms: f64)`: the player placed the arena by hand; valid until the tracker is seen.

### Server (HTTPS on port 20030, address 0.0.0.0, folder `web/` at `/`)
- `POST /api/telemetry`: JSON, one batch a second from each phone:
  `{"device": "random id", "name": "label", "t": epoch_ms, "mode": "camera|webxr|tracker", "m": {"metric": number}}`.
  The names in `m` are free. Appended to `.data/telemetry-<date>.jsonl`.
- `GET /api/live`: server-sent events; each batch as it arrives, after the last batch of every device.
- `POST /api/recording?device=..&name=..`: binary body up to 64 MB, stored under `.data/recordings/`. Never served back.
- `.data/` is not in git: it holds pictures of the user's home.

### Metric names used by the web page
`fps`, `detect_ms_p50`, `detect_ms_p95`, `found_ratio`, `reproj_px`, `jitter_mm`, `jitter_deg`, `lost_ms_max`,
`brightness`, `saturated`, `contrast`, `imu_hz`, `frame_w`, `frame_h`, `distance_m`, `pose_state`. WebXR also: `sightings`,
`restarts` (table searched anew, automatic recoveries included), `spread_mm`, `spread_deg` (how far the sightings
disagree), `tilt_deg` (table against ARCore's level), `flip`, `tag_seen_id`, `anchor`.

When the arena is placed by hand (mode `placed`), or this phone could tell how the marker lies (`marker_north`): `compass_source` (0 none,
1 `deviceorientationabsolute`, 2 iPhone, 3 `deviceorientation` marked absolute), `compass_accuracy` (iPhone, degrees), `compass_spread`,
`compass_readings`, `compass_used`, `webxr`. Never the heading itself.

### Recording format
`ARR1`, then `u32` little-endian length and a UTF-8 JSON header (camera size, fx, tag size, user agent), then records:
`u8` kind (1 grey frame, 2 motion), `f64` t_ms, `u32` length, payload. Frame payload: `u16` w, `u16` h, w*h bytes.
Motion payload: 6 `f32` as in `trk_imu`. All little-endian.
WebXR adds kind 3: the camera's pose in XR space for the frame with the same t_ms, 16 `f32`, column-major.

## Game: `game/`, Blood

One package with the rules and physics, without clock, randomness from outside, files or network, so that phone, host
phone and server run the same code. Built to `web/wasm/game.wasm` (no imports, no SIMD); the server uses it directly.

- **Units**: the arena's starting radius is 1 at its usual size (for others see "The size of the arena"). Same axes as the table frame, origin at the platform's centre, y up.
  The page scales to centimetres.
- **Time**: fixed steps of 1/60 s. The same start and inputs give the same result on the same build.
- **Rules**: up to 16 balls, people or bots. Everybody has 3 lives. Who falls off loses one and comes back after a
  short wait with brief protection. The last with lives wins; then a new round can start.
- **Moves**: rolling in the direction of the joystick, a short dash with a cooldown, and a jump over others. The push
  grows with the angle against the present movement: 1 at 0 degrees, 1.5 at 90, 2 at 180.
- **Lobby**: a wall on the rim, and new balls drop in from the sky. The wall exists in phase 0 only; the page draws it.
- **Coming back**: protected for a short time, which means solid and heavy: hard to push, pushing others as usual.

### Exports (`u64` handles; bad input returns 0 and never traps)
- `gm_open(seed: u32) -> u64`, `gm_close(h)`
- `gm_join(h, bot: u32) -> u32` (0 person, bots 1 easy, 2 medium, 3 hard): slot + 1, or 0 when full. `gm_leave(h, slot: u32)`.
- `gm_start(h) -> u32`: countdown, then play. Joining during a round means watching until the next one.
- `gm_lobby(h) -> u32`: from phase 3 back to the lobby, where everybody drops in again; 1 if done. After 5 s in phase 3
  it happens by itself.
- `gm_input(h, slot: u32, x: f32, z: f32, buttons: u32)`: wanted direction in table axes, length up to 1; bit 0 dash,
  bit 1 jump (both act on the press; ignored during the countdown). Kept until the next call.
- `gm_step(h, steps: u32) -> u32`: moves on and returns the tick.
- `gm_view(h, mut out: [f32]) -> u32`: what to draw; returns the number of values, 0 when `out` is too small.
  16 for the game: 0 tick, 1 phase (0 lobby, 1 countdown, 2 play, 3 over), 2 seconds left in the phase, 3 winner's
  slot or -1, 4 half the platform's width now, 5 ball radius, 6 number of slots that follow, 7 the slots still dropping
  into the lobby (bit n for slot n; not steerable yet), 8 half its length now, 9 radius of its corners now,
  10 mode, 11 option, 12 seconds until time is up (0 in a mode without), 13-15 reserved. Then 16 for each of the 16
  slots: 0 used, 1 bot, 2 lives, 3 state (0 out, 1 playing, 2 falling, 3 waiting, 4 protected), 4-6 position,
  7-9 velocity, 10-13 rotation as a quaternion x y z w, 14 dash ready 0 to 1, 15 seconds left in the state.
- `gm_events(h, mut out: [f32]) -> u32`: events since the last call, 8 values each: kind (1 hit, 2 dash, 3 fall, 4 back,
  5 out, 6 round won, 7 start, 8 jump, 9 landing with its strength), slot, other slot or -1, strength 0 to 1, position x y z, tick. Returns their number.
- `gm_save(h, mut out: [u8]) -> u32` and `gm_load(h, data: [u8]) -> u32`: the whole state, compact, with a version
  byte, for the network. `gm_load` takes data from other phones: check everything.
- `gm_tune(h, what: u32, value: f32) -> u32`: change a constant while playing, to find what feels good.

## Findings from recordings: camera mode, 2026-12-29
Moto, camera mode, landscape, 640x360, measured from the user's recordings (kept outside the repository; scripts
`lag.mjs`, `axes.mjs`, `hide.mjs` lie beside them in `~/.local/ar-ena-data`).

- Axes are right: gravity agrees with the tracker's up within 2 to 5 degrees; turning matches the gyroscope at 0.99.
- **A picture shows the world about 35 ms before the time given with it** (35 in the turning recording, 50 to 55 in two
  others). The gyroscope part is therefore ahead of the picture while the phone turns.
- **The guessed lens is too long**: 0.92 of it fits better. The detector's own estimate never settled.
- With the tracker hidden for 6 pictures while turning, the arena was off by 2.8 px left/right (95%: 26) and 1.9 px
  up/down (95%: 19). With both corrections: 1.8 (95%: 10) and 1.2 (95%: 13).
- While moving sideways instead of turning, these corrections change little: the position is what is missing (95% off
  by 90 to 150 px). That needs the accelerometer for short losses and details on the table for long ones.
- The other phones will have other delays and lenses: both should be found while playing, not written in.

## Playing together

One side holds the true game: the dedicated server, or later the host's phone. It runs the core at 60 steps a second.
Everybody sends inputs and gets states; each phone also runs the core to show its own ball without delay.

**Lobby in the core**: in phase 0 a wall stands at the rim, nobody can fall, and a new ball drops in from above.
At the start the walls sink and the balls go to their starting places. Names, skins, sizes and host aren't part of the
core; they are the room's.

### Messages, protocol version 1
WebSocket `/api/play?room=CODE` (4 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; without a code a new room is
made). Binary messages, first byte is the kind, little-endian. JSON where noted, UTF-8, at most 2 KB. The same messages
go over WebRTC later, where they can get lost, so inputs and states always carry everything needed.

To the server:
- 1 hello, JSON `{"v": 1, "name": "", "color": 0-15, "pattern": 0-15, "token": "" }`. The token from an earlier
  welcome gives the old place back.
- 2 input: `u32` number, `f32` x, `f32` z, `u8` buttons held, `u8` dashes pressed so far, `u8` jumps pressed so far
  (both wrap around). At most 60 a second.
- 3 wish, JSON with any of: `name`, `color`, `pattern`; from the host also `start: true`, `diameter_cm` (12 to 80),
  `tag_mm` (20 to 200), `bots` (0 to 15), `bot_level` (1 to 3), `lives` (1 to 9),
  `lobby: true` (after a round: everybody back to the lobby; to come with `gm_lobby`).
- 4 ping: `f64` any number.

From the server:
- 17 welcome, JSON `{"v": 1, "room": "", "slot": n, "token": ""}`.
- 18 room, JSON `{"host": slot, "diameter_cm": 24, "tag_mm": 45, "bot_level": 1, "players": [{"slot": 0, "name": "",
  "color": 0, "pattern": 0, "bot": 0, "here": true}]}`, on every change.
- 19 state: `u32` number of the last input used, then `gm_save`. 30 a second.
- 20 events: as from `gm_events`, `f32` each.
- 21 pong: the `f64`, then `u32` tick.
- 22 refused, JSON `{"code": "full|version|room|busy", "text": ""}`, then it closes.

Rules of a room: up to 16 balls, bots make room for people. Who joins during a round watches until the next one. A lost
connection keeps its place for 20 s, without input. An empty room is closed after 60 s.

## Camera mode after the findings, 2026-12-29
Same recordings, one phone; none was fully held out. Errors in px with the tracker hidden for 3 pictures, 95%:
turning 19 -> 2.3 left/right and 16 -> 1.3 up/down; sideways 34 -> 6.5; out of view and back 71 -> 14. Found: 80 ->
162 of 162, 185 -> 255 of 255, 32 -> 88 of 156. Weak: hidden for 6 pictures or more during quick reversals; a still
arena trembles slightly more. The old up/down lag was real: the tilt ran about 50 ms ahead of the picture.
**Following details on the table** looks worthwhile there: 48 to 78 usable corners between pictures (median), but only
4 to 15 in the worst tenth. Planned after playing together.

### What a page must know about the server
- Send an input right after the welcome: the first one only tells where the press counters stand.
- Keep the token and send it when connecting again; take `host` from every room message.
- Read lives and phase from the state: events can be left out for a phone that is more than 0.5 s behind.
- Text frames and messages over 2 KB count as broken; too many close the connection.
- Server metrics come as device `server`, mode `server`, once a second while a room is open.
- `server/play-smoke.mjs` is the load test of games. Run `server/smoke.mjs` only while no game is open.

### State of playing together, 2026-12-29
Through the server: rooms by code or link, lobby with walls, names and lives over the balls, skins, sizes set by the
host, forecast of all balls, coming back after a lost connection. Tests: `web/test/room.mjs` and `web/test/lag.mjs`
(both need `server/run.sh 20032`; the second only measures and takes some minutes).
Corrections at 24 cm, 95%: own ball under 0.1 mm at 5, 30 and 60 ms each way; with 5% of the data 150 ms late 2.2 mm.
Weak spots: no message for leaving, so a ball stays 20 s; two tabs with the same place throw each other out; names get
crowded with 16 balls. Saves of the core are version 4, so page and server go live together.
Not proven: real wifi, iPhone (Safari may refuse the game connection with our own certificate), weak phones.

### First shared game on real phones, 2026-12-29
Two Android phones in WebXR over wifi, third phone as tracker, two rounds. Both 30 fps, no reconnects.

| | Phone 1 | Phone 2 |
|---|---|---|
| Ping, median / 95% (measured in the page) | 47 / 76 ms | 68 / 109 ms |
| Between states, 95% (planned: 33 ms) | 49 ms | 50 ms |
| Corrections of all balls, 95% | up to 0.3 mm | up to 0.5 mm |
| Largest one-second value | 8.2 mm | 0.9 mm |

Server: step 95% 0.03 ms, at most 2.8 ms late.

## Phone to phone

**Part 1, the host's phone holds the room.** `room/` as WebAssembly, `web/wasm/room.wasm`, C-like exports as in
`gm_*`: `rm_open(seed)`, `rm_close(h)`, `rm_connect(h, peer, code, chance)`, `rm_gone(h, peer)`,
`rm_receive(h, peer, bytes)`, `rm_step(h, ms)`, `rm_take(h, out)` (one message: peer, flags fleeting and last, bytes).
The host's own page is a peer like the others, without a network between.
**The link** is WebRTC with two data channels: `sure` (ordered, reliable) for hello, wishes, welcome, room and refused,
`quick` (unordered, no repeats) for inputs, states, events and pings. `RemoteGame` uses a link with `send`, `onmessage`,
`onclose`; WebSocket and WebRTC are two of them.
**Meeting** is apart from the link: something that carries an offer to the host and an answer back, as short text.
First kind: by hand or QR, without any server. Second kind, a 4-character code through PeerJS's
public service (decided by the user), in part 2.
**Part 2**: QR codes for wifi and lobby, installable page that works without internet, GitHub Pages.

## Modes and arena shape in the core

Built. How it is laid out and how to add a minigame: `game/README.md`.

- **Shape** (for the page and the room replaced by "The size of the arena"): a rectangle with rounded corners. The unit stays half the shorter side, so the arena reaches from -1 to 1
  in x and from -`long` to `long` in z. `gm_shape(h, long: f32, corner: f32) -> u32`: `long` 1 to 3, `corner` 0.1 to 1
  (1 with `long` 1 is the disc). In the lobby only; the balls there move along, so a slider can call it all the time.
  Everything follows it. The size now, while it shrinks, stands in `gm_view` 4, 8 and 9.
- **Mode**: `gm_mode(h, mode: u32, option: u32) -> u32`, in the lobby only: 0 sumo (option 0), 1 king of the hill
  (option 1: the hill moves). Anything else gives 0 and changes nothing.
- **Things** on the arena that aren't balls: `gm_things(h, out: [f32]) -> u32` returns their number, at most 48, with 12
  values each: 0 kind (1 hill), 1 state, 2-4 position x y z of the middle, 5-7 half sizes x y z, 8 owner's slot or -1,
  9 progress 0 to 1, 10 corner radius (as large as both half sizes: round), 11 free.
  **Hill states**: 0 free, 1 held by the owner, 2 contested, 3 the next place (flat, a second thing beside the hill), 4 sinks,
  5 rises. Progress: 0 to 2 share of its time in this place that is over (0 when it stays), 3 up to 1 when the hill
  leaves for it, 4 and 5 how much of it is out of the ground.
- **Score**: `gm_scores(h, out: [f32]) -> u32` returns 17: the score of every slot and the one that wins, both 0 in a mode
  without scores. King of the hill: seconds alone on the hill; the limit is 20 with 2 players and falls with their number
  (10 with 4, 5 with 8), so take it from here. In the lobby it follows who is there.
- **Events** from 10 on belong to the mode. King of the hill: 10 taken (slot; other had it before or -1), 11 contested (slot
  came to other), 12 lost (slot had it; -1 when it was contested), 13 will move (x and z of the next place), 14 moved
  (x and z). In 12 to 14 the position is the hill's.
- **Lives** stay at their full number in king of the hill: the page shows the score instead. A fall is event 3 as ever,
  without 5.
- **`gm_tune`**: 0 to 22 as before, mode `m` from `100 * m` on: 100 to 106 for the hill.
- Saves are version 5. Sumo on the disc plays byte for byte as before.
- The page and the room get this after "Phone to phone" part 1: wishes `mode`, `option`, `length_cm`, `width_cm`,
  `corners`, in place of `diameter_cm`. `long` is the longer side by the shorter, and the length has to be the longer one;
  `corner` is the corner's radius by half the shorter side.

### King of the hill as measured, bots, 2026-12-29
100 rounds each, levels mixed, disc; long arenas (1.6, 2.5) differ little.

| Players, hill | Median round (5 to 95%) | Held / contested / empty | Hill changes hands | Lead changes | Falls a minute |
|---|---|---|---|---|---|
| 2, still / moves | 39 (27-57) / 44 s (28-62) | 70 22 8 / 68 20 13% | 24 / 25 times | 1.9 / 2.0 | 0.4 / 3.6 |
| 4, still / moves | 72 (44-90) / 72 s (52-90) | 39 56 5 / 39 50 11% | 69 / 68 times | 5.5 / 6.2 | 0.9 / 9.6 |
| 8, still / moves | 90 (73-90) / 90 s (75-90) | 18 81 1 / 18 74 7% | 83 / 84 times | 4.7 / 5.0 | 2.1 / 9.3 |

The scripted player (0.25 s to react) wins 85, 43 and 26% one-on-one against easy, medium and hard, and 27, 5 and 3%
against three of them. With 16 the hill is contested 91% of the time.

### Phone to phone, part 1: done, 2026-12-29
Texts of about 100 signs copied by hand (since part 2 the last way, behind "Send texts instead of scanning"). Modules: `link.js`
(what a link is), `rtc.js` (WebRTC), `invite.js` (the texts), `guest.js`, `host.js` (room and its clock), `meet.js`.
Tests: `web/test/p2p.mjs`, `invite.mjs`, `p2p-lag.mjs`. `rm_take` returns the needed length when the space is too small;
the seed of `rm_open` is ignored.
- Hosting costs 5.6 ms a second with 8 balls and 7.3 ms with 16, here. About 14 kB/s for each guest.
- A hidden host's room goes on as long as the browser doesn't freeze the page; then guests read "The host is away" and
  wait up to 60 s. Chrome on Android may freeze after a minute.
- Browsers give true local addresses only with camera permission, otherwise `.local` names.
- Chrome plans a permission of its own for WebRTC in the local network, which can matter on GitHub Pages.
- PeerJS: its library isn't needed, its small WebSocket protocol is enough (type, src, dst, payload; a heartbeat).
- Open: a lost wire needs new texts, no inviting during a round, no moving of the host to another phone. Only real
  phones can show: screen lock, hotspot, iPhone, battery.

### Phone to phone, part 2: codes, QR, kept page

One way to play together: "Play together" and "Join". Where a game server answers it runs the game, otherwise the
phone does (setting "Who runs the game", for tests). `?room=CODE` is a game on the server, `?join=CODE` one in a phone.
Engine modules, all without a word of the game: `broker.js` (code through a service that speaks PeerJS's protocol),
`qr.js` (codes as pictures), `scan.js` (reading them), `keep.js` with `sw.js` (kept page), `edges.js` (room at the
edges of the screen), `meet.js` (the panel). A guest calls again through the host's code when its wire is gone; guests who
came by QR are told that code over the wire (word `code CCCC`).

- **Kept page**: only a site built by `.github/site.mjs` has a version. All of its files are taken over together, each
  checked against its fingerprint; at every
  start the page asks for news first (2.5 s at most), so one reload brings the new version. What comes later waits for a
  tap on the start page, and never while another page of the site is open. The test
  server serves `web/` as it is, without a version: nothing is kept there, and an old service worker removes itself.
- **Version** on the start page and in the telemetry (mode `page`, `version`): published, the time it was built; from the
  test server, a number out of the files that run (`version.js`). `node .github/site.mjs` tells the number of a checkout.
- **Bar of the phone in WebXR**: Chrome keeps the status bar on purpose when a page asks for the camera pictures
  (`XrImmersiveOverlay`, request type `kForXrArWithCamera`) and tells no insets. A page can't change that, so it keeps
  48 pixels free upright and 28 sideways (`--bar`), and reports what it measured.
- **The real meeting service, tried by hand on 2026-12-29** with two headless pages: it closes the connection on any message
  that isn't a genuine one of PeerJS (texts of our own, a message to oneself), so `broker.js` sends real descriptions in
  PeerJS's form. Then: guest in after 0.8 s, unknown code told at once (`EXPIRE` after 0.1 s), host's connection quiet for
  50 s with a heartbeat every 5 s. Our own prefix is accepted, the parameter `version` isn't needed.
- **STUN**: none is used. It would only help phones in different networks, would tell its service the internet address of
  each phone, and often isn't enough there without a relay (TURN).
- **Not read on iPhones**: Safari has no `BarcodeDetector`. A small reader in Blood would be a later step.
- Tests: `web/test/code.mjs` with `broker.mjs` (a stand-in for the service; no test may contact the real one), `qr.mjs`,
  `keep.mjs`, `edges.mjs`.

## iPhone 8 (iOS 16.7) in camera mode, first look, 2026-12-29
From the telemetry of about 100 s in the lobby, alone; no recording yet.
- **The game connection works** in Safari with our own certificate: ping 64 ms (median), no reconnects.
- 21 to 23 pictures a second, sensors 60 Hz, reading 8.5 ms, finding 4.5 ms (medians), drawing about 1 ms.
- **Upright**: tracker found in nearly every picture, lens 0.89 to 0.90 and steady, delay 0 to 12 ms.
- **Held sideways the sensors were upside down**: this Safari's `screen.orientation.angle` says 270 where Android says
  90, so all sensor axes were turned by 180 degrees; lens and delay ran away in the attempt to fit. Proven by replaying
  the user's recordings with the axes turned back:

| Prediction off, median / 95% (at 640 px) | As sent | Turned back |
|---|---|---|
| Sideways, 10 s | 230 / 1356 px, lens 0.75 | 2.7 / 20 px, lens 0.90 |
| Switching between both, 10 s | 33 / 566 px | 5.4 / 46 px |
| Upright, 10 s | 3.4 / 16 px, lens 0.90 | the same |

Fixed in `web/js/motion.js`: iOS uses `window.orientation`, and gravity decides where a browser says a wrong angle for
half a second. The recordings now give the numbers of the right column. Known gap: a phone locked sideways and held
upside down from the start would be turned wrongly.

The user: "it actually felt pretty good" upright. It is our own tracking; Safari gives pages no ARKit.

## Groundwork for many minigames (contract, 2026-12-29)
Three parts are built side by side. What stands here is fixed; whoever needs it otherwise stops and asks.

**Each minigame describes itself, in Blood.** `gm_modes(out: [u32]) -> u32`: numbers of all minigames in the order of the list.
`gm_about(mode: u32, out: [u8]) -> u32`: length of a JSON text (0: no such mode, or no room):
`{"mode":1,"key":"hill","name":"King of the hill","help":"one or two short sentences","least":2,"most":16,
"options":["The hill moves"],"controls":["stick","dash","jump"],"score":"lives|seconds|points","teams":false,
"rounds":1,"long":1.0,"corner":1.0,"theme":"neon","trial":false}`. `long` and `corner` are the shape it likes best, and
`rounds` is 0 where every player has a turn. The page and the room show and allow what stands there and name no minigame
themselves, except in the one page module that a minigame may have.
- **Ball size** belongs to the minigame, as a share of `BALL`, smaller with many players. The page takes it from `gm_view` 5.
- **Controls**: `stick`, `dash`, `jump`, `throw`: hold to charge, let go to throw, and `hit`: one press whose moment counts,
  sent like a dash (the value 1), so no minigame has both. The value 4 in the buttons of `gm_input` is
  "charging".
- **The phone's place**: `gm_phone(h, slot: u32, x, y, z, ax, ay, az: f32) -> u32`, in arena units, `a` the direction it looks
  in. The page sends it with the inputs, about 10 times a second, in every minigame. `gm_phones(h, out: [f32]) -> u32` gives
  6 values for each of the 16 slots, all 0 where unknown. Old for 2 s: unknown. It is checked like all that comes in.
- **Teams**: `gm_team(h, slot: u32, team: u32) -> u32` in the lobby, 0 none, 1 or 2; `gm_teams(h, out: [u32]) -> u32` gives 16. In a round of
  a game that always has two sides (8-ball) it gives the sides, also for who has no team.
- **Options that are games of their own**: `"variants":[{"help":..,"least":..,"most":..,"teams":..,"controls":[..]}]` in `gm_about`, one for each
  option from 1 on; the page puts it over the rest (`formOf` in `game.js`).
- **Buttons for choosing**: the control `pick`, up to three. They go out as the presses of dash (1), jump (2) and both (3), so the messages are the
  same as ever.
- **`gm_told(h, out: [f32]) -> u32`**: the minigame's own numbers for its module, 24 at most. 8-ball (`billiard_told`): stage (0 aim, 1 white in
  hand, 2 question, 3 rolls), question, side at the table, group of the first side (0 open, 1 full, 2 striped), left of the full, of the striped,
  called marble, called pocket + 1, safety, reason of the last foul, where white may go (0 nowhere, 1 anywhere, 2 behind the line), break, side
  that has won, shots until a stalemate, black on, calling. Snooker (`billiard_snooker_told`): stage, question, side, points of both, of this break, the
  marble meant, what is on (0 red, 1 any colour, else a value), free ball, fault, its points, where white may go (3: the D), side that has won, shots
  until a stalemate, reds left, points left, misses in a row, may give up, marble that touches the white one, black one at a tie. State 1 of a pocket: called, 2: for the black one.
- **Series**: a minigame may play several rounds in a row, with scores kept; the core counts them.

**Room**: wishes of the host `mode`, `option`, `length_cm`, `width_cm`, `corners` (0.1 to 1) in place of `diameter_cm`; of
everybody `team`. The input message gets the phone's place. The version of the messages becomes 2.

**Page**: `web/js/modes/<key>.js` for what only one minigame draws or says, found by its key; without one the page draws its
things by their kind. One line in `web/js/modes/list.js`.

**Themes**: `look/`, a Blood workspace of its own, builds `web/wasm/look.wasm`. `look/shape`: mesh builder, noise and
surfaces, no word of any theme. `look/themes/<key>.blood`: one theme each, one line in a list. `lk_build(theme, long, corner,
detail) -> handle`, then meshes and surface pictures as bytes for WebGL. `web/js/look.js` draws them. A theme is told the
shape of the arena, and the kinds, places and sizes of the things (`gm_things`); it knows no minigame.

**Things, settled 2026-12-29.** The core's numbers hold: 1 hill, 2 loose ball, 3 ring in the air, 4 mark, 5 throwing line,
6 boards, 7 dome, 8 wall; new ones from 9 on: 9 goal, 10 paddle, 11 clutter, 12 post, 13 pocket,
14 cue. What a **mark** (4) looks like is its state: 0 plain, 1 bomb,
2 crown, 3 "it", 4 zombie; new looks get the next number. With an owner it is on that ball, without one it lies at its place.
Its progress runs from 0 to 1 (a fuse, time held). Themes may draw them their own way.

**Drawing, settled 2026-12-29.** `Look` (`web/js/look.js`) has taken the place of `Arena` as a whole.

### The drawing (`web/js/look.js`)
Calls and themes: `look/README.md`. For the module of a minigame (`web/js/modes/<key>.js`, its places are in `list.js`):
- `mark(x, y, z, size, colour, alpha, kind, param)`, in the arena's unit. Flat on the floor: 0 shadow, 1 ring (param: its inner
  edge), 2 clock (param: the share left), 3 disc. Facing the camera: 4 glow, 5 spark, 7 puff, 9 flame, 10 dot, 11 clock, 12 dot with a dark edge.
- `scene` (`table.js`): `things` with `kind state x y z hx hy hz owner progress corner extra`, `balls`, `shape`, `now`, `me`, `floor(x, z)`,
  `g` (the view), `names`, `colors`, `teams` (a team per slot, or null), `eye` (this phone's place), `hand` (what `gm_hand` tells of the own throw, or null).
- **Throwing** is drawn for every minigame with `throw` (`hold` and `fence` in `look.js`): the ball in hand with its power and the dotted
  line as `gm_hand` gives them (game/README.md, "Throwing"), the
  striped line, near it a red wall, and too close a red flash. The closed ring is the core's thing 5. The button is there while
  the view's value 7 of the own slot says there is a ball to throw.
- **Steering by phone** (`steers` in a module, Goals): the phone's place goes with every picture, in units of so many metres
  (0.15) instead of half the arena's width, so the reach is the same on every arena, alone and with others. Only the page knows
  this unit; it turns the places back for the figures of the other phones.

**The theme** is a wish of the host, `theme`: a key of small letters, at most 16, or empty for the minigame's own. It is in
the listing. **Walls, clutter, the line for aiming and calling pockets** are wishes of the host too, `walls`, `clutter`, `aim` and `calls` (true or false; `calls` left out is on), alone or
together with `mode`; another `mode` without them begins with none. Not during a night: there each entry of the list has its own.
The listing tells all three. The room knows no themes; a page that lacks the wished one shows the minigame's own, and without that Neon.
Telemetry: `theme` (its number), `look_level`, `triangles`, `draws`, `draw_ms_p95`.

### Messages, protocol version 2
Differences from version 1; another version is refused with `version`, and the page says so.
- Wishes: `mode`, `option`, `length_cm`, `width_cm` (12 to 150, the length at most 3 times the width; the side named counts, the
  other follows), `corners` (0.1 to 1), `team`, and `own_size: true`: back to the minigame's own shape. The room tells all of
  them but `team`. `own_size` holds until the host sets a side or the corners; then the size stays with every minigame.
- Input: 16 bytes, or 40 with the phone's place (six f32: place and direction in the arena's unit), about 10 times a second; in a
  minigame that throws 56, with four f32 more for how the phone is held (`gm_hold`). The one that lets go of a throw always has them. The others' places come in the states (`gm_save`).

## The play area (built 2026-12-30)
What the host sets, x and y, is the **play area**: the free place on the table, the same for all minigames. This replaces what the next section
says about whose size it is, about corners and about turning; units, scale and limits there still hold.
- **A minigame lies in the middle of it** in its own proportions and with its own corners (`long`, `corner` in `gm_about`), as large as fits,
  turned by a right angle where that is larger. The core always gets the shorter side as x; the page turns (`frame.js`), so `gm_arena` never
  says "turned" there.
- **`fill`, for one minigame alone**: 0 its own shape, 1 all of the area with round corners, 2 with square ones. The room keeps it for each
  minigame by its number, the host's phone by its key (`fills`), and tells the room all of them when it opens one.
- `gm_fit(mode, fill, x_cm, y_cm, out: [f32]) -> u32`: 4 values: the sides and corners for `gm_size`, 1 if turned. x and y 0: nobody has set
  an area, so it is 24 cm wide and as long as it likes. `gm_size` takes sides from 4 cm on, for long minigames in the smallest area.
- "Usual size" forgets area, scale and rotation, not `fill`. The scale alone no longer sets an area.

**Messages, protocol version 5**, otherwise like version 4: in place of `corners` the wishes have `fill` (for the chosen minigame) and `fills`
(`[{mode, fill}]`), the listing `fill` and `quarter` (is the arena that the core has now turned); `own_corners` is gone.

## The size of the arena (built 2026-12-29)
Three numbers, each on its own: **x** (left and right on the table) and **y** (away and back), 12 to 150 cm, either may be the
longer one, and the **scale** of all that is on it, 0.5 to 3.
- **A unit of the core is 12 cm times the scale.** So the scale changes how large balls, hoops, hill and decoration are, and speeds
  and jumps with them; x and y change how many units there are. What a minigame has to do for that: `game/README.md`.
- **What doesn't go together**: half the shorter side is at least 0.6 units and half the longer at most 7.5. Outside of that the core
  uses the nearest scale that fits; nothing that was set changes, so it counts again when there is room. The page shows the used one.
- **The longer side is always the core's z.** With x > y the game is turned: its place (x, z) is at (z, -x) on the table. The page
  turns the table's matrix by the same right angle (`play.js`), and from there on all is as before: directions, places of phones,
  drawing. The balls keep their places on the table when a slider passes the other one.
- `gm_size(h, x_cm, y_cm, scale, corners) -> u32`, in the lobby; `corners` 0.1 to 1 of half the shorter side. `gm_scale(x_cm, y_cm,
  scale) -> f32`: the scale that is used, 0 for numbers that can't be. `gm_arena(h, out: [f32]) -> u32`: 5 values at full size: cm
  of a unit, 1 if turned, half its width, half its length, radius of its corners. `gm_shape` stays for tests and trials.
- Saves are version 8. At its usual size every minigame plays as before.
- **Until somebody sets something** every minigame has its usual size, 24 cm wide at scale 1, and its usual corners. x, y or scale set
  once hold for all minigames and nights; so do the corners, on their own. "Usual size" gives all back. The phone remembers it.
- **Page**: `sides.js` (rules and memory), `choice.js` (`Sizes`, the panel at the bottom), `ruler.js` (the lines in the arena).

**Messages, protocol version 3**, otherwise like version 2: the wishes and the listing have `x_cm`, `y_cm` and `scale` in place of
`length_cm` and `width_cm`; `corners` as before; `own_size: true` gives back size and corners. In the listing `own_size` speaks of x, y
and scale, and `own_corners` of the corners.

**Version 4**, otherwise like version 3: `rotation` (0 to 360, degrees clockwise from above) is a wish of the host and in the listing; it
doesn't touch `own_size`, and `own_size: true` sets it to 0. `north` (0 to 360) is a wish of anybody: where the marker's top points,
clockwise from magnetic north. The first one counts for as long as the room lives; the listing has it, null until then.

## Game night and teams (built 2026-12-29)
In `room/night.blood` and `room/teams.blood`; the server and the host's phone have it through `room/`.

**Night.** The host sets a list of 2 to 10 minigames (repeats allowed, each with its option) or lets the room draw n: none
twice while others are left, none marked `trial`, only those for the number of balls (people and bots), option 0. `start`
begins. After a minigame (all its rounds) the next starts by itself after 8 s (the last 3 of them show its arena in the
lobby), or at once with `start`. A skip leads on after 3 s. The size follows each minigame unless the host has set one, the
theme is as chosen. A listed minigame that doesn't fit the number of balls when its turn comes is skipped, a drawn one is
drawn again. While a night runs, `mode`, `option` and (during a minigame) `lobby` are ignored. Who is host passes on as ever.

**Points**, with n balls that began the minigame:

| Case | Points |
|---|---|
| Winner | n |
| Everybody else | n minus the number of players placed above |
| Equal places | the same |
| No winner | the first place stays empty: the best get n - 1, and so on down |
| Teams | a side has one place; each member gets n minus the players placed above the side |
| Order of places | the winner's side, then by score (with the minigame's tie break), without scores by who went out later; who is still in at the end is level with the others still in |
| Skipped or given up | none |
| Came after it began, or left and lost the seat before it ended | none; earlier points stay |

The winner of the night has the most points; between equal ones, who won more minigames; else they share. A person who lost
the seat (20 s) and comes back with the same token has the points again; who joins late starts at 0.

**Teams** count in minigames with `teams` (today Petanque, and Billiards with 8-ball and snooker). Wishes are taken in the lobby with such a minigame chosen. The
core keeps them while other minigames are played. While anybody has a team, newcomers join the smaller side and bots fill
the smaller side (the host can't move bots); without any, bots have none. A night that would not start because all are on
one side mixes them.

**Messages** (only additions, an older page plays on and sees no night).
- Wish, host: `{"night": [{"mode": 0}, {"mode": 1, "option": 1}]}` or `{"night_random": 5}` (2 to 10), then `{"start": true}`.
  The same wish again replaces a list that hasn't started.
- Wish, host: `{"skip": 2}` (the value of `at`, so that two taps don't skip two), `{"night_end": true}` (ends it, or
  dismisses the final standing or an unstarted list).
- Wish, everybody: `{"team": 1}` (0 none, 1, 2). Host: `{"team": 2, "slot": 5}`, `{"mix": true}` (people into two equal
  teams by chance).
- Room message: every player has `"team": 0` as well.
- 23 night, JSON, to everybody on every change, to who comes, and once a second while waiting:
  `{"on": true, "stage": "pause", "at": 1, "wait": 8, "random": false, "list": [{"mode": 0, "option": 0, "done": 1},
  {"mode": 1, "option": 1, "done": 0}], "table": [{"slot": 2, "name": "Ann", "color": 0, "bot": 0, "points": 4,
  "wins": 1, "last": 4, "place": 1, "here": true}]}`.
  `stage`: `ready` (not started), `play` (`at` is on), `pause` (`at` comes next, in `wait` seconds), `over` (the standing is
  final, place 1 has won), `off` with `"on": false` (no night). `done`: 0 to come or on, 1 played, 2 skipped. `table` is
  sorted; `slot` is -1 for who is gone; `last` is from the minigame just played. It is empty before the first start.
  Without a night nothing is sent: a page forgets the night at every welcome.

**On the page** (`web/js/night.js`, `teams.js`; tests in `web/test/night.mjs`)
1. Host, lobby: "Game night" panel: list to build (minigames from `gm_about`, with options, reorder or remove) or "random,
   n of them"; start; discard.
2. Everybody: the night's list with the one that is on; for the host "skip", "end night", and in a pause "start now". The
   minigame picker is hidden while it runs.
3. Between minigames: result (`last`) and standing, seconds to the next, its name and sentence.
4. End: standing with the winner or winners; host "done" (`night_end`) or a new night.
5. Lobby of a minigame with teams: own team, team over each ball or in the list; host: move somebody, "mix".
