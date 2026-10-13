# Zone paintings: the Rescue Team friend areas and boss arenas (2026-10-13)

First deliverable of the friend-areas epic. The art is 69 Red/Blue Rescue Team
scene captures (58 friend areas, 11 boss arenas), published under
`feature/zone/` on the asset CDN with a `feature/zone/manifest.json` that the
game reads through `ZoneManifestService` (`src/app/shared/lib/zones/`).

**Status: pipeline written and tested, NOT yet run on the real files.** The
job that wrote it ran in a fleet container without `~/pokemon-assets`, so the
inbox (`~/pokemon-assets/custom/inbox/rescue-team-friend-areas/`, 70 PNGs +
`catalogue.json`) was not reachable. Nothing is staged and nothing is
uploaded yet. `ZONE_REGISTRY` and its spec land with the first real manifest
(§After the upload).

## Source

The owner downloaded 70 PNGs from an imgur album into the inbox, as
`NN-<slug>.png`, with `catalogue.json` (imgur id, group, name, slug, size).
They are GBA-resolution captures, mostly 456–552 × 240–496 px, some 8-bit
palette and some RGBA. Index 58 is the album's section-header card, which
is not art, and the pipeline drops it. Two names were cleaned in the
catalogue ("ooooh it glowssss" → Seafloor Cave (glowing); "My. Thunder" →
Mt. Thunder). Licence status: none. See `THIRD_PARTY_NOTICES.md` and the
release-blockers ticket #2026.

The inbox is untrusted downloads. The pipeline reads `catalogue.json` as JSON
and each PNG as bytes through its own decoder. It never imports, executes or
shells out to anything in that directory.

## The pipeline (`pipeline/`, Python 3 stdlib only)

| File | What |
|---|---|
| `zone_paintings.py` | `inspect` (edge report, writes nothing) and `build` (normalise, dedupe, stage, manifest, report, contact sheet). The module docstring is the spec |
| `pngio.py` | PNG decode (every colour type, 1/2/4/8-bit, tRNS, Adam7) and a deterministic 8-bit RGBA encoder. Cross-checked against ImageMagick on 16 variants of the live district paintings |
| `sheetfont.py` | 5×7 bitmap font for the contact-sheet labels |
| `crops.json` | Reviewed crops for GBA UI bars, by slug. Empty until someone has looked |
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

## Run it (on the host that has `~/pokemon-assets`)

```bash
P=~/singularity/apps/pmd-online/docs/reference/zone-paintings/pipeline
IN=~/pokemon-assets/custom/inbox/rescue-team-friend-areas

python3 $P/zone_paintings.py inspect --inbox $IN    # read every REVIEW line; add crops.json rows for UI bars
python3 $P/zone_paintings.py build --inbox $IN --staging ~/pokemon-assets/pipeline/staging
# → pipeline/sheets/zone-paintings.png (+ .html): look at all 69 before uploading

fleet run cdn.plan --param dir=feature/zone          # HEADs the bucket; prints the cdn.upload line
```

`cdn.plan` prints the exact `fleet run cdn.upload --param dir=feature/zone
--param 'objects=…'` command. That is the approval-gated step. At most 68
PNGs plus the manifest is under the 100-object card limit, so one card does.

## After the upload

```bash
pnpm run generate:zone-registry ~/pokemon-assets/pipeline/staging/feature/zone/manifest.json
pnpm run test:dir src/app/shared/config/zone-registry.spec.ts
```

That writes `src/app/shared/config/zone-registry.generated.ts` (`ZONE_REGISTRY`:
slug, name, group, kind, plus the `ZoneSlug` type) and freezes the manifest as
`src/testing/fixtures/zone-manifest.json`. The spec pins 69 zones (58 + 11),
and holds the registry and the fixture together row for row.
