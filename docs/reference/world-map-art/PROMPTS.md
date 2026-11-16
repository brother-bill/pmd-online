# World map art: prompts, references and revisions

These are the briefs the W2 package was produced against, in doc 42 §2's
four-line format. As doc 41 §9 asks, each one also names **where on the
backdrop the motif lands**.

**No image generator produced these files.** The job ran on a box with no
imagegen skill or service, no `~/pokemon-assets` (so no `pixelize.py`,
`crop-decor.py` or `custom/PROMPTS.md`), and no credentials for a paid tool.
Buying a service or creating credentials was out of scope. The prompts below
were therefore executed by hand, as the procedural painter in `pipeline/`
(README §Provenance). They are kept paste-ready, so the owner can run the
same briefs through Retro Diffusion / PixelLab later. If they do, every
result goes through `pixelize.py --palette <Object-only>` and is judged
against `previews/annotated-x3.png`, the same as this package was.

Coordinates are SOURCE px of the 640×360 painting. They equal
`WORLD_MAP_NODES` in `src/app/features/town/config/world-map.config.ts` divided by
three, never the superseded first-draft table in early doc 41.

## Shared invariants

- **Light** comes from the top-left everywhere. Slopes falling away to the
  north-west are lit and the shadow falls down-right.
- **Outline:** props and emblems carry a 1 px `#635A63` gray-purple outline,
  with cream `#FFFFC7` highlights. Terrain has no global outline
  (doc 41 §4.2).
- **Palette:** colors come from the PMDO Object family only
  (`pipeline/object-palette.json`, 614 colors from the 89 dump sheets).
  The backdrop is capped at ≤ 64 colors and each sprite sheet at ≤ 32.
- **Never painted:** text, roads, state indicators or node frames. The
  overlay draws all of those in its chrome and SVG layers.

## Backdrop

```text
— feature/world-map/backdrop.png —  procedural painter (RD Plus / PixelLab fallback) · 640×360 px
Subject: one coherent continent seen in the PMD 3/4 oblique view: sky band y 0–83 with
  low cumulus, open sea to the south and south-east, the north-west corner torn away into
  unpainted void; a single landmass whose terrain changes by region along the road.
Style: Pokémon Mystery Dungeon (PMDO) ground-map painting, 24 px motif grid, 640×360 px
  canvas, one opaque image, no text, no roads, no characters, no frames, no UI.
Palette: PMDO Object family — 4-step green ramp, warm wood ramp, stone gray ramp, glass blue
  sea, cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline on props only, ≤64 colors,
  light from the top-left, a soft ground shadow down-right of every raised landform.
```

Where each motif lands (screen px = config ÷ 3; the label side is the
config's):

| Node | Source px | Terrain painted around it |
|---|---|---|
| Pit | (46, 299) | grassy hill west of town, its south face a cut earth bank with a stone-rimmed shaft and worn steps just below the frame |
| Raid | (100, 333) | open southern sea: a column of star-glint reflections and four-point sparkles, a small islet to the west |
| Hometown | (140, 272) | dense pinewoods in two lobes with gray crag outcrops; a clearing left for the square at (75, 290) |
| Sealed Coast | (213, 315) | gray-stone heath, a gray cliff to the sea, a sealed arched door with a gold boss set in the cliff at (242–250, 318–329), shingle boulders |
| Sky Spine | (297, 260) | a snow-capped range rising behind the node (summit ≈ (282, 186)), lower front range, flat cloud bands across its middle — the weather beneath it |
| Riven Hours | (373, 302) | a khaki-stone plateau cut into seven offset slabs by dark cracks, its south face banded strata, rubble at the foot |
| North Reach | (475, 245) | snowfield with wind-cut drifts, snowy pines and rocks at the fringe, a snow-capped boulder at (444, 258) with the furrow to its old seat |
| Lanterns | (555, 177) | low marsh: pools rimmed with reeds, ten lit lanterns on posts with dithered glow |
| Riftfall | (477, 107) | five islands hanging over the north-east sea, turf tops, rock-and-root undersides, a thread of falling water, shadows on the water down-right |
| Sunless Span | (358, 135) | dark flat country under a permanent storm-cloud deck, drizzle hatching beneath |
| Hollow Crown | (243, 100) | a raised green with a pale paved ring and eight pillars (two broken) on an ellipse that clears the 40 px frame |
| World's Edge | (133, 63) | the painting's rip: void `#181818` to the north-west, a ragged cream paper lip, scraps of sky and grass drifting off |

## Node frame

```text
— feature/world-map/node-frame.png —  procedural painter (RD Plus / PixelLab fallback) · 240×40 px
Subject: six 40×40 frames in a horizontal strip — locked-a, locked-b (a squat stacked gray
  stone cairn with a padlock-shaped notch cut in its crown), open-a, open-b (a round brass
  signpost ring on two wooden feet around a planked wood disc), cleared-a, cleared-b (the
  same ring with a gold five-point star standing above its top arc).
Style: Pokémon Mystery Dungeon object sprite, front view, 40 px frames, transparent background,
  center 32×32 kept clear for an emblem drawn over it, no text, no character.
Palette: stone gray ramp, brass ramp, warm wood ramp, gold star, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left; each a/b pair shares
  its silhouette exactly and differs only by a moving glint.
```

## Emblems

Every emblem uses the same last two lines:

```text
Style: Pokémon Mystery Dungeon object sprite, 32×32 px canvas, subject inside a 24 px circle,
  transparent background, no text, no frame.
Palette: Object family ramps, cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline,
  ≤32 colors, light from the top-left; must still read as a flat gray silhouette (locked).
```

| File | Subject line |
|---|---|
| `the-hometown-wilds.png` | two pines, one taller, rising over a gray crag |
| `the-sealed-coast.png` | a sealed arched stone door with a round gold seal across its seam, half-buried in gray shingle |
| `the-spine-of-the-sky.png` | a single snow-capped peak with a white cloud band across it below the summit |
| `the-riven-hours.png` | a cream clock face split by a zigzag crack, the right half dropped 2 px, its hands broken across the gap |
| `the-northern-reach.png` | a snow-capped boulder sitting right of its old seat, the furrow it left trailing back left |
| `the-lantern-marches.png` | a lit lantern on a post over reeds standing in a line of water |
| `the-riftfall-isles.png` | a small floating island — turf, a pine, a rock-and-root underside, a thread of falling water and nothing below |
| `the-sunless-span.png` | a gold sun half-hidden behind one flat, unbroken slate cloud band |
| `the-hollow-crown.png` | five round pillar tops in a ring, seen from above, each casting its shadow down-right |
| `the-worlds-edge.png` | a parchment sheet with painted marks, its right edge torn, black void beyond |
| `pit.png` | a dark oval shaft mouth in a stone rim with a stair descending into it |
| `raid.png` | a gold four-point star with a tail streaming down-left |

## References

- **Terrain style:** the converted PMDO district paintings on the live CDN,
  fetched read-only as references and not committed: `feature/district/`
  `forest.png`, `canyon.png`, `north-v3.png`, `snow.png`, `peak.png`,
  `cliff.png` and `spring.png`. These set the 3/4 cliff faces, banded
  strata, bright 4-step greens, shaded water rims and the scale-patterned
  canopy.
- **Palette:** `objects/manifest.json`'s 89 dump sheets (`Assembly.Flip.png`
  through `Updraft.None.png`), reduced to
  `pipeline/object-palette.json`. The later custom sheets (`Barrel_Wood`
  onward, the café batch) are excluded, because they are generated art and
  not the dump.
- **Geometry:** `world-map.config.ts`, imported live by `previews.mjs` and
  `verify.mjs`, and the overlay's own marker CSS
  (`world-map-overlay.component.ts`): 120 px marker, 96 px emblem centered,
  `background-size: 720px 120px`, and the locked filter
  `brightness(0) invert(0.45)`.

## Revisions

Snapshots live in `source/revisions/`. The final source is
`source/backdrop-source.png`.

| Rev | What changed, and why |
|---|---|
| r0 | Bare heightmap in the oblique view. The first try ran faces to the canvas floor and drew a brown contour line on every gentle slope. Faces now stop at sea level and only show on a real drop (> 2.2 px). |
| r1 | First dressing pass: pines, groves, crags, pillars, lanterns, islands, door, shaft and tear. Heightmap peaks read as gray crystals, so the Sky Spine became outlined mountain sprites. |
| r2–r3 | Grass texture calmed (per-pixel noise turned to static at ×3). The Sealed Coast became gray heath and a shingle beach. The Pit hill was raised. The storm deck was rebuilt from overlapping cumuli. The snowfield got a patchy fringe and the reeds went greener. |
| r4–r5 | The mountains became one RANGE sprite with a continuous ridge, and the plateau moved to khaki stone. Added a north-west tarn and woods. Cloud bands were thinned so rock shows. |
| r6 | **Lighting bug fixed:** slope shading had been inverted, so north-west slopes were dark against a top-left light. The heath's noise was replaced with stone patches. |
| r7–r8 | Inland water now sits at its own level, so the tarn is no longer a sunken crater. The range's foot is ragged with no bottom outline, so it no longer stands on a green shelf. |
| markers r1 | First frame and emblem sheet (`source/revisions/markers-r1-review.png`). The verifier then found two faults. The cleared-b sparkle sat outside the silhouette, so the pair was misaligned, and the star never left the ring's circle, so open and cleared shared a silhouette. The ring shrank 2 px so the star stands above it, and the twinkle moved inside the star. The Riven Hours crack was opened to a visible gap. |
