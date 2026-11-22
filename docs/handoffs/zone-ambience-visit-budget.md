# Zone ambience: authored water always mounts beside a biome

The full e2e run on main 25af6a9fe failed `zone-ambience-proof.spec.ts`
("Rub-a-Dub River: authored water animates over its native painting by day
and night"). The served sidecar has 8 water regions, but the visit reported
`regionCount 7, textureCount 8` with `issues: ['Visit resource budget:
fall-east']`, so the east waterfall stayed a still painting.

## Cause

#1746 (166c6cc70, biome particles for every Friend Area group) changed the
River, Beach and Isles groups from `null` to a mote effect (River gets
fireflies). Water, lava and the biome mount at the same time on one
`ZoneAmbienceBudget`. The biome reserves its mote texture at once, while the
water still waits on the painting's pixels. The mote took one of the eight
`maxTextures`, so the last water region in precedence order was refused.

The same sweep over every shipped sidecar found four zones hit, not one:

| zone | region dropped |
|---|---|
| rub-a-dub-river | fall-east |
| waterfall-lake | main-fall |
| shallow-beach | inlet-3 |
| southern-island | surf-2 (Full only) |

The other 58 sidecars reported no issues.

## What changed

- **Two texture pools** (`BALANCE.zoneAmbience.limits`). `maxTextures` (8) is
  now the authored atlases only: one per water region, plus the lava strip.
  The new `maxDecorationTextures` (4) covers the biome's mote, caustics and
  sheets and the lava glow. No group needs more than three of those.
- **The authored bytes are claimed first.** `DistrictAmbience` builds the
  budget with `waterAtlasClaim(spec) + lavaAtlasClaim(spec)`. That figure is
  read from the outlines alone: no raster and no pixels, and it is an upper
  bound on what the atlases take. Decoration can only spend the bytes left
  beside the claim, whatever order the renderers mount in. The claim stays
  set aside after an atlas is released, so a lava rebuild on a quality change
  still finds its room.
- `ZoneAmbienceBudget.reserve(bytes, textures, particles, use)` takes
  `'authored' | 'decoration'`. The default is `decoration`, so a new caller
  that forgets cannot take water's room. The water region atlas and the lava
  strip pass `'authored'`.
- **Memory is not raised.** `resourceBudgetBytes` stays 32 MiB. The largest
  shipped visit is Enclosed Island at 22.8 MiB, and the most textures any zone
  holds is 9. The extra decoration slots are tiny (a 3x3 mote, a glow disc),
  and every one of them is still charged to the same byte budget.
- **New spec** `features/town/scenes/zone/zone-ambience-budget.spec.ts`. For
  every file in `public/zone-ambience/` it mounts the real `DistrictAmbience`
  on the decoded painting, with the zone's registry row and weather sheets,
  on Full by day, Full at night and Light at night. Each mount must be ready,
  with no issues, every water and lava region on (plus the biome's surface
  where it draws one), and every limit held. The authored atlases must also
  stay within their claim. With the fix reverted, exactly the four zones
  above fail.
- Unit specs for the budget (`water-renderer.spec.ts`: the separate pools,
  the claim withheld from decoration in either order, the outline claim as
  an upper bound), plus a `district-ambience.spec.ts` case: eight regions
  beside River fireflies that reserve first.
- Existing specs that filled the whole budget with `maxTextures` textures
  now name the `'authored'` pool.
- `e2e/tests/zone-ambience-proof.spec.ts`: `textureCount` used to be pinned
  to the region count, and it now includes the river's mote. The test now
  asserts that every region is mounted, that there are no issues, and that
  the texture total is between the region count and the region count plus
  `maxDecorationTextures`.
- Doc 61 has a new section, "One visit's budget".

## Behavior (decided)

- Decoration gets its own small texture pool instead of mounting after the
  water. Mounting it afterwards would also have needed the eight-texture cap
  raised, and it would have delayed the motes on every visit.
- The claim is an outline-box upper bound rather than an exact raster, so
  the regions are not rasterized twice on every visit. The slack is at most
  about a pixel per side of each region.

## Verification

- `pnpm run typecheck`: pass.
- `pnpm run lint`: pass (exit 0), plus `eslint --no-cache` over the touched
  folders: no errors.
- `pnpm run test`: 1617 files, 28,549 tests passed, 17 skipped.
- Playwright was not run: the fleet guard refuses it in a fleet job. The
  e2e change was checked by reading the test: with the fix, the unit mount of
  Rub-a-Dub River reports `regionCount 8, textureCount 9, issues []` on Full
  by day, which is what the edited assertions accept. The next nightly or a
  `ci`-labeled PR runs it.
