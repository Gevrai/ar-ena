# Decisions

The shared record of this project, for everybody who works on it. Newest last. One entry per decision: what, why, who
decided. Never delete an entry; write a new one that replaces it.

## 2026-12-28 — Start (user)
- **ar-ena**: Augmented reality arena game played multiplayer in the middle of a table

## 2026-12-28 — First game and technology (user)
- **MVP**: one simple sumo game. Each player is a ball, pushes the others out of the arena, last one standing wins.
  More minigames maybe later.
- **Seen through the phone camera**, 3D AR, on a simple fullscreen web page. Everybody around the table is in the same
  game. How the phones find the table (printed tracker or other) is still open.
- **Blood** (https://github.com/anomalyco/blood) for as much as possible. Agents read its skill before writing Blood:
  `~/.blood/default/share/skill/SKILL.md`.
- **Report on Blood** kept while working, with metrics, because Blood is an experiment for the user:
  `docs/blood-report.md`. Every worker that writes Blood reports its numbers for it.
- **Opus 5.6 is allowed for workers** on medium and harder tasks. Extends the model rule in `CLAUDE.md`.
