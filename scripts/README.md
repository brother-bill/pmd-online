# Scripts

Command-line tools for the game's content, assets and checks, grouped by
kind. Run everything from `apps/pmd-online/`. Where a `package.json` script
runs a file, the table names it (`pnpm run <name>`); a dash means you run
the file directly, with the command shown or in the file's header comment.
Every script's header says what it reads, what it writes and why it exists.

Most TypeScript here runs on `node --experimental-strip-types` (or
`--experimental-transform-types`) with
[`ts-extension-resolver.mjs`](ts-extension-resolver.mjs) as the loader, so it
can import app source directly. The `package.json` scripts already pass both.
[`tsconfig.json`](tsconfig.json) is the project `pnpm run typecheck` checks
this folder with.

## Asking the CDN whether a file is there

A script that HEADs (or GETs) the asset tree to decide whether a file
exists goes through [`assets/cdn-retry.ts`](assets/cdn-retry.ts), never a
retry loop of its own. A 429 from the CDN's per-IP rate limit is not an
answer: the client waits out `Retry-After` (10 s at least, 60 s at most)
and every request through the same client waits with it. A 404 counts only
when it repeats, and a file that never got an answer comes back
`rate-limited` or `no-answer`, which the script reports as "not checked",
never as missing. `sync-sprite-coverage.ts`, `validate-boot-assets.ts`,
`validate-dungeon-registry.ts`, `audit-item-assets.ts` and
`audit-asset-refs.ts` use it.

## Pointing scripts at a local asset folder

Every script that reads the asset tree (sprites, manifests, atlases,
paintings, models) reads it from ONE variable, `ASSET_BASE_URL`, through
[`assets/asset-base.ts`](assets/asset-base.ts). Unset or empty, it is our
CDN, `https://assets.tahatime.com`. A community builder with a pack of
their own (built by the asset tools, [below](#asset-tools-that-live-in-pmd-asset-tools))
can serve it and point the game-side generators and audits there instead:

```bash
# In the pmd-asset-tools checkout
PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh   # http://localhost:8788

# Here, in apps/pmd-online/
ASSET_BASE_URL=http://localhost:8788 pnpm run audit:items
ASSET_BASE_URL=http://localhost:8788 pnpm run emit:sprite-frames
```

- The folder needs the CDN's layout (`sprites/<id>/manifest.json`,
  `item/<name>.png`, `objects/manifest.json` and so on). A file it lacks
  is a 404, which an audit reports as missing, just as it would for the CDN.
- Each run prints the tree it read on stderr before anything else, for
  example `[audit-item-assets] asset tree: http://localhost:8788 (from
  ASSET_BASE_URL)`, so a report is never mistaken for one about the CDN.
- Trailing slashes are trimmed, and anything but an http or https URL is
  refused before a request goes out.
- `SKIP_CDN=1` still skips the HEAD checks entirely, whatever the tree.
- A script given `--dir`, `--from` or `--paintings` reads those local
  files instead of the tree.
- `generate-asset-attribution.ts` and `verify-spritecollab-bytes.ts`
  describe OUR CDN: they read the same variable, but what they write into
  `public/asset-attribution/` is the record of what the game's own CDN
  serves. Against another tree their output describes that tree: read it,
  never commit it. Their headers say so.
- A generator pointed at another tree rewrites its committed file from that
  tree, so review the diff before you commit one.
- The browser probes and captures (`capture-*`) and the title film read
  the CDN through the game in a browser, not through this variable. Point
  the game itself at the folder with `?assets=http://localhost:8788` (with
  `?dev` outside the dev server; [`docs/asset-cdn.md`](../docs/asset-cdn.md)).

## The specs' typecheck runs in parts

`pnpm run typecheck` checks the specs with `scripts/typecheck-specs.mjs`: three parts (`dungeon`, `platform`,
`rest`) one after another, because one cold `tsc -p tsconfig.spec.json` had reached 6.0 GiB and no longer fitted an
8 GiB container. A new spec needs nothing: the last part takes what no other part names, and
`typecheck-specs.test.mjs` proves every spec is in exactly one. An error in an app file is reported by the app and
editor projects, not by the specs. When a run dies on the 4 GiB heap limit, rebalance `PARTS`.
`node scripts/typecheck-specs.mjs <part>` runs one part.

## The unit suite goes through scripts/ng-test.mjs

Run it as `pnpm run test` does, never as a bare `ng test`: the builder's own compile keeps one type checker for the
whole spec program and needs an 8 GiB heap, where the wrapper replaces it as it goes and fits 6 GiB. For one folder:
`NODE_OPTIONS=--max-old-space-size=6144 node scripts/ng-test.mjs --watch=false --include='<dir>/**/*.spec.ts'`.

## Asset tools that live in pmd-asset-tools

The asset pipeline is not in this app. It is the separate repository
**pmd-asset-tools** (not public yet), and every command below is run from a
checkout of it. [`docs/asset-pipeline.md`](../docs/asset-pipeline.md) has
the setup, the environment variables and the runbook;
[`docs/community-build.md`](../docs/community-build.md) takes a pack into a
build of the game.

| Command (in pmd-asset-tools) | Job |
|---|---|
| `python3 pipeline/bin/upstream.py fetch` | Brings the SpriteCollab and PMDODump checkouts to the commits the version lock pins |
| `python3 pipeline/bin/upstream.py status` | Shows each upstream checkout against its pin |
| `python3 pipeline/bin/upstream.py bump <name> <commit>` | Moves one pin (an upstream sync); run `fetch` after it |
| `uv run --locked pipeline/bin/community-pack [categories...]` | Fetches the pinned upstreams, runs the ingest and writes a pack in the served layout to `out/community-pack/`. Never touches the project's CDN |
| `pipeline/bin/ingest.sh [categories...]` | The operator's ingest into `pipeline/staging/`: sprites, portraits, tilesets, particles, items and the sheet categories (icon, bg, objects, beam) |
| `pipeline/bin/serve-staging.sh` | Serves staging (or `PMD_STAGING_DIR`) on port 8788 with CORS `*`, for the game's `?assets=` and this folder's `ASSET_BASE_URL` |
| `pipeline/bin/diff-cdn.sh [categories...]` | Reports what staging changes on the live CDN; needs `PMD_ASSETS_CDN_BASE` |
| The pipeline's usage audit | Compares what this app's registries reference with what the tree holds; reads this app's folder from `PMD_ONLINE_DIR` |

Publishing to the CDN is the operator's private step and is in neither
repository. In this folder, `derive-model-tiers.ts` (`pnpm run
models:tiers`) writes its model tiers into the pipeline's staging,
`$PMD_ASSETS_HOME/staging/models`, by default.

## Generators

They write committed files: `*.generated.ts` tables, fixtures that specs
read, or registry blocks. A generator with a `--check` mode fails when its
committed output is out of date instead of rewriting it.

The two that write into `@singularity/pmd-contracts` (`generate-market-items`
and `generate-evolution-edges`, below) find the lib by package resolution
([`package-dir.ts`](package-dir.ts)), never `../../../libs`, and so do the
capture and probe scripts (`require('@singularity/pmd-capture/automation')`).
Those two tables stay in pmd-contracts because api-time reads them there: once
the shared libs live in their own repositories, a change that moves either
table is a pmd-shared PR plus the pointer bumps that mount it.

| File | `pnpm run` | Writes |
|---|---|---|
| [`generate-spawn-tables.ts`](generate-spawn-tables.ts) | `generate:spawn-tables` | Each dungeon's weighted species pool before hand edits, `dungeon-spawn-tables.base.generated.ts` (doc 02 §5); it ends by running the next one. The rules are [`lib/spawn-generator.ts`](lib/spawn-generator.ts) |
| [`apply-spawn-overrides.ts`](apply-spawn-overrides.ts) | `apply:spawn-overrides`; `--check` is in `validate:content` | `dungeon-spawn-tables.generated.ts`, the tables the game reads: the generator's plus the hand edits in `dungeon-spawn-overrides.ts` (doc 02 §5.1). Spec, with the generator's: [`spawn-tables.spec.ts`](spawn-tables.spec.ts) |
| [`generate-fishing-pools.ts`](generate-fishing-pools.ts) | `generate:fishing-pools` (accepts `--check`) | The pond's fishing pools by tier, and the same species by dungeon theme tag (doc 27) |
| [`generate-mega-stones.ts`](generate-mega-stones.ts) | `generate:mega-stones` | One held item per Mega Stone, inlined into the item registry |
| [`generate-move-data.ts`](generate-move-data.ts) | `generate:move-data` | Explorers of Sky move PP, accuracy and descriptions |
| [`generate-recruit-data.ts`](generate-recruit-data.ts) | `generate:recruit-data` | Explorers of Sky recruit rates |
| [`generate-iq-data.ts`](generate-iq-data.ts) | `generate:iq-data` | Explorers of Sky IQ skills and groups |
| [`generate-evolution-data.ts`](generate-evolution-data.ts) | `generate:evolution-data` | Explorers of Sky evolution methods |
| [`faq-source.ts`](faq-source.ts) | — | Not a generator: where the Explorers of Sky generators (spawn tables, moves, recruit rates, IQ, learnsets, evolutions) find their guides, which are not in the repository ([`docs/faq/README.md`](../docs/faq/README.md)) |
| [`generate-evolution-edges.ts`](generate-evolution-edges.ts) | `generate:evolution-edges`; `--check` is `validate:evolution-edges` | The evolution edges the Guild Register accepts (doc 28) |
| [`generate-market-items.ts`](generate-market-items.ts) | `generate:market-items`; `--check` is `validate:market-items` | The Trade Post's item table in `@singularity/pmd-contracts` (doc 24 §4.1) |
| [`generate-credits.ts`](generate-credits.ts) | `generate:credits`; `--check` is `validate:credits` | The Settings → Credits table |
| [`generate-asset-attribution.ts`](generate-asset-attribution.ts) | `generate:asset-attribution` | The attribution records in `public/asset-attribution/`, read-only against the CDN; helpers in [`assets/`](assets/) |
| [`generate-site-portraits.ts`](generate-site-portraits.ts) | `generate:site-portraits` (needs the CDN) | `site-pages/data/species-portraits.json`, the static wiki pages' portrait per species (every spawn-table species, dungeon boss and story partner), picked by the game's own rule (`portraitVariantsFor`, `pickStaticPortrait`) so the site build stays offline. Spec: [`generate-site-portraits.spec.ts`](generate-site-portraits.spec.ts), which fails when a source gains a species the snapshot lacks |
| [`generate-save-schema-fixture.ts`](generate-save-schema-fixture.ts) | `generate:save-schema-fixture` | The save-migration spec's fixture; run after any `database.schema.ts` change |
| [`i18n-state.ts`](i18n-state.ts) | `i18n:state`; `--check` is in `validate:content`; `--report`, `--mark <locale> <key...>`, `--mark-all <locale>` | `i18n/translation-state.json`, the per-locale record of which English each es and ja string was written against (`translation-state` in `@singularity/pmd-contracts`); also rewrites a pack that does not round-trip through `serializePack`. Spec: [`i18n-state.spec.ts`](i18n-state.spec.ts) |
| [`generate-zone-registry.ts`](generate-zone-registry.ts) | `generate:zone-registry <manifest>` (accepts `--check`) | The zone registry table and its frozen input manifest |
| [`rhythm-chart/build_chart.py`](rhythm-chart/build_chart.py) | `rhythm:chart`, `rhythm:validate` | Stadium rhythm charts (format v2) from a song's audio, with librosa ([doc 72](../docs/design/72-rhythm-charts.md)) |
| [`emit-map-obstacles.ts`](emit-map-obstacles.ts) | `emit:map-obstacles <map>` | An outdoor map's collision fixture, for `station-reach.ts` |
| [`emit-sheet-manifest.ts`](emit-sheet-manifest.ts) | `emit:objects-manifest`, `emit:icon-manifest` | A frozen copy of a CDN sheet manifest, for offline specs |
| [`emit-sprite-frames.ts`](emit-sprite-frames.ts) | `emit:sprite-frames` | Every roster sprite's frame size, for the walker body |
| [`emit-sprite-sets.ts`](emit-sprite-sets.ts) | `emit:sprite-sets` | Every sprite manifest's variants and missing core animations, for `sprite-sets.spec.ts` |
| [`sync-sprite-coverage.ts`](sync-sprite-coverage.ts) | `sync:sprite-coverage` | `sprite-coverage.ts` from what the CDN actually serves |
| [`sync-shadow-sizes.ts`](sync-shadow-sizes.ts) | `sync:shadow-sizes` (`--dry-run` writes nothing) | `shadow-sizes.generated.ts`: how big a shadow each species and form stands on, from the CDN's `AnimData.xml` |
| [`author-zone-collision.ts`](author-zone-collision.ts) | `author:zone-collision <slug> …` | A zone map's collision from a walkable mask |
| [`author-camp-heightmap.ts`](author-camp-heightmap.ts) | `author:camp-heightmap <camp>` (`--force` to overwrite, `--out <png>`) | The first pass of a camp's 3D ground, `public/maps/heightmaps/<camp>.png` (8-bit grayscale, one texel per 8 px): a bank under the edge trees, gentle slopes, the largest yard flat at the door. The PNG is hand-editable, so it is never overwritten without `--force` |
| [`convert-wardrobe-art.ts`](convert-wardrobe-art.ts) | `convert:wardrobe-art` | Prints a wardrobe piece's pixel rows from its source icon |
| [`generate-favicons.sh`](generate-favicons.sh) | — (`bash scripts/generate-favicons.sh`) | The favicon set, from [`assets/favicon-source.png`](assets/favicon-source.png); needs ImageMagick 6 |
| [`export-boot-wordmark.sh`](export-boot-wordmark.sh) | — | The loading screen's wordmark, cut from the title film's logo render; needs ImageMagick 6 |
| [`export-wiki-comments.mjs`](export-wiki-comments.mjs) | — (`node scripts/export-wiki-comments.mjs`) | Every live wiki comment and its thread, from api-time's public comment routes, into [`docs/wiki-comments/comments.json`](../docs/wiki-comments/comments.json): the archive kept when the comment section was retired (2026-12-09) |
| [`audio/encode-mp3.ts`](audio/encode-mp3.ts) | `encode:mp3 -- <source> <key>.mp3` (`--from-cdn <key>.mp3` encodes the rip's Ogg of that key) | A sound's MP3, the one audio format the game ships, into `cdn-upload/` for the owner's upload. Writes the LAME gapless header and fails a file that does not start on its source's first sample or has a different length; needs ffmpeg with LAME |
| [`audio/measure-music-loops.ts`](audio/measure-music-loops.ts) | `measure:music-loops` (`--only <regex>` prints and writes nothing; `--clips` cuts before and after clips and listening pages into the records) | Where every music track loops inside its file, from the audio itself ([`audio/music-loops-core.ts`](audio/music-loops-core.ts)): [`music-loops.generated.ts`](../src/app/shared/config/music-loops.generated.ts) and [the report](../docs/audit/music-loops.md). Downloads the library once into `tmp/music-loops/` (1.7 GB); needs ffmpeg |
| [`audio/generate-story-sound.ts`](audio/generate-story-sound.ts) | `generate:story-sound` (`--only <ids>`, `--remaster`, `--status`, `--audition <file>`; env `ELEVENLABS_API_KEY`) | The story's Act 3 and 4 sounds (#6495) and the café kitchen's (#6477) from [`audio/story-sound-briefs.ts`](audio/story-sound-briefs.ts): each unshipped loop and one-shot generated with ElevenLabs (the bell cut from its public-domain recording, no key needed), mastered to its brief's loudness with one constant gain and encoded into `cdn-upload/` through `encode-mp3.ts`'s check. Raw takes are kept outside the repository, so `--remaster` costs no credits; `--status` asks the CDN which rows can flip to shipped; `--audition` writes one HTML page ([`audio/kitchen-audition.ts`](audio/kitchen-audition.ts)) that plays each kitchen sound beside its owned candidates and its new take |
| [`audio/list-battle-sfx-keys.ts`](audio/list-battle-sfx-keys.ts) | — | Prints every `sound/battle` key the game can ask for whose MP3 the CDN carries (every dex move's sound and every cue key the client names), the list [`src/app/shared/config/battle-sfx-keys.ts`](../src/app/shared/config/battle-sfx-keys.ts) holds, and names any that has only the rip's Ogg |

## Validators

They change nothing and exit non-zero on a problem. `pnpm run
validate:content` runs the content set together (the dungeon registry, item
textures, story keys, the translation-state manifest, the market-item and
evolution-edge `--check`s, the boot's CDN files, and the move-mechanics and
ability-coverage audits' `--check`s, which hold doc 83a and
`docs/audit/ability-coverage.md` to the code).
Several of them HEAD-check the live CDN (or the tree `ASSET_BASE_URL` names,
above), so they need the network or a served folder.

| File | `pnpm run` | Checks |
|---|---|---|
| [`validate-dungeon-registry.ts`](validate-dungeon-registry.ts) | `validate:content` | The 104-dungeon registry, its bosses and spawn tables, and every tileset on the CDN (doc 02 §7) |
| [`validate-boot-assets.ts`](validate-boot-assets.ts) | `validate:boot-assets`, `validate:content` | Every CDN file the first load asks for before the main menu (the boot wordmark at 1x and 2x, the menus' frame, UI blips, menu paintings, the title films and songs), HEAD-checked: each has an in-app fallback, so a missing one is otherwise silent (doc 40 §1.1) |
| [`validate-story-keys.ts`](validate-story-keys.ts) | `validate:story-keys`, `validate:content` | Every `story.*`, `dungeon.log.*` and `transfer.*` key used in code exists in `en.json` |
| [`i18n-state.ts`](i18n-state.ts) `--check` | `i18n:state -- --check`, `validate:content` | `i18n/translation-state.json` is reconciled with the three packs and each pack round-trips through `serializePack`; `src/app/i18n-keys.spec.ts` asserts the same in the unit suite. Stale translations are reported (`--report`), never failed |
| [`audit-move-mechanics.ts`](audit-move-mechanics.ts) `--check` | `audit:move-mechanics -- --check`, `validate:content` | [Doc 83a](../docs/design/83-move-balance-audit.md) is what `--write` would write today, offline; stale means a move, kit, spawn table or `audit-move-mechanics.reference.ts` changed without a regenerate (Audits, below) |
| [`audit-ability-coverage.ts`](audit-ability-coverage.ts) `--check` | `audit:abilities -- --check`, `validate:content` | [`docs/audit/ability-coverage.md`](../docs/audit/ability-coverage.md) is what `--write` would write today, offline (Audits, below) |
| [`verify-spritecollab-bytes.ts`](verify-spritecollab-bytes.ts) | `verify:spritecollab-bytes` | The served sprites and portraits, byte for byte, against SpriteCollab |
| [`american-spelling/check.mjs`](american-spelling/check.mjs) | `lint:spelling`, `lint`; `fix:spelling` rewrites | American English (the owner's rule, 2026-11-01): no British spelling from [`british-words.mjs`](american-spelling/british-words.mjs) in `en.json`'s values, a template's text, the wiki's prose, the Story Dev reader's script, `public/asset-attribution/manual.json`'s values or a hand-written Markdown file. Code names, code spans and fences are left alone. Spec: [`check.test.mjs`](american-spelling/check.test.mjs) |
| [`doc-followups/check.mjs`](doc-followups/check.mjs) | `lint:doc-followups`, `lint` | Work a doc under `docs/audit/` or `docs/design/` leaves undone is under its `## Open items`, each bullet opening with a ticket id or `none (<reason>)` (#6319). Fails on such a bullet without either, on a block elsewhere holding a marker word with no ticket id in it (allowlist: [`allowlist.mjs`](doc-followups/allowlist.mjs); counted, shrinking `<!-- doc-followups-baseline: N -->` per doc), and on a generated audit's `## Needs a decision` candidate no Open items bullet names. Exports `readOpenItems(file)`. Spec: [`check.test.mjs`](doc-followups/check.test.mjs) |
| [`doc-followups/sweep.mjs`](doc-followups/sweep.mjs) `--tickets <board.json> --now <ISO date> [--json]` | `doc-followups:sweep` | Not part of `lint`: the offline half of #6319's board sweep. Holds every Open items bullet (`readOpenItems`) against a saved `GET /admin/fleet/tickets?include_done=true` body (`id`, `status`, `updated_at`) and fails on an id not on the board, an id `done` more than 7 days with its bullet still open, an `abandoned` id whose bullet lacks `superseded by #id`, and a `superseded by` target that is abandoned or not on the board. Another repository's ids (`api-time#620`) are skipped. Report grouped per doc, or `--json` for the operator's wrapper; exit 1 on a violation, 2 on bad input. Spec: [`sweep.test.mjs`](doc-followups/sweep.test.mjs) |
| [`patch-notes/validate.mjs`](patch-notes/validate.mjs) | `validate:patch-notes` | `docs/patch-notes/` before anything is published from it, through the reader in [`patch-notes/notes.mjs`](patch-notes/notes.mjs) that the publish script shares |
| [`patch-notes/publish-backfill.mjs`](patch-notes/publish-backfill.mjs) | — | Not a check: the owner's one-off publish of the backfilled notes as tags and GitHub Releases, with their own `gh` login |

## Audits

Reports, not gates: each one prints (or writes) what it found, for a person
to act on.

| File | `pnpm run` | Reports |
|---|---|---|
| [`audit-item-assets.ts`](audit-item-assets.ts) | `audit:items` (also in `validate:content`) | Every item, dish, badge and object texture the registries name, HEAD-checked on the CDN |
| [`sync-sprite-coverage.ts`](sync-sprite-coverage.ts) `--dry-run` | `audit:sprites` | Dex numbers with no sprite manifest on the CDN; writes nothing (without the flag it is `sync:sprite-coverage`, above) |
| [`scan-sprite-variants.ts`](scan-sprite-variants.ts) | — (`node --experimental-strip-types scripts/scan-sprite-variants.ts`, `--tracker <file>`, `--json`) | Every SpriteCollab form at the CDN's tracker commit, its art and CDN sheet, the @pkmn forme it is and whether a player can get it; shares the forme matching with `generate-portrait-forms.ts` through [`lib/spritecollab-tracker.ts`](lib/spritecollab-tracker.ts). Report: [`docs/variant-scan-2026-12.md`](../docs/variant-scan-2026-12.md) |
| [`audit-sleep-animations.ts`](audit-sleep-animations.ts) | `audit:sleep-anims` | Species with no sleep pose, and what they show instead |
| [`audit-cosmetic-placement.ts`](audit-cosmetic-placement.ts) | `audit:cosmetics` | How far a hat, glasses and a neck piece land from the crown, the eyes and the neck on every body, facing and frame, ranked, with counts by cause and before/after contact sheets; `--eyewear` boxes each lens against its eye; `--write` regenerates `cosmetic-fit.generated.ts` |
| [`audit-map-collision.ts`](audit-map-collision.ts) | `audit:map-collision` | Solid areas on the outdoor maps that the painting does not draw |
| [`audit-sprite-atlases.ts`](audit-sprite-atlases.ts) | `audit:sprite-atlases` | Every Pokémon sheet's atlas JSON against its picture and manifest, and the sheets wider than a phone's GPU takes (doc 30 §1.7) |
| [`audit-placeholder-art.ts`](audit-placeholder-art.ts) | `audit:placeholders` | Furniture with placeholder art, by shelf (doc 31 §7) |
| [`audit-furniture-projection.ts`](audit-furniture-projection.ts) | `audit:furniture-projection` | Every furniture row against the home projection rules (doc 56 §1) |
| [`audit-move-vfx.ts`](audit-move-vfx.ts) | `audit:move-vfx` | Which visual-effect tier each Explorers of Sky move lands in (doc 30 §1.7); fails on a sheet that draws as a box (no transparency, wrong frame size) and lists the strips wider than a phone's GPU takes, with their moves |
| [`audit-move-mechanics.ts`](audit-move-mechanics.ts) `--write` / `--check` | `audit:move-mechanics` (`--check` also in `validate:content`) | Every move the game can use, its categories, who uses it, its risk flags and where it differs from Bulbapedia's Mystery Dungeon data; `--write` regenerates [doc 83a](../docs/design/83-move-balance-audit.md), `--check` fails when a move, kit or spawn table has left it stale. Verdicts: [`audit-move-mechanics.reference.ts`](audit-move-mechanics.reference.ts) |
| [`audit-ability-coverage.ts`](audit-ability-coverage.ts) `--write` / `--check` | `audit:abilities` (`--check` also in `validate:content`) | Every ability and whether the engine does anything with it; `--write` regenerates [`docs/audit/ability-coverage.md`](../docs/audit/ability-coverage.md), `--check` fails when it is stale |
| [`score-redraw-candidates.ts`](score-redraw-candidates.ts) | `score:redraw-candidates` | Scores a furniture redraw batch's candidates before the pick |
| [`survey-home-surfaces.ts`](survey-home-surfaces.ts) | `survey:home-surfaces` (`--from <dir>`, `--out <dir>`, `--cut a,b`) | Every tileset's atlas (live CDN or a local copy) for the wall and floor tiles a 3D room surface could use: tile size, solid-middle variants, the straight edges, which animate (`home-3d-surface-frames.ts`), into [`docs/art/home-surfaces/`](../docs/art/home-surfaces/survey.md), with a cut of indices 0 and 7 as evidence of which is the solid middle (#4727) |

## Measurements (`measure-*`)

Numbers for a before/after comparison, printed rather than asserted in a
spec. All but `measure-sprite-load.ts`, which downloads from the live CDN,
run offline.

| File | `pnpm run` | Measures |
|---|---|---|
| [`measure-sprite-load.ts`](measure-sprite-load.ts) | `measure:sprite-load` | The bytes each sprite animation set costs, downloaded from the live CDN |
| [`measure-camera-jitter.ts`](measure-camera-jitter.ts) | `measure:camera-jitter` | Camera render jitter, replayed from Phaser's own arithmetic |
| [`measure-suite-memory.mjs`](measure-suite-memory.mjs) | — | The unit suite's memory (PSS) per worker count; the source of `SUITE_MEMORY` in `vitest.config.ts`: `node scripts/measure-suite-memory.mjs 1 2 3 4` |
| [`measure-unit-gate.mjs`](measure-unit-gate.mjs) | — | The unit suite the way the bump gate runs it (one worker, a 6 GiB heap, CPU hogs beside it), with per-file heap and per-test time through `vitest-profile-reporter.ts` |
| [`measure-kitchen.ts`](measure-kitchen.ts) | `measure:kitchen` | The café's tick cost and wire bytes (doc 45 §3.2, §3.7) |
| [`measure-secondary-terrain.ts`](measure-secondary-terrain.ts) | — | Secondary terrain (water, lava and the like) and its shoreline on 24 fixed-seed floors at four dungeon levels. It imports app code a plain loader cannot resolve, so bundle it first: `node -e "const r=require('node:module').createRequire(require.resolve('@angular/build/package.json')); r('esbuild').buildSync({entryPoints:['scripts/measure-secondary-terrain.ts'],bundle:true,platform:'node',outfile:'/tmp/pmd-terrain-measure.cjs'});"`, then `node /tmp/pmd-terrain-measure.cjs` |

## Browser probes and captures (`probe-*`, `capture-*`, `mp-*`)

Playwright scripts that drive the real game in headless Chromium, for what a
unit spec cannot see: real layout, focus order, real WebRTC links, real
frames. **They need a running app.** Serve a build (or `pnpm run dev`, on
port 4201) and pass its URL as the first argument; the defaults in the
headers (ports 4373 and 4374) are what their authors served on. None of them
is part of the e2e suite, and none is in `package.json` unless named below.

| File | Probes or captures |
|---|---|
| [`probe-camp-3d-points.cjs`](probe-camp-3d-points.cjs) | The camp's 3D view at chosen walker points and camera stops |
| [`probe-dialog-rows.cjs`](probe-dialog-rows.cjs) | How many list rows each dialog really shows, per viewport |
| [`probe-gate-row-clip.cjs`](probe-gate-row-clip.cjs) | The dungeon gate's rows and focus ring at two font scales |
| [`probe-home-editor.cjs`](probe-home-editor.cjs) | The home editor's palette pane: visible rows and sideways overflow |
| [`probe-hover-detail.cjs`](probe-hover-detail.cjs) | Where the storage grid's hover card lands |
| [`probe-list-keys.cjs`](probe-list-keys.cjs) | A keyboard-only walk of every retro-list chooser (doc 29 §7b) |
| [`probe-hud-fit.cjs`](probe-hud-fit.cjs) | Which dungeon HUD panels are past the screen's edge or over each other, per window and text size |
| [`capture-hud-small-screens.cjs`](capture-hud-small-screens.cjs) | The dungeon bar on small screens: its shape, its smallest control and the floor counter's distance from the middle per window, zoom and HUD size; its pictures; where a dragged window changes it; and what the keyboard, a pad, a mouse and a finger reach (`docs/reference/hud-small-screens/`) |
| [`probe-quick-wheel.cjs`](probe-quick-wheel.cjs) | Which HUD panels an open quick wheel covers, per screen size and UI size |
| [`probe-register-keys.cjs`](probe-register-keys.cjs) | A keyboard-only walk of the Team & Guild Register |
| [`probe-pond-overlay.cjs`](probe-pond-overlay.cjs) | Whiscash Pond: every layer painted over the lake (pseudo-elements and `pointer-events: none` included) and the frame's straight vertical edges, per state; `PRESET` opens it at a Settings → Video preset and `BENCH_MS` prints the lake's frame bench |
| [`probe-placeholder-ledger.cjs`](probe-placeholder-ledger.cjs) | The F3 asset gallery's placeholder tab |
| [`capture-colosseum-champion.cjs`](capture-colosseum-champion.cjs) | The Colosseum's Champion screen (doc 64 polish, finding 3): moves a saved run on to the Final, fights and wins it for real, with and without the bet, at one screen size a run. A lost focus, cut text, a touch control over the screen, a small Continue on a phone, or lines that do not add up to the payout fails it. One browser is about 350 tasks at 1920×1080, so never two at once in an agent container |
| [`capture-phone-landscape.cjs`](capture-phone-landscape.cjs) | The dungeon on a phone on its side (doc 69 §7) with the touch deck up, at 844×390 and 640×360: the slim row with four long-named moves and eight filled quick slots, then move 4 and slot 8 pressed with the on-screen buttons, with what each did. Named situations add the row at rest (with every action pressed by the deck alone), a fight, a first run, four rescues and a party. A cut name, a dead press, or a button under a touch control or under 44 CSS px fails it |
| [`capture-set-out-phones.cjs`](capture-set-out-phones.cjs) | Set Out on phones, on their side and upright, with an iPhone's safe area where the phone has one: a picture of each, and the box the dialog fills |
| [`capture-party-panel.cjs`](capture-party-panel.cjs) | The dungeon's party panel with 8 players (doc 69 §3 [A]), open and folded, at 1920×1080, 1280×720, 844×390 and 390×844, at normal and largest text. Reaches every teammate by the wheel or a finger, the arrow keys and an emulated pad; a teammate out of reach, a head that scrolls away, or the panel over the log, HP, the bar or a touch control fails it |
| [`capture-friend-areas.cjs`](capture-friend-areas.cjs) | Every one of the 57 Friend Areas at noon and midnight (`__pmdLighting.setHour`), at 2560×1440 and a 390×844 phone at DPR 3 in its own browser, with each area's requestAnimationFrame frame times (p50, p95, frames over 20 ms) in `frame-times.json` (`records/review/friend-area-lighting/README.md`) |
| [`capture-home-3d-perspective.cjs`](capture-home-3d-perspective.cjs) | Every standing furniture piece in the 3D editor, at both camera pitches |
| [`capture-home-3d-grounding.cjs`](capture-home-3d-grounding.cjs) | The title film's room, every plant and pot, and every surface piece on a table in the 3D editor, with each model's lowest point against its support |
| [`capture-home-3d-surfaces.cjs`](capture-home-3d-surfaces.cjs) | The empty tier-2 room in the 3D editor wearing each tileset's wall and floor swatch (`--only`, `--section wall\|floor\|both`), resumable, into labeled contact sheets and `capture.json` under `docs/art/home-surfaces/before/` (#4727). `--styles` shoots the dome's and the hut's rooms bare, on their `HOME_STYLES` fallbacks, and `--try` the candidates, under `docs/art/home-surfaces/styles/` |
| [`capture-home-editor.cjs`](capture-home-editor.cjs) | The home editor in 2D and 3D, desktop and phone |
| [`capture-home-swatch-drop.cjs`](capture-home-swatch-drop.cjs) | The nine 2D walls and floors with no strip (#7148 item 5): `before` on the old build shoots the Bag's Wall & floor list, each of the five named swatches applied and the bare dome and hut; `after` reopens that save on the new build (two walls retired, three floors kept). The before sheet is `docs/art/home-surfaces/dropped/before.png` |
| [`capture-home-yard.cjs`](capture-home-yard.cjs) | The home yard at noon and at night, in 2D and 3D |
| [`capture-boss-arenas.cjs`](capture-boss-arenas.cjs) | Every boss arena's scene and fight camera at 16:9, 4:3, 21:9 and a portrait phone (`records/review/boss-arena-framing/README.md`) |
| [`capture-inverted-arena.cjs`](capture-inverted-arena.cjs) | Giratina's inverted arena at rest, with the grid, by the wall and with the view turned, desktop and phone (`docs/design/previews/giratina-arena/README.md`) |
| [`capture-camp-3d-table.cjs`](capture-camp-3d-table.cjs) | The 3D yard at 2560×1440: a driftwood table a crate high and a candle on its top |
| [`capture-wares-stall.cjs`](capture-wares-stall.cjs) | Sudowoodo's stall on a camp in 3D and 2D at any viewport, the Wares prompt up, and (with `square`) the square where it stood |
| [`capture-house-v2.cjs`](capture-house-v2.cjs) | The V2 house on the Luminous Spring camp, before and after, by day and by night |
| [`capture-visited-home.cjs`](capture-visited-home.cjs) | What a visitor finds behind a host's door: homes published before the furniture packs at every tier, an empty and an unreadable one, the authored neighbors, or homes still being drawn up (`--packs`). Fails when a door leads to the old rooms. Needs a build with the packs on (`pnpm run dev`) |
| [`capture-lake-chrome.cjs`](capture-lake-chrome.cjs) | Whiscash Pond's lake chrome at rest, reeling (the button held) and landed |
| [`capture-menu-chrome.cjs`](capture-menu-chrome.cjs) | The main menu and the dungeon's Tab menu pages (Actions, Moves, Items, Party) at 2560x1440 and a 390x844 touch phone, with each page's title / label left edges and row heights logged |
| [`capture-bag-rows.cjs`](capture-bag-rows.cjs) | Doc 85 BM-4: the town menu's Bag and the dungeon ground menu's Items page at 1920x1080 on the High preset, each whole and as the menu alone, with the rows' count, height, font size and sprite box logged; run it on a build of each layout (`before`, `after`) |
| [`capture-move-box.cjs`](capture-move-box.cjs) | Doc 85 BM-2: steps the cursor down the hub Tab menu's Moves page (where the boot's scene takes a move's use) and the dungeon ground menu's Moves page at 1920x1080, shooting the menu at each move and logging the move box's height, any line that overflows, and whether the focused row names the box (`aria-describedby`); the rows past the moves log the info line's height |
| [`capture-move-replace.cjs`](capture-move-replace.cjs) | The keep-4 prompt with the new move above the four known ones, at 1920x1080, 390x844 and 844x390, in `en`, `es` or `ja`. A box that leaves the dialog, a value cut off or a button that cannot be reached fails it |
| [`measure-move-columns.cjs`](measure-move-columns.cjs) | Every list of moves, and the Register's Traveling Pokémon and To register, at 1920x1080, 390x844 and 844x390, at the normal and the largest interface size, in `en`, `es` or `ja`: a column whose edges differ between two rows, or a word cut off, fails it |
| [`capture-lake-scenery.cjs`](capture-lake-scenery.cjs) | Whiscash Pond's lake at Low and High once its scenery models are in, with the slots and files that stood |
| [`capture-portrait-town.cjs`](capture-portrait-town.cjs) | The square at 390×844 and 844×390 with touch, a 390×844 window without, and 1920×1080, the chat resting and composing, with the canvas and chat field measured (`records/review/portrait-town/README.md`) |
| [`capture-bag-held.cjs`](capture-bag-held.cjs) | Doc 85 §4: what the team is holding, at the head of the town Bag and the dungeon's Items page as they open, at 1920x1080 and 390x844 in one language; prints the cursor's row, each row's height, any holder's words cut off and whether each face loaded |
| [`capture-life-seed.cjs`](capture-life-seed.cjs) | The Life Seed's picture, previews only: `Seed_Pink` and three recolors of the seed sprite, on one sheet at 1x, at 3x and in the dungeon bag's rows (`docs/design/previews/life-seed/`) |
| [`capture-dungeon-menu-phone.cjs`](capture-dungeon-menu-phone.cjs) | Doc 85 §5: every page of the dungeon menu on a phone held upright, 390x844 and 360x640, at the default and the largest text size, in one language; prints the sheet's box against the picture, and any row off screen or covered, small target, small text, or text cut off or overlapping (`docs/design/previews/dungeon-menu-phone/`) |
| [`capture-dungeon-upright.cjs`](capture-dungeon-upright.cjs) | The dungeon on a phone held upright, at any size, with the log shown or hidden, in a boss arena, in town, with a story box, a menu or a wheel open; prints the view in tiles and where the picture, the log and the touch buttons stand (`docs/reference/dungeon-upright-phone/`) |
| [`capture-store-refill.cjs`](capture-store-refill.cjs) | Doc 08 §4: Kangaskhan's "Store or refill" panel with its switch on and off, and the window behind it, at 1920x1080, 844x390 and 390x844 in one language; prints the panel's words, anything it hides and each control's size |
| [`capture-exclusive-who.cjs`](capture-exclusive-who.cjs) | Doc 88 §6 and doc 85: who can use an exclusive item, in the storage pane and the bags' item box, the "Works from bag" column, and the Bag on an upright phone, at 1920x1080, 1280x720, 844x390, 390x844 and 360x640 in one language; prints the column's edges, the rows a page, wrapped and cut names, anything a panel hides, and which deck buttons stay reachable |
| [`capture-egg-art.cjs`](capture-egg-art.cjs) | Doc 91 §4, §9 (EG-8): the Egg's art, drawn by [`egg-art/draw-eggs.mjs`](egg-art/draw-eggs.mjs) and staged under `docs/art/eggs/cdn/`, served in place of the CDN's: the Eggs tab, the bag tab's Egg tile and the hatch dialog at each frame of the strip; `--cdn` shows the fallbacks instead |
| [`capture-guild-entrance-2d.cjs`](capture-guild-entrance-2d.cjs) | Doc 87 §3.5: each entrance concept that [`guild-entrance/tile_concepts.py`](guild-entrance/tile_concepts.py) built from real tiles (and audits), loaded into the game as a v5 export and captured at the square's own camera, day and night, the player at the stairs, with 2x crops and the shipped square at the same spot; and the 5327 fallback with the entrance's prompt |
| [`capture-lantern-wall.cjs`](capture-lantern-wall.cjs) | The lantern wall (doc 92 §2.1) on the real Landing: the crescent moon, or with `--drawn` the wall drawn in code while its sheet is missing, close up and with the whole map in view, by day, dusk, night and dawn; it opens the panel by key, by a click (or a tap) on the moon and by the pad first. `--canvas`, `--daytime` and `--still` shoot the simple renderer, Always daytime and reduced motion, `--none` the map without it, `--square` the square at the same hours, `--hours=` only some of them and `--quick` without opening the panel first. `docs/design/previews/lantern-moon/` holds the pictures |
| [`capture-cafe-menus.cjs`](capture-cafe-menus.cjs) | Spinda's Café on a desktop, a tablet and a phone both ways up with its menus open: the title card, two days served with the day's panel closed and open, the pause menu and the Recipes page a screen at a time; it also measures the top bar and what the open panel runs past or lies under. The owner's stills are `docs/design/previews/cafe-menus/` |
| [`capture-cafe-friends-board.cjs`](capture-cafe-friends-board.cjs) | The Weekly Shift's friends board with four made-up friends, its results after a shift the crew bot really cooked, and the four Weekly Trial badges on the player's own card, on a computer and a phone both ways up |
| [`capture-cafe-screens.cjs`](capture-cafe-screens.cjs) | Every screen of Spinda's Café in one walk, at 1920x1080 and a phone both ways up: the title card, the chef's table, the records board, the juice bar, a day's card, the service, the day's results, planning with its layout editor, and the run's summary. `--busy` takes a full kitchen with the order slips opened, moved and folded, and `--text 2` any of it at the largest text size. Prints small text, low contrast and small targets for each, and whether the room can be pressed while it is rearranged. The before and after stills are `docs/design/previews/cafe-screens/`; the walk itself is [`lib/cafe-walk.cjs`](lib/cafe-walk.cjs), shared with `capture-cafe-menus.cjs` |
| [`capture-register-info.cjs`](capture-register-info.cjs) | The Team & Guild Register's Info panel, whole, a screen at a time, at 1920x1080 and on a 390x844 phone, in any language and UI scale; run it on a build of each layout for before / after |
| [`capture-wardrobe-adjust.cjs`](capture-wardrobe-adjust.cjs) | The wardrobe's Adjust tab, a hat on and one direction nudged, at 1920x1080 and on a 390x844 phone, for any species, language and UI scale; run it on a build of each layout for before / after |
| [`capture-gate-favorites.cjs`](capture-gate-favorites.cjs) | Doc 69 §4 [N]/[O]/[P]: the dungeon gate's favorite star beside a ✓ for cleared, the empty Favorites tab and the "Kind of place" line, at 1280×720 and 390×844 (touch), in en, es and ja, into `docs/design/previews/gate-favorites/`. A star under 24 CSS px or outside the list, focus leaving the star, a Favorites tab out of sight with no cue, or a raw key fails it |
| [`capture-gate-materials.cjs`](capture-gate-materials.cjs) | Doc 69 §4 [P]: the dungeon gate's Materials section on Western Cave, closed and open at 1920×1080, open at 390×844 and 844×390. A chip outside the detail, or a detail that scrolls sideways, fails it |
| [`capture-swap-shop.cjs`](capture-swap-shop.cjs) | Doc 88 §8 EX-2c: Croagunk's Swap Shop behind the Guild Grounds' music stall, by day and by night at the Grounds' own camera with 2x crops, and the counter open |
| [`capture-guild-entrance.cjs`](capture-guild-entrance.cjs) | Doc 87 §3.5.8, the first round: the hole by Ampharos on both squares at day and night, and the three 3D blockouts ([`guild-entrance/entrance-blockouts.mjs`](guild-entrance/entrance-blockouts.mjs)) as 3D views and composited onto the square and the hall |
| [`capture-guild-corner.cjs`](capture-guild-corner.cjs) | The player's Guild's corner in the Lampkeepers' hall and a guildmate's player card, with a made-up Guild of five, on a desktop and a phone both ways up: the pictures of `docs/design/previews/guild-corner/`; with `--homes`, the home of the week on the banner and on the Guild's card, for `docs/design/previews/guild-homes/`; with `--gate`, the banner at that home's gate, for `docs/design/previews/guild-gate/`; with `--night`, guild night in the square, on the banner, on the card and on its picker |
| [`guild-banner-sheets.ts`](guild-banner-sheets.ts) | Contact sheets of the hall's Guild banner, from the game's own painter: every emblem and every color, and every pair of colors, for `docs/design/previews/guild-corner/` |
| [`capture-guild-repairs.cjs`](capture-guild-repairs.cjs) | Doc 102 §3: the square's line about a request to join, and the leader's Rename and Edit on their Guild's card, on a desktop and a phone both ways up, as the sheets of `docs/design/previews/guild-repairs/` |
| [`capture-guild-join.cjs`](capture-guild-join.cjs) | Doc 87 §6.5: the leader's "Anyone can join without asking", and a Guild's card with Join before, while waiting and after, on a desktop and a phone both ways up, and the phone upright in Spanish and Japanese, as the sheets of `docs/design/previews/guild-join/` |
| [`capture-guild-last-online.cjs`](capture-guild-last-online.cjs) | The member list on the player's own Guild's card, with when each member was last online, as the leader and as a member, on a desktop and a phone upright: the pictures of `docs/design/previews/guild-last-online/`; `--lang` takes them in Spanish or Japanese |
| [`capture-guild-roll-restyle.cjs`](capture-guild-roll-restyle.cjs) | Doc 87 §6.6: the list of Guilds, a Guild's card, its members as the leader and as a member, and the leader's Edit page, on a desktop and a phone both ways up: the pictures of `docs/design/previews/guild-roll-restyle/`; it prints where each column starts, and `--extra` drives a row's menu by keyboard |
| [`capture-guild-mark.cjs`](capture-guild-mark.cjs) | Doc 102 §4 idea 5: the Guild's mark by the names in the square, on another player's card and the switch on the player's own, on a desktop and a phone both ways up. It answers the town's socket itself, so the marks arrive as the relay will send them; `--old-server` sends none, to see that nothing shows |
| [`capture-guild-book.cjs`](capture-guild-book.cjs) | Doc 102 §4 idea 8: the Guild's book on the hall's floor, this week's page and earlier ones, with guild night on the Guild's card, its picker, and the whole card joined into one tall picture, on a desktop and a phone both ways up: the pictures of `docs/design/previews/guild-book/`; it prints what each page says, and `--lang` takes them in Spanish or Japanese |
| [`capture-guild-roll.cjs`](capture-guild-roll.cjs) | The Guild Roll's grid and its page rail with one, three and eight made-up guilds on a phone both ways up and a desktop, at the normal and largest UI size, as the sheets of `docs/design/previews/guild-roll/` |
| [`capture-town-lighting.cjs`](capture-town-lighting.cjs) | The square and the Guild Grounds at pinned hours |
| [`capture-trade-post.cjs`](capture-trade-post.cjs) | Every Trade Post counter and the confirmations the redesign audit cites, at 2560×1440 and a 390×844 phone, signed in by stub; `--prefix before` / `--prefix after` (`records/review/trade-post-redesign/README.md`) |
| [`capture-crafting.cjs`](capture-crafting.cjs) | The crafting window at 1920×1080, 1366×768, 844×390 and 390×844, and each at the 200% text size: pictures, what overflows or is cut off, and with `--drive` a mouse wheel, a finger, the keyboard and a controller scrolling both sides |
| [`capture-wares-counter.cjs`](capture-wares-counter.cjs) | Sudowoodo Wares' day heading on an ordinary day, a seasonal day (and a seasonal row chosen) and at the closed counter, at 2560×1440 and a 390×844 phone, the stock stubbed (`records/review/sudowoodo-day-stock/README.md`) |
| [`mp-two-clients.mjs`](mp-two-clients.mjs) | Two real clients in one party, side by side, with an optional desync watcher and scenarios (`--intent-loss <pct>`: the lossy upstream hop of doc 39 step 9); needs `pnpm run dev` |
| [`mp-restaurant.mjs`](mp-restaurant.mjs) (`pnpm run probe:mp-restaurant`) | The café over a real WebRTC link, two clients and a two-day run |

`pnpm run probe:signaling` runs a related probe that lives with its audit,
[`docs/audit/probe-signaling-relays.mjs`](../docs/audit/probe-signaling-relays.mjs).

## The e2e build and its server (`e2e-build.mjs`, `e2e-serve.mjs`)

| File | `pnpm run` | Job |
|---|---|---|
| [`e2e-build.mjs`](e2e-build.mjs) | `e2e:build` (`e2e-serve.mjs` calls its `checkBuilt`) | `ng build --configuration e2e` with an exit watchdog: a build that printed its output location and has not exited 60s later is killed and judged by what it printed (#3563). `--check-built` fails at once when there is no build for Playwright's webServer to serve |
| [`e2e-serve.mjs`](e2e-serve.mjs) | `e2e:serve` | Playwright's webServer: http-server over the e2e build on 4201 (`PMD_E2E_PORT=4301` puts the server and the suite on another port, and never reuses what answers there), the SPA fallback a self-proxy, GET and HEAD only. Any other method is a 405 at once; the bare CLI proxied a POST to itself until ~8,000 connections later (build-sites run 41575993168) |

## Static site pages (`site-pages/`)

| File | `pnpm run` | Job |
|---|---|---|
| [`site-pages/core/build.ts`](site-pages/core/build.ts) | `site:pages` (`--dist <dir>`), and the last step of `build`; specs: `test:site-pages` (also a step of `pnpm run test`) | The crawlable HTML pages beside the game (#5123): renders every `site-pages/pages/<name>/page.ts` from the game's own data into the build output, with the hashed stylesheet and `sitemap.xml` (the seed `public/sitemap.xml`'s URLs kept), then runs [`site-pages/core/check.ts`](site-pages/core/check.ts) over what it wrote and fails the build on a broken page, link, card, JSON-LD block or sitemap entry. [`site-pages/README.md`](site-pages/README.md) says how to add a page |

## Title film (`title-film/`, `title-capture/`)

The title screen's intro video, trailer and wordmark. Neither has a
`package.json` script, and neither commits its output.

- [`title-capture/`](title-capture/README.md) films the gameplay clips from
  the built game on a stepped clock: `node scripts/title-capture/capture.mjs
  <beat …>`.
- [`title-film/`](title-film/README.md) is the motion-graphics composition
  that frames those clips and renders the film: `node
  scripts/title-film/render.mjs <cut>`.

Their READMEs have the end-to-end steps; they need Playwright and ffmpeg.

## Restructure (`restructure/`)

[`restructure/move.mjs`](restructure/move.mjs) moves source files to the
feature layout from the move map [`restructure/moves.json`](restructure/moves.json)
and rewrites every import and path that named them. Run it directly
(`node scripts/restructure/move.mjs`, `--check` for the plan);
[`restructure/README.md`](restructure/README.md) has the target layout and
the slices.

## Tests of the scripts themselves

| File | Run by |
|---|---|
| [`library-resolution.test.mjs`](library-resolution.test.mjs) | `test:library-resolution` (also the first step of `pnpm run test`) |
| [`author-zone-collision.spec.ts`](author-zone-collision.spec.ts) | `test:dir scripts` |
| [`generate-site-portraits.spec.ts`](generate-site-portraits.spec.ts) | `test:dir scripts` |
| [`site-pages/**/*.spec.ts`](site-pages/) | `test:site-pages` (also a step of `pnpm run test`) |
| [`assets/*.spec.ts`](assets/) | `test:asset-attribution`, and `test:dir scripts` |
| [`patch-notes/patch-notes.test.mjs`](patch-notes/patch-notes.test.mjs) | `test:patch-notes` |
| [`playwright-ci-policy.test.mjs`](playwright-ci-policy.test.mjs) | `test:e2e-config` (also a step of `pnpm run test`) |
| [`e2e-build.test.mjs`](e2e-build.test.mjs) | `test:e2e-config` (also a step of `pnpm run test`) |
| [`rhythm-chart/test_build_chart.py`](rhythm-chart/test_build_chart.py) | — (`python3 -m unittest discover -s scripts/rhythm-chart -p 'test_*.py'`; needs [`rhythm-chart/requirements.txt`](rhythm-chart/requirements.txt)) |
