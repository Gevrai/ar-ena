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
| Lines of Blood in the game | 0 |
| Lines of other code in the game | 0 |
| Compiler or library bugs met | 0 |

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
