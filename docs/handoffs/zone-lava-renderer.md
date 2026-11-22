# pmd-online: lava surface renderer, flow, pulse and glow (parent #4613, item 3)

`LavaRenderer` animates a sidecar's `lava` regions and gives each a soft glow.
It is a `ZoneAmbienceRenderer`, and `DistrictAmbience` registers it when
`spec.lava` is non-empty, on the visit's shared `ZoneAmbienceBudget`.

## What changed

| File | Change |
|---|---|
| **new** `core/scenes/district-kit/ambience/lava/lava-regions.ts` | `rasterLavaRegions`: masks at pixel centers, holes cut, falls over flows over pools (later wins within a kind), foot bands. Scans each outline's box only |
| **new** `.../lava/lava-frame.ts` | `bakeLavaFrame` (pool pulse toward the region's hottest painted pixel; flow and fall slide as two cross-faded copies with no seam; a fall's foot churns), `lavaCycleSeconds`, `lavaFrameIndex`, `lavaHotColor`, `lavaGlowLevel`, `bakeLavaGlow` |
| **new** `.../lava/lava-renderer.ts` | `LavaRenderer` and `LAVA_SURFACE_DEPTH`. One atlas for every region's strip, one linear-filtered halo disc, ADD halos at `DISTRICT_LIGHTING_DEPTHS.emissive`, quality read live with a rebuild on change |
| `.../ambience/district-ambience.ts` | Registers the lava renderer. Water and lava share the mount's one pixel read, and the visit does not hold the pixels after the mount |
| `shared/config/balance.config.ts` | `zoneAmbience.lava` tuning |
| **new** `features/town/scenes/district/ambience/lava/README.md` | Behavior, depths, quality, the budget table, measured bytes |
| `docs/design/61-zone-ambience.md` | "Lava surfaces" section |
| Specs | New `lava-renderer.spec.ts`, on the decoded Volcanic Pit painting (SHA-checked) and a fake scene: 12 tests. `district-ambience.spec.ts`: lava registers on the shared budget, with one pixel read |

## Behavior (decided)

- **Light quality: half the frames, a quarter-size halo, a steady glow.** Light
  bakes 6 frames, not 12, and a 16px halo texture, not 32px. The halo holds
  steady: it follows the hour, with no flicker or pulse. Light is under half
  Full's retained bytes (the spec asserts it). I did not choose "static glow
  only", because it would freeze the lava on Low, and fewer frames already halve
  the cost. A mid-visit change of the setting rebuilds from a fresh pixel read;
  the renderer never holds the pixels.
- **Frame 0 is the painting exactly** in every kind, so the reduced-motion
  freeze shows the art as painted, with a steady halo at the hour's strength.
- **Surface depth is `DISTRICT_DEPTHS.below + 1`, not 0.** A zone's live
  painting layer mounts at 0 after the ambience and would cover the lava.
- **Lava takes no town tint and registers no lighting**, because it gives
  light. On a light-map night, `ZoneNight` already holds the outlines
  full-bright.
- **The halo follows `emissiveStrength`** (0 by day, and under "Always
  daytime") × `lightModulation` × a pool pulse in step with the surface, or a
  flame flicker seeded `lava:<id>` as the night's lava light is.
- **Absent `pulse` and `glow` default to the night's numbers**
  (`zoneNight.lava.pulseSeconds`, `.glow`), so the surface, its halo and the
  light map agree.
- **Two textures per visit, whatever the region count.** Per-region strips
  would spend the visit's 8 textures on Volcanic Pit's six falls. Each atlas
  row is reserved from the budget separately, so a refused region stays as
  painted and the rest still animate.
- **No shipped sidecar was authored.** The spec traces Volcanic Pit's six falls
  itself. Until a sidecar ships `lava`, no player sees this renderer.

## Budget (measured, spec regions on Volcanic Pit)

Full: a 574 × 394 atlas plus a 32² halo, 1,817,440 bytes and 2 textures (5.5% of
the 32 MiB visit budget). Light: a 286 × 394 atlas plus a 16² halo, 903,520
bytes. The README carries the per-region formula.

## Verification

- `pnpm run test:dir` over the ambience kit, the zone and district scenes,
  zone-ambience and the boss arena: green apart from one flake.
  `zone-night.spec.ts` ("keeps lava lit at night…", the `earcut` mock not
  called) fails about half the time on this branch AND with my change stashed
  (2 of 4 baseline runs). It is pre-existing and order-dependent, and not from
  this change.
- `pnpm run typecheck`: exit 0. `pnpm run lint`: exit 0 (143 pre-existing
  warnings; type-only cycles at the ceiling, 111).
- `pnpm run test`: exit 0, 1603 files, 27,681 passed and 17 skipped.
- `pnpm exec eslint . --no-cache --quiet`: exit 0 (BALANCE's exported type changed).
- No e2e: a fleet job cannot run Playwright.

## Follow-ups

- Author `public/zone-ambience/volcanic-pit.json` (and the other volcanic
  areas') with `lava`. The spec's traced falls are a starting point.
- The `zone-night.spec.ts` earcut flake above.
