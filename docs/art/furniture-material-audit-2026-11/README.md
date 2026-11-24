# Furniture material audit, 2026-11

Part 1 of #4820. On 2026-11-23 the owner found that woods, metals and fabrics
do not match across furniture in 3D. This folder holds the evidence the
palette proposal is decided from: every furniture model with a shipped file,
shot on one neutral stage, its colors sampled and sorted by material.

## How it was run

- **Source:** commit `43a6c66399ef89e122a35e38fff333d2cb3415ea` with a clean
  `src/` (`audit.json` → `source`). Captured 2026-11-24 (`captured`).
- **Build:** the e2e build (`pnpm run e2e:build`), served by
  `node scripts/e2e-serve.mjs`. Its `debugHooks` open
  `__pmdTestApi.materialAudit`.
- **Capture:**
  `node scripts/capture-furniture-material-audit.cjs http://127.0.0.1:4201`,
  headless Chromium on SwiftShader. Every target was shot: 247 of 247, none
  failed. It runs at about one second a model. It can be resumed: shots and
  rows are kept in `PMD_MATERIAL_AUDIT_SHOTS` (default
  `/tmp/pmd-material-audit-shots`, not committed). `SHEETS_ONLY=1` redraws
  the sheets and the JSON from that folder without booting.
- **Targets:** every `FURNITURE_REGISTRY` id that has a `shipped` row in
  `MODEL_REGISTRY` (the room and yard models), at the **desktop** tier, in
  family order (`materialAuditTargets`).
- **Stage:** the dev-tools model viewer's own stage (`model-viewer-stage.ts`
  and `PmdModelLibrary`, with the same tier fallback), set neutral by
  `captureNeutral`:
  - a plain gray backdrop (#8c8c8c), with no grid and no lamp lights;
  - a white hemisphere light and one white key from the camera's front
    left, kept in the same place relative to the camera for each angle;
  - no tone mapping;
  - a 24° lens, with the model's bounding sphere filling it;
  - 3/4 at 45° round and 28° up, and front at 0° round and 8° up;
  - 384 px square shots.

  All the numbers are in `features/dev-tools/config/material-audit.config.ts`.
- **Sampling:** the tier textures are KTX2, so colors are read off renders,
  never off texture bytes.
  - **Albedo pass:** each mesh is swapped to an unlit material with the same
    map, base color, vertex colors and alpha, then drawn twice, once over
    black and once over white. A pixel the two passes agree on belongs to
    the model alone. One they disagree on is an edge, a cut-out's fringe or
    glass, and is left out.
  - **Clusters:** both angles' kept pixels (at most 24,000) are clustered by
    k-means in CIELAB (k 6, seeded). Clusters within ΔE 9 (CIE76) are
    merged, and a cluster under 2% of the model is dropped.
    `features/dev-tools/lib/material-audit/` holds this step and is
    unit-tested.

## Material classes

Each cluster's class comes from its CIE L\*C\*h°, with the rules applied in
this order (`classifyMaterial`):

1. **other** if L\* is under 10 (black paint, ink, holes).
2. **metal** if it is brass or gold: h° 70 to 100, C\* 40 or more, L\* 62 or
   more.
3. **wood** if it is a brown: h° 32 to 90, C\* 10 to 75, L\* 12 to 70. The
   C\* range reaches 75 because many pieces are painted a saturated orange
   (`table` is #b1460f). The hue starts at 32° so that deep-red upholstery
   (`sofa_cozy`'s #7b2023, at 29°) stays fabric.
4. A near neutral (C\* under 10) is **fabric** if L\* is 82 or more (linen,
   white bedding), **metal** if its hue leans cool (h° 180 to 300, C\* 2 or
   more: iron, steel), and **stone** otherwise.
5. **other** if C\* is over 65 (saturated paint, plastic, glow).
6. **fabric** for everything else (dyed cloth, upholstery).

Count by class, over all clusters: wood 553, fabric 464, stone 205, metal
110, other 48.

These rules are a first pass. Their known misses:

- a bright orange-red cloth reads as wood (`sofa_cozy`'s #d3392f);
- green leaves and paint read as fabric;
- white marble or porcelain reads as linen;
- a warm dark iron reads as stone.

Each row's `override` is where a reader corrects one, by the cluster's hex:

```json
"override": { "classes": { "#d3392f": "fabric" }, "note": "sofa cushions" }
```

The sheets read the override, and a re-run carries each row's override over
into the new `audit.json`.

## What each file shows

- **`family-NN-<family>.jpg`:** one sheet per family
  (`shared/config/furniture-family.ts`), in `FURNITURE_FAMILIES` order.
  `family-01-basics.jpg` is the unprefixed staples. Each card shows the
  model at 3/4 and front, then chips for its wood, fabric, metal and stone
  clusters, each with its hex and its share of the model. The `floor-wall`
  family has no sheet because none of its rows has a shipped model.
- **`class-wood.jpg`, `class-metal.jpg`, `class-fabric.jpg` and
  `class-stone.jpg`:** every chip of one class, side by side.
  - The top strip runs darkest to lightest across all families.
  - Below it, each family's chips run darkest first, labeled with the
    model's id.
  - Each family's header gives its L\* range and its widest pair (ΔE).

  These sheets show the mismatch most directly: a family whose woods should
  read as one timber spans dozens of ΔE.
- **`audit.json`:**
  - `config`: the numbers the capture used;
  - `families`;
  - `counts` and `failed`;
  - one row per model: `id`, `family`, `tier`, `file`, `samples`, and
    `clusters`. Each cluster carries `hex`, `lab`, `share` and `class`.
    Every row also has an `override` slot.
