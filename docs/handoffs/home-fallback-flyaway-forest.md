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
| 176–184 | 176–272 | Flat red/orange ground shadow below the raised stump |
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

House door: (224,216); sign: (128,184); spawn: (304,184).
The east road-home trigger is the internal strip (328,184,8,16), on the same
terrace before the cliff. It does not require an opening in the image edge.
The standard 80×32 solid house base plus doorway row occupies
(184,176,80,48). Its full 112×112 art box is (168,104,112,112), entirely inside
the painting; the roof may visually cover the raised stump behind it, following
the existing native forest overhang convention. The south return anchor is (224,232); its actual body ends
at y=248, clear of the blocked ladder and the y=256 collision boundary. No walk route climbs the raised stump.

## Reproduction and acceptance

Authoring used the real `scripts/author-zone-collision.ts` helper and its
`authorMap`/`mergeObstacles` implementation; manual native interval review
replaced the color-only seed. Review overlay: `/tmp/pmd-flyaway-forest-corrected.svg`.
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

The first combined six-map run exposed six Flyaway failures: the former
(224,224) door's return body touched the exact y=256 boundary, and mounting the
house left no reachable yard cells. The real `mapReach` flood samples 2px cells
at odd centers, so an exactly body-height gap is not a proved route. No helper,
body size, collider assertion or placement allowance was relaxed.

Native review of x176–272 finds bark at y172 but only red/orange ground-shadow
pixels from y174 onward. The correction admits only the conservative y176–184
shadow rectangle and moves the door up 8px. Sky, bark, both ladders and all
detached platforms remain closed. Direct genuine helper probes now show south
return/prompt access and all four route legs around the mounted house for all
18 shipped structures × three roster body extremes. Both tent and house admit
four actual reachable validated flower placements for every body. Probe log:
`/tmp/pmd2554-flyaway-correction-probes.log`. These are authoring probes, not a
substitute test runner; the root operator owns the affected spec rerun.

Only cheap authoring, fixture emission, actual-helper probes and native-pixel
review were run in this lane. Root owns the combined six-map focused tests, actual types and lint.
No passing test or runtime/browser acceptance is claimed here. Native rendered
roof/stump overlap and the narrow approach still require the combined visual
review; do not silently substitute another terrain if that review rejects it.

## East road boundary correction

The first full Angular gate retained a stronger shared arrival criterion than
the original per-map walkInto check: every body center before the exit must be
standable, while the point beyond its far edge must be blocked. At spawn y=184,
the actual 2px flood first reports x=328 closed because the full sampled body
reaches the narrower next terrace row. Early partial trigger overlap at x=336
therefore did not prove that stronger road contract.

The trigger moves left 8px to (328,184,8,16), entirely on the same native top
terrace. Colliders, spawn, native art and registry metadata are unchanged.
Existing direct helper probes for all three roster bodies with both tent and
house solids show every pre-trigger position open, x=336 beyond its far edge
closed, and actual rightward overlap at body anchor (322,184). The per-map spec
now retains these full-body pre-trigger/end checks for every shipped structure,
in addition to the original physical walkInto, house access and yard criteria.
Root owns the focused rerun; no new test/compiler/lint/build/browser run was
performed in this correction lane.
