# Zone paintings: the Rescue Team friend areas and boss arenas (2026-10-13)

First deliverable of the friend-areas epic. The art is 69 Red/Blue Rescue Team
scene captures (58 friend areas, 11 boss arenas), prepared for publication under
`feature/zone/` on the asset CDN with a `feature/zone/manifest.json` that
`pnpm run generate:zone-registry` turns into the game's zone registry
(`src/app/shared/config/zones/zone-registry.generated.ts`).

**Status: published; the paintings are not in this repository.** The 69
paintings are served from the asset CDN under `feature/zone/`. They are
other people's art, so the PNGs and the contact sheet
(`pipeline/sheets/zone-paintings.png`) were taken out of the tree on
2026-11-25 (epic 74); the HTML companion is kept as a record of the labels,
and its images resolve only in a checkout that has staged the paintings.
`staging/feature/zone/manifest.json` (the 69-row Rescue Team manifest) stays,
and `src/testing/fixtures/zone-manifest.json` is the real manifest, whose
identities and sizes the registry spec pins. The unit suite reads what
`pnpm run fixtures:zone-pixels` derived from the paintings
(`src/testing/zone-pixels/README.md`), and that generator's check run holds
every painting it reads (from the CDN or a local mirror) to its manifest
hash. Do not stage a painting back into this folder: `.gitignore` here
refuses PNGs, and a build writes to a `--staging` outside the repository.

Reviewed 2026-10-13: no GBA UI/status bars in any painting. Only Transform
Forest's flat outer padding (10px left/right, 3px top) and Final Island's
2px side borders are removed. Transform Forest's dark canopy is scenery
and stays. The explicit decisions are in `pipeline/crops.json` and the build
report in `pipeline/reports/zone-paintings.json`. The seven live district
paintings were downloaded and compared by decoded RGBA pixels: no reuse
matches. No zone-to-zone pixel duplicates were found; SHA-256 comparison of
all 70 original PNGs (including the dropped header) also found no duplicate
files (`pipeline/reports/source-sha256.json`).

## Source

The owner downloaded 70 PNGs from an imgur album into the inbox, as
`NN-<slug>.png`, with `catalogue.json` (imgur id, group, name, slug, size).
They are GBA-resolution captures, mostly 456–552 × 240–496 px, some 8-bit
palette and some RGBA. Index 58 is the album's section-header card, which
is not art, and the pipeline drops it. Two names were cleaned in the
catalog ("ooooh it glowssss" → Seafloor Cave (glowing); "My. Thunder" →
Mt. Thunder). License status: none. See `THIRD_PARTY_NOTICES.md` and the
release-blockers ticket #2026.

The inbox is untrusted downloads. The pipeline reads `catalogue.json` as JSON
and each PNG as bytes through its own decoder. It never imports, executes or
shells out to anything in that directory.

## The pipeline (`pipeline/`, Python 3 stdlib only)

| File | What |
|---|---|
| `zone_paintings.py` | `inspect` (edge report, writes nothing) and `build` (normalize, dedupe, stage, manifest, report, contact sheet). The module docstring is the spec |
| `pngio.py` | PNG decode (every color type, 1/2/4/8-bit, tRNS, Adam7) and a deterministic 8-bit RGBA encoder. Cross-checked against ImageMagick on 16 variants of the live district paintings |
| `sheetfont.py` | 5×7 bitmap font for the contact-sheet labels |
| `crops.json` | Reviewed crops for GBA UI bars, by slug. Two reviewed outer-border crops; no UI bars |
| `test_zone_paintings.py` | 17 tests on a synthetic 70-entry inbox of the real shape |

```bash
python3 -m unittest discover -s docs/reference/zone-paintings/pipeline -p 'test_*.py'
```

What `build` does: it decodes each image to RGBA at native size (no
upscaling, no filtering). It peels flat near-black or clear letterbox edges,
never more than 25% from any side. It applies a reviewed crop from
`crops.json` where one exists. It dedupes by pixels against the seven
`feature/district/` paintings and against the other zones. Then it writes
`staging/feature/zone/<slug>.png` and `manifest.json`. The report and
contact sheet go OUTSIDE staging (`pipeline/reports/`, `pipeline/sheets/`),
because `cdn.plan` lists every file under the staged directory.

The manifest is `{version, category: "zone", count, source, zones: [...]}`.
Each zone is `{slug, name, group, kind, image, width, height, sha256,
source}`, plus `reuses` (a district key) or `duplicate_of` (a zone slug)
when the picture is already on the CDN under another key. `image` is the key
to load. Game code asks the manifest for it and never builds
`feature/zone/<slug>.png` itself (doc 30 §3).

## Host staging and bucket plan

The commands below are the record of the 2026-10-13 staging. The second
block copied the committed paintings, which are no longer in this folder.

Run from the checkout containing this PR on the operator's host. The pipeline
is stdlib-only; copying it into the asset workspace satisfies the existing
pipeline layout. The inbox is only read as JSON/PNG bytes.

```bash
cd ~/singularity/apps/pmd-online
mkdir -p ~/pokemon-assets/pipeline/zone-paintings
cp docs/reference/zone-paintings/pipeline/{zone_paintings.py,pngio.py,sheetfont.py,crops.json} ~/pokemon-assets/pipeline/zone-paintings/
python3 ~/pokemon-assets/pipeline/zone-paintings/zone_paintings.py build --inbox ~/singularity/tmp/rescue-team-friend-areas --staging ~/pokemon-assets/pipeline/staging
fleet run cdn.plan --param dir=feature/zone
```

The build reproduces the committed paintings and manifest; the contact sheet
and report stay outside upload staging. Alternatively, to stage the exact
reviewed bytes without fetching district paintings again:

```bash
mkdir -p ~/pokemon-assets/pipeline/staging/feature
cp -a docs/reference/zone-paintings/staging/feature/zone ~/pokemon-assets/pipeline/staging/feature/
fleet run cdn.plan --param dir=feature/zone
```

**Bucket plan not run in the fleet container:** neither the `fleet` CLI nor
AWS CLI is installed here. District pixel dedupe succeeded against the live
CDN, but that is not a bucket HEAD plan. The host command above HEADs the
bucket, determines new/identical/conflicting objects and prints the exact
`fleet run cdn.upload --param dir=feature/zone --param 'objects=…'` command.
Use that output rather than an invented object list. The operator handles
upload approval and deployment; no upload has been executed by this PR.
69 paintings plus the manifest fit the 100-object limit in one card if all
are new. Any already-present objects are handled by the host plan.

## Regeneration and checks

```bash
pnpm run generate:zone-registry docs/reference/zone-paintings/staging/feature/zone/manifest.json
pnpm run test:dir src/app/shared/config/zones/zone-registry.spec.ts
pnpm run fixtures:zone-pixels:check   # every derived fixture, and every file's hash
python3 -m unittest discover -s docs/reference/zone-paintings/pipeline -p 'test_*.py'
```

The registry rows carry the manifest's image keys, including district/zone
reuse keys, so the game never fetches the manifest at runtime (the runtime
`ZoneManifestService` loader was removed as dead on 2026-10-16).
The count remains 69 paintings (58 friend areas and 11 boss arenas).


## Source-independent registry

`shared/config/zones/zone-contract.ts` is the canonical row contract. The generator
creates the single table in `shared/config/zones/zone-registry.generated.ts`;
`zone-registry.ts` exposes that same table with optional metadata visible, and
the manifest's legacy type export is a compatibility alias.

The original manifest `source` field remains the capture id. Optional
`sourceGame` (`rescue-team` or `explorers`), `sourceId`, `placeId`, `tags`,
`frames` and `nameKey` add source-independent metadata without changing existing
painting bytes, catalog fields, hashes or CDN keys. The runtime parser checks
these fields before consumers see them. Missing metadata is lifted from the
Rescue Team catalog; a missing recorded source id stays null. A row is
presentable only with a nonblank translated `nameKey`.

Reproduce the current table without writing files:

```sh
pnpm run generate:zone-registry src/testing/fixtures/zone-manifest.json --check
```


## Explorers source exports: publication and classification

The Explorers import preserves 383 source-independent exports, including
place paintings, title/logo/copyright/menu sheets and decorative backgrounds.
They remain unnamed and closed. Operator visual identification is required
before ticket #2056 assigns playable world-map or home identities; an export
being a `map-background` primitive does not prove it is a playable place.
The original 69 Rescue Team manifest entries remain unchanged.

Publication is two-phase: upload the reviewed additive PNG/atlas objects,
then deploy and verify the expanded manifest parser and native paged renderer.
Only afterward replace the manifest. Existing production parsers reject the
new kinds, nested keys and paged frame metadata, so replacing the manifest
before the source deployment would make the whole category unreadable.
Source merge alone does not mean the new CDN manifest has been published.
