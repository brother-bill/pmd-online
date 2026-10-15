# Magnetic Quarry native home — #2557 / #2017

This is one finite primary-type fallback, not activation of every friend area.
The map is dormant content; integration owns the terrain/locale/ambience registry.
No Wares station, runtime registration or image replacement is included.

## Native source and layout

- Existing `feature/zone/magnetic-quarry.png`: **480 × 240**, unchanged.
- Tracked reference: `docs/reference/zone-paintings/staging/feature/zone/magnetic-quarry.png`.
- PNG SHA256: `dd710f693064d8258944cd7d8f7ab85e4fdf6b196bc3cb8418c1d7a4897e3d48`.
- House door `(344,152)`; sign `(328,208)`; arrival `(384,200)`.
- Hub exit `(400,192,8,32)` is on the **internal right-hand ground strip**,
  before the solid quarry wall. It is not a tunnel through the outer edge.
- Native 112px house art bounds `(288,40,112,112)` remain wholly on canvas.
  The roof overhang may obscure rear scenery; that is not walkable ground.
- Actual 5×3 house placement solid is `(304,112,80,32)`, above the right
  boulder. Its doorway row stays walkable. The real indoor-return position
  `(344,168)` and its 16px body fit between the cave and boulder.
- Reach the porch via `(336,200)` → `(336,168)` → `(344,168)`. A direct
  diagonal from arrival would hit the existing boulder and is not asserted.
- The tier-one 5×5 yard is centred on the door. Four real outdoor flower
  placements must pass `validatePlacement`, `blockedYardCells` and the
  actual body-centre reach check; inaccessible cells remain unavailable.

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
It checks native bounds, emitted parity, independent prompts, south porch,
indoor return, road overlap, solid hazards and all four tier-one slots.

## Validation and remaining acceptance

Authentic fixture emission completed: 12 colliders, three stations, one
exit, native 480×240. No per-map Vitest/type/lint/build/browser run was made;
the operator will run the six-map combined geometry/type/lint gate once.
A preliminary standalone helper diagnostic could not resolve `@pkmn/dex`
in this isolated worktree. Adding a dependency symlink outside the four
source paths was rejected by automatic approval review and was not retried.
This is not recorded as a passed geometry test.

Combined runtime screenshot review must still check the native house/tent
and sign against the quarry art, right-hand exit and genuine body route.
No screenshot, runtime activation or deployment is claimed here.
