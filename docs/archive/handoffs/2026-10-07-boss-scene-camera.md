# Boss scenes frame the boss, then ease into the fight (fleet job 2313)

PR description for the branch `fleet/job-2313`.

## Why the boss was off screen

Owner playtest 2026-10-07: in most boss scenes the player saw the portrait
and the box, and not the boss.

- **The camera never moved.** The dungeon camera follows the leader at
  `dungeonZoom.base` (5). The game is 1080 px tall in every build, so the
  view is 216 world px: 9 tiles. The boss arena (`buildBossArena`) puts
  the walk-in target on row 8 and the lone boss on row 4, half a screen
  above the leader. So the boss's tile sat on the top edge, and a sprite
  is drawn centered on its tile, so its frame went off the top. Bigger
  frames (Articuno is 88 px, Ting-Lu 112 px) lost more.
- **The story box covers the bottom of the screen.** At the design size it
  is about 336 px of the 1080 (a two-line box x `--ui-magnification` 3),
  and the face floats 288 px above it on the right. On a 480x320 phone held
  sideways, the box is over half the canvas.
- **The HUD covers both top corners** (status panel and minimap on the
  left, the party sidebar on the right). On a portrait phone those corners
  are about half the canvas's height, because the canvas is a 180-CSS-px
  strip and the HUD keeps its legibility floor.

## What changed

- **`BossSceneCamera`** (`shared/lib/dungeon/cutscene/boss-scene-camera.ts`)
  takes the camera for the intro and the outro.
  - It frames the boss, its stand-ins and every party member (allies,
    stand-ins, visible ghosts) in the strip the covers leave clear, using
    `frameCast` in `cutscene-framing.ts`, which is pure math.
  - The zoom steps down `5, 4.5, 4 …` only as far as it has to.
  - It slides the cast sideways past a corner that blocks the middle
    (`placeColumn`).
  - When the cast cannot fit at the legibility floor, it pans to each
    speaker (`frameSpeaker`, driven by the new
    `StorySayService.currentSpeaker()`).
  - When the scene ends it eases back to the leader and the starting zoom,
    re-arms `followDungeonLeader`, and only then does input open.
- **Covers** (`scene-covers.ts`). The live scene measures the real story
  box and its face, and the HUD's corner elements, from the DOM. Before the
  first box of the floor opens, it uses an estimate built from the dialog's
  own authored numbers (`estimateStoryBoxCovers`). The first measured box
  replaces the estimate, and after that only a taller one does, so the
  camera never moves back and forth between lines.
- **Scene wiring** (`dungeon.scene.ts`).
  - The intro opens the camera on the walk-in's destination tiles plus the
    boss tile, so the camera eases out while the party walks up.
  - `spawnLoneBoss` re-frames on the real sprite, and each `say` measures
    the box 250 ms after it opens.
  - The intro hands the camera back after the white clears on the spawned
    bosses. That runs alongside `waitForBossReaders`; the outro does the
    same in its `finally`.
  - While the scene holds the camera, the wheel, the pinch and the
    per-frame zoom pin-back stand down.
- **Staging helpers** moved out of the scene into
  `boss/boss-cutscene-staging.ts` (`bossCutsceneCenter`, `…Tile`,
  `…Flanks`), so the audit stages exactly the tiles the scene uses.
- Tuning: `BALANCE.bossSceneCamera`. Doc 03 §1 has a paragraph on it.

## Behavior (decided)

- **The legibility floor is in CSS px, not game px**: the zoom never goes
  under 2x, and a tile is never drawn under 20 CSS px on the page. 20 is
  what the dungeon already draws at its normal zoom on a portrait phone, so
  that is the smallest tile the game already expects anyone to read. As a
  result:
  - a desktop pulls back as far as 2.5–3 for a full party;
  - an 844x390 phone in landscape goes to 2.5–3 for a party of 5 to 8;
  - **a portrait phone never zooms out**. It already sits at the floor, so
    there it pans to each speaker (at zoom 5, its normal zoom).
- **Whole and half zooms** (`zoomStep: 0.5`). The brief allowed either.
  Half steps let the camera pull back "a little" (5 → 4.5) instead of 20%
  at once. Every non-1080p screen already draws texels unevenly through
  FIT, so a half zoom costs no crispness that was there.
- **When the scene starts.** The intro frames the party's destination
  tiles from the moment the walk-in starts. The camera eases out (700 ms)
  while the party walks up into a shot that already holds the boss's tile.
  When the lone boss appears (usually under the white flash), the framing
  is refined to its real sprite. In the outro the framing starts right
  away, around wherever the fight left everyone.
- **When the scene ends.** The white clears on the framed arena with the
  real bosses in place. The camera then eases home (600 ms) before input
  opens. It eases back to whatever zoom the scene started at, so a player
  zoomed in with the Specs gets that zoom back, not `base`.
- **Reduce motion** (the in-game setting, which defaults to the OS
  preference) cuts every camera move. A failed scene also cuts home.
- **Co-op**: every client frames its own cast, and nothing goes on the
  wire. `waitForBossReaders` still gates the fight, and the ease home runs
  beside it rather than in front of it.
- **The speaker pan maps only the boss and the hero.** A Partner line, or
  any speaker the scene has no sprite for, leaves the camera where it is.
- **The camera is sized to the whole sprite frame, padding included.**
  PMD frames carry a lot of empty space, so this errs towards zooming out.

## The audit, and what could not fit

`shared/lib/dungeon/cutscene/boss-scene-framing.spec.ts` uses
`src/testing/boss-scene-audit.ts` to stage every `DUNGEON_REGISTRY` boss
floor, with its real CDN Idle frame from `sprite-frame-sizes.json`. It runs
each one on six screens at party sizes 1, 5 and 8:

- 320x480 portrait and 480x320 landscape (the smallest supported size,
  both ways up);
- a 390x844 phone, both ways up;
- a 960x540 desktop window and a 1920x1080 desktop.

The spec asserts that the boss is on screen and clear of every cover while
it speaks. The committed list is
`src/testing/goldens/boss-scene-framing.golden.json`: for each floor and
screen, the zoom the whole cast is framed at, or `pans`. Regenerate it with
`pnpm test:goldens:update`.

- **Checked:** 99 floors.
- **Not checked:** 5 floors with no CDN sprite in the fixture: Zarude,
  Glastrier, Wo-Chien, Chien-Pao, Okidogi.
- **Whole cast framed:**
  - every desktop case;
  - the 844x390 landscape phone up to a party of 5, and a party of 8 on
    76 floors.
- **Pans to the speaker:**
  - portrait phones, except a solo hero against a small boss, who fits at
    zoom 5;
  - the 480x320 landscape phone;
  - a party of 8 on the 844x390 landscape phone for 23 big-framed bosses.
- **Boss not visible even when it speaks (12 cases):** Guzzlord (murky-cave)
  and Ting-Lu (desert-region) at 480x320, and Eternatus (barren-valley) at
  480x320 and 320x480. On those screens, at the legibility floor, the space
  left beside or above the box and HUD is smaller than the frame. The
  camera keeps the boss's head in view, and the body sits under the box.

What the audit models instead of measuring: the box's height (a two-line
box), the HUD corners' sizes, and a party member's frame (the roster's
median). The live scene measures the first two.

## Follow-ups (not done here; HUD and dialog layout were out of scope)

- **On small screens the dialog is the real problem.** On a 480x320 phone
  in landscape, the two-line story box plus its floating face cover about
  54% of the canvas (582 of 1080 view px). That leaves no strip tall
  enough for even one large boss at a legible zoom. A compact story box
  for short landscape screens (a one-line box, or the face docked from the
  start) would turn every 480x320 `pans` into a framed shot.
- **On portrait phones the HUD corners are the problem.** The status panel
  and the party sidebar cover about half the 180-px canvas at their
  legibility floor. Hiding the HUD during a scripted scene
  (`cutsceneActive` is already mirrored into the store) would let a
  portrait phone frame the cast too.
- **Co-op settling.** `settleBossFormation` can warp the hero to a combat
  slot under the final white. The warp re-arms the follow on landing, so
  in that case the white clears on the leader at the framed zoom rather
  than on the framing. The ease home is unaffected.
- Not run, per the brief: Playwright. A real-browser look at the camera at
  the six screens would confirm the measured covers. The `verify` skill
  plus `__pmdTestApi.enterDungeon` to a boss floor is the way in.

## Verification

From `apps/pmd-online/`:

- `pnpm run typecheck`: clean.
- `pnpm exec eslint . --no-cache`: clean.
- `node --test eslint-rules/*.test.mjs`: pass.
- `pnpm run test`: 772 files, 11,091 tests, all passing. New specs:
  - `cutscene-framing.spec.ts`, which includes the reported bug (a camera
    on the leader at zoom 5 leaves the boss outside the clear strip) and
    its fix;
  - `boss-scene-camera.spec.ts`: easing, Reduce motion, release, refresh,
    the speaker pan, shutdown mid-release;
  - `boss-scene-framing.spec.ts`: the audit and its golden;
  - `co-op-cutscene-control.spec.ts`: two new assertions, open and close
    order, and a cut home on failure.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
