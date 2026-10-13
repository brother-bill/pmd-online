# Shipped asset attribution inventory

The player wiki links the downloadable records in
[`public/asset-attribution/`](../public/asset-attribution/). They ship with the
client so credits remain available even when an upstream branch changes.
These are attribution records, **not a license grant**. Original Pokémon
material and fan contributions retain their own authorship and reuse terms.

## What the inventory establishes

| File | Coverage and evidence |
|---|---|
| `spritecollab.json` | Every sprite/portrait variant listed by the CDN manifests for species in the pinned trackers, its CDN directory, animation/emotion names, pinned upstream credit-record URL, and contributor IDs resolved through that snapshot's artist directory |
| `audio.json` | Every track in the captured `sound/manifest.json`, with its CDN path, title, embedded artist/composer/encoder tags and tag hash where served; unverified roles remain explicit. Plus hand-recorded rows (`evidence: "manual"` — today the café kitchen's nine `sound/battle/` stand-ins, each byte-checked against the pinned DumpAsset source), which the generator carries over |
| `manual.json` | Runtime-referenced UI/feature images, menu/quiz music, menu/fanfare SFX and the dynamic battle-SFX prefix, with missing contributor roles and known provenance |
| `evidence.json` | SHA-256 of the fetched manifests, or an explicit HTTP 404; network failures never count as absence |
| `versions.lock.json` | The CDN's provenance stamp, preserved as fetched, including its dirty flags. The one change: the pipeline checkout's absolute path (`root`, and any path under it) is written relative to that checkout (`scripts/assets/repo-relative.ts`). `src/public-files.spec.ts` fails on any absolute path in `public/` |

Paths are relative to `https://assets.tahatime.com/`. Sprite `members` are
animation names (covering their generated image/atlas/offset files); portrait
members are emotion names. The species root in SpriteCollab becomes variant
`0000` on the CDN; nested forms, shiny and gender directories retain their
upstream hierarchy but use the manifest's flattened CDN path. Artist IDs are
snapshot-scoped: resolve them against the corresponding `snapshots[].artists`,
not today's `credit_names.txt`. A missing display name retains its upstream ID.
When the tracker truncates secondary credits, the generator reads all `CUR`
contributors from the pinned `credits.txt` rather than dropping artists.

## Unresolved evidence — do not turn these into guessed credits

The pipeline's recorded July upload names SpriteCollab
[`89cf6e71`](https://github.com/PMDCollab/SpriteCollab/tree/89cf6e711e4dc6f2e7c1b78c206dbd762b0c92d7),
but the live CDN stamp names
[`522d851a`](https://github.com/PMDCollab/SpriteCollab/tree/522d851a31d43cc8af99e1d8bbfda2b96bf770cb).
The inventory preserves **both candidates**, in `snapshotOrder`, with a
credit record (or `null` when unavailable) for each variant in that order.
Neither is presented as a verified byte-level match to the served artwork.
Manifest hashes identify the observed inventory; they do not authenticate
the image bytes. An operator must reconcile the upload's source checkout
and generated output with the bucket before retiring either candidate.

`sound/manifest.json` supplies filenames/titles, not individual credits. The
capture reads ID3 tags directly from the served files: **297 music files**
contain tags; **24 fanfare entries return 404** and are recorded as such,
not attributed from another recording. The raw tag strings and ID3 SHA-256
remain in each record. The observed album-level credits are:

| Recording group | Embedded composer/artist credit | Other embedded credit |
|---|---|---|
| Blue Rescue Team | Arata Iiyoshi / Atsuhiro Ishizuna | Album artist: The Pokémon Company |
| Explorers of Sky | Arata Iiyoshi / Hideki Sakamoto / Keisuke Ito / Ken-ichi Saito / Yoshihiro Maeda | Album artist: The Pokémon Company; encoder: Rat +_+ |
| Rescue Team DX | Keisuke Ito / Arata Iiyoshi / Atsuhiro Ishizuna | Album artist: The Pokémon Company |
| Menu theme (`feature/main-menu/002-TopMenuTheme.mp3`) | Artist tag: @ShinxHijinx | No composer/ripper/editor tag established |
| Quiz theme (`feature/personality-quiz/quiz-music.ogg`) | Artist: Arata Iiyoshi; composer field lists the five Explorers of Sky composers above | Encoder: Rat +_+ (Vorbis comments) |

These are **file metadata claims**, not independently verified track-by-track
composer assignments. The encoder tag is not relabelled as a ripper credit.
The manually reviewed Ogg files retain their Vorbis comments in `manual.json`;
the quiz has named credits, while the six menu/fanfare effects have no such tags.
For the cursor and six menu/fanfare effects, `manual.json` records byte-identical
matches to pinned DumpAsset files; matching bytes establish the source copy,
not an individual's authorship. Other individual UI/art and extraction credits
remain unknown. Empty `contributors` arrays and `missingRoles` preserve that
fact per file. A game title, filename, familiar melody, or an
upstream project's maintainer is insufficient evidence of a particular
person's role in a shipped recording or image. Even an original game's
composer credit does not identify the ripper or editor of this copy.

There is no public feature/UI manifest. `manual.json` records the paths the
client actually requests, including six randomized title images, the menu
theme's `.mp3` filename (added by `MusicService`), the two quiz layers, district paintings and
animation strips. The dynamic `sound/battle/*.ogg` entry remains a **prefix
gap**, not a claim to enumerate all 759 files mentioned in its loader.
Completing individual credits requires the original acquisition records and
a bucket listing from the asset owner; neither is present in this checkout.

PMDODump/RawAsset art in `tilesets/`, `particle/`, `item/`, `bg/`, `icon/`,
`objects/` and `beam/` retains the category provenance in
[asset-pipeline.md](asset-pipeline.md) and the preserved lock. Individual
world-art credits are not established by that lock (which also records dirty
source trees). PMDO's
[pinned credits](https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/README.txt)
include Lurils for map edits, MusicalCombusken for its title logo, Rao Kurai
and Skelothan for custom music, among others; those project-level credits
are not evidence that their particular work is in our manually managed files.

### Zone paintings (`feature/zone/`)

The 69 zone paintings (58 friend areas, 11 boss arenas) are **captures of
Red/Blue Rescue Team**, the Nintendo / Spike Chunsoft / The Pokémon Company
game, collected from a third-party imgur album (owner, 2026-10-13). They are
not PMDO assets and not fan art. The source album is
[Rescue Team Friend Areas](https://imgur.com/a/hAVkJ), recorded in the inbox's
`catalogue.json`. `feature/zone/manifest.json` is their record:
each entry's `source` is the imgur id the capture came from, `sha256` hashes
the file served at its `image` key, and `reuses` marks a capture found
pixel-identical to a live `feature/district/` painting (served from that key,
not uploaded twice). Who made each capture is unknown, and the album is
evidence of where this copy came from, not of authorship.

No reuse licence exists for them. Their status is the same as the PMDO world
art's, and whether either may ship is the release-blockers ticket #2026. This
inventory records provenance; it does not decide that. How the files were
normalised (letterbox trims, palette expansion, nothing else) is in
[`reference/zone-paintings/README.md`](reference/zone-paintings/README.md).

## Updating and publishing

1. From this app run `pnpm run generate:asset-attribution`. This reads public
   URLs only and writes the generated sidecars after a successful capture.
   Immutable upstream responses are cached under the system temp directory;
   mutable CDN manifests are always fetched again. It does not upload assets.
2. Review the source commits against the actual upload records, all changed
   artists/paths, 404s and unresolved records. Update `DOCUMENTED_COMMIT` only
   when the pipeline baseline changes. Never substitute upstream `master`.
3. Update `manual.json` when a loader gains/removes a manually managed asset.
   Resolve a missing role only with a named contributor and a source record
   specific to that asset/version. Preserve separate author, ripper and editor
   roles; do not overwrite unknown roles with the project's maintainer.
4. Commit the sidecars and wiki/runbook changes together. They are served as
   `/asset-attribution/*` with the client. For the separate CDN pipeline, copy
   this directory to `pipeline/staging/meta/attribution/` and include it in the
   operator's reviewed `meta` upload **alongside** `versions.lock.json`. Publish
   attribution with each asset snapshot, and retain old records when replacing
   art. This repository change does not mutate the live bucket.

The inventory covers the stated manifests and runtime references, not an
exhaustive R2 object listing. Do not describe the unresolved credits or source
conflict as complete until the asset owner's evidence closes them.

Validate an update with `pnpm run test:asset-attribution` (ID3 parsing and
inventory integrity), `pnpm exec tsc --noEmit -p scripts/tsconfig.json`, and
the app's lint, app/editor/spec typechecks, full unit suite and Angular build.
The player wiki uses its existing native links and accessible table; browser
and screen-reader checks remain part of CI/review for fleet jobs.
