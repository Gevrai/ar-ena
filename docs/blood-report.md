# Working with Blood: report

Kept while building ar-ena. Measured numbers only; opinions are marked as such. Newest entries last.

**Version**: 0.0.26, installed with `install.sh --version 0.0.26` into `~/.blood`. Pre-alpha, no backward compatibility.
**Machine**: Intel i7-7700HQ, 8 threads, 62 GB, Fedora 43 container, Clang and LLD 21.1.8.

## What to record for each task
Task, model, lines of Blood, failed `check`/`test`/`build` runs before green and why, build times, bugs in Blood or its
libraries, what had to be written in another language and why.

## Totals
| Measure | Value |
|---|---|
| Lines of Blood in the project (code / tests) | 17,933 / 6,251, 2026-12-29 |
| JavaScript of the page | 7,119 lines, tests and measuring not counted |
| Compiler or library bugs met | 0 (25 small gaps, below) |

## 2026-12-28: setup and feasibility test (Opus 5.6)
Throwaway test: a 40-line ball collision step with one test, compiled to WebAssembly and called from Node.

| Measure | Value |
|---|---|
| Installed size, plus cache after the test | 261 MB + 148 MB |
| New project, first `blood test` | 0.78 s |
| `blood check` / `blood test` on the ball step, first time | 0.12 s / 0.47 s |
| `blood check` / `blood test`, back to code already checked | 0.008 s / 0.008 s |
| First WebAssembly build, size-optimized | 12.8 s |
| Same build, nothing changed | 0.10 s |
| Same build, one constant changed | 0.16 s (one run) |
| WebAssembly size, optimized / gzip | 2,757 / 1,578 bytes |
| One step with 8 balls, in Node | about 0.1 µs (balls mostly apart) |
| Failed compiles before green | 0 |

- Good: the skill was enough to write code that compiled the first time. The module needs nothing from JavaScript.
- Friction: Blood needs Clang and `wasm-ld`, which are not in its installer.
- To watch: the `http` package has WebSocket framing and hands over upgraded connections, but its README shows no
  complete WebSocket server example. Not tested yet.

## 2026-12-28: test server (Sonnet 5.6, high effort)
HTTPS server with static files, metrics, live stream and recordings, all in Blood, including its TLS 1.3.

| Measure | Value |
|---|---|
| Blood code / tests / manifest | 316 / 232 / 14 lines |
| Worker's time and tokens, start to finish | 18 min, 306,000 tokens |
| Failed runs before green | about 9 check or build, about 9 test |
| Native build: first / fresh cache / one line changed / unchanged | 22 s / 6.9 s / 5.1 s / 0.6 s (machine busy) |
| Tests: fresh / warm | 6.4 s / 0.8 to 2.6 s |
| Binary size | 2.0 MB, needs only libc |
| Memory: idle / after load / peak in a 64 MB upload | 3 / 35 to 52 / 100 to 116 MB |
| Live stream delay, 20 devices and 5 listeners, same machine | median 1.2 to 1.6 ms, 95% under 4 to 6 ms |

- Causes of failed builds: mostly ownership of `linear` values (TLS server, listener) at startup, syntax, `move` marks.
- Causes of failed tests: guessed layer names, raw strings that don't interpolate, one wrong expected value.
- Gap: a test that provides `std.sys.Stdio` without a layer is refused with only "unsupported construct: provide"; the
  answer, `std.sys.Stdio.Null`, is not mentioned.
- Gap: `http.ConnId` has no public constructor, so tests can't make two live listeners.
- Gap: one route's body limit can't exceed the server-wide limit, which must then be as large as the largest route's.
- Friction: linear values can't be taken out of a `Result` with `match`; cleanup on failure needs catch and rethrow.
- Friction: a trap in a handler ends the whole process, so a shell loop restarts it.
- Good (worker's opinion): `http` brings TLS, safe static files, live streams that drop slow readers, and tests without
  sockets. Painful: finding the right functions and test layers meant reading the package's source.
- Not proven: real phones against Blood's TLS. Only headless Chromium and curl so far.

## 2026-12-28: tracker detection, pose and sensor fusion (Opus 5.6)
The whole computer vision part, in Blood, as WebAssembly for the phone's browser.

| Measure | Value |
|---|---|
| Blood code / tests / picture renderer for tests | 1,909 / 438 / 404 lines |
| Worker's time and tokens, start to finish | 23 min, 249,000 tokens |
| Failed runs before green | 7 |
| WebAssembly build: empty cache / one constant changed / unchanged | 14.5 s / 1.2 s / 0.2 s (machine busy) |
| All 20 tests | about 8 s |
| WebAssembly size, as built / gzip | 113,088 / 44,136 bytes |
| One 640x480 picture in Node: tracked / searching / cluttered scene | 0.4 / 3 to 5 / 8 ms (95%: 12) |
| Memory allocated per picture once warm | none (tested) |

- Causes of failed runs: missing lock file, a package without sources, guessed names, a closure writing to the caller's
  variables, a missing entry in `ffi.symbols`, small type errors.
- Gap: `let row = mut v[a..b]` isn't allowed, so loops over picture rows became small functions.
- Gap: `std.hot.try_with_box_mut` refuses a closure that writes to the caller's buffer; `try_box_take` and
  `try_box_put` work.
- Gap: `BLOOD_CPU=-mno-simd128` also reaches the native `blood test`, which then fails. Set it only for the
  WebAssembly build.
- Good (worker's opinion): error messages that name the fix, fast checks, the `math` package, a test limit on memory
  allocations. Painful: no tool to look inside a WebAssembly file, so the check for SIMD had to be written.

## 2026-12-28: what is not Blood, and why
The pages (camera, sensors, WebXR, drawing, touch) are JavaScript: the browser offers these only there. The part that
calls the Blood module is 69 lines. Shell scripts start things; Node runs the checks in a browser.

## 2026-12-29: first run on real phones
Android phone (Motorola, WebXR with camera access) looking at a 43.6 mm tracker on an old phone's screen, first 17
seconds of metrics. The detector is Blood; reading the picture from the graphics chip is the browser's part.

| Measure | Value |
|---|---|
| Find the tracker in one 288x640 picture, median | 1.7 ms |
| Read that picture from the graphics chip, median | 15.9 ms |
| Tracker found, median second | 100% of the pictures looked at |
| Drawing | 30 pictures a second |
| Trembling of the arena, median | 0.8 mm, 0.1 degrees |

- Blood's TLS 1.3 server works with real phones, after the certificate warning.

## 2026-12-29: game rules and physics (Opus 5.6)

| Measure | Value |
|---|---|
| Blood code / tests | 1,222 / 705 lines |
| Worker's time and tokens, start to finish | 14 min, 175,000 tokens |
| Failed runs before green | 3 checks, 0 builds, about 7 tests (mostly wrong expectations in one test) |
| WebAssembly build: empty cache / one constant changed / unchanged | 16.0 s / 1.8 s / 0.4 s |
| WebAssembly size, as built / gzip | 71,903 / 27,574 bytes |
| One step with 2 / 8 / 16 balls in Node, median | 1.8 / 4.3 / 7.9 µs (a step is due every 16,667 µs) |
| Native and WebAssembly results over 4 plays of 4,000 steps | bit for bit the same |
| Random calls without a trap | 60,000 |

- Gap: a fixed array has no `.view_of()`, unlike `Vec`; `x[..]` works.
- Gap: `std.f32.min` exists, `std.u32.min` doesn't; `std.num.min` works.
- Good (worker's opinion): 1,200 lines passed the check after two small fixes; the same decimals natively and in
  WebAssembly without effort, which matters for playing over a network. Painful: a test stops at its first failed
  assert, so a table of cases shows one error per run.

## 2026-12-29: a bug found on the real phone
Two of the four tracker codes were mirror images of the other two, so a picture read upside down was accepted. The
mistake was in the design, not in Blood; the tests had checked all rotations but no mirror images. The fix took 59
lines added and 16 removed, mostly tests, with no failed run before green.

## 2026-12-29: better sensor fusion for camera mode (Opus 5.6)

| Measure | Value |
|---|---|
| Blood in `track/core`, tests included | 2,396 -> 3,487 lines |
| Worker's time and tokens, start to finish | 52 min, 105,000 tokens |
| Failed checks before green | about 5; later failures were the filter's own mistakes, found by tests |
| WebAssembly build / unchanged | about 4 s / 0.4 s |
| WebAssembly size, as built / gzip | 168,952 / 64,553 bytes |
| One picture here: sharp / blurred / nothing found | 0.6 to 0.7 / 3 to 3.5 / 8 ms |

- Gap: helpers marked `priv` in one test file can't be used in another, so shared test helpers must be public.
- Causes of failed checks: `u32` has no `.min`, an array of structs needs `@derive(Copy)`, `move` is a keyword, a name
  used twice.

## 2026-12-29: jump, heavy return, bot levels in the game core (Opus 5.6)

| Measure | Value |
|---|---|
| Blood in `game/`, code / tests | 1,513 / 982 lines |
| Failed runs before green | 2 checks, 1 build, about 3 test runs (mostly wrong expectations, new checksums) |
| Tests | 39 pass; native and WebAssembly agree |
| WebAssembly size | 79,486 bytes, about 30,500 gzipped |
| Median step with 2 / 8 / 16 balls | 1.7 / 4.0 / 8.2 microseconds |

No new gaps or bugs in Blood. The tests of fairness found that lower slots were attacked first; fixed.

## 2026-12-29: game server with rooms over WebSockets (Opus 5.6)

| Measure | Value |
|---|---|
| New package `room/`, code / tests | about 850 / 518 lines |
| `server/` with the earlier parts, code / tests | 1,459 / 384 lines |
| Worker's time and tokens | 35 min, 129,000 tokens |
| Failed runs before green | about 17 checks refused (half ownership and tasks, half guessed library names), 0 test assertions |
| Bugs at run time | 1: taking a closed connection out of the poller ended the server |
| Build cold / after a change | 21 to 27 s / 2.5 to 6 s |
| 16 phones in a room (load test on the same machine) | states every 33.3 ms, 95% 33.7; input to state 95% 15.5 ms; 3% of a processor |
| 100,000 broken messages | no crash, 10.5 MB of memory |

Gaps:
- `http.run_tls` can't hand over a WebSocket (answers 501), so TLS ends in about 500 lines of our own.
- `fork` can't take over a linear value: `let p = Poll.open()?; fork { run(move p) }` is refused. A channel for one
  value gets around it.
- A `priv fn Room.f(r: Room)` can't be called as `r.f()` from another file of the same package; a plain `priv fn` can.
- `try` as a `Result` holds one kind of failure only.

Pleasant: ownership checks caught every path that left a connection open; messages mostly name the fix; low memory.
Painful: passing owned connections through state machines, and finding library names.

## 2026-12-29: lobby in the game core (Opus 5.6)

| Measure | Value |
|---|---|
| Blood in `game/`, code / tests | 1,610 / 1,433 lines |
| Worker's time and tokens | 19 min, 164,000 tokens |
| Failed runs before green | 0 builds, 4 test runs (new checksums, wrong expectations, bots too passive) |
| Step with 16 balls, before / now | 8.8 / 10.2 microseconds |
| WebAssembly size | 76,320 bytes, 28,813 gzipped |

No new gaps. The same core now runs in the page and in the server, so the page can forecast what the server will say:
95% of its corrections of the own ball are under 0.1 mm.

## 2026-12-29: the room in the host's phone (Opus 5.6)

| Measure | Value |
|---|---|
| Blood for it, code / tests | 101 / 186 lines: `room/` itself runs in the browser unchanged |
| Worker's time and tokens, JavaScript included | 36 min, 283,000 tokens |
| Failed runs before green | 5 (workspace, exports in helpers, wrong guesses, a placeholder) |
| `room.wasm`, as built / gzip | 381,970 / 132,753 bytes; with `--opt z` 273,205 / 104,834, about 19% slower |
| Same bytes as the native room | over 3,000 turns with junk and a lost phone |

Writing the room without sockets and clocks paid off: server and phone run the same Blood code.
Gaps: `Workspace { members: [".."] }` is refused; an `@export fn` can be called only in a test's own body, not in a
helper; `blood build wasm` says "not found: definition" where `./wasm` works.

## 2026-12-29: minigames, arena shapes, king of the hill (Opus 5.6)

| Measure | Value |
|---|---|
| Blood in `game/`, code / tests, before and now | 1,620 / 1,433 and 2,820 / 2,090 lines |
| Worker's time and tokens | 39 min, 306,000 tokens |
| Before green | about 8 refused checks (half moved fields, half limits of the language), about 12 failed test runs |
| Real bugs the tests found | 1: the hill moved without the option |
| Step with 16 balls: sumo before / now, hill | 10.7 / 11.8, 20.7 microseconds |
| WebAssembly size, before and now | 76,320 and 132,409 bytes, 47,073 gzipped |
| Sumo, old core against new | 120,000 steps, no difference |

Good: packages enforce which side may know which. The simulation can't reach the rules, because the compiler refuses it.
A minigame is a value with functions in its fields; removing one or adding an empty one takes one line outside its files.
Gaps: a `const` struct can't hold a function; `std.hot.try_box_new` refuses a struct with a function field, so a game
keeps its minigame's number and looks it up; `dbg("$k ...")` in a test fails with only "unsupported construct: def_kind".

## 2026-12-29: tools for many minigames (Opus 5.6)

| Measure | Value |
|---|---|
| Blood in `game/`, tests and 561 lines of trial modes included, before and now | about 4,770 and 6,899 lines |
| Worker's time and tokens | 54 min, 316,000 tokens |
| Before green | about 4 rounds of refused checks, about 5 test runs with failures, mostly expected checksums |
| Step with 16 balls, sumo / hill, before and now, on a busy machine | 17 and 20 to 23 / 33 and 39 microseconds |
| `game.wasm`, before and now | 132,409 and 179,171 bytes, 65 kB gzipped |
| Sumo, old core against new | 120,000 steps, no difference |

`std.json` would have added about 100 kB of wasm, so the description of a minigame is written by hand.
Gaps: a value with functions in it can't go into a `std.hot` box; `BLOOD_CPU=-mno-simd128`, needed for wasm, breaks native
tests when it stays set.

## 2026-12-29: models and surfaces of four themes (Opus 5.6)

| Measure | Value |
|---|---|
| Blood, without tests | about 1,950 lines, themes 94 to 189 each |
| Worker's time and tokens, shaders and JavaScript included | 61 min, 232,000 tokens |
| Before green | 7 refused checks, 2 failed test runs; 1 real bug: tubes inside out |
| Download, Wooden toy, gzipped | 23.4 kB built for size, 30.3 kB normal; the mockup's JavaScript 4.4 kB, 3.6 without comments |
| Download, all four, gzipped | 34.2 kB, about 3.5 kB for one more |
| Building the shapes, in Node | 2 ms for 2,450 triangles; mockup 34 to 60 ms for 6,656 |

Not the same thing on both sides: the JavaScript is the mesh builder and one model, the wasm holds every kind of thing, the
surfaces, the text of the shaders and Blood's runtime as well.
Gaps: closures that capture can't be stored (met about 8 times); integers have no `.min` and `.max`; defaults of a struct can't
be functions; `Vec.pop` must be handled where it can't fail.

## 2026-12-29: a row of minigames, each by a fresh worker (Sonnet 5.6)
Each worker got only the guide `game/README.md`. Times, tokens and lines are in `minigame-cost.md`; here what Blood did.

| Minigame | Code / tests | Refused checks | Test runs that failed | Trouble with the language |
|---|---|---|---|---|
| Tag | 235 / 87 | 2 | 3 | a counter was `u32`, not `u16`; a closure can't read `g` while a method borrows it mutably |
| Zombies, first version | 381 / 163 | 2 | 2 | the same borrowing; `a == b ?? c` groups as `(a == b) ?? c` |
| Petanque, first version | 369 / 193 | 1 | 2 | `[1 for ...].len()` refused: the literal has no type |

- Native and WebAssembly gave the same bytes in every long run of every minigame, with many bots and random input. The
  same rules in the phone and in the server never had to be debugged twice.
- Good: errors were clear and named the fix. Sonnet wrote each minigame with one or two refused checks.
- Friction: when one file fails, every test is reported as "refused: same as above", which buries the real message.
- Page and room: a method on a `priv struct` in another file isn't found; a vector of mixed tuples needs a written type;
  there is no `fmt`.
- Size: `game.wasm` went from 179 kB to 260 kB with five more minigames and the page's new needs (90 kB gzipped).

## 2026-12-29: theme Birthday cake (Sonnet 5.6)
293 lines in one file, 4.5 kB more to download, at most 21,156 triangles, 9 minutes of work.

## 2026-12-29: finding a lost tag near the forecast (Sonnet 5.6)
74 lines of code and 27 of tests more. In a recording from the iPhone 8 the tag is found in 105 of 109 pictures (before: 96).
After a gap the forecast was off by 44 px (median) and 81 px (95%) at 640 px width, now by 13 and 45. An upright recording
that wasn't used for tuning got slightly worse: 95% went from 16 to 18 px.

## 2026-12-29: theme Pop-up book (Sonnet 5.6)
433 lines, 7.0 kB more to download, at most 7,200 triangles, about 17 minutes of work. Refused once: an array literal is not a `Vec`.

## 2026-12-29: sounds, computed instead of recorded (Sonnet 5.6)
About 950 lines of Blood with 24 of tests render 23 sounds for six themes and a neutral one; JavaScript hands them to WebAudio.
8 minutes from start to green. 38.6 kB, 17.4 kB gzipped; one theme takes 85 to 160 ms in Node on this machine.
- 2 refused checks: `str` in a `Copy` struct; a temporary passed to a `mut` parameter. One index out of bounds, found by its trap.
- Loudness of the same sound is within 0.9 dB across the themes. Measured only: nobody had listened when this was written.

## 2026-12-29: theme Haunted night (Sonnet 5.6)
462 lines, 6.9 kB more to download, at most 15,200 triangles of the arena, about 14 minutes of work. Refused once: a closure that
is stored can't capture.

## 2026-12-29: game night and teams (Opus 5.6)
Room code only: 1,047 lines more, tests included, 28 fewer. Three refused checks. Points, places, pauses and teams are pure
Blood, so the same code runs in the server and in the host's phone: same bytes over 7,500 turns with lost phones and junk input.
Goals, first step: accepted by the first `check`; the linter objected to true/false parameters.

## 2026-12-29: size so far
17933 lines of Blood and 6251 of tests, against 7434 lines of JavaScript in the page. Gzipped: game 106 kB, room 217 kB (holds the
game as well; loaded only by a phone that hosts), look 53 kB, sound 19 kB.

## 2026-12-29: marbles (Opus 5.6)
330 lines of Blood and 33 of tests in `look/marbles`: 16 kinds, painted once into 128 x 128 dots each (all in 0.4 s in Node on this
machine, one after the other, in the worker). 4.3 kB more to download in look.wasm, 3.5 kB in the page.
- Time for a picture against before, software drawing, Wooden toy, 8 / 16 balls: level 0 +3 / +9%, level 1 +2 / +11%, level 2 +2 / +3%;
  close up with a ball in hand +4 / +8%, +8 / +5%, +10 / +12%. Marbles with blades have a program of their own: software
  works out both sides of every `if`, and with one program level 0 took 17% more. Not measured on a phone.
- Refused: a function as the default of a field, a closure that captures and is stored, `println`. One more round each.
- `@overflow(wrap)` on the noise saved only 0.2 kB; the list of kinds with its defaults written out is the largest piece (3.8 kB
  before packing).

## 2026-12-29: theme Schoolyard (Sonnet 5.6)
473 lines, 6.6 kB more to download, about 9,000 triangles of the arena at most (13,400 corners), about 25 minutes of work.
Refused once: a method that only another branch had yet. Its winding test found faces turned around in a lying stick's end
and in a star-shaped rim.

## 2026-12-29: Ringer (Opus 5.6)
394 lines of Blood and 278 of tests, accepted by the first build, no refused check. One round of failed tests: three mistakes in the tests, and one
older test that took number 9 for a mode that doesn't exist. Native and wasm gave the same numbers at once.

## 2026-12-29: walls and clutter (Opus 5.6)
About 240 lines of Blood in the core and 252 of tests; a few lines in the room and in each theme. All older checksums stayed the same.
- Refused: `println` in a test (once more), and a struct literal in a room test that lacked two new fields: one cause, 16 refused tests.
- The themes were accepted by the first build.

## 2026-12-29: one ring in Hoops, and a switch for the dotted line (Opus 5.6)
About 200 lines of Blood rewritten in the core, 190 of tests, a dozen lines in the room, two shapes in the themes. Nothing was refused, every
build went through at the first try, and native and wasm gave the same numbers. All checksums but those of Hoops, and of the room's
round that plays it, stayed the same. Rounds of 16 bots and 5,040 throws from all sides of 7 arenas run within the usual test time, so numbers
could be tuned with `std.test.fail_msg` as the only output: `println` in tests is still missed.

## 2026-12-29: theme Real world (Opus 5.6)
399 lines and 27 of tests, at most 6,238 triangles of the arena. Refused once: a method on a type of another package has to be a plain
function. Everything else was accepted by the first build; the page's mesh test found small things too close to the edge.

## 2026-12-29: Goals, a floor that falls from the sides and paddles that come out (Opus 5.6)
About 280 lines more and 160 of tests; native and wasm gave the same numbers at once. The checksums of all other minigames stayed the same, but Petanque's, whose rules changed.
- Refused: `println` in a test (for the third time), and then `std.sys.Stdio` without `needs`. To see numbers from a test,
  `std.test.fail_msg` with a string works at once.
- A new number for each side in `memo` needed more room there for all (33 instead of 24): two places, one a plain array length.
- One mistake that the tests of a grid of places found: a ball sent to the goal went past it again and again on long arenas.
## 2026-12-29: headings from the compass, a rotation in the room (Opus 5.6)
100 lines of Blood and 155 of tests in `track/`, a dozen lines and two tests in the room; track.wasm grew by 9 kB (2.6 kB packed).
- Refused four times, all for missing types: float literals in tuples and lists, `.Some(..)` in one branch of an `if`, `??` between two
  options. Each message named the fix. Tests then failed on one wrong expectation.
- Found in passing: `room/check.mjs` and the native test share one checksum, so a new field in the listing changes it once, by hand.

## 2026-12-30: Billiards (Opus 5.6)
735 lines of Blood and 399 of tests, about 100 shared. Native and wasm gave the same numbers at once, and all older checksums stayed the same.
- Refused: calling a function value of type `fn(.., mut [f32]) -> u32` with `mut out` made `out` read-only for the rest of the function
  ("cannot mutate read parameter `out`"), though it is declared `mut`, and the message pointed at an innocent later line. With
  `mut Vec<f32>` in the function's type it works.
- Two tests with the same words in different files are refused, since all share one namespace.
