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

## 2026-12-28 — Answers on game and scope (user)
- **Finding the table**: a tracker for now, preferably shown on the screen of an old phone, because its light helps:
  an earlier try failed on brightness in a dark room. A business-card-sized print is the other form. It must travel
  easily. The phone's motion sensors help the tracking, and the arena stays visible when the tracker is out of frame
  or missed for some frames. No tracker at all, with everybody oriented right, is the ideal; the player placing the
  arena on the table by hand is a fallback.
- **Phones**: mainly Android. One old iPhone "S6" (weak), likely the tracker screen.
- **Controls**: thumb joystick first, plus a short dash. More moves later.
- **Players**: as many as we can handle; bots optional.
- **Round**: just count lives for now. A damage meter as in Smash Bros and richer combat are ideas for later.
- **Hosting**: GitHub Pages, installable as a PWA. Phones connect to each other (P2P). This server also runs a
  dedicated game server, for tests and live metrics. Both ways must be supported.
- **Connecting**: best is the same wifi, or the host phone as hotspot, with a QR for the wifi and the lobby. Otherwise
  a 4-character code, as PeerJS does.
- **Look**: simple neon shapes; aesthetics later.
- The order of work is the orchestrator's call. The user sets up real phones on the server's network for tests.

## 2026-12-28 — Order and technology (orchestrator, open to the user's veto)
- **Tracking demo first, without a game**: tracking is the largest risk, and measuring it on real phones comes first.
- **Two tracking ways, one coordinate system**: Android Chrome with WebXR (ARCore) keeps position when the tracker is
  not seen; the tracker only sets the shared origin. Everywhere else: camera, our tracker detector and the gyroscope.
  The gyroscope covers turning the phone, not moving it, so that way drifts while the tracker is not seen.
- **No WebAssembly SIMD** in what phones load: an iPhone 6s stops at iOS 15, which lacks it.
- **A web page cannot start a hotspot** or read its password: the host turns it on by hand and types the name and
  password once to get the wifi QR.

## 2026-12-28 — Tracking details (orchestrator)
- **Printed tracker is 41 mm** on the 85x55 mm card, not 45: the white edge must be one module wide.
- **Contract readings confirmed**: raw `view` uses gravity when sensors exist; `out[9]` is the error over all measured
  edges; a lost or hand-placed pose never expires (state 2).
- **Camera pictures at 1280x720** where the phone is fast enough: far or tilted trackers are found much more often.

## 2026-12-29 — First real tracking test (user) and what follows
- **Tracking with WebXR on the user's Android phone is good enough to build the game on**: "pretty much dead on",
  stays put when walking around and looking away. Camera mode is good on the tracker, but loses it on fast moves.
- **Tracker codes: only ids 0 and 1** (orchestrator). Mirrored, code 0 was code 3 and code 1 was code 2, so a camera
  picture read upside down was accepted and gave a wrong place. No code may resemble the mirror image of another.
- **The game starts now** (orchestrator), next to the tracking fixes: physics and rules in Blood, one phone with bots
  first, made so that the same code runs on the dedicated server and in a host phone.
- **The platform is solid in the middle** (orchestrator): the drawing lies over the camera picture, so it never hides
  the tracker from the detector.

## 2026-12-29 — Camera mode keeps improving (user)
- **Camera mode uses the motion sensors as far as they help**: the gyroscope (already does), and the accelerometer for
  very small corrections. The user also asks for following details of the room, as Google's AR does.
- Proposed order (orchestrator), after the mirrored-code fix because it touches the same files: 1. the accelerometer
  and the last speed to bridge short losses, up to about 0.3 s; 2. following details on the table around the tracker,
  in Blood. A full map of the room as in ARCore is not planned.

## 2026-12-29 — First playable version (orchestrator, open to the user's veto)
- **The round pauses** when the arena is lost or out of the picture for 2 seconds, or the menu is open, as long as it
  is only against bots. With other people it can't pause.
- **Bots get levels of skill**, easy by default: a scripted player who reacts in 0.25 s won only 4 to 10 of 100
  one-on-one rounds against the first bots.
- **A dash pressed during the countdown is ignored**, in the core and not only in the page.

## 2026-12-29 — After the first real rounds (user)
- **Works on the real phone**: steering while walking around, pause when looking away, going on after a screen lock.
  Feels good already. The dash is "tough to use but fine".
- **A ball that came back is solid and heavy** instead of passing through others: hard to push, but not slower.
- **Turning and braking are snappier**: the push is up to 2 times stronger against the present movement, at 180
  degrees, and less and less down to normal at 0 degrees.
- **There is a jump.**
- Details (orchestrator): the heavy ball pushes others with normal strength, so coming back is a protection and not a
  weapon. A jump clears another ball, steers only a little in the air, and needs the platform under the ball.

## 2026-12-29 — Lobby (user)
- **Waiting happens in the arena**: the balls roll around on the platform with walls around it. Players drop in from
  the sky as they join. The host presses start.
- **Labels over the balls**: the player's name and present lives, small.
- **Skins**: in the lobby every player picks the look of their ball.
- **The host sets the arena's size, for everybody**, so that it fits the table.
- Details (orchestrator): the first player is the host, and the next one takes over when the host leaves. A colour
  belongs to one player at a time, since it tells the balls apart. The tracker's size is shared the same way as the
  arena's. The walls sink at the start. Several games at once are kept apart by a 4-character code.
- **Several phones play first through this server**, then phone to phone with the same messages (orchestrator).

## 2026-12-29 — Working on a shared machine (orchestrator)
- **Heavy jobs take turns**: browser suites, benchmarks, load tests and cold builds run as
  `flock ~/.local/ar-ena.lock nice <command>`. Several workers testing at once had brought the machine to a load of 45
  and made tests fail for no other reason.

## 2026-12-29 — Game rules, details (orchestrator, open to the user's veto)
- **No free place to come back to**: if the platform has become so small that no ball fits beside the others, whoever
  still waits is out, whatever lives are left. Otherwise a round might never end.
- **Bot levels, as measured** with a scripted player who reacts in 0.25 s, one-on-one: wins 73% against easy, 47%
  against medium, 23% against hard. Against three bots: 38, 16 and 5%, where 25% is a fair share.

## 2026-12-29 — Dash and jump buttons (orchestrator, open to the user's veto)
- **Any thumb direction counts in full for a dash.** Before, a thumb moved only a little made the ball dash along its
  movement. Three dots ahead of the ball show the direction; a press up to 0.15 s too early is kept.
- **Neither dash nor jump works in the air**; both buttons dim there.

## 2026-12-29 — Game server, details (orchestrator, open to the user's veto)
- **The host's rights pass on after 5 s** without connection; the place is still kept for 20 s.
- **A game rests while nobody is connected.**
- **With all 32 rooms taken, the one left alone longest closes early**, or connections that come and go could lock
  everybody out.
- **A colour that is taken** becomes the next free one.
- **TLS ends in our own front** (`server/front.blood`), since Blood's `http` can't open WebSockets over TLS.

## 2026-12-29 — Playing together on the page (orchestrator, open to the user's veto)
- **All balls are forecast alike**, the others with their last known joystick. Shown at their last known state instead,
  they would be 5 to 18 mm away from where hits happen.
- **Falls, lives and results come only from the server**; hits, dashes, jumps and landings from the forecast, so that
  they are seen at once.
- **After a round** everybody drops back into the lobby by itself after 5 s; the result stays readable for 17 s, and
  the host's button says "Again" as long.
- **New rooms start with no bots and 3 lives.** Playing against bots works without the server as before.
- **Lobby walls are soft**: a ball bounces back with half its speed. Falling in the lobby is impossible.

## 2026-12-29 — First shared game (user)
- **Playing together through the server works** on two real phones and with a bot: "a very nice base".
- **Next: phone to phone** (orchestrator): the room runs in the host's phone, with the same messages over WebRTC.

## 2026-12-29 — Meeting service (user)
- **The 4-character code goes through PeerJS's free public service.** It only brings the phones together; the game
  runs directly between them. The service sees the phones' internet addresses.
- Details (orchestrator): nothing else is sent there, no names. The room's id there is the code with a prefix of our
  own. Without internet, phones join by QR code. If the service is down, QR codes and the server still work.

## 2026-12-29 — Game modes and arena shape (user)
- **King of the hill comes first**; the moving hill is to be tried, though it "might be a bit tough if there isnt a
  whole lot of space". All ideas and their order: `docs/game-modes.md`.
- **The host sets the arena's length and width**, so that it reaches the end of any table; modes adapt to it.
- Details (orchestrator): corners are round or square, chosen by the host; equal sides with round corners give today's
  disc. The length lies along the tracker's upright axis. Balls are sized by the shorter side, so a longer table means
  more room and not bigger balls.
- King of the hill (orchestrator, open to the user's veto): a raised platform that needs a jump; standing on it alone
  scores, with two or more on it nobody does. Falling costs time and no lives. The hill can move, the host chooses.

## 2026-12-29 — Engine and game are two sides (user)
- **"id like for this project to be build into a 'engine' side and a 'game' side. this is a prototype, i'd like to reuse
  in the future for other projects with different games, where only the gameplay rules and assets changes, but keeping
  all the stuff for AR, multiplayer etc"**
- Details (orchestrator): `docs/architecture.md`. One repository for now. The engine never names anything of a game.
  The files move once the work running today is merged; until then new code already keeps to the boundary.

## 2026-12-29 — Minigames are separate (user)
- **"have the minigames separate in this project too, i expect to add more , delete some, change some in fast
  iterations"**. The rules for it: `docs/architecture.md`, "Minigames are separate from each other".

## 2026-12-29 — Looks and themes (user)
- **A pass on the visuals comes now**: "if we can build skins/themes and incorporate it, even better! not all game have
  to have the same base skin". The neon look is one theme among others from here on.
- Details (orchestrator): a theme is chosen per minigame, with a default of its own, and the host can change it. A
  player's colour and pattern stay the same in every theme, since they tell the balls apart. A theme is a folder of its
  own like a minigame: colours, materials, light, small effects, letters, later sounds. Which themes: after the user has
  seen pictures.

## 2026-12-29 — Around the minigames (user: "all good!")
- **Game night**: several minigames in a row, points from each, a winner at the end. The host picks the next one or
  leaves it to chance. A single game stays possible.
- **Teams** are built once in the shared part; any minigame can use them.
- **Sound**: every theme brings its own, played on every phone, with a mute button.
- Each minigame says which controls it needs; a picture and a sentence explain it before it starts; phones share their
  places around the table; bots wherever they make sense, so that one can play alone.

## 2026-12-29 — Whole screen (user)
- "i wasnt able to go into fullscreen in safari. and the top bar ui in android clashes with the phone top bar (is it
  possible to remove the elements, i still see the time, the batterry, notifs, etc)". Wanted: nothing but the game on the
  screen where the phone allows it, and never an own button under the phone's bar.

## 2026-12-29 — iPhone sideways, tested (user)
- "iphone landscape works now, both ways. it is very stable , more than expected"; "it offsets really only noticeably at
  the end moving fast, rest is quite good". Following details of the table is still not built; it stays planned.

## 2026-12-29 — Themes, first look (user)
- "I really like them !" All eight stay for now; which come first is still open.
- "there is a sizing issue in some of them, the arena could be bigger or smaller balls or both (like the tag or zombie is
  way way too cramped)".
- "remove the figurines from the sumo set".
- "the petanque should be longer with smaller balls, but it might be mainly gameplay decisions".
- "any reason why these models arent written in blood ?" No good one: the pictures were a quick trial in JavaScript. When
  the themes are built for the game, shapes and calculated surfaces are written in Blood; JavaScript only hands them to
  WebGL, and shaders stay GLSL.

## 2026-12-29 — Codes, installing, whole screen: as built
- Codes go through PeerJS's free service, in its own message format and without its library. It sees each phone's internet
  address, the code and the addresses in the wifi; no names. No STUN: both phones must be in the same wifi or hotspot.
- In AR on Android the phone's bar can't be hidden (Chrome keeps it while a page uses the AR camera), so the page keeps
  clear of it. On the iPhone, "Add to Home Screen" is the way to a whole screen.
- The start page shows a version. An installed page takes a new version only as a whole, never during a game.
- GitHub Pages: the workflow is there and starts only by hand. On the free plan it needs a public repository; the user
  hasn't decided.

## 2026-12-29 — Go for all themes and minigames (user)
- "go with blood as much as possible since this is a blood experiment, you can start building the themes and all the
  minigames we talked about, ill leave you to it for a while, get the groundwork you need then calculate how long it takes
  to add a minigame i expect in the future to add more and more!"
- So (orchestrator): groundwork first, then one fresh worker for each minigame, who gets only the guide. Time, tokens, lines and
  lines outside its own files are written down for each one, in `docs/minigame-cost.md`.
- While the user is away the orchestrator decides small things and lists them for the user. Not without the user: publishing
  on GitHub Pages, new outside services.
- Themes: all eight, Volcano, Wooden toy (without figurines) and Neon first. Each minigame has a default theme, the host may
  pick another. Balls, names, own ring and arrow stay the same everywhere.
- Order of the themes, changed by the user: "i prefer you work on the garden theme for petanque minigame instead of the
  volcano, its my least favority i think. also i really like the ice stadium if you can do it !" So first: Wooden toy, Neon,
  Garden, Ice stadium. Volcano comes last, if at all; king of the hill gets Neon until then.

## 2026-12-29 — Small decisions while the user was away (orchestrator; open to change)
- Zombies: whoever falls comes back as a zombie, so falling is no way to hide. Between equal scores the one who stayed uncaught
  longer wins.
- Petanque: 6 ends, thrown from alternating sides, 7 points win; after a shared lead up to two more ends, then the ball
  closest to the target decides. One throws from behind a line, standing over the court is allowed.
- Hoops: 60 s, three moving rings worth 1, 3 and 5 points; one can play alone.
- Goals begins with 2 players and the phone as paddle, with the thumb as the other option; 3 to 5 sides follow after the
  user has tried it.
- Goals, for 2 so far: 5 lives, a second ball after 15 s and a third after 30 s, balls get faster; from 40 s on the paddles
  get shorter, so that a round ends after about 1 to 1.5 minutes.
- The live version gets petanque and goals only once the page can draw and steer them.

## 2026-12-29 — Game night, first rules (orchestrator; open to change)
- 2 to 10 minigames in a row, listed by the host or drawn. With n players the winner of each gets n points, the others n less
  the players placed above them, equal places the same. Without a winner the best get n - 1. A team's members get the same.
- Whoever comes late gets no points for what is over; whoever loses the connection keeps points and place.
- Most points win the night; between equals who won more minigames, else they share it.
- 8 s between two minigames, or at once when the host says so. Minigames that don't fit the number of players are left out.
- The themed drawing goes live only when it is fast enough for weak phones: on the test machine it made 6 to 8 pictures a
  second where the plain one made 60.
- In the look Ice, which is the ice stadium, the stadium's sounds play (whistle, crowd). The plain ice sounds stay in the list.

## 2026-12-29 — First try of petanque, goals and themes on the phone (user)
- Speed: "it felt fine in all of them reaslly". No more work on the speed of the themes for now.
- Goals: the phone as paddle "feels fine, a bit odd". The balls stay on the bot's side, because of the bump and too weak hits.
  Wanted: hitting hard as a skill: press the button exactly when the ball touches the paddle; the further off the moment, the
  weaker, "but with a minimum".
- Sounds: "all sounds are annoying, and unecessary". Only the 3-2-1 countdown stays; they would come from every phone at once.
- Throwing (all games with it): the ball one sees at the bottom is exactly the one that is launched, not one from above the
  phone. A short dotted line shows the first part of its way, by direction and power. The power rises to full in 1 s and falls
  back to zero in 1 s; then the ball shakes: missed, press again. So a throw can be called off.
- Walls around the outside as an option in some games, and clutter as an option to make it harder (tag, crown, zombies).
- Size: x and y, independent of each other (length needn't be the longer one), to fit any table. A third control "scale" for
  balls, hoops, decoration and so on that leaves x and y alone. They stay as set over all minigames, so the table is set up once.
- The sliders for size and scale belong at the bottom of the screen: at the top they hide the arena.

## 2026-12-29 — Marbles (user)
- "id like the game to be more marble themed ! the ball hould be marble like they looked like in the 90s with different skins.
  it should still be efficient to render though." So the balls become glass marbles of the 90s, in all themes, with several
  kinds as skins; the colour still tells the players apart.
- A theme "Schoolyard" with a chalk circle: yes. A real marble game, Ringer: yes.
- Ringer, first rules (orchestrator; open to change): 13 small marbles in a cross in the chalk circle, theme Schoolyard, 2 to
  6 players in turns. One shoots from the edge with a larger marble, low and rolling, with the usual power button and dotted
  line. What leaves the circle is won; who won something and whose shooter stayed inside shoots again. Most marbles win.
  A short time limit for each turn. Built once the new throwing is in, since it uses the same aiming.

## 2026-12-29 — Review of schoolyard and marbles (user)
- Marbles: 5 of 5 for all 16 kinds, "i love it, especially the first one its so nostalgic". All of them are skins for players.
- Schoolyard: "very nice, but chalk feels more like paint, its almost glowy". So real chalk: dull, dusty, broken by the grain.
- Decoration around the arena: "too much clutter around the arena, or its too 'organized' and spaced equally maybe"; in the
  dark it "looks out of place". For all arenas: they "should feel part of the world (AR) the clutter around migth help, but
  right now its too organized and sterille". So less of it, scattered as by chance, and lying truly on the table.
- Throwing and Goals: they will say after playing.

## 2026-12-29 — Testing (user)
- "why are you testing the minigames and gameplay like this, feels way too much? this part should be me testing, you test the
  base of the game, blood is made to be tested fast".
- So: rules, bots, scores and physics are tested in Blood, in seconds. Before a release `web/test/base.sh`: server and rooms,
  phone to phone, every minigame opens in its theme. The user judges how minigames play and feel. No whole rounds in the
  browser as a routine; a browser suite only for work on the very thing it covers.
- Marbles, sizes, decoration and Ringer go live as each is ready, not all at once.

## 2026-12-29 — After playing Ringer, Hoops and the new arenas (user)
- Throwing speed and the Hit button: good. Length of a round of Ringer: good.
- Ringer is "a bit too easy with the dotted lines": the line becomes an option there, off by default. In Hoops it is fine.
- Hoops: "hard to see the distance". One hoop for everyone, and no arena under it.
- Do the arenas feel like part of the table: "meh kinda". Try a theme without an arena, "Real world": balls directly on the
  table, only obstacles and ornaments around. Something hides the middle where the marker is: a scoreboard, "having the score in
  the middle would be cool".
- Orchestrator, open to change: the scoreboard lies flat, so balls roll over it and every minigame stays as it is; it turns its
  writing to whoever looks. The edge is a thin line on the table, and who crosses it rolls on over the table and fades.

## 2026-12-29 — Petanque, rotation, compass, Goals (user)
- Petanque: no switching of sides, always throw from the same one.
- Size panel: a rotation too. All of these options (x, y, scale, rotation) apply to everyone.
- Without a marker: use the phones' compass, if it helps, so that everyone sees the arena from their own side and all agree;
  each still places it by hand. "It's fun that everyone sees their own pov but it all syncs up."
- Goals is "boring": the floor must slope towards the goals in its width too, not only its length, since balls too often just
  bounce around slowly. A paddle should be able to come out of its goal: balls are "often just out of reach barely".
- Compass, agreed: used once, when the arena is placed by hand, and never after, so nothing drifts. Everybody puts the arena on
  about the same spot; with each phone's place relative to it that gives everybody's place, roughly, which is enough. Two fingers
  twist the arena for oneself, the rotation in the size panel turns it for everyone. A marker in view takes over.

## 2026-12-30 — After a game of three (user)
- Played with three: "it worked super well". The game between phones without the server (p2p) is what they try next.
- Tag, zombies and crown have the walls on by default: "its weird to respawn". The host can still take them away. Hot bomb and
  king of the hill too, asked and agreed the same day.

## 2026-12-30 — Billiards (user)
- "add a minigame for a kind of billiard game!" The rest is the orchestrator's first proposal, open to change after playing:
  2 to 6 players in turns, alone with bots. A long table, a cushion all around, six pockets. The white marble lies on the table;
  one walks around it and aims by looking over it, like with a real cue; the usual power button, with a cue that draws back as
  the power rises. Nine coloured marbles give 1 point, the black one 3. Who pots something goes on, three shots in a row at
  most. The white one in a pocket costs a point and comes back to its place. The dotted line is the option "Aim line", off at first.
- Its own theme "Billiard table": green cloth, wooden rails, brass at the pockets; other minigames can use it too.

## 2026-12-30 — After playing billiards: pockets, real pool, sizes (user)
- "The pockets (holes) are not at the right place, they should be offset into the rim (look at an image)."
- Variants beside today's game, which "is good at more than 2": the real game of pool (8-ball) and snooker, "nice with duo or teams".
- **Sizes, for all games**: "the size setup is for setting up the play area, but minigames can (and should) have their own size based
  on the game (for example pool is squared but sumo is round, UNLESS they are overriden when selected they should play to their own
  dimmension". This changes "x and y stay as set over all minigames": they stay, but as the play area, not as every arena's shape.
  - How (orchestrator, open to change): X and Y are the free place on the table, set once for all minigames. A minigame has its own
    proportions and corners and lies in the middle of that place as large as it fits, turned by 90° if it fits better so. "Round"
    and "Square" are the override: for this minigame only, the arena fills the whole place with such corners; "Own shape" takes
    that back. Everybody sees the same, as before.
- Billiards, answers: full power is good as it is. Aiming by walking around the table is "actually fun haha bit tiring but thats the
  point! the game is part of the world": so it stays, no shortcut for it in AR. 8-ball and snooker: yes; the points game stays for
  evenings with 3, 4 or 5 players.
- Rules of 8-ball and snooker (user): "do the official rules". So WPA for 8-ball and WPBSA for snooker, fouls included; what an app
  can't have (a foot off the floor, touching a ball by hand) is left out and listed in `docs/game-modes.md`. The points game keeps its own.
- 8-ball, after playing: solids and stripes are easy to tell apart, the break is strong enough, the proposed pocket "seems good".
  Wanted: "an option to not call/mark the pocket in the game options". On at first (official rules); off, no pocket is marked or
  called: every pot of one's own marbles counts, and the black one may go into any pocket (orchestrator).

## 2026-12-30 — Published on GitHub Pages (user)
- "deploy it on gh pages, as a pwa downloadable, so that i can play with friends today. i'll make ar-ena repo public". Before
  that the whole history was searched for addresses, keys, private names and pictures: nothing found.
- A release goes there by changing `.github/published` on `main`, not with every push (orchestrator).
