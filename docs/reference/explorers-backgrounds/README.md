# Explorers of Sky background import

> **The renders are not in this repository (2026-11-25, epic 74).** They are
> other people's art: the Explorers of Sky map renders, their atlas pages, the
> contact sheets, and the inventories and readiness record that carried the
> operator's evidence were taken out of the tree. The game loads the renders
> from the asset CDN under `feature/zone/eos/`. What stays here is the
> converter and its test (`pipeline/`), the gallery evidence it reads
> (`gallery-evidence.json`) and the credit rows it wrote
> (`attribution-rows.json`), and the staged manifest and upload allowlist
> (keys, sizes and hashes; their copies are
> `src/testing/fixtures/zone-manifest.json` and
> `src/testing/fixtures/zone-art-allowlist.json`). The unit suite reads
> facts derived from the renders (`src/testing/zone-pixels/README.md`), never
> the renders. A re-run of the import writes into the gitignored
> `local-assets/` ([asset-pipeline.md](../../asset-pipeline.md)). The text
> below is the record of the 2026-10-14 import as it was then; the files it
> links to by name are in the git history, not in this tree.

Prepared locally on fleet/job-2956 after merging origin/main into source commit
ad90f62e71b60a3fbe817a84fc535a4014204a09. The recovery snapshot only pointed to
565f4a889 (the earlier docs-only preparation already retained on this branch).
No live upload, CDN cache operation or overwritten public object occurred.

- Sources: 420 files, 54,288,643 bytes; 338 PNG stills, 40 APNGs, 42 GIFs (17 animated).
- Byte dedupe: 406 unique payloads, 14 duplicate groups.
- Full native RGBA/timing dedupe: 383 exports, 326 stills + 57 animations, 36 alias groups.
- Registry: 69 unchanged Rescue Team rows + 383 Explorers rows; all 420 source aliases retained.
- Stage: 383 native frame-zero PNGs + 58 bounded atlas PNGs + 58 Phaser JSONs + 1 combined manifest.
- Dimensions: 256–1440 wide, 192–1344 high. These are native map renders, not resized DS screenshots.

Contact sheets contain every unique export, 20 per page (20 pages).
Only these review previews are resized. IDs include stable format/album variants;
labels give native size, still/animation and alias count. Exact aliases and source
filenames are in the inventory and manifest. Frame-zero is the Reduce-motion still.

[upload-allowlist.json](upload-allowlist.json) is the exact proposed upload set,
with byte count, SHA256 and operation for each key. SHA256 of the allowlist:
a3aa64bf5334be6a355d3c1bc2dfffa3295a7720efc9e56fcc17147b9c1b1249.
The combined manifest SHA256:
a91b2b2ef29c3d3752aeb2fb5400d0995f1ad5dced055e6a9f2e8b38f67d1dc5.
The 499 EOS objects are new keys; the shared manifest is separately flagged for
replacement and must be compared against the current live manifest before upload.
No Rescue Team image is in the upload set. Existing Rescue Team rows and staging
remain unchanged. HEAD verification waits for operator publication.

inventory.json records every source byte hash, composited-frame
hash, native dimension, exact delay, canonical export and alias decision.
operator-inventory.json is the independent measured
inventory provided with the source mount; conversion tests compare every export
to it. [gallery-evidence.json](gallery-evidence.json) records observed album/item
links and role evidence. The still album and individual item bodies were blocked;
we retain the known album URL instead of constructing unobserved item URLs.
APNG evidence credits evandixon (uploader) and MegaMinerd (ripper), while GIF
evidence credits Parakoopa (uploader). Project Pokémon is the host. These credits
are not original art authorship or license grants. GIF delays are export timing;
the gallery warns they may differ from the game.

[pipeline/import_eos.py](pipeline/import_eos.py) requires Pillow 11.3.0. Reproduction
commands and executed environment are recorded in [asset-pipeline.md](../../asset-pipeline.md).
It only decodes JSON/images from the three known album folders, never runs inbox
code. Transparent RGB and alpha are retained; Pillow composites GIF/APNG disposal
and blend before exporting. Separate APNG posters are omitted from playback (none
in these sources). Pages never exceed 4096 px on either axis; no repeated-frame
scheme or averaging inflates or changes variable timing. D17P11A retains its 31
frames (60/130/200ms) and D29P11A its 46 frames (60/130ms, two pages).

Classification followed the initial import: 110 of the 383 Explorers rows now
have localized names and 62 have reviewed tags. The other 273 retain ID-based
place identities and no name key; unclassified rows retain empty tags. Names and
tags alone do not establish authored maps or gameplay access. Identical complete
exports share one row and retain every download as an alias; different formats
or titles are not merged unless every native composited frame and timing matches.
The legacy sheet/fps contract remains accepted alongside paged exact-delay metadata.

Validation: focused config specs (52 files, 1046 tests), zone specs (2 files,
56 tests), credits specs (1 file, 10 tests), six Python conversion checks,
nine asset-attribution checks, 25 ESLint-rule checks and the registry/credits
freshness validators pass. The conversion test reconstructs every atlas frame
against the committed independent operator inventory, including transparent RGB
and exact source delays. App/spec incremental typecheck and uncached lint passed; full Angular units/build/browser remain pending final combined batch
validation under the owner trial. Browser execution is left to deployment CI.
The first typecheck used stale contracts dist, resolved by rebuilding the existing
contracts package; the first bare uncached ESLint command hit Node's default 2 GiB
heap, resolved using the repository lint setting of 6 GiB.

## Publication checkpoint — 2026-10-15

Exact readiness record: all 500 local
allowlisted objects (46,803,435 bytes) match their declared size and SHA-256;
the generated 452-row registry is current. The public manifest still contains
69 Rescue Team rows and matches the retained RT manifest byte-for-byte. Its
rows equal the staged prefix. EOS publication is therefore still pending.
Do not replace that live manifest during the deployment hold. Recheck its hash
and coordinate compatible client publication before following the exact
allowlist. No upload, cache purge or deployment occurred in this audit.
