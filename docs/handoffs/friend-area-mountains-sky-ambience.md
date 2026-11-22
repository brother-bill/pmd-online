# pmd-online: Friend Areas, mountains and sky: lights, lamps and mood (parent #4613)

Seven new ambience sidecars: Mt. Deepgreen, Mt. Cleft, Mt. Moonview,
Mt. Discipline, Darkness Ridge, Rainbow Peak and Stratos Lookout. Each has a
`mood`, placed lamps, painted glows where the art has them, and water where
the art paints it. `ZoneNight` and `ZoneLamps` (#1729, #1735) render them; no
renderer code changed.

## What changed

| File | Change |
|---|---|
| **new** `public/zone-ambience/{mt-deepgreen,mt-cleft,mt-moonview,mt-discipline,darkness-ridge,rainbow-peak,stratos-lookout}.json` | The sidecars (table below) |
| **new** `src/testing/fixtures/zone-{rainbow-peak,stratos-lookout}-obstacles.json` | Emitted with `pnpm run emit:map-obstacles zone-<slug>`, never by hand. The other five already had one, and re-emitting `mt-cleft` gave no diff |
| **new** `features/town/scenes/zone/zone-ambience-mountains-sky.spec.ts` | 76 tests (below) |
| `shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | The shipped-sidecar test no longer pins the count at 12. It requires the original twelve (`arrayContaining`), so each area batch only adds files |
| `docs/design/61-zone-ambience.md` | New section "Shipped: the mountains and sky" |

| Area | Mood | Lamps | Painted lights | Water |
|---|---|---|---|---|
| Mt. Deepgreen | alpine | 2 `Lantern_Stone` (west arm, summit arm), 1 `Crafted_Iron_Lantern` (head of the spawn ledge) | none | none |
| Mt. Cleft | alpine | 2 `Lantern_Stone` (plateau, lower field), 1 `Crafted_Iron_Lantern` (plateau trail) | none | none |
| Mt. Moonview | alpine | 2 `Lantern_Stone` (stone table's ring, mid-slope slab) | moon (steady), three pine clusters (pulse) | none |
| Mt. Discipline | alpine | 2 `Guild_Lantern` (dojo front corners), 2 `Lantern_Stone` (either side of the stepping stones) | none | none |
| Darkness Ridge | eerie | 2 `Spooky_Ghost_Lamp` (west plaza edge, above the west crystal) | clearing glow (steady), three hollows and two crystals (pulse) | none |
| Rainbow Peak | alpine | 2 `Guild_Lantern` (summit plaza's lower corners) | four rainbows (pulse, faint) | the sea as `sea-west` and `sea-east`, still |
| Stratos Lookout | alpine | 2 `Guild_Lantern` (flanking the walkway's head) | none | none |

The spec, per area and for each of the roster's three extreme bodies:
- **Painting:** the tracked painting's SHA-256 and native size, the registry row's image, and a strict parse equal to the file.
- **Fixture:** the emitted fixture is in step with the shipped map.
- **Mood:** the sidecar's `mood`, and `zoneMoodFor` returns it.
- **Lamp art:** every sheet is in the objects manifest fixture, every `lightOffset` is the measured flame (`FLAME`), and every frame lies on the painting.
- **Placement:** each foot is on, or within 12 px of, walkable ground; at least 32 px from the spawn and not hiding it; off every exit; no footprint on a station; lamps at least 24 px apart.
- **Mount:** the real `ZoneLamps` on a fake scene mounts every lamp with no issue and stands exactly the footprints the spec floods.
- **Night:** at midnight, each lamp's flame lifts the map above 1.5x the mood's own night.
- **Reach:** with the footprints as `extra`, no cell is sealed off and every exit and station is still reached.
- **Rainbow Peak's sea:** painted sea only, 92% of it, all behind colliders. Only Rainbow Peak has water, and the painted glows are pinned by id (the moon and the crystals by pixel).

## Behavior (decided)

- **Mood:** alpine for the six, eerie for Darkness Ridge, as the ticket says.
  Stratos Lookout is sky, and sky reads as alpine (doc 61).
- **Lamp art per place.** Stone lanterns on the trail mountains, guild
  lanterns at the built places (the dojo, the summit plaza, the walkway's
  head), and the ghost lamp for Darkness Ridge's eerie night. All of it is
  in the objects manifest today, so no lamp waits on art.
- **Flame offsets were measured, not guessed.** The four sheets were fetched
  from the CDN (`assets.tahatime.com/objects/<key>.png`), and the centroid of
  their bright pixels taken from the frame's bottom center: stone (0,-16),
  iron (4,-14; its lantern hangs right of the post), guild (0,-22), ghost
  (-2,-17).
- **Lamps on a collider edge where they flank something.** The dojo corners,
  the summit plaza and the walkway's head stand on the collider just outside
  the walkable ground, so they add no footprint and narrow nothing. Lamps out
  on open ground get `ZoneLamps`' footprint, and the reach spec floods it.
- **Painted lights only where the art paints a glow:** the moon, the lit pine
  dots, the ridge's glowing hollows and crystals, and the rainbows (faint,
  0.35). Nothing is invented on the plain mountains, where the lamps are the
  night's light.
- **Water only where painted.** Rainbow Peak's sea band is the one open water
  among the seven. It is traced as two still regions either side of the
  summit, leaving out the 3-8 px slivers between the summit's tree crowns,
  which a ripple would paint over the trees. Mt. Deepgreen's and Mt. Cleft's
  blue is sky, not water. No `biome` override was added: mountain and sky tags
  infer no particles, as before.

## Art the operator must generate

**None is needed to ship this.** Every lamp is existing objects art. These are
upgrades, in order of how much they would help; each one is a sheet key and a
sidecar edit, and then the `FLAME` row in the spec, measured as above:

1. **A sky lantern for Stratos Lookout and Rainbow Peak** (`Sky_Lantern`,
   about 20x38, a lantern on a cloud-white post or a floating paper lantern).
   `Guild_Lantern`'s wooden post stands on cloud there.
2. **A will-o'-wisp lamp for Darkness Ridge** (`Wisp_Lantern`, about 24x36,
   cyan flame to match the painted crystals). `Spooky_Ghost_Lamp` is home
   furniture.
3. **A mountain cairn lantern** (`Cairn_Lantern`, about 24x30, stacked stones
   with a flame) for Mt. Deepgreen, Mt. Cleft and Mt. Moonview, in place of
   the stone garden lantern.
4. **A dojo brazier** (`Dojo_Brazier`, about 24x32) for Mt. Discipline's
   stepping-stone gate.

## Follow-up (outside this lane)

**FLEET_TICKET (proposal):** "Friend Area camp residents avoid placed lamps".

`ZoneLamps`' footprints go into the physics group through `addSolidRect`.
They never reach `map.colliders`. `campGroundOf(this.map, …)` reads
`map.colliders`, so a camp resident can be cast onto, or wander through, a
lamp that stands on open ground.

This is not specific to these areas. The plains batch has it too. The fix
belongs in `ZoneScene`, which can hand the sidecar's footprints to the camp
ground (the residents mount on their own async path, so it has to wait for
or re-read the parse).

## Verification

From `apps/pmd-online/`:
- `pnpm run test:dir src/app/features/town/scenes/zone/zone-ambience-mountains-sky.spec.ts src/app/shared/lib/zone-ambience`: 6 files, 341 tests green.
- **Mutation check.** The Stratos lamps were moved into the middle of the walkway, as two iron lanterns at (148,160) and (172,160). The reach test then failed for all three bodies. The file was put back.
- `pnpm run lint`: exit 0 (the 143 existing `no-fixed-type` warnings). `pnpm run lint:spelling`: clean.
- `pnpm run typecheck`: exit 0.
- **`pnpm run test` did not finish.** On this box the memory cap gave it one
  worker. It had done about 200 of the 1,605 files after 15 minutes and was
  stopped, because it would have outrun the job's time limit.
- **Every spec instead ran as `pnpm run test:dir src`** (the JIT runner, one
  worker): 1,604 files passed, 1 failed. 27,796 tests passed and 17 were
  skipped.
  - The failure is `zone-night.spec.ts`, "keeps lava lit at night". Its earcut
    spy was never called.
  - This is the ordering fragility `friend-area-zone-lamps.md` records: the spy
    binds to whichever spec first loads `LightMapLayer`'s chunk in the shared
    worker.
  - The new spec loads no `LightMapLayer`; only comments in its imports
    mention one. Adding a file does move which files share a recycled fork.
  - `VITEST_MAX_WORKERS=1 pnpm run test:dir src/app/features/town/scenes/zone`
    (the new spec included): 15 files, 194 tests, all green.
  - The deploy's `ng test` gate is the one that rules. If it trips there,
    `zone-night.spec.ts`'s spy should bind per test rather than per chunk.
- No e2e: a fleet job cannot run Playwright, and nothing here is browser wiring.
