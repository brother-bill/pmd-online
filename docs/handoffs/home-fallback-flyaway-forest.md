# Flyaway Forest native starter-home fallback

Ticket 2554; local authoring lane only. Terrain registration and starter fallback
integration are deliberately left to the shared six-zone integration child.

## Source and geometry

The unchanged Rescue Team painting is `feature/zone/flyaway-forest.png`, 456×312.
Its staged original has SHA-256
`31c73d6f47d541d4d33eb992baab7fd429a0570e4e7decc60c5a3a6e0b30c6e5`.
The map preserves that image key, native dimensions and 8px Tiled metadata.
No paid art, scaling, ground overlay, bridge or replacement texture is needed.

The authoring helper produced an HSL seed (20–60 degrees, saturation >=0.2,
lightness 0.25–0.95), then the obstacle rectangles were manually constrained to
only the main stump's lower top terrace. Color alone cannot distinguish amber
bark from amber ground. The reviewed open intervals, in native pixels, are:

| Y interval | X interval | Native surface |
| --- | --- | --- |
| 184–200 | 104–352 | Lower ring below the raised stump wall |
| 200–216 | 128–336 | Main stump top, including its radial wood-grain cracks |
| 216–232 | 160–304 | Front top terrace, before the outer vertical bark |
| 232–240 | 184–272 | Central front top |
| 240–256 | 208–248 | Narrow top lip above the front ladder |

Intervals are half-open. Everything else remains solid: blue sky, tree crowns,
raised central stump (including its otherwise flat but disconnected top), both
ladders, outer vertical bark and detached lower/side stumps. Painted radial
cracks and the small top pegs are texture, not invented elevation transitions.
Every reviewed open interval contains zero blue/green sky/canopy pixels.

House door: (224,224); sign: (128,184); spawn: (304,184).
The east road-home trigger is the internal strip (336,184,8,16), on the same
terrace before the cliff. It does not require an opening in the image edge.
The standard 80×32 solid house base plus doorway row occupies
(184,184,80,48). Its full 112×112 art box is (168,112,112,112), entirely inside
the painting; the roof may visually cover the raised stump behind it, following
the existing native forest overhang convention. The south body approach ends
at y=256, before the blocked ladder. No walk route climbs the raised stump.

## Reproduction and acceptance

Authoring used the real `scripts/author-zone-collision.ts` helper and its
`authorMap`/`mergeObstacles` implementation; manual native interval review
replaced the color-only seed. Review overlay: `/tmp/pmd-flyaway-forest-reviewed.svg`.
The obstacle fixture is emitted by the unchanged real command:

```sh
node --experimental-strip-types scripts/emit-map-obstacles.ts zone-flyaway-forest
```

The dedicated geometry spec reads the actual map through `readDistrictMap`,
compares emitted colliders/stations/exits, and uses `mapReach` with all three
real roster body extremes. It checks separate prompts, southern door access
with every shipped house solid present, a genuine eastward road walk,
negative sky/wall/ladder/detached-stump witnesses, uncropped house art, and four
valid reachable tier-1 flower placements beside both tent and plain house.

Only cheap authoring, fixture emission and native-pixel review were run in this
lane. Root owns the combined six-map focused tests, actual types and lint.
No passing test or runtime/browser acceptance is claimed here. Native rendered
roof/stump overlap and the narrow approach still require the combined visual
review; do not silently substitute another terrain if that review rejects it.
