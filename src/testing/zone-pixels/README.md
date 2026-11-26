# Zone pixel fixtures

The zone paintings (the Rescue Team friend areas and boss arenas, and the
Explorers of Sky map backgrounds) are other people's art. They are served
from the asset CDN, and the repository is not where they live. The unit
suite therefore never reads one. The specs that judge a sidecar, a stage or
a renderer against a painting read what this generator derived from it:
sizes, the PNG header, sampled pixel classes, masks as runs, and the numbers
a rule computed over the pixels. They never read the picture.

```bash
pnpm run fixtures:zone-pixels              # write every fixture
pnpm run fixtures:zone-pixels water-glints # write the fixtures of one deriver
pnpm run fixtures:zone-pixels:check        # every fixture equals the committed file
PMD_ZONE_ART=cdn pnpm run fixtures:zone-pixels:check  # the same, read from the CDN
```

## Where the paintings come from

`zone-art.ts` reads a painting by its CDN key (`feature/zone/<slug>.png`,
`feature/zone/eos/<id>/frame0.png`) from the first of these:

1. `PMD_ZONE_ART=cdn`: the CDN itself. Each file is cached under
   `local-assets/zone-art/<key>` (gitignored), so the next run works offline.
2. `PMD_ZONE_ART_DIR=<dir>`: a tree laid out as the CDN is.
3. `local-assets/zone-art/`.

4. The staging trees the paintings were prepared in
   (`docs/reference/explorers-backgrounds/staging/`,
   `docs/reference/zone-paintings/staging/`). Since 2026-11-25 (epic 74)
   they hold only their manifests, so a fresh checkout reads every painting
   from the CDN (`PMD_ZONE_ART=cdn`, once) or a mirror. Until the CDN
   publishes the 452-row manifest, read with `PMD_ZONE_ART_DIR` or the cache
   for the paintings and let step 4 answer the manifest: in CDN mode the
   manifest's pin fails, because the CDN still serves the 69-row one.

Every file is held to its byte pin before a deriver sees it
(`zone-art-pins.ts`: the zone manifest's sha256 for the 69 Rescue Team
stills, and the upload allowlist's size and sha256 for every Explorers
still, atlas page and page JSON). `paintings.derive.ts` also reads every
pinned file, so the check run is the audit of the byte pins. With
`PMD_ZONE_ART=cdn` it audits what the CDN serves.

## The files

- `*.derive.ts`: the derivers. `vitest.zone-pixels.config.ts` runs them on
  the scoped-run config, so a deriver has the same modules and Phaser
  stand-in as a spec. Each one calls `deriveFixture(name, compute)` (in
  `derive.ts`) and writes `src/testing/fixtures/zone-pixels/<name>.json`.
  Nothing in the unit suite includes them.
- `pixel-fixtures.ts`: what a spec imports. `loadPixelFixture(name)`,
  `encodeRuns` / `decodeRuns` (a row-major mask as `[value, count, ...]`),
  `paintingFacts(slug or key)` (size, bit depth, color type and alpha from
  `paintings.json`) and `standInPainting(slug or key, fill)`. The stand-in
  is a buffer of the painting's size and real alpha. With `'gray'` every
  color channel is 128; with `'pattern'` each pixel gets its own color,
  hashed from its position. It serves a renderer whose claim reads only the
  size and which pixels are painted, such as glint placement, budgets and
  region counts. Use `'pattern'` for a claim that the renderer copied the
  right pixels.
- `fixture-json.ts`: the fixtures' format, four-space JSON with arrays of
  plain values on one line.
- `no-art-reads.spec.ts`: fails any spec or other unit suite file outside
  this folder's derivers that names a painting source path.

## Moving a claim off a painting

- If it reads only the size or the alpha, use `standInPainting`.
- If it applies a color rule to pixels (wet, sand, lava, lit), move the rule
  into the spec's deriver and commit its verdict: a mask as runs, or the
  sampled points with their class. The spec reads the verdict.
- If it runs app code over the colors (a proposal, a frame bake, a hot
  color), run that code in the deriver and commit its result. The spec then
  holds the result to the sidecar, the stage or the tuning, as it did
  before. When that code changes, the check run fails until the fixtures are
  regenerated, and the specs then judge the new result.
- A fixture holds facts about the pixels, never the pixels. Do not commit a
  crop, a palette or a downscaled copy of a painting.

When a painting changes on the CDN, update its pin (the zone manifest
fixture or the allowlist fixture), run `pnpm run fixtures:zone-pixels`, and
then run the specs.
