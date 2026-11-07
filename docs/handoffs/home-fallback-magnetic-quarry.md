# Magnetic Quarry native home — #2557 / #2017

This is one finite primary-type fallback, not activation of every friend area.
The map is dormant content; integration owns the terrain/locale/ambience registry.
No Wares station, runtime registration or image replacement is included.

## Native source and layout

- Existing `feature/zone/magnetic-quarry.png`: **480 × 240**, unchanged.
- Tracked reference: `docs/reference/zone-paintings/staging/feature/zone/magnetic-quarry.png`.
- PNG SHA256: `dd710f693064d8258944cd7d8f7ab85e4fdf6b196bc3cb8418c1d7a4897e3d48`.
- House door `(136,152)`; sign `(328,208)`; arrival `(384,200)`.
- Hub exit `(400,192,8,32)` is on the **internal right-hand ground strip**,
  before the solid quarry wall. It is not a tunnel through the outer edge.
- Native 112px house art bounds `(80,40,112,112)` remain wholly on canvas.
  The roof overhang may obscure rear scenery; that is not walkable ground.
- Actual 5×3 house placement solid is `(96,112,80,32)`, above the left
  boulder. Its doorway row stays walkable. The real indoor-return position
  `(136,168)` and its 16px body fit between the cave and western boulder.
- Reach the porch via `(336,200)` → `(320,216)` → `(144,216)` →
  `(136,200)` → `(136,168)`, around the south of the cave. A direct
  diagonal from arrival would hit existing scenery and is not asserted.
- The tier-one 5×5 yard is centered on the door. Four real outdoor flower
  placements must pass `validatePlacement`, `blockedYardCells` and the
  actual body-center reach check; inaccessible cells remain unavailable.

The lower clearing was rejected for the house: a door at y224 would put
PlotScene's actual indoor return at y240, with its body below the native
canvas. The short painting is preserved rather than stretched to fit.

## Collision authoring and negative witnesses

The existing `author-zone-collision.ts` HSL seed produced 82 rectangles.
That seed was **not accepted as ground truth**: light cave rock and dark
floor shadows need manual native review. The final conservative 8px mask
uses the visible lower clearing and side ground, with explicit exclusions
for the central cave, both pale boulders, upper root/rock band and outer
quarry walls. Twelve merged rectangles preserve these hazards. Unused
upper crevices remain blocked; no whole-canvas walkable mask was used.

Permanent witnesses include cave `(240,168)` / `(296,160)`, left boulder
`(104,160)`, right boulder `(368,160)`, upper roots `(344,88)` and enclosing
walls `(48,208)` / `(432,208)`. No usable water or timber support is claimed.

Regenerate the fixture from the actual map, never by hand:

```sh
node --experimental-transform-types scripts/emit-map-obstacles.ts zone-magnetic-quarry
```

The new geometry spec uses `readDistrictMap`, `mapReach`, real roster body
sizes, the shipped house/tent definitions and actual yard-placement rules.
Both the tier-zero tent and upgraded house are checked with all three real
roster body cases. It checks native bounds, emitted parity, independent prompts, south porch,
indoor return, road overlap, solid hazards and all four tier-one slots.

## Validation and remaining acceptance

Authentic fixture emission completed: 12 colliders, three stations, one
exit, native 480×240. The first combined geometry gate exposed an inadequate
right-side anchor: the actual return was flood-blocked beside the boulder,
and only three of four placements were reachable. The corrected left-side
anchor preserves **all twelve collision rectangles unchanged**. A pure
actual-helper authoring probe confirms the return, distinct prompts, four
`validatePlacement` flowers and all five walking segments using the actual
`mapReach`, `houseSolidBox`, `blockedYardCells` and placement helpers.

The first isolated dependency-link attempt was rejected by automatic review
and not retried. The operator subsequently provided the legitimate resolved
cohort workspace for the correction; no dependency setup was performed here.
No per-map Vitest/type/lint/build/browser run was made. The operator owns the
combined gate and the focused rerun of the two originally failing maps.

Combined runtime screenshot review must still check the native house/tent
and sign against the quarry art, right-hand exit and genuine body route.
No screenshot, runtime activation or deployment is claimed here.
