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
| Lines of Blood in the project (code / tests) | 316 / 232 |
| Lines of other code (shell, HTML, JavaScript) | 735, of which 339 smoke test |
| Compiler or library bugs met | 0 (3 gaps, below) |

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
