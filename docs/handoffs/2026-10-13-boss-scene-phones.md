# Boss scenes on phones: compact story box, folded HUD, settled hero in shot (fleet job 2846)

PR description for the branch `fleet/job-2846`. It follows up
[2026-10-07-boss-scene-camera.md](2026-10-07-boss-scene-camera.md), "Follow-ups".

## Why

On a 480x320 phone the boss story box and its floating face covered 54% of
the canvas, and the HUD's corners covered about half of what was left. Co-op
settling (`settleBossFormation`) warps the hero to its combat slot under the
final white. The warp's landing re-centred the camera on the leader and
re-armed the follow. On a phone that put the hero's feet, or all of it, under
the story box. Beta players on phones meet the first boss (Bidoof) like this.

## What changed

- **One phone edge: `UI_PHONE_LAYOUT_QUERY`** (`shared/config/ui-scale.config.ts`).
  A screen is a phone when either side is 500 px or less. `isPhoneLayout()`
  is the same rule as arithmetic, for the audit. `PhoneLayoutService`
  (`core/services/phone-layout/`) exposes it as a signal through
  `MediaMatcher`, so specs use `FakeMediaMatcher`. Its query listener is now
  the shared `trackMediaQuery()` in `pmd-pointer-media.service.ts`, rather
  than a second copy.
- **The compact story box** (`story-text-dialog.component.ts`, its class
  docblock). On a phone the box is sized for one line. The face is docked
  on its left from the first line at `STORY_PORTRAIT.compactSize` (40), with
  the speaker's name above the text beside it. The box is capped at 35% of
  the screen's height (`UI_PHONE_STORY_BOX_FRACTION`). A longer line grows
  the box up to that cap; beyond it the frame body auto-scrolls, which is
  the existing owner-approved overflow behaviour. Off a phone nothing
  changes. `placeStoryPortrait` gains a `compact` mode, and leaving the
  phone layout restarts the placement rule.
- **The HUD folds** (`dungeon-hud-overlay.component.ts`). On a phone, on a
  floor, during a scripted scene (`PhoneLayoutService.hudFolded`: phone AND
  `dungeonActive` AND `cutsceneActive`), `.top-bar` and `.right-rail` fade to
  `visibility: hidden` over 200 ms. They come back when the scene ends.
- **The camera frames what is actually on screen.** `bossSceneCovers()` reads
  the same `hudFolded` signal instead of measuring a fade that is still
  running. The pre-measure estimate (`estimateStoryBoxCovers`, now taking
  `{ compact }`) models the compact box. `compactStoryBoxDesignPx: 67` is the
  measured height, 87 CSS px at magnification 1.3.
- **Co-op settle** (`BossSceneCamera.settle()` / `pin()`, `frameSettled` in
  `cutscene-framing.ts`).
  - Before the warp, the scene works out the hero's body on its combat slot
    and the camera cuts to a framing that holds it. The white is up, so the
    cut is not seen. The framing tried, in order:
    - the whole cast (`cast`);
    - the boss and the hero (`pair`);
    - the hero alone (`hero`).
  - `pin()` runs on the scene's POST_UPDATE. That is after the player's own
    update, where the warp re-centres the camera and re-arms the follow. It
    puts the held pose back until `release()` eases home.
  - After the white destroys the lone boss, `bossSceneBossRect` keeps that
    boss's last bounds, so the settled frame still holds the real boss.
- **The golden** gains the settle case: `settled` per screen and party size,
  plus `heroHidden`. The phones in the audit are staged with the compact box
  and no HUD.

## Behaviour (decided)

- **The breakpoint.** The brief asked for "the same breakpoint the Tab menu
  uses (doc 59)". There is no such breakpoint. Doc 59 defines none, and both
  the hub Tab menu and the dungeon ground menu size continuously from
  `--ui-box-w/h`, with no media or container query. So this adds one edge in
  the UI-scale model: either side 500 px or less.
  - It is a phone held either way up, including 480x320, 800x480, 844x390,
    926x428, 320x480 and 390x844.
  - 960x540 and up stay desktop.
  - `max-height: 500px` is the one height breakpoint already in the app
    (`dungeon-select-dialog`).
  - A short desktop window also counts as a phone, on purpose: what runs out
    is the screen size, not the device type.
  - The Tab menu can adopt `UI_PHONE_LAYOUT_QUERY` whenever it gets a phone
    layout.
- **"One line of text".** The box is one line tall, not a one-line window.
  A longer line grows the box to the 35% cap and only then scrolls. A
  three-line sentence read through a one-line keyhole would show only its
  tail once it finished typing.
- **The face goes on the left in compact mode.** The advance ▼ owns the
  bottom-right corner, and a face there needs a margin under it that costs
  the box its one line.
- **The HUD folds for any scripted dungeon scene on a phone.** That covers
  the whole boss intro and outro, including the walk-in, not only the
  dialogue lines. `cutsceneActive` is what the store mirrors, and the HUD
  has nothing to act on while the scene holds the input.
- **The settle framing applies solo too.** In solo nobody warps, but on a
  phone where the last line panned to the boss, the white now clears on a
  shot that also holds the hero.
- In the audit, `pair` never wins today. When the whole cast does not fit,
  the boss and the hero alone do not fit either, because they are its top
  and bottom. It stays as a rung for arenas where they might.

## Numbers (`boss-scene-framing.golden.json`, regenerated)

The golden was regenerated because phones now get the compact box and the
folded HUD, and the settle case is new.

- **Boss hidden while it speaks:** 12 cases before (Guzzlord and Ting-Lu at
  480x320, Eternatus at 480x320 and 320x480), 0 after. The spec now asserts
  none, on every screen.
- **Cells that pan instead of framing the cast:** 739 before, 296 after.
  - 844x390 frames every party size on every floor.
  - Bidoof with a solo hero is framed on every screen.
  - Still panning: 480x320 with a party of 5 or 8 (138 cells), and big-framed
    bosses with a party on portrait phones (79 cells each).
- **Hero out of shot after the co-op settle:** 0 of 8,316 placements (every
  floor x screen x party size x slot the hero can be warped to). The same
  model of the old behaviour (centred on the hero at the held zoom, old
  covers) puts 5,095 of them at least partly under a cover, all on phones.

## Screenshots (Bidoof, Tiny Woods B6F, e2e build, one headless browser)

| | before | after |
|---|---|---|
| 480x320 (two-line line) | ![](2026-10-13-boss-phone-480x320-before.png) | ![](2026-10-13-boss-phone-480x320-after.png) |
| 480x320 (one-line line) | — | ![](2026-10-13-boss-phone-480x320-after-one-line.png) |
| 480x320, fight opens | — | ![](2026-10-13-boss-phone-480x320-after-fight.png) |
| 800x480 | ![](2026-10-13-boss-phone-800x480-before.png) | ![](2026-10-13-boss-phone-800x480-after.png) |
| 1920x1080 (unchanged) | — | ![](2026-10-13-boss-desktop-1920x1080-after.png) |

Measured in the browser:

- **480x320:**
  - Compact box: 87 px for a one-line line (27% of the screen). A two-line
    line grows it to 112 px, the 35% cap.
  - The old box was 92–123 px, with a 104-px face floating up to y = 56.
  - The HUD is hidden for the scene and visible again when the player gets
    control.
  - The camera framed Bidoof and the hero at zoom 5, and at 4 once the box
    grew.
- **800x480:** compact box 87 px (18%).
- **1920x1080:** not a phone. The 216-px box keeps its floating face and
  the HUD stays.

How they were taken: `pnpm run e2e:build`, then the built app on a static
server, one `chrome-headless-shell` with one page at a time (phones with
`isMobile` and `hasTouch`). The path was the menu, then `enterDungeon`, then
`jumpToFloor(99)`; Enter read each line, with a screenshot after each line
finished typing. The "before" column was built from the parent commit's
`src`. The Playwright suite itself was not run, because the fleet guard
refuses it in agent jobs.

## Verification

From `apps/pmd-online/`:

- `pnpm run typecheck`: clean.
- `pnpm exec eslint . --no-cache` (`NODE_OPTIONS=--max-old-space-size=6144`,
  the heap the `lint` script sets; without it eslint runs out of memory):
  clean. `pnpm run lint`: clean, eslint-rules tests 25/25.
- `pnpm run test`: 827 files, 12,327 tests, all passing.
- `pnpm run e2e:build`: clean (AOT template check).

New or extended specs:

- `boss-scene-framing.spec.ts`:
  - no boss hidden anywhere;
  - the settle on every slot;
  - 844x390 at every party size;
  - Bidoof solo on every screen.
- `boss-scene-camera.spec.ts`:
  - settle frames the slot;
  - `pin()` beats the warp's re-centre and follow;
  - no pin before the settle or after the release.
- `cutscene-framing.spec.ts`: `frameSettled`'s three rungs, plus the old
  failure (centred on the hero, under the box).
- `story-portrait-placement.spec.ts`: compact from the first line, kept
  across speakers, and dropped when the screen stops being a phone.
- `phone-layout.service.spec.ts`: when the HUD folds, and that the overlay
  folds exactly then.
- `scene-covers.spec.ts`: the compact estimate and its cap.
- `ui-scale.config.spec.ts`: the query and `isPhoneLayout` agree; the
  stylesheet's 35dvh cap matches `UI_PHONE_STORY_BOX_FRACTION`.

Docs: doc 03 §1's camera paragraph now covers the settle and the phone layout.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
