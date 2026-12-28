# ar-ena: Augmented reality arena game played multiplayer in the middle of a table

Read `docs/decisions.md` first. Record every decision of the user there, short, right after it is made.

## Ways of working
- The orchestrator (the agent the user talks to, Opus) plans, briefs, reviews and reports. It doesn't implement.
- Workers implement, on the cheapest model that does the job right: haiku for mechanical work, sonnet for features,
  sonnet at high effort for new subsystems and hard bugs. Independent work in parallel, each in its own git worktree.
- Start a fresh worker for a new topic: long histories are re-read on every step and cost the most tokens.
- A brief has: goal and acceptance criteria, files owned, relevant decisions, report of 15 lines or fewer.
- Workers don't push, don't spawn workers, and stop when they meet a design question.
- The user's own requests go before background work.
- The orchestrator commits and pushes `main` to `origin` after each verified step. Never force-push.

## Talking with the user
- Short and plain; they often read on a phone. Questions in text stay in the conversation.
- Things to look at, listen to or compare go to Atelier: `atelier help`, then
  `atelier review new ar-ena <folder>`; give the user the link. Their answers and voice messages arrive in the
  conversation marked [Atelier]; transcripts can hold mistakes.

## Where this runs
- One machine shared with other projects: don't touch their files, sessions or processes.
- One heavy build at a time, at low priority (`nice`). No big files in `/tmp`.
- The Claude usage limits are shared by all projects.

## Rules
- No personal information, tokens, logins or addresses in the repository or in requests to outside services.
- Free assets only (CC0 or clearly permissive); record source and licence.
- Few dependencies, pinned. Tests only for what is easy to break and expensive to notice.
