# 66 — Loading screens: the curtain over every scene handoff

<!-- doc-followups-baseline: 1 -->

> **Status 2026-10-28: built, concept A (owner's pick, 2026-10-28).** First
> landed as #1172 and reverted in #1174: build-sites run 40656350368 had 47
> e2e failures, because the curtain took pointer input and stayed down over a
> Colosseum that resumes a bout inside its create. Re-landed with §6. The
> keyboard and controller walk of every state of the curtain was done in
> specs on 2026-11-18 (§2, "Input"); it found that Tab left the stall's
> buttons and that focus was never handed back, and both are fixed.
> Owner request, 2026-10-28: moving between town maps and rooms, entering a
> dungeon or a floor, or any other handoff that waits on assets or the
> network shows a real loading screen, never a frozen or blank one. That
> means a fade and a location title card, with progress if loading takes
> more than ~500 ms, "slow connection" copy tied to the connection-health
> signal, and a time limit plus retry as the boot has. It has to meet the
> owner's art bar (memory `feedback-pmd-map-art-bar`, doc 42 §13), and the
> concept is approved **before** it is built.
>
> One curtain, one rule for every handoff, and the test that holds it. It is
> drawn as the floor card the dungeon already shipped (black, title, gold
> floor line), extended to every place: concept A of §5, which the owner
> picked over B and C.

## §1 The model

There is **one curtain**: `SceneLoadingService` (state) and
`SceneLoadingCurtainComponent` (view, the last child of the design-space
overlay, so it covers the incoming scene's HUD too).

- **Down** at every handoff. `BaseScene.transitionTo`, `transitionToKey`,
  `transitionToLazy` and `restartVisit` are the only ways a scene hands off
  (§4). `transitionToLazy` puts it down BEFORE the scene's code chunk is
  fetched, because on a slow connection that fetch is the wait.
- **Up** when the scene that was asked for is ready, which is when its
  `onCreate` has settled (`BaseScene.create`). The dungeon builds floors
  inside one scene, so it lifts the curtain itself, once per floor, when the
  floor is staged (`revealFloor`, through `DungeonFloorEntryService`).
- **One visit at a time.** Each `begin` gets a visit number. A late arrival,
  a progress report or a reveal for an older visit does nothing, so a scene
  left half-built cannot lift the curtain over the next one.
- A handoff Phaser refuses (the target is already running, or this scene is
  already leaving) takes its curtain back up, unless the target is still
  building and will lift it itself.

## §2 What it shows, and when (`BALANCE.sceneLoading`)

| From | Shows |
|---|---|
| 0 ms | Black. The place's name for a place (`LOADING_PLACE_KEYS`, a Friend Area by its own name). Dungeon name and gold "B3F" for a floor. Plain black for a screen that is not a place (menu, quiz, beach, a rebuilt room). |
| `indicatorAfterMs` 500 | The status line "Loading…", and a gold progress bar when the scene's loader can count files. It counts every batch of the visit, so the bar does not restart. |
| `slowAfterMs` 5 s, or health `slow` | "The connection is slow. Still loading…" |
| health `offline` | "No connection. Waiting for it to come back…", at once. |
| the build threw | "This is taking too long." with **Try again** and **Main menu**. |
| `timeLimitMs` 30 s | The curtain comes up if there is a picture under it (§6): a scene that has begun its create keeps the screen, and a door whose chunk never landed is given up, with the player still where they were. With no picture there yet, "This is taking too long." with **Try again** and **Main menu**. |

- **The hold.** A place's name stays up at least `placeTitleHoldMs` (600 ms)
  and a floor's at least `floorCardHoldMs` (900 ms), so a cached door reads as
  a card rather than a flash of text. The load counts toward the hold, never
  adds to it. The fade off is `fadeInMs` (80 ms under reduced motion).
- **Try again** restarts the target with the data it was asked for, the way
  walking through the door would. A lazily loaded scene fetches its chunk
  again. The dungeon has no Try again: its create starts a run, and a second
  start is not a retry. Its way out is the main menu, where Play resumes the
  run.
- **No language pack.** The quiz cannot be read without one, so it waits for
  it under this card (`LanguagePackService.ready()`, PMD-ONLINE-HZ), and the
  card offers Try again each time it does not come. Its words are then the
  boot notice's, which `index.html` carries, in the player's language. There
  is no such row for Main menu, so that button is left out.
- **Main menu** sends whichever scene is live to the main menu, the same
  recovery the tutorial-skip failure uses.
- **The time limit** is above `spriteRequestTimeoutMs` (20 s). One sprite that
  times out and falls back never reads as a stalled scene.
- **Input.** The stall's buttons take focus as they appear. Keyboard: Tab,
  Enter or Space. Pad: D-pad left and right, then A. Mouse and touch: click.
  While the curtain is down over a dungeon floor the floor takes no input,
  as before.
- **Focus, state by state** (walked by keyboard and pad in
  `scene-loading-curtain.component.spec.ts`, 2026-11-18, against a tab stop
  on each side of the curtain):
  - *Loading, slow, offline:* the curtain takes no focus and has no tab
    stop, so focus stays where it was. That is §6's rule for the keyboard: a
    scene ready under the curtain keeps its input. The pad does nothing.
  - *Stalled* (the build threw): focus lands on the first action, Try again,
    or Main menu where it is the only one (the dungeon). The ring is
    `libGameBtn`'s gold inset `:focus` ring, on black. Tab and Shift+Tab
    wrap between the buttons and never reach the HUD under the curtain or
    the canvas siblings after it (`cdkTrapFocus` on the row). Enter and
    Space press the focused button, and the game's key capture leaves both
    keys to it (`domOwnsKey`). The D-pad steps along the row, and A presses
    the focused button. After a click has put focus under the curtain
    (pointer input still passes through, §6), A presses nothing and the
    D-pad brings focus back to the row.
  - *Afterwards:* when the buttons go (Try again starts the new visit, Main
    menu clears, or the time limit lifts the curtain), focus goes back to
    whatever had it before they appeared. A second failure takes it again.
  - Found and fixed in that walk: Tab and Shift+Tab used to leave the row
    into the scene under the curtain, and focus fell to the page body when
    the buttons went.
- **Screen readers.** The status line is the one live region. On a town
  place it names the place, and on a floor the message log already
  announces the card (FLOOR_CARD), so the title is `aria-hidden` there.

## §3 Connection health

`CONNECTION_HEALTH` (`core/services/scene/connection-health.ts`) is a token
for `Signal<'good' | 'slow' | 'offline'>`. Its default follows ngx-ui's
`ConnectionHealthService`, the connection-health work that landed on
2026-10-28 (the same measured signal as the connection banner: `slow` is
slow, `unreachable` is offline). It joins that with what the browser
volunteers, `navigator.onLine` and the Network Information API's
`effectiveType` (`slow-2g` and `2g` count as slow), and whichever is worse
wins. A spec hands the curtain any health it likes through the token.

## §4 Every path (the PR's list)

`scene-loading-paths.spec.ts` is the list. `HANDOFFS` names every handoff
call by file with its routes, and a source scan fails the moment a file
gains or loses one without the list saying so. `UNCURTAINED` names every
bare Phaser `scene.start` / `restart` / `transition` / `switch` / `run` /
`launch`, and why it does not take the curtain:

- boot → preloader (the splash is up);
- the preloader's two exits (it IS the loading screen);
- the title screen (`OWN_ENTRANCE`: it fades up out of the intro's white
  wash);
- the developer map browser and story-dev re-runs;
- the three three.js views, whose hosts show their own loading state.

The behavior half of the same spec runs a real `BaseScene`. It checks that
a handoff puts the curtain down, titled, that the target lifts it only once
its create settles, that a throw offers Retry at once, that a rebuilt room is
a plain curtain, that the dungeon lifts its own, and that a refused handoff
takes it back up.

Routes covered (from the spec):

- the main menu's Play;
- every road between the square, the Landing, the Guild Grounds and the Plot;
- the café, the Colosseum, the Stadium and the quiz tent;
- the plot's house and Friend Areas, and back;
- every way into a dungeon (the gate, a dojo bout, a spar, the tutorial)
  and every way out;
- each floor by the stairs;
- the café's three rebuilds and the plot's restage for a visited camp;
- the party Follow from any town map or the Stadium.

**Known gaps, not covered here:**

- **Waits before the door.** The square's gate collects party mission offers
  (up to `partyMissionPlanWaitMs`, 6 s), and a rescue claim reads
  `rescue.listMine()` (and `listOpen()` for a lapsed claim) over HTTP, both
  on the live square before the handoff. The curtain stays up for neither:
  it would cover the story-choice box the party starter answers right after
  the offers come in. Instead the square shows a small "Gathering the
  party…" line (`story.hub.party_missions.gathering`) in its top-left
  corner: `GatheringLineService.during` holds it over each wait, it appears
  only once a wait has lasted the curtain's `indicatorAfterMs` (500 ms), it
  goes when the last wait settles, and `changeScene` (the handoff starting)
  and the square's shutdown take it down at once. `GatheringLineComponent`
  keeps one `role="status"` region in the page, empty when the line is down,
  so a screen reader hears the words once as they arrive. A starter who
  carries a rescue claim AND waits on members gets the line twice when the
  two waits each run long, once per wait.
  The same corner says "Checking on your team's rescue…"
  (`story.hub.sos.checking`, owner 2026-12-30) while an arrival, a reload's
  included, asks the board whether a team awaiting rescue was brought home
  (`during(work, 'rescue')`), once that has lasted `rescueCheckAfterMs`
  (1 s). One line is up at a time: the one that came up first stays until its
  wait settles. A screen reader hears this one once a visit; a later showing
  in the same visit is drawn only.
- **Pop-in after the card lifts: closed for the Stadium (2026-12-19).** The
  Stadium draws its room synchronously and loads its cast a sheet at a time,
  so the curtain used to lift before the cast arrived. Its `onCreate` now
  settles once the cast has (`castSettledWithin`), bounded by
  `BALANCE.stadiumCastWaitMs` (8 s): a sheet that 404s is skipped at once,
  and one that never answers lifts the curtain at the bound, with that
  dancer walking on late (`club-cast-ready.spec.ts`).

## §5 The look: concepts for the owner

All three use the shipped game font, `--pmd-gold` and the menu frame. None
adds new painted art.

- **A — the floor card everywhere. CHOSEN (owner, 2026-10-28), built.**
  Black, the place's name centered in white, a dungeon's floor in gold under
  it: today's floor card, now on every door. The status line and a thin
  gold-framed bar appear under it after half a second. Closest to the PMD
  games, where a transition is a fade through black and a dungeon floor is
  white text on black. No art risk. Going in, a road fades its map out
  before the handoff, and a door (the café, the Colosseum, the Stadium, the
  house, a Friend Area) fades the curtain on over the room for
  `coverMs` (200 ms, 80 under reduced motion) while the room's code chunk
  downloads, so the door costs no more than the larger of the two.
- **B — a PMD nameplate.** Fade through black, then the place's name in a
  menu-framed nameplate (the dialog 9-slice) at top-left, over a dimmed still
  of where you are going. It is the most "location card" of the three. It
  composes a painting with UI chrome, which is exactly where the art bar
  bites, and every map needs a still.
- **C — A, with the leader walking.** A's card, plus the player's own leader
  walking in place under the title as the activity cue, instead of the bar.
  The bar stays only for the stalled state. It is charming and uses only
  sprites already loaded. It needs the leader's sheet before the target's
  load, which it always has.

The recommendation was **A**, with C's walking leader as an optional
follow-up, because A is the PMD idiom and already lives in the game. The owner
answered "A".

## §6 Never in the way (after the #1172 revert)

#1172 assumed a scene is ready when its `onCreate` settles. The Colosseum
broke that assumption: on a reload into a sealed bout, `onCreate` awaits
`sync()`, which plays the whole bout. The curtain therefore stayed down over
a playable arena, and because it took pointer input, every click on the HUD
under it failed (`colosseum-reload`: "click on colosseum-speed-3 blocked by
<div class='curtain covering'>"). Four rules now hold, each with a spec:

- **It takes no pointer input.** `.curtain` is `pointer-events: none` in
  every state (covering, loading, lifting); only the stall's buttons take a
  click (`scene-loading-curtain.component.spec.ts`).
- **The time limit lifts it off a picture, never off black.** At
  `timeLimitMs` a scene that has begun `create` (`markCreated`) gets the
  screen, whatever its create is still doing. A handoff that never landed is
  cleared, and a door whose chunk arrives after that does not fire. Two
  scenes have nothing to show, and keep the card, stalled, with Try again and
  Main menu: one whose own camera is still shut (a town map holds it at alpha
  0 until it is staged), and one that has begun (`markStarted`) but is still
  in its preload, since the scene it took over from is stopped by then. Both
  used to lift onto a black picture under a live HUD, with no error anywhere
  (in-game reports 2026-12-29). A late arrival still lifts the card by itself.
- **The square does not wait for its painting until the card asks.** The
  square has a plain map to stand on, so its contract has 10 s to answer
  (`squareV5AnswerLimitMs`), and its painting and houses may go 10 s without
  one byte heard (`squareV5QuietLimitMs`). Then the plain map loads, and the
  next entry asks for the painting again. Silence is what is bounded, never the
  whole download. Measured on an emulated phone, 2027-01-01
  (`scripts/measure-square-painting.cjs`, the slowest of two to five runs):

  | Link | Painting whole after | Longest silence |
  |---|---|---|
  | slow 4G (1,440 kbit/s, 563 ms) | 1.6 s | 0.6 s |
  | 3G (400 kbit/s, 2 s) | 3.9 s | 2.1 s |
  | 200 kbit/s, 2 s | 5.8 s | 2.1 s |
  | 100 kbit/s, 2.5 s | 18.2 s | 3.3 s |

  A painting that never answers used to hold the card until its 30 s limit.
  The plain map is up after 13 s now (`scripts/probe-black-town.cjs`).

  These files carry no 20 s request bound (`fileTimeoutMs`) beside the limit
  on silence: it cut off a painting that was still arriving, and Phaser asked
  for it again from its first byte, three times over. The plain map has the
  same limit on silence. When it goes silent too, the walkable stand-in is
  drawn in its place.
- **A scene that leaves before arriving takes its own curtain with it**
  (`abandonVisit` at shutdown), even when it leaves by a bare
  `scene.start`. A `restartVisit` rebuild keeps the curtain it put down.
- **A scene that does long work in its create lifts the curtain at its own
  ready point.** The Colosseum lifts at `hud.setStage('ready')`, before
  `sync()`.
- **A loop that stopped always has a way out.** Phaser's loop ends for good on
  a throw inside its own frame (`game-loop-watch.ts`). A card that is down, or
  is put down later, stalls with "The game stopped responding. Reload to keep
  playing." and Reload. With no card down the picture just froze, and there was
  nothing to press (PMD-ONLINE-CP, a phone in the square), so the same card
  fades on over it (`raiseStoppedLoopCard`, the shell). An open dialog or full
  view still works and may hold words being typed, so the card waits for it to
  close. A story box held open for its next line is closed for it once read.
  A loop that steps again takes that card away.
- **A failed build still clears.** Try again and Main menu are offered,
  and the time limit stays armed behind them. A town map whose JSON never
  came is a failed build too (`onDistrictUnavailable`).
- **Nothing opens under the curtain.** The square's entry flow (the
  expedition board, gifts, story) waits on `whenClear` before it opens
  anything. The board is `disableClose`, so one that came up while the
  square was still behind the card held the walker's input before the
  player had seen the square. In CI run 40824308230 the e2e step
  zosma-party "A leaves the run and reappears in the square" timed out on
  "the walker never got its input back". `scene-loading-paths.spec.ts`
  drives leaving a run through each of its exits (arrival, time limit,
  failure, Try again, a refused handoff, the party Follow) and asserts the
  input comes back.

After the card, `black-picture-watch.ts` (the shell) is the last resort for a
town map that is up, free to walk and still black, whatever the cause: it
opens a camera left shut, builds the graphics again once, and then shows the
render-failure page. `scripts/probe-black-town.cjs` drives each known way
there on an emulated phone.

**What the next black-screen report tells us.** The in-game bug report carries
two extra rows in its error list (`picture-facts.ts`). Read them in this order:

| Row and words | What it means |
|---|---|
| `state/picture`: `curtain … stalled`, and `state/player`: `waiting 1: <file>` | A file was asked for and never came. The file is named. |
| `state/picture`: `context LOST` | The browser took the graphics and did not give them back. |
| `state/picture`: `loop 0 in 250 ms` | Phaser's loop stopped. The throw that stopped it is an error row above, unless it was judged not the game's own (an extension's script): the Sentry report `game-loop-stopped` names it either way, in its `error` tag, with `error_before_ms` (a throw that ended the loop is at most about a second old) and the stack. |
| `state/picture`: `camera 0` or `fade 1`, with `curtain up` | The map was ready and its camera was left shut. |
| `state/picture`: `picture BLACK` with the camera open | The GPU dropped the draws or the textures. `webgl` and `max` name the chip and its limits. |
| `state/player`: `no answer N: <files>` | Requests a blocker or a dropped link ate, newest first. |

`state/player` also names the leader by dex number and coat, and the last
story beat seen.

## §7 Open items

- none (proposed as a fleet ticket by job 10667) Pop-in after the card lifts
  (§4, known gaps): the Stadium (`club.scene.ts`) draws its room in a
  synchronous `onCreate` and spawns its cast after, so the curtain lifts
  before the cast arrives. The Stadium should lift the curtain only once its
  cast has loaded.
- none (idea, not approved: the owner picked A over C) Concept C's walking
  leader under the title (§5).
