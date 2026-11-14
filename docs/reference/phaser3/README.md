# Phaser 3 reference frames (doc 47 P4-1)

> **Archive (2026-10-12).** These are Phaser 3-era reference captures, kept
> as an archive. The game moved to Phaser 4 on 2026-09-25 (`phaser: 4.2.1`,
> PR #380; see [doc 47](../../archive/design/47-phaser-4-upgrade.md)), so these
> frames show the old renderer. Do not use them as current references.
>
> **The tooling is gone (2026-11-14).** `scripts/phaser-parity/` was deleted
> once the upgrade was complete, and so was the capture-only
> `window.__parityConfig` hook in `title-registry.ts`. The commands below
> are the record of how these frames were taken and diffed; they no longer
> run. Git history has the scripts (last present at `da3523b6`).

The visual-parity baseline for the Phaser 4 upgrade: every scene the upgrade
touches, taken on **Phaser 3.90.0** from the built game on a frozen clock,
at DPR 1 and DPR 2. P4-2 and every upgrade PR re-run the capture on their
branch and diff against these files. A renderer change is judged by
pixels, not by eye. Why it exists: [doc 47 §6](../../archive/design/47-phaser-4-upgrade.md).

The tooling was `scripts/phaser-parity/` (`capture.mjs`, `diff.mjs`,
`compare.mjs`, `determinism.js`). It is built on the title-capture harness
(`scripts/title-capture/lib.mjs`, `virtual-clock.js`), not a second one.
`manifest.json` here records the exact build, browser and parameters, plus
the numbers for every frame.

## The frames

Each frame exists twice: `<name>@dpr1.png` (1280×720) and `<name>@dpr2.png`
(2560×1440). Both are taken at a 1280×720 CSS viewport, and the PNG is the
device box.

| frame | scene | the Phaser surface it holds still |
|---|---|---|
| `title` | TitleScene, 77 frames after create (the middle of the shine's first sweep) | the logo's BitmapMask shine, gradient/extruded world text, the drifting painting (see the note below: on v3 the shine and the gradient do not draw) |
| `main-menu` | MainMenuScene | the menu painting under the Angular menu |
| `square-z4` | HubWorldScene, camera zoom 4 (the map's own) | R22 world text: sign, a teammate's name label, a chat bubble (NineSlice); the walker in a straw hat (accessory rig); a ghost |
| `square-z2` | same, zoom 2 | the same text drawn at half its raster zoom |
| `square-z1` | same, zoom 1 | the whole square; camera bounds smaller than the view (the black is v3's answer) |
| `north-walk` | DistrictNorthScene | the fixed-zoom lerp camera mid-walk (Up held 50 frames, Right the last 30), district world text, the Stadium marquee |
| `cafe` | RestaurantScene | DTEF walls, furniture, the café floor after "Look around" |
| `club` | ClubScene | ADD-blend spotlight cones, sparks (the one particle emitter), speaker pulse, world text |
| `dungeon-fog-dark` | DungeonScene, Tiny Woods B1F, run seed 20260925 | the darkness layer (`dark`), the fog overlay + vignette, the dungeon HUD |
| `dungeon-rain` | same floor | the rain TileSprite overlay |
| `lakeside-3d` | the pond dialog, Lakeside 3D tab | three.js on its own canvas beside the parked Phaser game |
| `dialog-200` | the Kecleon Shop over the square, UI size 200 % | a CDK pane at SC 1.4.4's 200 % over the canvas |

**The title's shine is not in the reference, because v3 does not draw
it.** Neither does the face's gold gradient. A frame sweep across 5.5 s of
the title shows neither, and so do screenshots of a plain real-clock run
with none of this tooling. So the reference is v3 as it ships: a cream face
on the extruded body. P4-4 moves the shine to `filters.internal.addMask`,
and if the shine then appears, this frame goes red. That red is the port
working, not a regression. Why v3 drops them (the mask on a Container
child, or the R22 device-pixel canvas under a mask) was not investigated
here.

"The teammate" is `__pmdTestApi.stagePeer`: a presence with no connection
behind it, drawn by the square's own ghost layer. A second real client would
put public signaling relays into a pixel diff.

## Re-run and diff (the exact commands)

From `apps/pmd-online/`, on the branch under test:

```bash
# 1. the build the capture serves (optimized, debug hooks on, no ?debug)
pnpm run e2e:build

# 2. every frame, DPR 1 and 2, into local-assets/phaser-parity/latest
#    (in the TOP-LEVEL checkout, gitignored). About 4 min per DPR on the fleet box.
node scripts/phaser-parity/capture.mjs

# 3. the diff: one row per frame, exit 1 if any frame is over budget
node scripts/phaser-parity/diff.mjs
#    diff PNGs (red = differing pixel over a faded reference) land beside the
#    capture in local-assets/phaser-parity/latest.diff/
```

Useful variations:

```bash
node scripts/phaser-parity/capture.mjs list                 # the groups and their frames
node scripts/phaser-parity/capture.mjs --only square,club   # some groups
node scripts/phaser-parity/capture.mjs --dpr 1.5            # doc 47 §6 also names 1.5
node scripts/phaser-parity/capture.mjs --out /tmp/v4        # anywhere
node scripts/phaser-parity/diff.mjs /tmp/v4 --out /tmp/v4-diff
```

**Re-taking this reference** is a deliberate act, done on v3 (main) only when
a frame changed on purpose (new art, a moved sign):

```bash
node scripts/phaser-parity/capture.mjs --repeat --out docs/reference/phaser3
rm -rf docs/reference/phaser3.repeat docs/reference/phaser3.repeat.diff
```

`--repeat` captures everything twice from the same build and writes the
difference between the two passes into the manifest as `noise`. The
budgets are built from that noise, so a re-take without `--repeat` sets
every budget to the bare slack.

## The comparison, stated

- **pixelmatch** (5.x), `threshold: 0.1` (its own default, the YIQ distance
  above which one pixel counts as different) and **`includeAA: true`**.
  Anti-aliased pixels count. pixelmatch skips them by default, and that
  default would hide the very regression this set exists for: world text
  that goes soft is text whose edges became anti-aliased.
- A frame **passes** when its differing pixels ≤ its budget in
  `manifest.json`: the measured v3-against-v3 `noise` plus **0.05 %** of
  the frame's pixels (461 px at DPR 1, 1,844 px at DPR 2).
- **The text grid.** For every world text in a frame, `diff.mjs` also
  compares R22's own numbers against the reference's: device px per texel
  (crisp = 1) and the sub-pixel corner offset (crisp = 0), measured by
  `__pmdTestApi.worldTextPixelGrid()` just after the shot. P4-2 ported that
  probe to v4 (it reads the text's Transformer render node); the v4 results
  are in doc 47 §14.
- A pass is not a verdict. P4-2's gate is "the P4-1 text frames match".
  That means the `square-*` frames within budget, with the grid unchanged
  and the diff PNGs looked at. A fail is not a verdict either: open the
  diff PNG before you believe it.

## Measured noise (v3 against v3, the same build twice)

Taken with the reference (`--repeat`, 2026-09-25, Chromium 148.0.7778.96). **20 of 24 frames are identical to the pixel.**

| frame | DPR 1 (of 921,600 px) | DPR 2 (of 3,686,400 px) | budget DPR 1 / DPR 2 |
|---|---|---|---|
| `title` | 0 | 0 | 461 / 1,844 |
| `main-menu` | 0 | 0 | 461 / 1,844 |
| `square-z4` | 0 | 0 | 461 / 1,844 |
| `square-z2` | 0 | 0 | 461 / 1,844 |
| `square-z1` | 23 (0.002 %) | 0 | 484 / 1,844 |
| `north-walk` | 169 (0.018 %) | 126 (0.003 %) | 630 / 1,970 |
| `cafe` | 0 | 0 | 461 / 1,844 |
| `club` | 13,130 (1.425 %) | 255,352 (6.927 %) | 13,591 / 257,196 |
| `dungeon-fog-dark` | 0 | 0 | 461 / 1,844 |
| `dungeon-rain` | 0 | 0 | 461 / 1,844 |
| `lakeside-3d` | 0 | 0 | 461 / 1,844 |
| `dialog-200` | 0 | 0 | 461 / 1,844 |

Everything except the club is at or near zero because of four things,
each of which was measured to matter:

1. **The clock is frozen at a fixed instant** (`performance.now()` =
   120,000 ms) before each transition, and stepped 1/60 s at a time from
   there. Phaser hands a scene's update the raw frame timestamp, so a
   picture drawn from `sin(time)` is the same twice only if that absolute
   number is.
2. **Game time does not move while a load is in flight** (`loadersBusy`).
   An atlas that took 80 ms on one run and 800 ms on the next lands at the
   same game time on both, and its Pokémon starts its idle loop on the same
   frame. This took the square from 0.45 % to 0.
3. **Every frame is counted from the arrival.** That is when the camera has
   finished fading in (`cameraEffects`) and all loaders have been quiet for
   20 checks. It is never counted from a sleep.
4. **`determinism.js`** seeds `Math.random`, starts `Date` at 2026-09-25
   12:00 UTC, and makes `<audio>` report no position, so the Stadium's
   lights fall back to the stepped scene clock. The capture also makes CSS
   animations finish instantly (the menu cursor's pulse runs on the
   compositor's clock, which nothing here stops).

The club keeps a few thin cone edges: its spotlights still differ by about
a frame of sweep between runs. That residue is inside its budget. A real
ADD-blend regression recolors every cone interior (~30 % of the frame),
far above it.

## Fixed parameters (changing any of them invalidates this set)

Viewport 1280×720 CSS · DPR 1 and 2, each its own browser launched with
`--force-device-scale-factor` (a context's `deviceScaleFactor` alone leaves
the canvas's device box at CSS px in chrome-headless-shell) · SwiftShader
(`--use-angle=swiftshader`), so a box with a GPU renders what the fleet box
does · `--force-color-profile=srgb`, `--font-render-hinting=none` ·
timezone UTC, locale en-US · `Math.random` seed 4701 · starter Pikachu
(Docile), team "Parity" · teammate "Eevee" · run seed 20260925 · 60 frames
after arrival, 30 after staging. Browser and build are in `manifest.json`.

Screen-space DOM (the HUD, dialogs) is in some frames because it sits over
the canvas in the game. The DOM is not what the upgrade changes, and the
chat pill is hidden in every frame.

The title frames use the explicit reference paintings `feature/main-menu/4.png`
for the main menu and `feature/main-menu/1.png` for the title. The parity
capture injects those identities through its capture-only hook so Phaser's
renderer-specific UUID/random draw count cannot swap the art under comparison;
production still picks paintings randomly.

## Size

24 PNGs, 10.7 MB. A DPR 2 file is only 1.2 to 2 times its DPR 1 twin:
pixel art scaled by nearest-neighbor compresses nearly as well as the
original. The two paintings (`title`, `main-menu`) are 6.1 MB of the total.
