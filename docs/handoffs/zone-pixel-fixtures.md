# pmd-online: derived pixel fixtures replace the zone paintings in the unit suite (epic 74, audit §3.5 A, action 1)

Twenty-one unit spec files read third-party PNGs pixel by pixel: the Rescue
Team zone paintings and two Explorers of Sky map backgrounds. They now read
small derived fixtures under `src/testing/fixtures/zone-pixels/`, written by
a generator that reads the paintings only when they are available locally
or from the CDN. No test, lint or validate step reads the Explorers
backgrounds folder, the zone-painting staging folder or the Explorers contact
sheet any more. The images themselves are still in the tree; a follow-up
removes them (actions 2 and 3).

## The generator

```bash
pnpm run fixtures:zone-pixels [name]       # write the fixtures
pnpm run fixtures:zone-pixels:check        # equal to the committed files, and every byte pin holds
PMD_ZONE_ART=cdn pnpm run fixtures:zone-pixels:check   # the same against the CDN
```

`src/testing/zone-pixels/README.md` is the reference. In short:

- `vitest.zone-pixels.config.ts` runs `src/testing/zone-pixels/*.derive.ts`
  on the scoped-run config (as `vitest.colosseum.config.ts` runs the
  Colosseum harness), so a deriver runs the same app code the spec used to
  run over the pixels. Nothing in the unit suite includes it.
- `zone-art.ts` reads a painting by CDN key from `PMD_ZONE_ART=cdn` (cached
  under the gitignored `local-assets/zone-art/`), `PMD_ZONE_ART_DIR`,
  `local-assets/zone-art/`, or the old staging trees while they exist. Every
  file is held to its byte pin first (`zone-art-pins.ts`).
- `paintings.derive.ts` writes `paintings.json` (size, PNG header, alpha as
  runs, for the 69 Rescue Team paintings and the two Explorers stills the
  specs stand on). It also reads all 569 pinned files, so the check run is
  the byte-pin audit the registry spec used to do.
- `pixel-fixtures.ts` is the spec side: `loadPixelFixture`, `encodeRuns` /
  `decodeRuns`, `paintingFacts`, `standInPainting(slug, 'gray' | 'pattern')`.
- `no-art-reads.spec.ts` fails any file under `src/`, `scripts/`, `e2e/` or
  `eslint-rules/` (the generator excepted) that names one of the three
  source paths.

## What changed

Each moved spec `<name>.spec.ts` has a deriver
`src/testing/zone-pixels/<name>.derive.ts` and a fixture
`src/testing/fixtures/zone-pixels/<name>.json`, unless the table says
otherwise. Test counts are the same before and after for every file.

| Spec | Now reads |
|---|---|
| `shared/config/zones/zone-registry.spec.ts` | The manifest fixture (it already equaled the staged manifest), `paintingFacts` for size and PNG header, and the new `fixtures/zone-art-allowlist.json` (a copy of the pipeline's allowlist: keys, sizes, hashes). Hashing each file's bytes moved to the generator's check run |
| `dungeon/config/boss-arena-ambience.config.spec.ts`, `town/.../zone-ambience-real-zones.spec.ts`, `town/.../friend-area-look-coverage.spec.ts` | The manifest fixture and `paintingFacts` (no deriver of their own) |
| `town/.../zone-ambience-budget.spec.ts` | `standInPainting` (size and real alpha are all a visit budget reads) |
| `town/.../water-presentation.integration.spec.ts` | A `'pattern'` stand-in, so the atlas-against-direct-bake check still catches wrong pixels. `fixtures/boss-ambience-wet-painting.json` lost its 8×16 RGBA crop of the painting and its file path; it names the CDN key now |
| `core/.../water/water-glints.spec.ts` | Stand-in, plus Waterfall Lake's wet mask |
| `core/.../lava/lava-renderer.spec.ts` | A `'pattern'` stand-in for the bake, plus the molten mask, each region's bounds and size, and the share the real bake recolors |
| `story/.../beach-stage.spec.ts` | The sand mask, the water-mask result (regions, bounds, blue range, lowest hue, the most common color and its share), the shimmer's moving-pixel count, and one sampled deep-band color |
| `town/.../guild-induction-cutscene.spec.ts` | The surround color at (0, 0), the box of everything else, and the floor-palette mask |
| `town/.../zone-volcano-lava.spec.ts` | `proposeLava`'s issues and regions with the shipped traces, a two-bit molten/allowed class map, and a hash of each palette the spec checks against its own |
| `town/.../friend-area-sidecars-plains.spec.ts` | The lake's flood fill (seed, ink verdict, pixel count, mask) |
| `town/.../zone-night-real-zones.spec.ts` | A two-bit class map (inside the traced color window, land) for each of the three night zones |
| `town/.../zone-ambience-caves-ruins-glacier.spec.ts` | Each light's recorded position, radius and color (held equal to the sidecar's) with its nearest painted-color distance, Echo Cave's speck/pool class map, Frigid Cavern's flake/rim/pale bits |
| `town/.../zone-ambience-mountains-sky.spec.ts` | Darkness Ridge's cyan mask, one sampled color at Mt. Moonview's moon light, Rainbow Peak's sea mask |
| `town/.../forest-zone-ambience.spec.ts` | One painted-water mask for each of the three wet forests |
| `town/.../zone-coast-real-zones.spec.ts` | Water/speck masks for the six coasts and Legendary Island's lava mask |
| `town/.../zone-sea-ambience.spec.ts` | Each sea's 97th-percentile luma floor and glow mask, and Treasure Sea's open-water mask |
| `town/.../zone-water-real-zones.spec.ts` | Wet, land, foam and (river only) water-wheel masks |
| `town/.../native-home-pond-ambience.spec.ts` | The water mask, Turtleshell Pond's reflection mask, and the real `bakeWaterFrame` results (frames differ, outside lift, worst lift). The bake itself also runs over a `'pattern'` stand-in |
| `home/.../home-zones-lakes-shores.witness.spec.ts` | Each zone's painted-water mask |

New: `src/testing/zone-pixels/` (reader, pins, writer, format, spec-side
helpers, README, the guard spec and 16 derivers),
`src/testing/fixtures/zone-pixels/` (16 fixtures, 768 KB together, where the
art was about 52 MiB), `src/testing/fixtures/zone-art-allowlist.json`,
`vitest.zone-pixels.config.ts`, and the `fixtures:zone-pixels` and
`fixtures:zone-pixels:check` scripts. Both new globs are in
`tsconfig.spec.json`. `docs/reference/zone-paintings/README.md` now points
at the generator.

## Behavior (decided)

- **The derivers run under vitest, not node.** The precedent is
  `vitest.colosseum.config.ts`. A deriver gets the same aliases, JIT and
  Phaser stand-in as the spec it came from, so the code that used to run in
  the spec moved across almost unchanged.
- **A fixture is facts about the pixels, never pixels.** It holds masks as
  runs, per-point classes, counts, bounds, and a handful of sampled colors
  at named points (the guild surround, the beach's deep band, the moon).
  The one committed crop of a painting (`boss-ambience-wet-painting.json`,
  128 RGBA pixels) was removed for that reason. Where a renderer copies
  pixels, a `'pattern'` stand-in (a color hashed from each pixel's position)
  keeps the "copied the right pixels" claims honest without the art.
- **When app code runs over a painting's colors (`proposeLava`,
  `bakeWaterFrame`, the water mask), it now runs in the deriver.** The spec
  checks the committed result against the sidecar or tuning as before. So a
  change to that code fails `fixtures:zone-pixels:check` rather than the
  unit suite, until the fixtures are regenerated, and then the specs judge
  the new result. Where a result depends on sidecar values, the fixture
  records those inputs and the spec holds them equal to today's sidecar, so
  a sidecar edit still fails the unit suite at once.
- **Byte pins**: the 69 Rescue Team stills are pinned by the manifest
  fixture, and every Explorers file by the allowlist copy. Reading every
  pinned file in the check run is the audit. With `PMD_ZONE_ART=cdn` it is
  the CDN audit the action list asked for: the CDN serves the same bytes
  under the same keys (spot-checked on `waterfall-lake.png`).
- **The allowlist was copied, not moved.** The Explorers pipeline still
  writes its own `upload-allowlist.json`. The check run asserts the two are
  equal while the original exists. The removal ticket can delete the
  original with the images.
- **The art search order puts the Explorers staging tree first.** Both
  trees hold a `feature/zone/manifest.json`, and the Explorers one is what
  the CDN serves under that key.
- **One claim is checked in a new place**: in `native-home-pond-ambience`,
  "the shimmer lifts no pixel more than eight RGB levels" depends on the
  real colors, so it is asserted on the derived worst lift (8 for Peanut
  Swamp, about 7.5 for Turtleshell Pond). The bake over the pattern
  stand-in still asserts the frames differ, the holes stay clear and
  nothing outside lifts.
- **The guard is a string match** over `src/`, `scripts/`, `e2e/` and
  `eslint-rules/`, comments and JSON included, because one fixture carried
  a PNG path that its spec read. Two files may name the paths: the
  generator's reader and derivers, and `credits.generated.ts`, which cites
  the trees as provenance.

## Verification

These ran with the Explorers backgrounds folder, the zone-painting staging
folder and the Explorers contact sheet moved out of the tree (600 tracked
files gone), and then the files were put back:

- `pnpm run typecheck`: exit 0, all five projects.
- `pnpm run lint`: exit 0, on a cold eslint cache (a fresh worktree), so
  effectively `--no-cache`. That run includes spelling, import cycles and
  the rule tests.
- `pnpm run validate:content`: exit 0. The 4,558 translation warnings were
  already there.
- `pnpm run test`: exit 0. 1,636 files, 29,127 passed, 17 skipped.
- `PMD_ZONE_ART=cdn pnpm run fixtures:zone-pixels:check`: all 16 fixtures
  re-derive byte for byte from the CDN's files. 568 of the 569 pinned files
  match their pins. The one that does not is `feature/zone/manifest.json`
  (see the follow-ups).

With the art back, `pnpm run fixtures:zone-pixels:check` passes (16 files,
18 tests) against the staging trees, with the CDN cache moved aside.

Each moved spec kept its test count. One value in each new fixture was
corrupted by hand, and the spec failed the test it should.

`git status --porcelain` after the commit: empty.

## Follow-ups

- **The CDN's `feature/zone/manifest.json` is still the old 69-row Rescue
  Team file** (sha256 `cc44e366…`, 23,189 bytes). The allowlist pins the
  452-row Explorers manifest as a `review-replacement` (`a91b2b2e…`,
  420,936 bytes), and that file has not been uploaded. The game does not
  fetch the manifest at run time, so nothing a player sees depends on it.
  Until a maintainer uploads it, the CDN form of the check fails on that
  one row, and nowhere else.
- Actions 2 and 3 (removing the Explorers rips, the contact sheet and the
  zone-painting PNGs) are now unblocked. They can also delete the
  pipeline's `upload-allowlist.json` and staged manifests: the fixtures
  copy both. After the removal, the derivers read from the CDN or
  `local-assets/zone-art/`.
- `zone-volcano-lava.json` (180 KB) is the largest fixture. Most of it is
  `proposeLava`'s region outlines, which make diffs readable. If its size
  matters more than that, a hash of the proposal would do.
