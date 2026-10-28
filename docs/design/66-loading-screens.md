# 66 — Loading screens: the curtain over every scene handoff

> **Status 2026-10-28: built, concept A (owner's pick, 2026-10-28).** The
> keyboard/controller walk of every path is still owed: fleet jobs cannot
> run a browser, so it is the operator's or the nightly suite's.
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
| `timeLimitMs` 30 s, or the build threw | "This is taking too long." with **Try again** and **Main menu**. |

- **The hold.** A place's name stays up at least `placeTitleHoldMs` (600 ms)
  and a floor's at least `floorCardHoldMs` (900 ms), so a cached door reads as
  a card rather than a flash of text. The load counts toward the hold, never
  adds to it. The fade off is `fadeInMs` (80 ms under reduced motion).
- **Try again** restarts the target with the data it was asked for, the way
  walking through the door would. A lazily loaded scene fetches its chunk
  again. The dungeon has no Try again: its create starts a run, and a second
  start is not a retry. Its way out is the main menu, where Play resumes the
  run.
- **Main menu** sends whichever scene is live to the main menu, the same
  recovery the tutorial-skip failure uses.
- **The time limit** is above `spriteRequestTimeoutMs` (20 s). One sprite that
  times out and falls back never reads as a stalled scene.
- **Input.** The stall's buttons take focus as they appear. Keyboard: Tab,
  Enter or Space. Pad: D-pad left and right, then A. Mouse and touch: click.
  While the curtain is down over a dungeon floor the floor takes no input,
  as before.
- **Screen readers.** The status line is the one live region. On a town
  place it names the place, and on a floor the message log already
  announces the card (FLOOR_CARD), so the title is `aria-hidden` there.

## §3 Connection health

`CONNECTION_HEALTH` (`core/services/scene/connection-health.ts`) is a token
for `Signal<'good' | 'slow' | 'offline'>`. Its default reads what a browser
volunteers: `navigator.onLine` and the Network Information API's
`effectiveType` (`slow-2g` and `2g` count as slow). The connection-health
ticket provides the real signal (party RTT, CDN timings) by replacing the
provider. The curtain does not change.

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

The behaviour half of the same spec runs a real `BaseScene`. It checks that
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
  `rescue.listMine()` over HTTP, both on the live square before the handoff.
  Putting the curtain down there would cover the story-choice box the party
  starter answers in that wait. Follow-up: a small "Gathering the party…"
  line on the square, not the curtain.
- **Pop-in after the card lifts.** The Stadium draws its room synchronously
  and loads its cast after, so the curtain lifts before the cast arrives.
  Making it await its cast is that scene's change.

## §5 The look: concepts for the owner

All three use the shipped game font, `--pmd-gold` and the menu frame. None
adds new painted art.

- **A — the floor card everywhere. CHOSEN (owner, 2026-10-28), built.**
  Black, the place's name centred in white, a dungeon's floor in gold under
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
