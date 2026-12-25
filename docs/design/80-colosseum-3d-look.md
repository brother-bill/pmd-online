# 80 — The Colosseum in 3D: one light for the stone and the cards, measured

Written by automated job 6894 (2026-11-24) for ticket #4855 (parent #4819).
Doc 79 measured why placed objects in the camp and the room do not read as
one space. This doc runs the same method on the Colosseum's 3D view
(`features/colosseum/view-3d/`), changes what it found, and measures again.

Paths are relative to `src/app/` unless they start with `scripts/` or `docs/`.

Out of scope, as the ticket says: moving the view onto `ThreeStage` or the
shared rig (doc 67 §3.1 lists that move as its own step). The view keeps its
own `WebGLRenderer` and still reads `ThreeQualitySettingService` (High is
`full`, Low is `light`).

## §1 The instrument

**`features/colosseum/view-3d/colosseum-3d-probe.ts`** holds doc 79's
switches, adapted to this view. Each one flips one thing on the live
renderer and scene, and `restore()` puts back everything a switch or a hide
touched. It is reached only through `__pmdTestApi.colosseum3d.look()`, so
only where `__pmdTestApi` exists (the dev server, or
`environment.debugHooks`). It is a dynamic import, and so a chunk of its own
that no player fetches: `colosseum-3d-chunk.spec.ts` asserts that it is not
in the view's chunk.

| switch | states | what it flips |
|---|---|---|
| `toneCurve` | none · aces | `renderer.toneMapping` (the view's exposure, 1) |
| `fog` | off | `scene.fog` |
| `contact` | off | the contact blobs under fighters, hosts, props and the crowd |
| `cardLight` | unlit | every card's `uLight` forced to white: the cards unlit, the stone still lit |
| `shadowMap` | off | the sun's shadow map |
| `albedo` | flat | everything as its own albedo: the stone as an unlit copy, the cards unlit, no fog, no curve |

**`scripts/probe-colosseum-3d-look.cjs`** drives it. It boots the built e2e
app under SwiftShader at 960×540 and opens the arena in 3D at a quality. It
plays exhibition row 4 (seed 20261121) and pauses it **at its bell**: the
walk-on is done, both lines are on the sand and no turn has played. The
presenter's `play` is wrapped to call the scene's own `setPaused` as it
starts, so the first turn waits at its edge. A pause a set time into the
bout did not give one frame: on the scene's clock or on the wall's, the
walk-on starts a varying time after the sprites load from the CDN, and five
captures showed three different moments. At the bell every run gives the
same frame: the fighters' masks match pixel for pixel between the before
and after builds, at both qualities. The HUD, the overlay, the move VFX and
the side rings (UI, as doc 79 hid its outline rings) are hidden for every
capture.

How a capture is read (sRGB as drawn; L is Rec. 709 luminance 0–255; warm
is mean R over mean B):

- **Masks**: one capture with everything, then one with each fighter, the
  props or the crowd hidden. The pixels that change belong to that card.
- **floor** and **stands**: 5×5 windows at the pit's tile centers and the
  seat tops' tile centers, with masked pixels left out.
- **fighters L/ring** and **contact**: doc 79's body, ring and contact
  measures, per fighter.
- **gain**: each part's L over its L in the `albedo=flat` capture. This is
  the light that part takes, with its albedo divided out. **light spread**
  is the range of ln(gain) over floor, stands, fighters, props and crowd.
  It is 0 when every part takes the same light, and it is this doc's "one
  light" number. **warm spread** does the same for how much the light tints
  each part.

Run it with `node scripts/probe-colosseum-3d-look.cjs <base> <out>`, print
the tables with `--table <out>/results.json`, and make side-by-side pairs
with `--compare <before> <after> <out>`. The committed sets are
`records/review/3d-look/colosseum/before/`, built from 96aa88f6e,
`records/review/3d-look/colosseum/after/`, and the pairs in
`records/review/3d-look/colosseum/pairs/`.

## §2 Before: what the code did, and what it measured

As shipped (96aa88f6e):

1. **The stone was lit and the cards were not.** The bowl is
   `MeshLambertMaterial` under a `HemisphereLight` (sky 0xfff2de, ground
   0x5a3c2a, 1.9) and a warm `DirectionalLight` (0xffe0b0, 1.5). Every
   card, whether fighter, host, prop or crowd body, was its texels times a
   tint, with no light at all.
2. **No tone curve** (`NoToneMapping`), as in the room.
3. **No shadow map.** Torch and brazier point lights lit the stone only.
4. **A contact blob** under fighters, hosts and props (opacity 0.42 and
   0.35), drawn on the floor without the camera's foreshortening, so at a
   54° pitch it read narrower than it was drawn. The crowd had no contact.
5. **The fog** reached the stone only (`ShaderMaterial` cards ignored it).

| quality | light spread | warm spread | gain floor · stands · fighters · props · crowd | fighters L/ring · contact | floor L |
|---|---|---|---|---|---|
| High | 0.084 | 0.250 | 0.926 · 0.919 · 1 · 1 · 1 | 0.996 · 0.945 | 118.0 |
| Low | 0.086 | 0.244 | 0.922 · 0.918 · 1 · 1 · 1 | 0.997 · 0.945 | 117.5 |

Read:

- **The cards and the stone did not share a light.** The stone took 0.92 of
  its painting and the cards took exactly 1: a fighter read 7.5% brighter
  against its floor (L/ring 0.996) than the art paints it (0.926).
- **Only the stone was tinted.** Warm spread 0.25: the warm sky and sun
  shifted the stone's R/B and left every card at its painted hue. This is
  the largest number in the table, and it is what reads as "pasted on".
- **The blob barely grounded anyone.** Turning it off moved contact from
  0.945 to 0.974, and changed 0.2% of the frame.
- **ACES** (`toneCurve=aces`) would have lowered the light spread a little
  (0.084 → 0.073), but nearly doubled the warm spread (0.25 → 0.47).

## §3 What changed

**One light** (`COLOSSEUM_3D.light`):

- a sky 0xfff8ee over ground 0x5a4232 at 2.15;
- a sun 0xffeccf at 1.7 from the south-west (`sunFrom`).

The numbers were balanced so the pit floor's top lands on its painting
(gain 1.00), a little warm (R/B ×1.14), with a standing card a little under
it (0.95). The stone takes this light through three's Lambert, and every
fighter, host and prop card takes it through `cardLight`
(`shared/lib/three/card-lighting.ts`, as the camp's and the room's actors
do). That is the same hemisphere, sun and flame point lights, worked out on
the CPU at the leaned normal a standing card takes, and passed as `uLight`.
A card's texels are decoded to linear before the multiply, and the card
programs end in three's tone-mapping and color-space chunks. The curve and
the output encoding are therefore the renderer's, for the stone and the
cards alike. A move's VFX card keeps a white light: it is light, not lit.

**The crowd** takes the same light: the sky and the sun at a seat halfway up
the bowl. Each body takes its own share of the sun (`aSun`), worked out once
when the stands are seated.

**A contact cue under every card.** The blob texture now has a dark core
where the feet meet the ground (opacity 1 → 0.8 → 0.32 → 0). Since
2026-12-24 it lies where the 2D shadow is and is as wide, one of three
fixed sizes (`SHADOW_WIDTH_PX`), divided by sin(pitch), so it reads round
from the camera. Peak
opacity is 0.6 under a fighter or host and 0.45 under a prop. Each crowd
body has a blob on its seat at 0.38, dimmed by row as the body is. The
crowd's blobs are one batch, drawn once, and they stay on the seat when a
body hops.

**The fidelity pass:**

- **The bowl casts a shadow at High.** The sun has a 2048 shadow map that
  covers the whole bowl. Only the stone casts and receives, and the stone
  never moves, so the map is drawn once a pit (`shadowMap.autoUpdate =
  false`, `needsUpdate` in `placeSun`). It costs nothing per frame after
  that. Low has no shadow map, as before.
- **A card is shaded where the stone is.** `heightGrid` and `sunVisibility`
  (`colosseum-3d-arena.ts`) march from a card toward the sun over the bowl's
  own tile heights. They test it at the card's feet, middle and head, so a
  card that crosses a shadow's edge shades by degrees. These are the same
  columns the shadow map draws the bowl from. The crowd's bodies take the
  same test per seat. Where the view casts no shadow (Low), the test is
  skipped and every card takes the full sun, as the stone does.
- **The cards take the scene's fog**, as the stone does.

## §4 After: measured

| quality | light spread | warm spread | gain floor · stands · fighters · props · crowd | fighters L/ring · contact | floor L |
|---|---|---|---|---|---|
| High | 0.073 | 0.033 | 1.008 · 1.002 · 0.947 · 0.996 · 0.937 | 0.874 · 0.914 | 128.4 |
| Low | 0.061 | 0.013 | 1.004 · 1.001 · 0.946 · 0.975 · 0.945 | 0.875 · 0.914 | 127.9 |

Each switch on the after build:

| switch (High) | light spread | warm spread | contact | frame changed · Δ L |
|---|---|---|---|---|
| as shipped | 0.073 | 0.033 | 0.914 | – |
| `toneCurve=aces` | 0.127 | 0.259 | 0.912 | 42% · +4.5 |
| `cardLight=unlit` | 0.008 | 0.134 | 0.915 | 7.3% · +1.1 |
| `contact=off` | 0.081 | 0.033 | 0.972 | 1.2% · +0.4 |
| `shadowMap=off` | 0.073 | 0.033 | 0.914 | 3.6% · +0.8 |
| `fog=off` | 0.073 | 0.033 | 0.914 | 0% |

Read:

- **One tint now.** The warm spread fell from 0.25 to 0.033 at High and
  from 0.244 to 0.013 at Low. Every part takes the same R/B shift (warm gain
  1.13–1.14 on floor, stands, fighters, props and crowd).
- **The stone lands on its painting** (gain 1.00, floor L 128 against 127
  as painted), so the J toggle between 2D and 3D no longer dims the arena.
- **The light spread also fell** (0.084 → 0.073 at High, 0.086 → 0.061 at
  Low). What is left is the cards' 0.95 against the stone's tops. That is
  chosen: a standing card faces sideways, as a riser does, and takes less
  of the sky than a top face. Unlit cards (`cardLight=unlit`) would bring
  the light spread to 0.008, but put the warm spread back to 0.134. That
  trades the larger fault back in for the smaller one.
- **The contact cue now grounds.** Contact under a fighter is 0.914, against
  0.945 before, and the blobs' own share doubled (`contact=off`: +0.058,
  against +0.029 before). The crowd's blobs show on the stands too (stands
  gain 1.016 with them off).
- **The bowl's shadow** changes 3.6% of the frame at High: the floor at the
  foot of the south wall, and the west faces. It moves none of the
  summary numbers, because the probe samples the floor and the seats away
  from the walls.
- **The fog** starts past everything this camera frames (0% of the frame),
  as doc 79 found in the camp.

## §5 Decided: no tone curve, exposure 1

**This view stays on `NoToneMapping`.** ACES at the view's exposure:

- doubles the light spread (0.073 → 0.127) and sends the warm spread back
  to 0.26, close to where the cards started;
- changes 42% of the frame, lifting the floor 11 L over its painting.

ACES lifts the bright stone more than the darker cards and shifts their hue
apart. The before build showed the same (warm spread 0.25 → 0.47). The
other reason is the J toggle. It switches the same bout between the 2D
painting and this view, so the 3D picture should keep the painting's
values, and a curve cannot do that without a re-grade of every intensity.
Exposure is folded into the light's intensities (`skyIntensity`,
`sunIntensity`), which were balanced against the painting. With no curve,
three ignores `toneMappingExposure`.

Only exposure 1 was measured. Whether some other exposure brings ACES's
floor back onto the painting is untested. It would not remove the hue shift,
which comes from the curve's per-channel shoulder.

This does not follow doc 79's fix order for the camp and the room (one
curve for both). Since #1859 the room and its yard stand on the shared light
rig (`shared/lib/three/stage-look.ts`, ACES at a row's exposure), so the
Colosseum is the one 3D view without the curve. Those views have no 2D
painting of the same moment to match, and this one does. Moving the view
onto that rig is the separate step doc 67 §3.1 lists. If it moves, the
rig's `applyTo` would put ACES back, so the move should either skip
`applyTo` or redo this measurement under the curve.

## §6 Cost

- **Chunk:** the 3D view's lazy chunk went from 106,696 B to 108,594 B gzip
  (+1,898 B), under `COLOSSEUM_3D.maxGzipBytes` (120,000 B,
  `colosseum-3d-chunk.spec.ts`). The probe module stays out of it.
- **Draws:** 97 → 98 (the crowd's blobs, one batch). The shadow map is
  one extra pass a pit, at High only.
- **CPU:** `cardLight` runs once per fighter, host and prop card per frame,
  over the sky, the sun and at most 8 point lights (High; 2 at Low).
  The crowd's light is one `cardLight` a frame for every body, and each
  body's sun share is worked out once, when it is seated.

## §7 Not measured

- **A real GPU.** Everything above ran under SwiftShader on the fleet box.
- **Mid-bout frames** (a move's flash, a faint's fade). The probe pauses at
  the bell, where nothing is moving. A VFX card keeps a white light by
  design.
- **The other pits and rows.** Row 4 has one pit size, and the light is the
  same for every row.

## §8 Open items

- #4855 done: one light for the stone and the cards, measured before and
  after (§3, §4), with the view kept on `NoToneMapping` at exposure 1 (§5).
- none (owned by doc 67 §3.1) moving the Colosseum's view onto
  `ThreeStage` and the shared rig. When it moves, it skips the rig's
  `applyTo` or repeats §5's measurement under ACES (§5).
- none (not planned: the fleet box has no GPU, and the probe pauses at the
  bell) the readings §7 lists as not taken: a real GPU, mid-bout frames, and
  other pit sizes.
