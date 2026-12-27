# 44 — Fishing in 3D: the lakeside view (experiment)

_Provenance: **written by an automated job as a proposal**, not by the owner. Automated job #1148, 2026-09-23, from the owner's idea of the same day (quoted below). **Nothing here is approved.** Every choice the owner has to make is marked **Decision for the owner** with a recommendation, and all of them are collected in §11. The only code is a throwaway spike behind `?fishing3d=1` (§9). Doc 18 shows what happens when an automated job's proposal gets read as a work order._

> **Implementation notice (#822):** this document is historical proposal
> material, superseded by the shipped experience (§12). The pond opens the
> 3D lake, and fishing is one strike followed by the hold-to-lift reel. The
> proposed 2D mode, wrangle/timing phases, and Patient/Simple options below
> are not part of the implementation.
>
> **Update (owner playtest 2026-09-27):** the lake now fills a full-view
> overlay (`PondOverlayComponent`, a screen-space sibling of the canvas)
> instead of a dialog tab and the player casts (no cast on open, no
> automatic recast). The separate Full screen button is gone — the overlay
> already fills the view. (That playtest also gave the bite a 1.5 s window
> with Patient fishing as its off switch; both went on 2026-11-20, §12.)

**The owner's idea (2026-09-23), paraphrased from the ticket:** a **3D
fishing mode** as an optional tab beside the current 2D fishing. The leader
Pokémon, still a 2D sprite, stands at the water and casts. The scene is a
beautiful day/night lake with rippling water and waves. A third-person
camera orbits by mouse, left stick or touch drag. First comes a **wrangling**
phase: the player pulls the rod opposite to the direction the catch is
swimming. Then a **timing** phase: a vertical bar with a green zone in the
middle, where the player presses A to stop a moving marker inside the zone,
N times by rarity. On success the item or Pokémon **leaps out of the water**.
The open question: *how do we render a 3D view and still have the 2D sprites
look right?* (Answered in §4 and §5; the view shipped under #822.)

**The short answer.**

- **Rendering:** three.js, used directly, on its own canvas above the Phaser
  canvas and loaded lazily. enable3d is not needed: its Phaser coupling is
  the part we would not use, and it is LGPL-3.0 and pinned to an older
  three (§4).
- **Sprites:** screen-space billboards. The sheet row comes from the camera
  angle, the art sits on an integer pixel scale snapped to the pixel grid,
  and it is sampled with no filtering. In the spike this keeps a PMD sprite
  exactly as crisp as it is in the 2D game (§5).
- **Water:** one analytic shader with no render targets, which is what makes
  it cheap enough for a phone (§6).
- **Size:** the whole 3D chunk is **121 KB brotli / 146 KB gzip**, and
  nothing of it loads without the flag (§8, §9.1).
- **Not measured:** frame rate and input latency (§9.2 says why and how to
  take them).

Related: [doc 27](27-fishing.md) is the fishing feature itself: rolls,
pools, rods, settings, the log. This document changes none of it. It is a
second *presentation* and a second *reel* over the same bite, the same roll
and the same catch.

---

## §1 The experience

### 1.1 Where it lives

The pond dialog (`pond-dialog.component.ts`) gets a view switch next to its
existing tabs: **2D pond** (today's vignette, doc 27 §4.5) and **Lakeside
3D**. Both drive the same `FishingService` session. Switching mid-cast is
not allowed. The switch is disabled while a line is out, because the two
reels test different skills (§2.3).

**Decision for the owner (D1), where it lives.** The options:

- (a) a tab in the pond dialog;
- (b) a profile setting "Fishing view: 2D / 3D" that picks one for every
  cast;
- (c) a separate station, e.g. a jetty at the Landing district (doc 32),
  that is 3D-only.

*Recommendation: (a) for the experiment, because it is the cheapest to
remove if it disappoints. Then (b) once it is good enough to be the
default. (c) is the right answer only if the 3D scene becomes a place
rather than a view.*

**2D stays the accessible default.** Nothing about fishing requires the 3D
view. A device with no WebGL2 hides the tab (§8.4). The 3D view's
accessibility (§3) is built to AA, but the 2D view remains the fallback that
always exists.

### 1.2 The scene

The spike builds all of this (§9):

- **A wooden jetty** runs out from a sandy shore into a lake. The leader
  stands at the end, facing the water. A red-and-white bobber floats about
  seven tiles out, joined to the leader by a line.
- **The far bank** is a row of low hills, hazed by distance fog. **The
  near shore** is a curved beach with a foam line, grass rising behind it,
  and scattered trees.
- **The sky** is a dome with a gradient. By day there is a low sun and its
  glitter path on the water. By night there is a moon, its moonpath, and a
  star field.
- **What the water does:** long swells move the bobber. Fine ripples break
  up the reflections, and fade out with distance so they never shimmer.

Nothing in the scene is a model file. It is primitives (box, cylinder,
cone, a displaced plane), colored by value, which keeps the art question
out of the experiment. A real build (F3D-6) swaps in authored meshes and
needs no code change to do it.

**Decision for the owner (D2), art direction.** The options:

- (a) keep the low-poly, flat-colored look the spike has, which is cheap,
  reads clearly next to pixel sprites, and matches nothing else in the game
  yet;
- (b) pixel-art textures on simple geometry, which suits the sprites
  best and costs a texture pipeline;
- (c) a painted skybox and far bank from the existing PMDO ground-map
  palette (doc 32).

*Recommendation: (b) for the near objects (jetty, shore, reeds) and (a)
for the far hills, fogged. A PMD sprite next to smooth-shaded geometry is
the combination most likely to look pasted-on.*

### 1.3 Time of day

The game has no visual day/night today. The garden has a *day* (doc 31)
but nothing is ever drawn darker.

**Decision for the owner (D3), what time it is at the lake.** The options:

- (a) the device's local clock: dusk from 18:00 to 20:00, night from 20:00
  to 06:00, dawn from 06:00 to 08:00;
- (b) a toggle in the tab and nothing else;
- (c) (a) with (b) as an override.

*Recommendation: (c). The clock makes the lake feel alive, and the override
stops a night-shift player from never seeing a sunny lake. Night has
**no gameplay effect** in this proposal (no night-only pools). That is a
possible later ask, and it would be a doc 27 §5 change, not a rendering
one.*

Transitions cross-fade over `fish3dDayNightBlendMs` (1200 ms). Under
reduced motion they cut instead (§3.1).

### 1.4 Camera

A third-person orbit around the leader:

| Property | Spike value | Why |
|---|---|---|
| Pivot | 0.7 units above the leader's feet | orbiting the *character*, as the owner described |
| Aim | 2.5 units past the pivot along the camera's heading, 0.6 above | the leader sits in the lower third with the lake and sky above; the heading, and so the sprite row, is unchanged |
| Start | 20° off directly-behind, 15° above the pivot, distance 9 | an over-the-shoulder view of the bobber, sun in frame |
| Polar clamp | 20°–83° from vertical | never under the water, never straight down |
| Distance clamp | 4–18 units | closer clips the sprite; farther loses the leader |
| Smoothing | exponential, rate 12/s | removes jitter from drag input; **off under reduced motion** |
| Recenter | C / R3 / a button | always one action back to the default |

During the minigame the camera **does not move by itself**. There is no
auto-follow of the fish, no shake on a bite, and no zoom punch on a catch.
Every camera motion is the player's own. That is the reduced-motion rule
(§3.1) applied to everyone, because an orbit camera that also moves on its
own is the classic vestibular trigger. The fish's position is conveyed by
the wake and the line (§2.1) instead.

### 1.5 Controls, per input world

Two input worlds apply, as elsewhere (CLAUDE.md): `LibGamepadService` for
Angular UI, and `gamepad-poll.ts` for gameplay. The 3D view is *gameplay*,
so it polls `activeGamepad()`, exactly as the spike does. That also covers
the touch pad, which impersonates a gamepad (`virtual-pad.ts`). The dialog
chrome around it (tabs, close, settings) stays on `LibGamepadService` with
overlay-prefixed action ids, the doc 27 §11 pattern.

| Action | Keyboard + mouse | Gamepad | Touch |
|---|---|---|---|
| Orbit | drag (left button), or arrows / WASD | **right stick**, or left stick outside the wrangle | one-finger drag on the scene |
| Zoom | wheel, or `+` / `-` | LT / RT | pinch |
| Recenter | C | R3 | "recenter" button |
| Cast / strike / stop the marker | Space / Enter (on the scene or the action button; E zooms since F3D-3) | A on the action button | the on-screen action button, taken on touch-down |
| Wrangle (pull the rod) | ← / → (A / D) | **left stick** | drag on the reel pad (bottom-left) |
| Day / night override | N | Y | button |
| Leave | Esc | B | close button |

**Decision for the owner (D4), which stick orbits.** The ticket says
"orbit by left stick", but the wrangle also wants a direction, and the left
stick is where a player's thumb already is. The options:

- (a) the left stick orbits outside the wrangle and pulls the rod during
  it, with the right stick orbiting always;
- (b) the left stick always orbits and the wrangle uses the right stick;
- (c) the camera is locked during the wrangle.

*Recommendation: (a). It honors the brief outside the minigame and gives
the wrangle the natural thumb, and the right stick means the camera is
never unavailable. The spike implements the left-stick orbit only, because
it has no wrangle.*

Touch has the same conflict in another shape: one finger cannot both orbit
and wrangle. So the wrangle gets a dedicated **reel pad**, a
horizontal drag strip at bottom-left, and a drag anywhere else still
orbits. This follows the pattern the existing touch controls already use
(`touch-controls` → `virtual-pad`).

---

### 1.6 The chat over the lake (owner 2026-12-26)

The town's own chat is up while fishing: the same widget, log and composer,
drawn inside the pond. The pond opens a place for it in the HUD dock
(`HudDockService.openView`) and mounts two `app-hud-dock-lane`s, so the chat
is inside the pond's focus trap and modal dialog rather than under it.

- **A computer:** the resting panel stands bottom left, under the result
  card. The log lines, the card and the chat share one column, so none of
  them can cover another, and the chat is the one that gives way.
- **A phone, or any touch screen:** it rests as its icon in the same corner.
  The composer opens beside the scene (over it held upright, left of it on
  its side) and the scene gives up that room, so the bar, the reel and Cast
  are never under it.
- **Keys:** T, Y and / open and close it. Enter stays the lake's. On a pad
  SELECT opens it with the on-screen keyboard and RB opens Quick Chat;
  while it is open the pad and the arrow keys are the chat's alone, so
  nothing typed casts or reels. The key that opens the composer puts focus
  in its field in the same task, so on a slow computer the letters right
  behind it are in the line too, and none of them is a strike (2026-12-26).
- **A bite waits** (it has no timer): the button still says "Catch it!", and
  closing the chat puts focus back on it. A press on it with the composer
  open strikes at once, and the composer goes once that press is over.
- **A side panel** (Log, Rods & Prizes) covers that corner, so the chat
  stands down while one is open.

## §2 The minigame

### 2.1 Phases, and how they map onto doc 27

Doc 27's machine is `wait → bite → reel → landed | escaped | missed`
(`fishing-machine.ts`). The 3D view keeps the **same phases up to
the strike**, and the **same roll at the bite** (doc 27 §4.3: the species
is rolled at the bite and the player's reaction never changes it). It
replaces the **reel** with two sub-phases:

| Phase | 3D presentation | Input |
|---|---|---|
| cast | leader plays the throw animation (`Throw`→`Attack` fallback, doc 27 §4); bobber arcs out and lands with a ring ripple | none |
| wait | bobber rides the swell; fake nibbles dip it | early press: "Nothing yet." |
| bite | bobber yanked under; "!" over the leader (the existing emote), SFX, haptic | — |
| strike | same window and Patient setting as 2D | press |
| **wrangle** | the fish swims left/right/away as a dark shape with a V-wake; the line swings to follow it | hold the rod **opposite** to its swim direction |
| **timing** | the vertical bar appears; the fish thrashes at the surface | stop the marker in the green zone, N times |
| land | the catch **leaps** out of the water in an arc and lands on the jetty (§2.5) | — |
| escape | line goes slack, splash, the wake heads out and fades | — |

**RNG stays fixed-count.** `FishingMachine` consumes a *fixed* number of
seeded draws per cast (1 wait + `fishPullBursts` offsets), so determinism
never depends on reactions (`fishing-machine.ts` header). The 3D machine
must keep this. The wrangle's swim-direction script is **pre-drawn at the
cast**, a fixed `fish3dWrangleSegments` draws whatever happens, and the
timing phase draws nothing (the marker is deterministic, §2.3).

### 2.2 The wrangle

The fish swims in *segments*. Each segment has a direction (left or right
relative to the line, or straight away) and a duration. The player holds the
rod **opposite**: fish goes left, hold right. The rules:

- **Correct hold:** progress rises at `fish3dWrangleGainPerSec`.
- **Wrong hold** (same side as the fish): tension rises at
  `fish3dWrangleTensionPerSec`.
- **No hold:** progress drains slowly (`fish3dWrangleSlackPerSec`).
- **"Away"** segments want the rod held *back* (↓ or stick down), which
  keeps the two-axis stick meaningful.
- **Outcome:** progress 1.0 moves to the timing phase. Tension 1.0 snaps
  the line (escape).

Rarer tiers have shorter segments and faster direction changes. **Direction
is never color-only.** The wake is a shape, an arrow glyph on the reel HUD
shows the fish's direction, and a live region says "Swimming left — pull
right" (§3.4).

**Simple reel skips the wrangle** (and the timing, §2.4). **Patient
fishing does not apply** to the wrangle, because there is no deadline in
it: tension only rises on a *wrong* hold, never with time alone. So a player
who does nothing loses nothing but time. That is deliberate, because it
means the wrangle has no 2.2.1 time limit.

### 2.3 The timing bar

This is built as a stub in the spike (§9). A vertical bar is 240 design px
tall. The green zone is centered and `fish3dTimingZoneFraction` of the bar
tall. The marker sweeps bottom to top and back, linearly, in
`fish3dTimingSweepMs`. A press stops it. Inside the zone is a hit. Linear
is deliberate: an eased marker lingers at the ends, and that would make the
real time window depend on where the zone sits (`spike-logic.ts`
`timingMarker`).

**Repetitions by rarity** (tiers from `BALANCE.fishTierWeights`):

| Tier | Stops (N) | Sweep | Zone | Window per pass at ×1 |
|---|---|---|---|---|
| junk / item | 1 | 1500 ms | 0.30 | 450 ms |
| common | 1 | 1400 ms | 0.26 | 364 ms |
| uncommon | 2 | 1300 ms | 0.24 | 312 ms |
| rare | 3 | 1200 ms | 0.22 | 264 ms |
| veryRare | 4 | 1100 ms | 0.20 | 220 ms |
| legendary | 5 | 1100 ms | 0.20 | 220 ms |

The window is `sweep × zone`: the marker crosses the zone once per pass
(`timingWindowMs`, spec'd). The spike's stub uses 1100 ms and 0.18, which is
198 ms, between rare and veryRare.

**F3D-5 retuned the legendary row** (it was 1000 ms × 0.18 = 180 ms). The
parity spec (`features/fishing/view-3d/reel-parity.spec.ts`, below) put the
typical simulated player's legendary land rate 7 points under the 2D reel's
with it; at veryRare's pass the gap is about 2.5, and the five stops alone
are what make a legendary the hardest fish.

**Decision for the owner (D5), the miss rule.** The options:

- (a) every stop must hit, and one miss loses the fish;
- (b) the fish has "stamina" N and a miss costs a stop but adds one more,
  with at most `fish3dTimingMaxMisses` (2) misses;
- (c) a miss only adds tension, carried over from the wrangle.

*Recommendation: (b). With (a), a player who hits a 180 ms window 70% of the time lands a
legendary's five stops 17% of the time. That is a slot machine, and doc 27
§4.3 already says losing the fish is the cost and that the cost should be
bounded. (b) keeps the tension of "one more" without making a single
twitch decide a legendary.*

**Balance against the 2D reel.** The 3D view must not become the "better"
way to fish. The success rate of the 3D reel (wrangle + timing) per tier
should match the 2D reel's measured rate within a few points. F3D-5 adds a
simulated-player spec, like `fishing-machine.spec.ts`, that plays both reels
with the same reaction model and asserts the gap. If the 3D reel is easier
or harder, the fix is its knobs, never the roll.

**As built (F3D-5).** `features/fishing/view-3d/reel-parity.spec.ts` plays both
reels through `src/testing/fishing-reel-sim.ts`: the player notices the
screen once a 60 Hz frame, reacts after a jittered latency (bite, pull
bursts, the fish turning), and aims each timing stop at the zone's center
with a normal error. "A few points" is asserted as **3**, per tier, for the
`typical` player (reaction 280 ± 50 ms, aim ± 60 ms); `sharp` (200 ± 30,
± 35) and `slow` (400 ± 80, ± 90) are printed beside it. The 2D reel is the
same fight whatever bit, so it lands ~99–100% for all three; the 3D reel is
tiered on purpose, and for the slow player it parts from the 2D one from
rare up (the committed seeds give −4.2 / −19.8 / −33.0 points for rare /
veryRare / legendary at ×1, and −2.7 / −9.3 / −21.3 at ×1.5; an earlier
seed set gave −6 / −22 / −35, which is the sampling noise of 400 casts).
The 2D reel is played once per player and stands in every row, because its
machine takes no tier.

**Owner, 2026-09-24:** that is accepted, and the fights are not lengthened.
Rarer fish may stay genuinely harder on the 3D reel for a slower player
*because* Patient fishing and Simple reel give the same odds without the
timing fight — so they have to be findable: after two rare-or-better fish
lost on the 3D reel in one session (a missed strike or a lost fight), the
lake shows a one-line, dismissible hint naming them
(`story.fishing.ui.lake.settingsHint.*`, a `role="status"` line). It never
shows again once dismissed (`fish3dSettingsHintDismissed` in the profile
settings) or while either setting is on. The slow-player table stays in the
F3D-5 PR body to be revisited with playtest numbers.

### 2.4 The accessibility setting: timing window scale

A profile setting, **"Timing window: ×1 / ×1.5 / ×2"**. It widens the
**zone**, not the sweep. At a fixed sweep, the time window grows by exactly
the scale (`timingZoneHalf`, spec'd). Widening the zone rather than slowing
the marker keeps the rhythm the same for everyone, and it is visible: the
bigger zone *is* the help. The spike has this as a button.

It sits beside doc 27 §4.2's two settings. They behave in the 3D view as
follows:

- **Patient fishing:** the strike waits, the same as in 2D. The wrangle
  has no timer anyway (§2.2).
- **Simple reel:** the wrangle and the timing are both skipped, and a
  strike lands the catch, the same as in 2D. Same odds, same catch.
- **Timing window scale:** new. Applies only to the timing bar. Defaults
  to ×1.5 on coarse pointers, following doc 27 §4.2's reasoning about touch
  latency.

All three are penalty-free. They change how hard the reel is, never what
was rolled.

### 2.5 Success and failure feedback

| Moment | Visual | Audio / haptic | Reduced motion |
|---|---|---|---|
| each timing hit | zone border flashes white **once** (≤ 1 flash/s), "+1" pip fills | tick SFX, 30 ms haptic | pip fills, no flash |
| each miss | marker shakes horizontally 4 px | dull SFX | no shake; pip shows ✕ |
| **catch** | the Pokémon **leaps**: a billboard on a 0.8 s parabola from the bobber to the jetty, playing its `Hop`/`Jump` animation (fallback `Idle`), with a splash ring at take-off and a smaller one on landing; an item leaps as its `item/` icon on a billboard | fanfare (the existing catch jingle), 80 ms haptic | no arc: the catch **appears** on the jetty with a fade; splash rings still draw (they are feedback, not motion) |
| escape | line goes slack and falls; splash; wake heads out and fades | line-snap SFX | wake fades without traveling |
| shiny catch | the existing shiny sparkle (doc 27 §5.5) once, on landing | shiny chime | a static ✦ beside the name |

The catch dialog afterwards is doc 27 §5.4's, unchanged.

### 2.6 Tuning knobs (`balance.config.ts`)

F3D-4 adds these, in the fishing block, beside doc 27's:

```ts
fish3dEnabled: false,                 // master switch
fish3dDayNightBlendMs: 1_200,
fish3dWrangleSegments: 6,             // pre-drawn at the cast (fixed draw count)
fish3dWrangleSegmentMs: { common: 1_400, uncommon: 1_200, rare: 1_000, veryRare: 850, legendary: 700 },
fish3dWrangleGainPerSec: 0.35,
fish3dWrangleTensionPerSec: 0.8,
fish3dWrangleSlackPerSec: 0.1,
fish3dTimingReps: { junk: 1, common: 1, uncommon: 2, rare: 3, veryRare: 4, legendary: 5 },
fish3dTimingSweepMs: { junk: 1_500, common: 1_400, uncommon: 1_300, rare: 1_200, veryRare: 1_100, legendary: 1_100 },
fish3dTimingZoneFraction: { junk: 0.3, common: 0.26, uncommon: 0.24, rare: 0.22, veryRare: 0.2, legendary: 0.2 },
fish3dTimingMaxMisses: 2,             // D5 (b)
fish3dTimingWindowScales: [1, 1.5, 2],
fish3dLeapMs: 800,
```

Camera and render tuning (orbit clamps, texel size, pixel-ratio cap) are
*presentation*, not balance. They go in a `fishing-3d.config.ts`, the way
`ui-scale.config.ts` holds UI numbers. The spike's `spike-tuning.ts` is
deliberately **not** in `balance.config.ts`: a throwaway directory is deleted
as a unit, and dead knobs in the file every feature reads are how config
rots.

---

## §3 Accessibility (WCAG 2.2 AA)

### 3.1 Motion (2.3.3, 2.2.2)

`prefersReducedMotion()` (`shared/lib/motion/reduced-motion.ts`, the one
function G7's in-game toggle will extend) drives all of the following:

- **Camera smoothing** is off, so input moves the camera exactly and
  nothing drifts after the thumb stops. The camera **never moves by
  itself** in any mode (§1.4).
- **Day/night** cuts instead of fading.
- **Waves** drop to 35% amplitude. The water is still water, with calm
  swells, not frozen: frozen water reads as a bug. Star twinkle is off.
- **The leap** becomes a fade-in on the jetty. The miss shake is removed.
- **Kept:** the timing marker still moves, because it *is* the game and not
  decoration. The same is true of the 2D rhythm game.

### 3.2 No flashing (2.3.1)

- **Nothing flashes more than once per second**, and no flash is saturated
  red. The timing hit flash is a single white border pulse.
- **Specular glitter is the risk that gets designed out:** a sun path
  on rippled water is exactly the "many small bright things changing"
  pattern. Ripples fade to zero past about 25–70 units (the spike's
  `rippleGrad` distance fade), which is where they would alias into
  sparkle. The glitter path is broad highlights, not per-pixel sparkles.
- **Stars** twinkle at most ±20% brightness at under 0.15 Hz.

### 3.3 Timing (2.2.1)

Patient fishing and Simple reel apply as in 2D. The timing window scale is
the new third setting (§2.4). The wrangle has no deadline (§2.2).

### 3.4 Screen readers (4.1.3, 1.3.1)

- **The canvas** is `role="img"` with a label that states the scene
  ("Your Pikachu on a jetty at night; the bobber is floating"). The label is
  updated on phase change, not per frame.
- **Phases are announced** through the pond's existing `role="log"
  aria-live="polite"` region (doc 27 §11): "Cast.", "Something's biting —
  strike!", "Hooked! It's swimming left — pull right.", "Timing: stop 2 of
  3.", "Hit.", "Missed.", "Landed a Horsea!". The spike's stub uses a
  `role="status"` for the same lines.
- **The bite** also goes to an **assertive** announcement, because it is
  the one time-critical moment (with Patient fishing off).
- **Wrangle direction changes** are announced, at most once per segment, so
  a fast fish cannot flood the reader.

### 3.5 Color and input

- **The green zone is not color-only.** It is hatched and bordered white
  top and bottom, and the marker is a gold bar with a dark outline. This
  already works in the stub, and the zone reads in grayscale.
- **Input parity:** every action in §1.5 has keyboard, pad and touch.
  Orbit is **never required**, because the default framing shows
  everything the minigame needs. So a player who cannot drag loses no
  function.
- **Touch targets** are at least 24 CSS px, per the shared magnification
  floor (`ui-scale.config.ts`). The dialog frame around the canvas is
  screen space, so it follows the CLAUDE.md screen-space rules (explicit
  unitless `line-height`, and so on).

---

## §4 Rendering approach: the decision

Phaser 3 has no 3D renderer. Five ways to get one are compared below.

_(corrected 2026-10-12: this was written on 2026-09-23, when the game ran
Phaser 3.90. It moved to Phaser 4 on 2026-09-25 (`phaser: 4.2.1`,
`package.json:86`; doc 47 (`records/archive/design/47-phaser-4-upgrade.md`) §14, PR #380), and the
premise still holds: Phaser 4 has no 3D renderer either. Read "Phaser 3"
below as the engine of the day. Option C is weaker under v4, not stronger:
v4 removed `Mesh`/`Plane` and the Camera3D/Layer3D plugins (doc 47 §1.1,
§1.3), and doc 47 §7.3 keeps the lake on its own canvas and context.)_

| | **A. three.js, own canvas, layered** | B. enable3d | C. Phaser only (Mesh / Shader / pipelines) | D. raw WebGL2 | E. three.js sharing Phaser's GL context |
|---|---|---|---|---|---|
| **Bundle** | **measured:** three r185 + spike = 561.6 KB raw / 145.8 KB gz / **120.9 KB br**, all in one lazy chunk (§9.1) | three (peer-pinned to **0.171.0**, so a second copy beside the monorepo's 0.185.1) + its wrappers; ammo.js physics on top if used (the `@enable3d/ammo-physics` wrapper alone is 269 KB unpacked, before ammo itself) | 0 (Phaser is loaded) | ~15–25 KB for what the spike uses | as A |
| **License** | MIT | **LGPL-3.0**: a bundled web app must let users relink the library, which a minified esbuild chunk does not | MIT | ours | MIT |
| **Maintenance** | the most-used 3D library on the web; monorepo already on it (client-time, tt-marketing, `libs/ngx-sky`) | last published 2025-03 (0.26.1); peer-pins three and Phaser | Phaser 3's `Mesh` is a flat-shaded, depth-sorted-per-face object with **no depth buffer between objects**; not a scene graph | we own every line: matrices, shaders, loaders, context loss | three state and Phaser state share one context; every frame needs `resetState()` both ways, and a Phaser or three upgrade can break it silently |
| **Input sharing** | clean: DOM events on its own canvas + `activeGamepad()` polling, the same source Phaser gameplay reads | same as A, plus Phaser's input if the extension is used | Phaser's input | as A | tangled: the canvas is Phaser's, so Phaser's pointer/keyboard managers see every event |
| **Sprite quality** | full control (custom shader, §5): integer scale, pixel snap, nearest sampling | as A underneath, but through its wrapper | Phaser sprites are crisp, but faking perspective means scaling them by depth by hand, i.e. non-integer scales | as A | as A |
| **Mobile perf** | one extra WebGL context while visible; Phaser paused under it (§8.3) | as A, worse if ammo physics is on | best: one context | as A | one context, but the per-frame state resets cost CPU on exactly the devices that can't spare it |
| **Water / sky** | ShaderMaterial, trivially | as A | `Phaser.GameObjects.Shader` can draw the water as a full-screen fake-perspective pass (Mode-7 style). Workable for a **fixed** camera, and it breaks the moment the camera orbits around a jetty and trees | hand-rolled | as A |

**Recommendation: A.** It is the only column with no red cell:

- **B** buys nothing we use. Its value is the Phaser extension (3D
  objects inside a Phaser scene) and ammo physics. The fishing view is a
  separate view and needs no physics. And the license alone rules it out
  for a closed, bundled app.
- **C** cannot orbit.
- **D** is where A would end up if three were ever too heavy: the spike's
  shaders are already self-contained GLSL. Today A's chunk is 562 KB raw,
  about a sixth of the game's largest chunk (3.2 MB raw), and that cost
  falls only on players who open the tab.
- **E** is the fragile version of A. Its one advantage, a single WebGL
  context, is matched by pausing Phaser while the 3D view is up (§8.3).

**Decision for the owner (D6), the renderer.** *Recommendation: A, three.js
directly, layered canvas.* The spike is built this way. It pins the
dependency the monorepo already resolves (`three ^0.185.1`, MIT), so
it adds **no new package** to the lockfile, only the pmd-online importer
entry.

---

## §5 How 2D sprites are shown in 3D

This was the owner's question. It has four parts: which way the sprite
faces, how big it is, how its pixels land, and what color they come out.

### 5.1 Billboards, and which kind

A billboard is a flat quad that always faces the camera. There are three
kinds:

- **Spherical** (three's `THREE.Sprite`): faces the camera fully. When the
  camera looks down, the sprite tilts back with it, so the feet slide
  forward and the Pokémon appears to lean. It looks wrong at high camera
  angles.
- **Cylindrical** (yaw only): stays upright and turns only around the
  vertical axis. Its size follows perspective smoothly, which is the
  problem, because smooth size means **fractional texel scales**, and
  nearest-sampled pixel art at ×2.37 gets uneven rows and columns that
  crawl as the camera moves. The spike's **world** mode (B / pad X) is
  this, so it can be compared.
- **Screen-space, pixel-snapped** (the spike's default, **snapped** mode):
  the feet are projected to the screen, the bottom-left corner of the frame
  is floored onto the drawing-buffer pixel grid, and the quad is laid out
  in whole pixels as *frame texels × an integer scale*. Every texel covers
  an exact N×N block, so the sprite is as crisp as in the 2D game.

**How the snapped mode sizes and sorts the sprite:**

- **Size:** the integer scale is the perspective size of one texel
  (`worldPerTexel`, 1/24 of a unit: 24 texels to a tile, as in the 2D
  game), rounded. So zooming changes the size in whole steps: at the
  default distance on a 1080-px-tall buffer, that is 6→7→8 px per texel.
- **Depth:** the whole quad takes the depth of its feet, nudged 0.35 units
  toward the camera. The sprite sorts as one flat card standing where it
  stands, so the jetty never cuts through its legs.

**Changed 2026-12-21 (owner):** sprites are now drawn at their true size in
the world, smoothly, with a filter that keeps each pixel's edge
(`pmd-billboard.ts`). In the snapped mode they seemed to slide over the
ground and jump in size as the camera moved. The text below is the earlier
decision.

**Decision for the owner (D7), snapped vs world.** *Recommendation:
snapped.* The spike shows both, one key apart. The cost of snapped is the
visible step in size when zooming (14–17% per step at the default
distance). The cost of world is shimmer on every camera move, which is the
thing that makes pixel art look cheap in 3D.

### 5.2 Which of the eight rows

PMD sheets have eight rows (`down, down-right, right, up-right, up, up-left,
left, down-left`), drawn for a top-down camera. In that camera, "up" means
walking away from the viewer. So:

- **Projecting the facing:** the Pokémon's world facing is projected into
  the camera's frame. Its component along the camera's right is screen x.
  Its component along the camera's forward is "away", which is screen −y.
  The row is the nearest of eight 45° sectors (`pmdDirectionForView`,
  spec'd).
- **Behind vs in front:** a camera behind the leader sees `up`, their back.
  Orbit a quarter turn and it sees `right` or `left`. Across the water it
  sees `down`.
- **Hysteresis:** the current row is held until the view is 0.09 rad (about
  5°) past the sector edge. Without it, a camera parked on a boundary
  flickers between two rows every frame.

This matches how the dungeon picks rows (`dungeon-player.ts`'s direction
table), with the camera's heading standing in for "north".

### 5.3 Pixels in, pixels out

- **Filtering:** `NearestFilter` for both min and mag, and no mipmaps.
- **Color:** the output color space is linear and every texture is
  `NoColorSpace`, so a sprite's palette reaches the screen
  **byte-for-byte**. three's default pipeline would treat the PNG as sRGB,
  linearize it, light it and re-encode it, and a palette of 16 hand-picked
  colors does not survive that. The scene's own colors are authored in
  display values to match, and set with `setRGB` in the working space, which
  stores them as given. That is not physically correct lighting, and a
  stylized lake does not need it to be.
  - The lake leaves three's global `ColorManagement.enabled` alone (on, the
    default). It used to turn it off in its constructor and never put it
    back, and the switch is the whole three module's: after one fishing
    visit the camp's and the home room's sRGB blends, fog and tints came out
    different for the rest of the session (2026-11-19). The switch only
    gates `ColorManagement.convert`, and with the three choices above
    nothing the lake draws is converted, so the lake looks the same either
    way. The rule for every 3D view: never write that switch; a view that
    wants unconverted colors gets them from its output space, its textures'
    `colorSpace` and working-space `setRGB`, never a hex or CSS string
    (`new Color(0x…)`, `setHex`, `setStyle`), which is read as sRGB.
    `lakeside-colour-management.spec.ts` builds the lake both ways and holds
    every color equal, holds a camp after a lake visit to a camp without
    one, and fails a source file that writes the switch.
- **Alpha:** alpha-tested (`a < 0.5` → discard), not blended. So the sprite
  writes depth and needs no sorting.
- **Anti-aliasing:** MSAA is off on the renderer. It would only soften
  geometry edges, and the pixel-snapped sprite has none to soften.

### 5.4 Anchoring, light and the rod

- **Feet:** SpriteCollab frames center the body with empty padding below.
  The spike finds the lowest opaque row of the first `down` frame once, at
  load, and anchors there. The real build should read it from the sheet's
  `Shadow` atlas, the same place the 2D game's shadow comes from.
- **Shadow:** a soft dark ellipse on the jetty (spike). The real build
  could use the species' own `Shadow` frames on a ground-aligned quad.
- **Light:** unlit sprites against a lit scene look pasted-on at night. The
  spike multiplies the sprite by a tint that follows the time of day
  (moonlight blue-gray at night). F3D-6 may add a thin rim light on the side
  facing the moon, drawn from the sprite's own alpha, and that stays
  pixel-exact.
- **The fishing line:** the spike starts it from a fixed point above the
  leader. The real build should start it at the sprite's **hand**. The
  `Offsets` data SpriteCollab ships per frame (`<Anim>-Offsets-Data.json`,
  `red`/`blue` = left/right hand, already read by `accessory-pose.ts`) gives it in
  texels, and it is projected with the same integer scale as the sprite.
- **Animations:** `Idle` (standing), `Throw`→`Attack` (cast), `Pull` or
  `Hurt` (straining in the wrangle, fallback `Idle`), `Hop`/`Jump` (the
  catch's leap). F3D-2 adds these as a named role set in
  `sprite-animation-sets.ts`, per the CLAUDE.md sprite-load rule. Never ask
  for a full variant.

**Decision for the owner (D8), sprite loading.** The options:

- (a) the 3D view fetches its own copy of the sheets (the spike does this:
  `manifest.json` + one atlas, 8 KB for Pikachu's Idle), which is simple
  and isolated;
- (b) it borrows the images Phaser already decoded for the hub, through
  `scene.textures.get(key).getSourceImage()`, which costs no extra bytes
  but couples the 3D view to a live Phaser scene and to
  `PokemonSpriteManager`'s refcounts.

*Recommendation: (a). The browser's HTTP cache makes the second fetch
nearly free, since the CDN serves `access-control-allow-origin: *` and the
same URL. It also keeps the 3D view out of the eviction rules CLAUDE.md
describes, which exist because sharing across scenes went wrong before.*

---

## §6 Water

One `ShaderMaterial` on a 300 × 300 unit plane of 150 × 150 quads (22,801
vertices). No render targets, no reflection camera, no depth texture. That
constraint is the design. A planar reflection re-renders the scene (twice
the draw cost), and a depth texture needs a second pass. Neither is
affordable on a mid-range phone at the resolutions we ship.

**Vertex shader.** Three summed directional sines (wavelengths about 18,
10 and 6 units) displace the height by at most about 0.19 units. The same
function in JS (`waveHeight`) moves the bobber, so it rides the same swell
the player sees.

**Fragment shader.** In order:

1. **Normal:** the analytic gradient of the three sines, plus two scrolling
   value-noise layers for ripples (3 taps each, by forward difference, so 6
   noise evaluations). The ripples fade out between 25 and 70 units, which
   is the anti-sparkle rule (§3.2).
2. **Fresnel:** Schlick with F0 = 0.02, scaled by 0.85. The water shows its
   body color looking down and the sky at grazing angles.
3. **Reflection:** the reflected ray is looked up in the **same analytic
   sky gradient the dome draws**, so reflections agree with the sky by day
   and by night at zero cost. The sun or moon glint is `pow(dot(R, L), 180)`.
4. **Body color:** shallow to deep by distance from the shoreline curve,
   evaluated in the shader. No depth texture is needed, because the shore
   is a known function.
5. **Foam:** a thin broken line where `toShore < 0.7`, thresholded noise.
6. **Fog:** manual, to the horizon color.

**Day/night.** The shader takes palette uniforms (deep, shallow, foam,
light color and direction, fog), cross-faded in JS. There is no second
shader.

**Cost, estimated.** The fragment path is about 80 ALU ops plus 6 value-noise
evaluations and no texture fetches. That is in the range mobile GPUs run at
full rate at 1080p. It is not measured on a phone (§9.2). If a phone falls
short, the ladder is, in order:

1. Pixel ratio 2 → 1.5 (`?scale=0.75` in the spike): 44% fewer fragments.
2. Drop the second ripple layer: −3 noise taps.
3. Plane to 96 × 96: −60% vertices, invisible at this camera height.
4. A "Low" quality toggle that swaps ripples for a 64 × 64 normal-map
   texture.

**Decision for the owner (D9), a quality setting.** *Recommendation: none
until a phone measurement says it is needed. An automatic pixel-ratio step
based on the first two seconds of frame times (the `bench()` hook in the
spike is that measurement) is better than a menu option nobody finds.*

---

## §7 Sky and day/night

The dome is a 400-unit sphere that follows the camera, drawn first and
pinned to the far plane. On it:

- **Gradient:** horizon to zenith, with `pow(y, 0.45)` so the horizon band
  is wide.
- **Sun or moon:** a disc with a smoothstep edge (so it does not crawl as
  the camera orbits) and a soft halo.
- **Stars:** at night, one hashed cell per about 0.36°, lit when the hash
  clears 0.996. They fade toward the horizon.

**The two palettes** (`DAY` / `NIGHT` in the spike) cover sky, water,
Lambert lights, fog, and the sprite tint. The spike cross-fades them per
frame.

- **Sun:** low, at 9° elevation and 10° left of straight out over the lake,
  so the default camera has the sun and its glitter path in frame.
- **Moon:** 10°, further left.

Dawn and dusk (D3) are a third and fourth palette in the same lerp.
*Built (F3D-6):* the blend scalar still runs 0 (day) to 1 (night); the
twilight stop sits at 0.5, and which twilight it is follows the clock —
dawn before noon, dusk after (`lakePaletteLeg` in `lake-time.ts`). So the D3
clock peaks each at its midpoint, 07:00 and 19:00.

---

## §8 The lazy-load boundary

### 8.1 What is in the chunk

The spike's chunk is `three.core.js` (187 KB in output) + `three.module.js`
(346 KB) + the spike's own code (28 KB). `three.module.js` is most of the
renderer, including its shader library, and it does not tree-shake much
further while `WebGLRenderer` is imported. The spike's other imports are
tiny existing chunks: `gamepad-poll`, `virtual-pad`, `reduced-motion`,
`environment` and the ngx-ui gamepad enum, together under 4 KB.

### 8.2 How it is loaded

- **Spike:** `main.ts` checks `?fishing3d=1` **before** bootstrapping
  Angular and dynamic-imports the spike *instead of* the app. Without the
  flag, the chunk is never requested. With it, no game code runs at all, so
  the "no game state changes" rule is kept by construction.
- **Real build:** the Lakeside 3D tab's component is a `@defer` block (or a
  dynamic `import()` in the tab's first activation). The chunk starts
  downloading when the pond dialog opens, as `@defer (on idle)` prefetch,
  and renders when the tab is chosen. Nothing about 3D is in the initial
  bundle or in the game's main chunk.

### 8.3 One canvas on top of another

The 3D canvas mounts in the pond dialog's content area (screen space, a CDK
pane) **above** the Phaser canvas.

- **While it is visible:** the hub scene is paused (`scene.pause()` +
  `game.loop.sleep()`, which stops Phaser's rAF). That keeps two WebGL
  contexts from both rendering at 60 Hz on a phone. `isUiCaptured` is
  already true while the pond dialog is open, so the walker does not move.
- **Keyboard:** `scope-phaser-keyboard.ts` already stops Phaser's
  window-level `preventDefault` from eating keys that a focused DOM control
  owns. The 3D canvas takes focus (`tabindex="0"`), so arrow keys reach it.
  Phaser's KeyboardManager still sees them, but a paused scene does not
  act on them.
- **On close:** `renderer.dispose()`, `renderer.forceContextLoss()`, and
  every geometry, material and texture disposed. iOS Safari caps live WebGL
  contexts at a small number and does not reclaim abandoned ones promptly.
- **Context loss:** `webglcontextlost` shows "The lake view was
  interrupted", with a button back to the 2D view. There is no auto-retry
  loop.

### 8.4 Capability gate

The tab appears only when all of these hold:

- `WebGL2RenderingContext` exists;
- a trial context can be created;
- `MAX_TEXTURE_SIZE >= 2048`.

three r185 needs WebGL2. The check runs once, when the dialog opens.

### 8.5 Budgets

`angular.json`'s production budget is **initial 4 MB warn / 7 MB error**.
The ticket quoted 3 MB / 6 MB, so the file and the ticket disagree. **The
file wins until the owner says otherwise.** The spike changes the initial
bundle only by the flag check in `main.ts`: +202 B on the 3.0 KB entry. The 3D chunk is lazy and not counted against `initial`. The
real build should add an `anyScript`-style guard for the 3D chunk (warn
at 700 KB raw), so a stray `import * as THREE` in a shared file is caught
the day it lands.

---

## §9 The spike

### 9.1 What it is, and what was measured

Open `/?fishing3d=1`. Options: `&dex=0007`, `&night=1`, `&az=<deg>`,
`&world=1`, `&scale=0.75`. The code is `src/app/features/fishing-3d-spike/`:

- `fishing-3d-spike.ts`: the scene, input, HUD and timing stub;
- `pmd-billboard.ts`: the sprite billboard and its CDN loader;
- `spike-shaders.ts`: all the GLSL;
- `spike-logic.ts`: the pure math, with a spec;
- `spike-tuning.ts`: its numbers.

It is throwaway. It has lint, tsc and tests, but it is not built to be
extended.

| Built | Not built |
|---|---|
| water shader (waves, ripples, fresnel, sky reflection, glint, shore foam, fog) | the wrangle |
| sky dome, sun / moon / stars, day↔night cross-fade (N, pad Y, button) | cast / bite / leap animations |
| leader billboarded on the jetty, Idle animation, row from camera angle, snapped vs world (B, pad X) | real fishing: no `FishingService`, no roll, no catch |
| orbit: mouse drag, wheel, touch drag, pinch, left stick, arrows/WASD, +/-; recenter (C) | Angular dialog chrome, i18n (the stub's English is spike-only) |
| timing bar stub: 3 stops, hatched centered zone, window ×1/×1.5/×2, `role="status"` lines | settings persistence, sound |
| HUD: FPS, frame p50/p95, buffer size, draw calls, triangles, texel scale, row, input→frame latency | |

**Measured (this box, `ng build` production, 2026-09-23):**

| What | Size |
|---|---|
| 3D chunk (`three` r185.1 + spike), raw | **561,572 B** |
| gzip -9 | **145,785 B** |
| brotli q11 | **120,826 B** |
| of which `three.module.js` + `three.core.js` | 533,437 B raw (95%) |
| of which spike code | 27,885 B raw |
| entry `main-*.js` (holds the flag check) | 3,221 B raw / 1,623 B gz; **+202 B** over the same build without the flag (3,019 B) |
| initial total (`ng build`, production) | 59.21 kB raw / 10.39 kB transfer, against a 4 MB warn |
| `three` license | MIT, present in `3rdpartylicenses.txt` |

### 9.2 What was not measured, and how to measure it

**FPS at 1080p and phone size, input latency, and the three screenshots
were not taken.** This automated job's runner forbids starting a browser
harness in its container, and this box has no browser outside Playwright's
cache. So the software-GL numbers the ticket asked for do not exist yet.
Software GL (SwiftShader) numbers would have been a *floor*: SwiftShader
runs this fragment shader on the CPU, and a real phone GPU does not. They
say little about a phone either way.

To take them (about two minutes, on any machine or phone):

1. **Serve:** `pnpm run dev` (or any build), then open
   `http://localhost:4201/?fishing3d=1`. On a phone, use the LAN address;
   the dev server already binds `0.0.0.0`.
2. **Read the HUD:** it shows live FPS and frame-time p50/p95, and
   **input→frame latency** p50/p95 per input kind: pointer (drag, wheel,
   the Stop button), key and pad. Latency is "event timestamp to the end of
   the first frame that rendered its effect". The compositor and display
   add at least one more vsync, which no page can observe.
3. **Get a clean sample:** in the console,
   `await __fishing3dSpike.bench(10000)` returns ten seconds of frame
   statistics.
4. **Screenshots:**
   - day: `?fishing3d=1`;
   - night: `?fishing3d=1&night=1`;
   - orbit: `?fishing3d=1&az=120`, the leader seen side-on, sheet row
     `left`/`right`.

   Or call `__fishing3dSpike.setOrbit(azDeg, polarDeg, distance)` and
   `setNight(true)` from the console.
5. **Software GL (the ticket's box number):** the same page in headless
   Chrome with `--use-angle=swiftshader --enable-unsafe-swiftshader`, at
   `--window-size=1920,1080` and at `390,844` with
   `--force-device-scale-factor=3` (capped to 2 by the spike).

**Expected, not measured:**

- **Desktop GPU:** vsync-bound (60/120 Hz). The scene is about 30 draw
  calls, which is nothing.
- **Mid-range phone:** 60 Hz at pixel ratio 2 is plausible, since the water
  is the only non-trivial fragment cost (§6). A 2018-class phone may need
  the ratio step.
- **Input latency:** one frame (≤ 16.7 ms at 60 Hz) plus event dispatch
  for pointer and key. For pads, up to one frame of polling on top of the
  browser's own gamepad sampling.

Until someone runs the steps above, treat all three as guesses.

### 9.3 What F3D-7 measured (2026-09-24)

The shipped view, not the spike: the e2e build, `__pmdTestApi.lakeside.bench(10000)`
(the spike's `bench()`, promoted), headless Chromium on SwiftShader (ANGLE,
Vulkan, Subzero) — the software floor, never a phone. Day scene, idle line.

| Viewport | Quality | Buffer (device px) | fps | p50 / p95 frame ms | Triangles |
|---|---|---|---|---|---|
| 1920×1080 @1x | Full | 874×396 | 26.1 | 15.9 / 83.3 | 59,712 |
| 1920×1080 @1x | Light | 874×396 | 40.5 | 16.6 / 64.2 | 22,904 |
| 390×844 @3x | Full | 637×567 | 28.0 | 16.1 / 80.3 | 59,656 |
| 390×844 @3x | Light | 318×284 | 54.7 | 16.6 / 44.8 | 22,848 |

- **The water is the whole cost.** Hiding it took the phone profile from 26
  to 54 fps; of the §6 ladder, a 64×64 plane alone gave 35, dropping the
  ripples alone 29, half the fragments alone 34.
- **So D9's step exists** (`LakeQualitySettingService`, the lake's "Detail"
  row): **Auto** (the default) benches the first two seconds after a one
  second warm-up and steps down to **Light** under 30 fps for the session;
  **Full** and **Light** can be pinned. Light is a 64×64 plane, the ripple
  layers and the reflected-sky lookup compiled out (`LAKE_LIGHT`), and the
  pixel-ratio cap at 1 instead of 2. On SwiftShader Auto picks Light at both
  sizes; on a GPU it should keep Full, but no real phone has been measured.
- **Superseded (2026-11-20):** the lake's own Detail row,
  `LakeQualitySettingService` and `ThreeAutoQuality` are gone. Detail is
  Settings → Video's (`GraphicsSettingsService`, #3531), as for the camp and
  the home room, read through `FISHING_3D.graphics` (`lakeGraphics` in `lakeside-scene.ts`):
  Light water at Low and on a software rasterizer, the near shore's reeds,
  rocks and trees scaled by the row's foliage density and cover share, the
  fog bounded by its draw distance, the pixel ratio its render scale under
  the player's DPR cap, and the fps cap holding the frame rate. Auto is
  `GraphicsAutoRun`, as in the camp. The renderer is a `ThreeStage`
  (doc 67 §3.1), and the gate no longer refuses a data-saving browser: the
  pond has no 2D fallback, and data saver is Auto at Low.
- **Fixed on the way:** the phone's buffer was 203×185 for a canvas covering
  955×877 device px — `devicePixelContentBoxSize` inside the zoomed pane
  under-reported by 3× (`lake-canvas-size.ts`), and the earlier 44–48 fps
  phone reading was that bug, not the lake.

---

## §10 Ticket breakdown (if the owner says go)

Each ticket leaves `main` green and the 2D fishing untouched.

| # | Ticket | Depends on | Size |
|---|---|---|---|
| **F3D-0** | Owner answers D1–D9 (§11). Delete `features/fishing-3d-spike/` and the `main.ts` flag in the same PR as F3D-1. | — | — |
| **F3D-1** | **Renderer shell.** `LakesideViewComponent` in the pond dialog behind `BALANCE.fish3dEnabled` + the capability gate (§8.4). `@defer` chunk, canvas lifecycle (create / pause Phaser / dispose / context-loss copy), resize in screen space, `fishing-3d.config.ts`. Sky + water + jetty ported from the spike, and the day/night source per D3. A chunk-size guard spec. | F3D-0 | M |
| **F3D-2** | **Sprites in 3D.** `PmdBillboard` promoted to `shared/lib/three/`: snapped billboard (D7), row picking + hysteresis (keep `spike-logic.spec.ts`), feet from the `Shadow` atlas, hand anchor from `Offsets` for the line, night tint. A `fishing` role set in `sprite-animation-sets.ts`. Loading per D8. | F3D-1 | M |
| **F3D-3** | **Camera + input.** Orbit per D4 (left/right stick split), mouse / wheel / touch drag / pinch, the touch reel pad, recenter. Reduced-motion snap. `LibGamepadService` for the dialog chrome, and `activeGamepad()` for the view, with overlay-prefixed ids. | F3D-1 | M |
| **F3D-4** | **The 3D reel machine.** `FishingMachine3d` in `features/fishing/lib/`: pure, time-stepped, the **fixed draw count** (§2.1), wrangle (§2.2) + timing (§2.3) with D5's miss rule. The §2.6 knobs in `balance.config.ts`. Patient / Simple / window-scale settings (§2.4) persisted with the existing two. Specs as `fishing-machine.spec.ts` does it. | — (parallel to F3D-1) | M |
| **F3D-5** | **Wire it.** The view drives `FishingService` with `FishingMachine3d`: cast / bite / strike / wrangle / timing / land / escape presentation, the leap (§2.5), SFX + haptics, catch dialog unchanged. **Parity spec:** a simulated player on both reels, per tier, within an agreed gap (§2.3). | F3D-2, F3D-3, F3D-4 | L |
| **F3D-6** | **Art pass.** D2's direction: jetty / shore / reeds textures, far bank, dawn/dusk palettes, rim light. `pnpm run validate:story-keys` for the new `story.fishing.ui.lake.*` lines in en / es / ja. | F3D-5 | M |
| **F3D-7** | **A11y + perf verification.** Screen-reader walk of every phase (§3.4), reduced motion on/off, 200% zoom in the dialog, phone FPS on two real devices with the `bench()` hook, and a quality step if needed (D9). One e2e probe that opens the tab, casts, and asserts the canvas renders. That is the only thing here that needs a browser. | F3D-5 | S |

Rough total: about 3 M-sized tickets of engine work (F3D-1 to F3D-3), one
of logic (F3D-4), one L of wiring, then art and verification.

---

## §11 Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Where the 3D view lives: pond-dialog tab / global setting / its own station | **tab**, then a setting if it earns it |
| D2 | Art direction: flat low-poly / pixel-textured / painted from PMDO maps | **pixel-textured near, fogged low-poly far** |
| D3 | Time of day: device clock / toggle / both | **clock + override**; no gameplay effect |
| D4 | Which stick orbits during the wrangle | **left orbits outside the wrangle and pulls during it; right always orbits** |
| D5 | Timing miss rule: all-or-nothing / stamina with ≤2 misses / tension | **stamina, ≤ 2 misses** |
| D6 | Renderer: three.js / enable3d / Phaser-only / raw WebGL / shared context | **three.js, own canvas** |
| D7 | Billboard: pixel-snapped integer scale / smooth world-space | **smooth world-space** since 2026-12-21 (was snapped) |
| D8 | Sprite images: own fetch / borrow Phaser's | **own fetch** |
| D9 | A graphics-quality setting | **none yet; auto pixel-ratio step if a phone needs it** |

Not a decision, but worth knowing: the ticket's bundle budget (3 / 6 MB)
is not what `angular.json` enforces (4 / 7 MB). See §8.5.

## §12 The reel as shipped (2026-10-21)

Owner ask: make the catch "more like our FriendSlop fishing" — hold to move
a band onto a moving fish, not one reaction press. The shipped lake now runs
cast → wait → bite → **reel** → landed / missed:

- The strike on the bite hooks the fish; the same button, HELD, lifts a
  catch band up a vertical water column and letting go lets it sink
  (gravity, a soft bounce off the bottom). The fish darts to seeded depths;
  a catch meter fills while it is inside the band and drains outside. Full
  lands the bite's roll, empty loses it.
- The sim is `features/fishing/lib/reel-sim.ts`, a port of FriendSlop's
  `FReelSim` (HangoutFoodData.cpp) on fixed 60 Hz steps with a hashed seed,
  so it is deterministic and unit-tested (a look-ahead controller catches
  every tier, no input always escapes). Numbers live in
  `BALANCE.fishReel`: rarer tiers fight harder (narrower band, faster
  darts, slower fill), each species nudges its tier, a better rod widens
  the band.
- Hold sources: the strike key(s), mouse or finger on the button, the reel
  panel or anywhere on the lake, the pad's strike button; a screen reader's
  activation toggles the hold. The prompt names the button for the device
  in use. Reduced motion stops only the fish's wiggle.
- **One mechanic, no settings** (owner 2026-11-20). The bite waits for
  the strike with no timer (`BALANCE.fishStrikeWindowMs` is deleted), and
  every reel runs on what were Easy reel's numbers, `BALANCE.fishReel.calm`
  (band +0.12, fish speed ×0.6, fill ×1.25, drain ×0.5), with a better rod
  still widening the band on top. The Controls panel lost its Patient
  fishing and Easy reel checkboxes and the miss and escape cards their
  tips; it keeps the controls line and the Detail (quality) step. Old saves
  keep the `patientFishing` / `easyReel` profile settings keys, unread. On
  those numbers a band simply held at the top lands most fish whose darts
  stay high (500 seeds on an Old Rod: 452 commons, 175 legendaries), so
  one held button is enough to play, and following the fish is what lands
  the rest.
- The reel stays local. Since the shared pier (doc 108, §13), the others at
  the lake see what your line is doing and the Pokémon you landed, never the
  reel itself.

## §13 The near scenery as models (2026-11-20)

The jetty, the shore and the near bank are 3D models now, loaded through
`PmdModelLibrary` over `MODEL_REGISTRY` at the video preset's
`modelTier`, wired exactly as the camp's view wires it (`onTimeout` to
`ConnectionHealthService.record`, `ModelPrefetchService` for the tier
manifest and the bytes fetched ahead, and the dev and e2e preview registry
of `model-preview.ts`). The water, the sky and the far bank are unchanged:
the far bank stays fogged low-poly (D2's (a) half).

- **Where things stand** is `FISHING_3D.dressing`, laid out by
  `view-3d/lake-layout.ts` (pure) and drawn by `view-3d/lakeside-dressing.ts`,
  one instanced draw per mesh of a slot however many pieces stand it.
- **Three kinds of piece.** The lake's own slots (`lake_*`, below) are
  shipped on 2026-11-20 (the Tripo set). While a file loads, or on a miss,
  the jetty, both reed slots and the pebbles draw the procedural piece from
  the same seeds, and the other lake slots draw nothing. The
  camp's shipped landscape models stand on the near bank (grass, ferns,
  bushes, mossy rocks, boulders, stumps) and as the near trees (pine,
  conifer C, conifer A for the procedural trees' three sizes, which are
  their placeholders while a file loads or on a miss). The camp's bench,
  crate, barrel and iron lantern stand at the fisher's spot.
- **Units.** Registry sizes are camp units (1/32 a texel). The lake's world
  is 1/24 a texel, so a camp model stands at (1/24) / (1/32) = **4/3** its
  row's size (`dressing.campToLake`). A `lake_*` row is sized in lake units
  already and stands at its row's size. A pebble model stands the width of
  the procedural rock it replaces.
- **Out of the shot.** Every piece but the jetty keeps off the leader's spot,
  and off each camera stop's lines (nearest, opening and farthest zoom) to
  the leader's head and feet and to the bobber, plus the leader's own line
  out to the bobber (`lakeSightClear`). The scatters draw again where a
  piece would block; the hand-placed ones are held to it by
  `lake-layout.spec.ts`. Every camera stop swings right (+x), so the
  fisher's things sit on the jetty's left.
- **The shared pier** (doc 108) is on: `BALANCE.sharedPier`. Off, the lake is
  yours alone and nothing about it is sent. `PierService` is who is there, and
  the rest of this list is how they are drawn, named and heard.
- **The shared pier's arms** (doc 108 §3) are two more `lake_jetty` pieces,
  turned sideways off the deck's end (`lakeArms`), up while
  `PierService.armsUp()`. The lily pads and the mooring post then stand at
  their `withArms` places, and the arms shade the water as the deck does
  (`uArmsRect`). With no arms the lake is as this section lays it out.
- **The other anglers** (doc 108 §4, §8) are `LakesideAnglers`: one
  billboard each, in the coat, form and look the town draws, and at most
  five draws for everybody's tackle together: the rods, the lines, the
  bobbers, the "!" and the splashes (`LakesidePierTackle`). Their pictures load after the leader's and
  the lake's, nearest first, `FISHING_3D.pier.loadsAtOnce` at a time, and a
  picture nobody uses any more is freed at once (`LakeSheetPool`). While the
  arms are up, the leader is drawn over an arm's post or a neighbor that
  stands between them and the lens (`keepLeaderInSight`).
  `__pmdTestApi.lakeside.stageAnglers(n)` stands made-up ones for a frame
  bench or a capture.
- **Names, bubbles and emotes** (doc 108 §4) are HTML over the canvas,
  `LakesideLabelsComponent`, placed on every drawn frame from the heads the
  scene reports (`eachHead`). `namedAnglers` says who is named: your party,
  the three nearest places, and whoever holds a catch up or just spoke.
  `layoutPierLabels` keeps each label inside the lake's edges and clear of
  everything that wears `data-screen-notice-avoid`, and of the chat. Bubbles
  are placed first, so a name moves up out of a bubble's way, and a label with
  no clear place is left out. What is said is `LakeSpeechService`'s, off the
  town's `CHAT_BUBBLE`, performed by the town's `EmoteStage`; any phase of an
  angler's line ends their emote, as walking off does in town.
- **A rare catch and its cheer** (doc 108 §4) are `LakeCheerService`'s: one
  line under the log and a Cheer button, for `FISHING_3D.pier.cheerOfferMs`.
  They wait while your own bite is on, while you reel and while a side panel is
  open. Their time starts when they show, and starts again after a wait. They go
  with an angler who leaves or is muted. A cheer is the starter emote
  `emoji.happy`, sent by `ChatService`, and one it refuses leaves the button.
  `FISHING_CHEER` (H, pad Y) presses it too, and takes its key from the camera
  only while there is somebody to cheer for. Your Pokémon turns to them, hops
  and faces the lake again (`cheerFor`); under reduced motion it only turns.
- **What a screen reader hears.** The canvas's name says how many others are
  fishing, a rare catch and your cheer are said in a polite region, and your
  own bite is the one assertive line. Nobody else's casts and bites are said.
  A chat line is said by the chat's own live region, which the pond's dialog
  takes in (`FullViewComponent.owns`). An emote is said once, by the lake. The
  Landing's chat layer under it is quiet while the lake is up
  (`chatShownElsewhere`). The labels are hidden, since the "Fishing now" list
  names everyone.
- **The "Fishing now" button and panel** (doc 108 §7) are the pond overlay's
  third: the count on the bar, and `PierListComponent` with Invite and Mute &
  hide for a stranger. A mute takes its angler off the list, the count and the
  lake at once.
- **Detail.** The scatter and the bank thin by Settings → Video's density
  (`foliageDensity × coverShare`, `lakeSceneryCount`, per batch); the jetty
  and the fisher's things always stand. A tier change asks again and frees
  the old tier's files once the new ones stand.
- **Color.** The lake is pixels in, pixels out (§5.3): a model's textures
  are read as stored and its linear color factors as the display values
  they stand for (`lakeModelLook`), with three's color management switch
  untouched. Models render smooth, as everywhere (`smoothModel`).
- **Chunk.** GLTF, Draco and KTX2 stay the library's dynamic imports, so
  the lake's chunk holds no loader: 138 KB gzip with the library, under
  the 150 KB line (`lakeside-chunk.spec.ts`, which counts a dynamic import
  as the chunk of its own it is).

### 13.1 The operator's model list (the Tripo set)

Each is one master, derived into the `phone`, `desktop` and `high` tiers
(`pnpm run models:tiers`), uploaded as `models/<id>.<tier>.glb`. Size is the
model's **longest side in lake units** (1/24 a texel; the leader is about
one unit tall). The **front faces +Z**, towards the shore and the camera.
Its base, the lowest point, is where it is placed. Shipping one is swapping
its `lakeSlot('<id>')` row for `shipped('<id>', <size>, <base>)` with the
base measured off the desktop tier, plus its `kind: "model"` credit row in
`public/asset-attribution/manual.json`.

| id | what it is | size | notes |
|---|---|---|---|
| `lake_jetty` | The wooden jetty: a plank deck 1.6 wide on two stringers and three pairs of posts | 7.5 | Long axis along Z, the shore end at +Z. The deck's top 1.6 above the posts' feet (placed at y −1.15, so the deck is at the leader's 0.45). Replaces the procedural jetty. |
| `lake_mooring_post` | A weathered mooring post with a coil of rope, standing in the shallows | 0.9 | Beside the jetty's left side. |
| `lake_reeds_a` | A tall clump of reeds and cattails | 1.8 | Stands in the shallows; alternates with `_b` along the shore. Replaces the reed cards. |
| `lake_reeds_b` | A shorter, wider clump of reeds | 1.4 | As `_a`. |
| `lake_lily_pads` | A floating cluster of lily pads, one flower | 1.2 | Flat on the water (y 0.02), the size across. |
| `lake_pebbles` | A small cluster of smooth shore pebbles | 0.8 | Across. Stood at each procedural rock's width (0.7 to 1.9 times). Replaces the rocks. |
| `lake_driftwood` | A bleached, branching driftwood log lying on the sand | 2.0 | On the beach left of the jetty. |
| `lake_tackle_box` | An open tackle box with lures | 0.45 | On the deck beside the leader. |
| `lake_bait_bucket` | A small tin bait bucket | 0.35 | On the deck beside the leader. |
| `lake_signboard` | A wooden signboard on a post, its face blank (no lettering) | 1.4 | At the jetty's foot. |

### The pond in the packs' look (2026-12-22, `packsOn()`)

With the switch on, `pondRegistry` (`season-models.config.ts`) swaps the
shore's model rows: the bank's trees, bushes and rocks are the season's
own files, shared with the camps, and the jetty, its props, the reeds, the
lily pads and the pebbles are `season/pond/*` all year. Every file fits the
box of the model it takes over, so no piece, sight line or contact moves.
The bank's grass is painted from `LAKE_SEASON_GRASS`, and winter stands no
tufts. High draws 588,000 triangles where the drawn models took 901,000,
Low 72,000 on a phone. The files are purchased: they are not in this
repository, and players keep the drawn pond until they are on the CDN.

## §14 Open items

The proposal's plan (§10, F3D-0 to F3D-7, and the §11 decisions) is
superseded by what shipped: the pond opens the 3D lake (#822), the reel is
§12's hold-to-lift, Detail is Settings → Video's, and §13.1's ten `lake_*`
models shipped on 2026-11-20.

- #822 done: the lakeside view as the pond's only fishing view, in a
  full-view overlay, with one strike and the hold-to-lift reel (§12); the
  wrangle and timing phases and the Patient/Simple options were never built.
- #8008: the shared pier (doc 108), whose own list says what is left.
- none (needs real phones, which no automated job has) F3D-7's phone frame
  rate: §9.3 measured only SwiftShader, and "no real phone has been
  measured" still stands; Auto's verdict on a phone GPU is unverified.

