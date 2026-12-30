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
| `manual.json` | Runtime-referenced UI/feature images, the quiz and Stadium music, menu/fanfare SFX and the dynamic battle-SFX prefix, with missing contributor roles and known provenance |
| `owned-art.json` | The owned-art pack's list (pmd-asset-tools `docs/PACKS.md`: key, bytes, sha256, source, license; no pixels). Every `manual.json` row the operator made (PixelLab, Tripo3D, imagegen or by hand), each model as its phone, desktop and high tiers, and the café build under `feature/cafe/<version>/`, all under CC BY-NC-SA 4.0 (owner, 2026-11-25). `pnpm run emit:owned-art` fetches and hashes the CDN's files and refuses a desktop tier whose sha256 is not `manual.json`'s; its `--check`, in `validate:content`, reads no network |
| `spritecollab-bytes.json` | Per variant, how many of its served PNGs are byte-identical to each candidate commit, and the verdict (`pnpm run verify:spritecollab-bytes`, below) |
| `evidence.json` | SHA-256 of the fetched manifests, or an explicit HTTP 404; network failures never count as absence |
| `versions.lock.json` | The CDN's provenance stamp, preserved as fetched, including its dirty flags. The one change: the pipeline checkout's absolute path (`root`, and any path under it) is written relative to that checkout (`scripts/assets/repo-relative.ts`). `src/public-files.spec.ts` fails on any absolute path in `public/` |

Paths are relative to `https://assets.tahatime.com/`. Sprite `members` are
animation names (covering their generated image/atlas/offset files); portrait
members are emotion names. The species root in SpriteCollab becomes variant
`0000` on the CDN; nested forms, shiny and gender directories retain their
upstream hierarchy but use the manifest's flattened CDN path. Artist IDs are
snapshot-scoped: resolve them against the corresponding `snapshots[].artists`,
not today's `credit_names.txt`. A missing display name retains its upstream ID.
Each artist record holds the display name only: `credit_names.txt` also lists
a contact (an email, a handle or a profile link) per contributor, and the
generator does not copy it, because the credits never show it and it is
third parties' personal data (`namesSha256` still pins the file it came from).
When the tracker truncates secondary credits, the generator reads all `CUR`
contributors from the pinned `credits.txt` rather than dropping artists.

## Unresolved evidence — do not turn these into guessed credits

The pipeline's recorded July upload names SpriteCollab
[`89cf6e71`](https://github.com/PMDCollab/SpriteCollab/tree/89cf6e711e4dc6f2e7c1b78c206dbd762b0c92d7),
but the live CDN stamp names
[`522d851a`](https://github.com/PMDCollab/SpriteCollab/tree/522d851a31d43cc8af99e1d8bbfda2b96bf770cb).
The inventory preserves **both candidates**, in `snapshotOrder`, with a
credit record (or `null` when unavailable) for each variant in that order.
Manifest hashes identify the observed inventory; they do not authenticate
the image bytes, so the byte check below does.

**Byte check, 2026-10-13** (`spritecollab-bytes.json`). Every PNG a variant's
members name was compared with the same file at both commits: the served
object's MD5 (R2's ETag) against the MD5 of the blob at each commit, out of a
shallow fetch of the two. All **214,797** served files of the **7,021**
variants exist, and **every one is byte-identical to its file at one commit
or the other**; none is foreign art. By variant:

| Verdict | Variants | Meaning |
|---|---|---|
| Both commits | 6,295 | The file is unchanged between them, so either credit record is right |
| `89cf6e71` only (the documented July upload) | 693 | The CDN serves the July art |
| `522d851a` only (the CDN stamp's commit) | 7 | Portrait 0160/0001 (+ shiny); sprites 0071/0001 (+ shiny), 0485/0001, 0768/0001 (+ shiny): forms the July upload did not overwrite |
| Partial | 26 | Mostly July files, with one to four older ones left in place (an `Offsets` sheet, a portrait). Each file still matches one of the two |

So the bucket is the July upload laid over an older one, and the stamp's
`522d851a` names the older layer. The Credits screen uses this directly:
`spriteArtists` credits a variant from the commit(s) its bytes match whole,
and from both candidates when the variant is partial. That took one name off
the screen (SuperLean23, credited only at `522d851a` on a variant whose
served bytes are all July's) and two Discord-only IDs. `spritecollab.json`
itself is unchanged and still lists both candidates. The verdict file is
what to read for which candidate applies.

Re-run the check after any sprite upload. `SPRITECOLLAB_CLONE` reuses a
fetched clone (~0.8 GB); the sweep is ~215k HEAD requests, about 40 minutes
at the default 128 in flight.

`sound/manifest.json` supplies filenames/titles, not individual credits. The
capture reads ID3 tags directly from the served files: of its **322 files**,
321 carry credit tags (297 music tracks and all 24 jingles) and one, Stadium
Rave (`sound/custom/stadium-rave.mp3`), carries none (identified by its
recording instead, below). The manifest groups a
game's tracks by kind, and the bucket keeps the jingles in their own folder,
`sound/fanfare/<game>/` (where `musicTrackPath` finds them). Until 2026-10-13
the capture read them at `sound/<game>/` and recorded all 24 as 404s; it now
reads the served path. A 404 is still recorded as such, never attributed
from another recording. The raw tag strings and ID3 SHA-256 remain in each
record. The observed album-level credits are:

| Recording group | Embedded composer/artist credit | Other embedded credit |
|---|---|---|
| Blue Rescue Team | Arata Iiyoshi / Atsuhiro Ishizuna | Album artist: The Pokémon Company |
| Explorers of Sky | Arata Iiyoshi / Hideki Sakamoto / Keisuke Ito / Ken-ichi Saito / Yoshihiro Maeda | Album artist: The Pokémon Company; encoder: Rat +_+ |
| Rescue Team DX | Keisuke Ito / Arata Iiyoshi / Atsuhiro Ishizuna | Album artist: The Pokémon Company |
| Quiz theme (`feature/personality-quiz/quiz-music.ogg`) | Artist: Arata Iiyoshi; composer field lists the five Explorers of Sky composers above | Encoder: Rat +_+ (Vorbis comments) |

These are **file metadata claims**, not independently verified track-by-track
composer assignments. The encoder tag is not relabeled as a ripper credit.
The manually reviewed Ogg files retain their Vorbis comments in `manual.json`;
the quiz has named credits, while the six menu/fanfare effects have no such tags.
For the cursor and six menu/fanfare effects, `manual.json` records byte-identical
matches to pinned DumpAsset files, and for the menu border a pixel-identical
crop of DumpAsset's `Content/UI/MenuBorder.png` (its top-left tile, checked
2026-10-13); matching bytes establish the source copy, not an individual's
authorship. The district paintings are renders of DumpAsset's ground maps, so
they share PMDO's terms too. None of the six title paintings or the
square painting (`feature/hub-world/5327.png`) matches a file in DumpAsset at
the pinned commit (by blob hash). Their sources, found 2026-10-13:

- **The square painting** is a pixel-identical 944×704 crop, at offset
  (52, 32), of The Spriters Resource asset 5327: "Pokémon Square" from Red
  Rescue Team, 1064×1007, submitted by Mario's fan. Every pixel was compared.
  `manual.json` credits the ripper; the map itself is the original game's.
- **The title paintings** are Rescue Team DX's main-menu artwork, by what
  they show: DX's title menu rotates these starter pairs, and the official
  site (as the Mystery Dungeon Franchise Wiki records it) uses five of the
  six as "Main Menu art". That is identification by subject, not by bytes,
  and which copy was downloaded is not recorded.
- **Stadium Rave** is "Stadium Rave A" by Mark Governor, an APM Music
  production cue (the one in SpongeBob SquarePants). Its 50 ms loudness
  envelope correlates 0.957 with archive.org's copy (`tvtunes_19937`,
  150.9 s) over that copy's whole length at a 0.15 s offset; the best window
  of an unrelated track scores 0.234. A production-library license is
  commercial, and naming the cue grants no rights.

Retired the same day, by the owner's call to replace whatever had no
nameable source: the title-menu theme `feature/main-menu/002-TopMenuTheme.mp3`
(a YouTube download of Explorers of Sky's "Top Menu Theme", uploaded by
@ShinxHijinx per its own tags; the menu now plays the soundtrack's
`explorers_of_sky/1-2-top-menu-theme`), and the quiz's two dream layers
(no source could be found; `personality-quiz-overlay/dream-layers.ts` now
draws them). Both files are still in the bucket, unrequested; `manual.json`
no longer lists them. Other individual UI/art and extraction credits
remain unknown. Empty `contributors` arrays and `missingRoles` preserve that
fact per file. A game title, filename, familiar melody, or an
upstream project's maintainer is insufficient evidence of a particular
person's role in a shipped recording or image. Even an original game's
composer credit does not identify the ripper or editor of this copy.

There is no public feature/UI manifest. `manual.json` records the paths the
client actually requests, including six randomized title images, the quiz
theme, district paintings and animation strips. The dynamic `sound/battle/*.ogg` entry remains a **prefix
gap**, not a claim to enumerate all 759 files mentioned in its loader.
Completing individual credits requires the original acquisition records and
a bucket listing from the asset owner; neither is present in this checkout.

The Dungeon Gate's thumbnails (`feature/gate/thumb/<tileset>.png`, 104,
staged in `docs/reference/gate-thumbs/`) are cut by `scripts/gate-thumbs.ts`
from the tiles of `tilesets/<tileset>/dungeon-atlas.png` and nothing else, so
their provenance is that tileset's.

PMDODump/RawAsset art in `tilesets/`, `particle/`, `item/`, `bg/`, `icon/`,
`objects/` and `beam/` retains the category provenance in
[asset-pipeline.md](asset-pipeline.md) and the preserved lock. Individual
world-art credits are not established by that lock (which also records dirty
source trees). PMDO's
[pinned credits](https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/README.txt)
include Lurils for map edits, MusicalCombusken for its title logo, Rao Kurai
and Skelothan for custom music, among others; those project-level credits
are not evidence that their particular work is in our manually managed files.

### PMDO-original graphics: clarification received 2026-10-14

In [Audino's reply](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871)
(2026-10-14, 04:19 UTC), he confirms that contributors supplied graphics for
credited reuse in other noncommercial projects, without contacting each
contributor again. His asset-specific distinctions are:

- **Audino's map graphics and other setpieces:** CC-BY-NC. The reply does not
  identify a license version or assign him authorship of every pipeline file.
- **Custom sprites and portraits:** CC-BY-NC, with the specific contributor
  credits maintained by [SpriteCollab](https://github.com/PMDCollab/SpriteCollab).
  Preserve the pinned per-variant credit evidence described above; the
  project's maintainer is not a substitute for the credited artists.
- **SilverDeoxys563's trap, storage-box and custom-berry graphics:** Audino
  reports prior permission for broad credited project use. Record that
  permission and the contributor; do not invent a Creative Commons license
  for these assets.

This resolves the request for clarification about credited noncommercial
reuse of PMDO-original graphics. It does not grant rights to bundled
third-party game graphics, recordings or music, or blanket-license the CDN.
The category lock and project credits still do not identify each file's
original artist, ripper or editor; those evidence gaps remain explicit.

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

No reuse license has been established for these original-game captures.
Audino's clarification about PMDO-original graphics does not cover them.
Their release treatment remains the owner's recorded decision under ticket
#2026; this inventory records provenance and does not grant reuse rights.
How the files were normalized (letterbox trims, palette expansion, nothing else) is in
[`reference/zone-paintings/README.md`](reference/zone-paintings/README.md).

### Sentry Duty footprint cards (`feature/sentry-duty/footprints/`)

The 42 footprint prints Sentry Duty shows beside a visitor's silhouette
(doc 87 §5.3) are **the main series' footprint art**, © Nintendo /
Creatures Inc. / GAME FREAK inc.: 36 from Brilliant Diamond / Shining
Pearl, 6 from the Generation V games, each taken from its Bulbagarden
Archives file page and recolored to one brown (`#5c3e24`) on a transparent
32×32 canvas. The owner decided on 2026-12-20 to ship them with credits.
Each file's `manual.json` row names the species, the games and the file
page; no individual artist, ripper or editor is recorded, and the rows
carry no sha256 yet, because the files were staged for an upload (job
10702) and were not on the CDN when the rows were written. No reuse
license is established for them; the credit records where they came from.
The seven blank cards (species that leave no print) are transparent files
the game never fetches, so they have no row.

### The guild stairwell on square v5 (`feature/hub-world/square-v5/`)

The Lampkeepers' Guild's stairwell, east of Ampharos's shop, and its banner
went live on 2026-12-18 (doc 87 §3.6, #6944, the art order
[`art/orders/2026-12-14-guild-entrance.md`](art/orders/2026-12-14-guild-entrance.md)).
Nothing in it was drawn new: `scripts/guild-entrance/tile_concepts.py ship`
cut it at 1:1 from the sources below, held it to square v5's palette, and wrote
it into the hashed painting `base-242b7070.png` and the sheet
`objects/guild-portal-banner.png`. The sha256 of every input and output is
in the run's `publish.json` (records `review/guild-entrance-h2-ship/`).

| Piece | Source | Evidence |
|---|---|---|
| The rock walls | PMDO's CanyonCamp tiles, PMDCollab/RawAsset `Tile/8x8/CanyonCamp.png`, the cliff strata (0,96)-(128,160) | The copy used, `https://raw.githubusercontent.com/PMDCollab/RawAsset/master/Tile/8x8/CanyonCamp.png`, sha256 `d5a8c24055bca3870e85aca8b651e487a451fb29f9915e1926c61fcb181d795b` (2026-12-17). PMDO-original map graphics, under the clarification above; the tile's own artist is not recorded |
| The five steps | Explorers of Sky's earth stairs, `feature/zone/eos/p01p03a-png-878/frame0.png`, the treads at x 192 to 240 from y 304 | Its `manual.json` row: same sha256 (`12faa34b…`), Project Pokémon as source host, artist, editor and ripper unknown. An original-game render; no reuse license is established for it |
| The banner | Square v5's own lamp post (`objects/lamp-w-hedge-s-208-393.png`) with a pennant cut from Xatu's carpet in the square v5 painting, the square's lantern on the cloth | Square v5's own art, recut; its corners and outline are hand edits made in PixelLab's pixelart_workbench, which the script replays (`BANNER_CORNERS`). Credited as square v5 is (below) |
| The grass lip | The grass blades off Ampharos's sand pad in the square v5 painting | Square v5's own art, recut. Credited as square v5 is (below) |

**Square v5 itself has no row in this inventory today.** It has been every
player's square since 2026-10-23 (doc 42 §13), and neither `manual.json` nor
this document records who made its export, its painting or its sheets, or
from what. This section does not invent that record: the banner, and the
painting the stairwell is drawn into, carry square v5's provenance,
whatever it turns out to be. `manual.json` gains no row for the stairwell
for the same reason. The two keys are square v5 export files named by its
contract, not paths a loader names, and the one outside source with a
runtime path (`p01p03a`) already has its row.

### The Landing (`feature/landing/v2/`, 2026-12-30)

One map of our own, packed from the maintainers' art folder by
`scripts/landing-v2/pack.py`. `sprites.png` mixes several sources, so it is not
on the owned-art list, and no reuse license is claimed for it.

| Piece | Source |
|---|---|
| Grass, roads and sand (`ground.png`) | Square v5's tiles, with shadows painted for this map. Credited as square v5 is (above) |
| The pier | The boards of the Explorers of Sky dock, relaid. An original-game render; no reuse license is established for it |
| Rocks and boulders | The Explorers of Sky beach, toned down. The same |
| Lamps, trees, bushes and flowers | Square v5's own art |
| The spring's island, the ruins, the palms, the beach grass | Generated with PixelLab for this project in December 2026, cleaned by hand |
| The lantern, crate, barrel, log pile, courier's sign | The game's own objects, with the credits they have there |
| The water (`sea*.webp`, `sea-*.png`) | Computed: distances, noise and light, no picture |

Its song and its waves have their rows in `audio.json`.

## Generated art

`THIRD_PARTY_NOTICES.md` § Generated art is the credit players see (and the
Credits screen renders). This is where each row's evidence lives. None of this
art has a per-file record in `manual.json` except the café facade: it is not
third-party work, and the records below are the project's own.

| Group | Pieces | Tool, as recorded | Where the record is |
|---|---|---|---|
| 2026-10-04 furniture collection | 122 | PixelLab, "styled from our own objects" | `furniture-registry.ts` (the collection's header comment); `docs/art/new-furniture-2026-10-04.json` `_doc` |
| Its crafting stations and `rug_long` | 7 + 1 | PixelLab (same JSON, `ownedBy` rows) | `docs/art/new-furniture-2026-10-04.json`; `placeholder-art.ts` (`workshop: 'generate'`) |
| Second batch (dolls, bath, kitchen, Snorlax beanbag, pool table, canopy bed) and the `Crafted_*` pieces | 18 + 13 | PixelLab **by inference**: `docs/art/new-furniture-2026-10-04-b.json` says only "same rules as" the first batch's JSON | that JSON; doc 53 §10 |
| Thirty former placeholders (aquarium … window, weeds) | 30 | PixelLab `create-1-direction-object`, our PMDO/custom objects as style references | commit d09bc0a2 |
| Starter tents | 16 | PixelLab, 120² drawn at 80² | doc 56 (the starter-tent section); commit d855fa99 |
| 3D turnaround sheets (`Turn2_`/`Turn4_`/`Turn8_`) | 22 | PixelLab, the row's 2D sheet as `reference_image` | doc 58 (the turnaround batches); `records/captures/art/driftwood-renderer-comparison.md` |
| Wardrobe accessories | 48 | PixelLab, batch `icons_wardrobe_tools` | `docs/art/wardrobe-src/README.md`; `wardrobe-sources.ts` |
| Wardrobe accessory: the Trial Laurel (`Wear_Trial_Laurel.None.png`) | 1 | Drawn by hand in this repository, 2026-12-25, in the style of the row above | `docs/art/wardrobe-src/README.md` |
| Materials and tools (`item/Mat_*`, `item/Tool_*`) | 19 + 16 | PixelLab | `item-registry.ts` (the crafting-materials header) |
| Mega stones, evolution items, TM discs, café dishes | 47 + 27 + 16 + 11 | PixelLab | commit 0f37de37 ("Wire the PixelLab item icons") |
| Rank badges, Normal to Master (2026-10-04) | 6 | PixelLab, 16x16 | `rank.config.ts` (the `RankBadge` doc) |
| Rank badge: Super (`item/Rank_Badge_Super.None.png`) | 1 | PixelLab, 16x16, 2026-11-18, styled after the six `Rank_Badge_*` items above | `rank.config.ts` (the `RankBadge` doc; tier 6's `artBadge` row) |
| Rank badge: Ultra (`item/Rank_Badge_Ultra.None.png`) | 1 | PixelLab, 16x16, 2026-11-18, styled after the six `Rank_Badge_*` items above | `rank.config.ts` (tier 7's `artBadge` row) |
| Rank badge: Hyper (`item/Rank_Badge_Hyper.None.png`) | 1 | PixelLab, 16x16, 2026-11-18, styled after the six `Rank_Badge_*` items above | `rank.config.ts` (tier 8's `artBadge` row) |
| Rank badge: Guildmaster (`item/Rank_Badge_Guildmaster.None.png`) | 1 | PixelLab, 16x16, 2026-11-18, styled after the six `Rank_Badge_*` items above | `rank.config.ts` (tier 10's `artBadge` row) |
| The Partner's hand bell (`feature/story/hand-bell.png`), the evening bell vignette's prop | 1 | PixelLab, 16x16, 2026-11-18 | `vignette-bell-cutscene.ts` (`VIGNETTE_BELL_ART`) |
| Berries PMDO draws no sprite for: Pecha, Cheri, Chesto, Rawst, Aspear (`item/Berry_<Name>.None.png`) | 5 | PixelLab, 16x16, 2026-12-07, styled after PMDODump's `item/Berry_Oran.None.png`; made and published by the operator, look approved by the owner | `docs/art/orders/2026-12-04-berry-seed-icons.md` (rows 1 to 5); `item-registry.ts` (the berry rows); `berry-seed-icons.spec.ts` |
| Guild emblem parts: 8 frames and 12 symbols, each drawn at 24 and 64 px (`ui/guild-emblem-{shapes,symbols}-{24,64}.png`) | 20 x 2 | PixelLab, styled after `ui/type-icons.png`; five key values, no hue, recolored by the client; made and published by the operator, the redraw approved by the owner on 2026-12-21 | `docs/art/orders/2026-12-14-guild-emblem-parts.md`; `guild-emblem-art.ts`; `guild-emblem-art.spec.ts` (the fixture strips under `src/testing/fixtures/guild-emblem/`) |
| Café furniture, kitchen stations and stove (`Stove_Iron.4`) | 20 + 1 | "imagegen". The README names no model, and doc 42's café prompts are each labeled "RD Plus" (Retro Diffusion). The two records disagree and neither names the model actually run | `docs/reference/restaurant-art/README.md`; `source/` keeps the originals |
| Café facade (`feature/district/restaurant-facade.png`) | 1 | "Operator-generated", tool not recorded | `manual.json` |
| Spinda's Café art set, v1 (shipped 2026-11-06 under `feature/cafe/v1/`: the room and station atlas `cafe-art.{png,json}`, `facade.png` and the HUD's `ui/*.png`; carried unchanged into `feature/cafe/v2/`) | 15 + 2 + 1 | PixelLab, 2026-11-06: `create_image_pro` for the table, stool, chopping board, plate, pan, bin, drying rack, Shuckle juice press, call bell, radio, window, wall menu board, Spinda emblem, potted plant and facade; `create_ui_asset` for the dialog panel and the HUD kit (the red menu buttons); `create_topdown_tileset` for the rug body. A crop of north-v3 as the style reference, palette-locked to `style-guide.md`'s colors; 332 generations. No PixelLab job is recorded for the rest of the set's 72 PNGs: the counter is hand-laid (a rejected counter run was its color reference), the pot is hand-drawn, the dirty plate and the plate stack are derived from the clean plate, and the floors, walls, stove, sink, pass, crates, door and HUD icons carry no tool record. The build script draws the stove's embers, the pot's steam, the mop, the sconce and the runner's joins | `docs/design/cafe-art/pixellab-ids.md` ("Used in the set": job ids and picks; rejected runs; style references); `docs/design/cafe-art/inventory.md`; doc 45 §19; commit bd8e8157 (#1342) |
| Café timed food: the steak and the hotcakes at five doneness stages each (`food_*` frames of `feature/cafe/v2/cafe-art.png`) | 10 | PixelLab `create_image_pro` at 16x16, palette-locked to the café's colors, a crop of north-v3 as the style reference; cut to 12x12 and re-edged in ink by script, no pixel hand-drawn | `docs/design/cafe-art/pixellab-ids.md` ("Timed food frames": job ids, picks, clean-up); commit c2b8099f (#1444); on the CDN by 2026-11-15 (`feature/cafe/v2/cafe-art.png` answered 200 that day) |
| Colosseum building (`feature/district/colosseum-facade.png`) | 1 | PixelLab `create_image_pro`, north-v3's Voltorb dome and tree hut as the style reference, quantized to 31 colors by script | `manual.json`; `pokemon-assets/custom/wip/colosseum-building/` |
| Pokémon Square native-density pair (`feature/hub-world/square-v2.png`, `square-v2-above.png`) and its animated lamp post and flower bed (`feature/hub-world/decor/`) | 2 + 2 | PixelLab Pro Flash `edit-image-pro-flash` (text method, palette correction off), 35 tiles over a 1.5× nearest enlargement of `5327.png`, stitched and quantized by script; decor bases `create-object-pro-flash`, frames `animate-image`. The cloud-shadow mask and the decor manifest beside them are script-drawn and hand-written, not generated | `manual.json` (hashes, 2026-10-20 batch record in `pokemon-assets/custom/maps/square-v2-20261020/batch-record.json`); published 2026-10-21 behind the `?dev` Settings toggle (#2215) |
| Camp 3D models: house, well, stump table, barrel, campfire ring (2026-11-04) | 5 | Tripo3D: `image_to_image` (seedream_v5) redraw of a crop of the owner's camp concepts, then `image_to_3d` v3.1 (geometry detailed, texture v3.5 detailed, delight on); tiers by the slice's `tools/tiers.mjs` | `manual.json` (task ids per row); the pilot branch's `docs/art/camp-3d-tripo-pilot/README.md` |
| Mudkip's starter tent model (`models/house_tent_mudkip`) | 1 | Tripo3D, as above, from the tent's own PixelLab sprite with `camp_golden.jpg` as the style reference (65 credits); tiers by `models:tiers derive --textures webp` | `manual.json` |
| Hearthside Kitchen set: 2D sheets (`objects/Hearth_*.None`, 2026-11-24) and 3D models (`models/hearth_*.glb`) | 14 + 13 | Sheets: PixelLab `create_image_pro`, the piece's `styleRef` sheet as the style image and a render of its approved model (the set board's crop for the flat rag rug) as the reference, palette-locked to the set's materials with a `#3a2115` outline, then palette-snapped and cleaned by hand; some pieces were drawn by hand in code where the generator failed. Models: Tripo3D `image_to_image` (seedream_v5) then `image_to_3d` v3.1, each master palette-baked to the set's materials before its tiers were derived; one `manual.json` row per model | `docs/art/furniture-sets-2026-11/art-order/hearth.json` (the briefs); `art-order/provenance/hearth.json` (task ids, masters, fixes, tier counts, hashes, the sheet batch); `manual.json` |
| Brookstone Washroom set: 2D sheets (`objects/Brook_*.None`, 2026-11-24) and 3D models (`models/brook_*.glb`) | 10 + 8 | Sheets: PixelLab `create_image_pro`, the piece's `styleRef` sheet as the style image and a render of its approved model (the set board's crop for the flat frosted window and bath mat) as the reference, palette-locked to the set's materials with a `#3a2115` outline, then palette-snapped and cleaned by hand; some pieces were drawn by hand in code where the generator failed. Models: Tripo3D `image_to_image` (seedream_v5) then `image_to_3d` v3.1 (`face_limit` 12000 for the three pieces of two cells, 10000 for the one-cell pieces), each master palette-baked to the set's materials before its tiers were derived; one `manual.json` row per model | `docs/art/furniture-sets-2026-11/art-order/brook.json` (the briefs); `art-order/provenance/brook.json` (task ids, masters, fixes, tier counts, hashes, the sheet batch); `manual.json` |
| Chartroom Study set: 2D sheets (`objects/Chart_*.None`, 2026-11-24) and 3D models (`models/chart_*.glb`) | 8 + 7 | Sheets: one PixelLab batch, `create_image_pro`, the piece's `styleRef` sheet as the style image and a render of its approved model (the set board's crop for the flat compass rug) as the reference, palette-locked to the set's materials with a `#3a2115` outline, then palette-snapped and cleaned by hand; some pieces were drawn by hand in code where the generator failed. Models: Tripo3D `image_to_image` (seedream_v5) then `image_to_3d` v3.1 (`face_limit` 10000 for the one-cell pieces, 12000 for the map table and the map chest), each master palette-baked to the set's materials before its tiers were derived; one `manual.json` row per model | `docs/art/furniture-sets-2026-11/art-order/chart.json` (the briefs); `art-order/provenance/chart.json` (task ids, masters, fixes, tier counts, hashes, the sheet batch); `manual.json` |
| Snug Burrow set: 2D sheets (`objects/Burrow_*.None`, 2026-11-24) and 3D models (`models/burrow_*.glb`) | 10 + 9 | Sheets: PixelLab `create_image_pro`, the piece's `styleRef` sheet as the style image and a render of its approved model (the set board's crop for the flat curtains) as the reference, palette-locked to the set's materials with a `#3a2115` outline, then palette-snapped and cleaned by hand; some pieces were drawn by hand in code where the generator failed. Models: Tripo3D `image_to_image` (seedream_v5) then `image_to_3d` v3.1, each master palette-baked to the set's materials before its tiers were derived; one `manual.json` row per model | `docs/art/furniture-sets-2026-11/art-order/burrow.json` (the briefs); `art-order/provenance/burrow.json` (task ids, masters, fixes, tier counts, hashes, the sheet batch); `manual.json` |
| Emberglow Parlor set: 2D sheets (`objects/Ember_*.None`, 2026-11-24) and 3D models (`models/ember_*.glb`) | 9 + 8 | Sheets: one PixelLab batch, `create_image_pro`, the piece's `styleRef` sheet as the style image and a render of its approved model (the set board's crop for the flat drapes) as the reference, palette-locked to the set's materials with a `#3a2115` outline, then palette-snapped and cleaned by hand; some pieces were drawn by hand in code where the generator failed. Models: Tripo3D `image_to_image` (seedream_v5) then `image_to_3d` v3.1 (`face_limit` 12000 for the chimney breast and the piano bench, 10000 for the six one-cell pieces), each master palette-baked to the set's materials before its tiers were derived; one `manual.json` row per model | `docs/art/furniture-sets-2026-11/art-order/ember.json` (the briefs); `art-order/provenance/ember.json` (task ids, masters, fixes, tier counts, hashes, the sheet batch); `manual.json` |
| World map: the moving sea (`feature/world-map/sea.png`) | 1 | PixelLab `animate_image_pixminimax`, seed 7474, 2026-12-22, from a crop of the map's own painting (`wide-painted.png`) as the first and last frame. Frames 2 to 8 are PixelLab's, cut to the open water and put back on the painting's six sea colors by script; frame 1 is the painting's own water. Look approved by the owner on 2026-12-22 | `docs/art/orders/2026-12-22-world-map-sea-strip.md` ("What was drawn": the job id); `docs/reference/world-map-art/motion/sea/` (raw frames, `pick.json`, scripts, check) |
| World map: the "you are here" arrow (`feature/world-map/marker-party.png`) | 1 | PixelLab `create_image_pro`, 2026-12-22, job `5deec678`, candidate 8; the light rim and the second frame (the first, one pixel lower) are added by script. The owner's pick of three on 2026-12-22 | `docs/art/orders/2026-12-22-world-map-party-marker.md` ("The record"); `docs/reference/world-map-art/motion/marker-party/` (raw output, scripts, check) |

Shipped by the operator with **no tool recorded either way**, and so not in
the notices' generated-art table: the 31 front-on redraws
(`docs/art/front-redraw-2026-10-06.json`), the four home floor/wall sheets
(commit 3707d3fb) and `Crop_Reviver.None` (commit 58db9212). Name the tool
here and in the notices if it turns out to be a generator.

Not generated: the rest of the world-map art, the favicon (a sprite crop) and
the title film (rendered from game assets by `scripts/title-film`). The
world map's painting, node frames and emblems are drawn by the project's own
scripts (`docs/reference/world-map-art/PROMPTS.md`). Its drifting clouds
(`feature/world-map/sky.png`) are the painting's own clouds, cut out by a
script; PixelLab's first version of them was turned down and nothing of it is
in the file (`docs/art/orders/2026-12-22-world-map-sky-strip.md`).

PixelLab's terms were read on 2026-10-13 (last updated 2025-11-23): the
maker owns the output and may use it for any purpose without permission, bar
training other models (§1.3, §3.3); no attribution is required; free and
subscription output are not distinguished; use is bound to the Open RAIL-M
use restrictions (§4). Re-read them when the art is next published.

## 3D models (`kind: "model"`)

`manual.json` rows carry a `kind`: `art` (an image), `audio` (music or a sound
effect), `data` (a hand-written manifest, no authorship to credit) and, from
#3303 step 5, `model`, a glTF binary at `models/<id>.glb` on the CDN.
`PmdModelLibrary` loads those files for the 3D views by the id in
`src/app/shared/config/model-registry.ts`, and a registry row is either
`placeholder` (no file; the view draws its stand-in and asks the CDN nothing)
or `shipped`.

A row goes to `shipped` only in the same change that adds its `manual.json`
row: `"kind": "model"`, `path` exactly the registry row's `models/<id>.glb`,
`sha256` of the uploaded file, and `contributors`, `missingRoles` and
`provenance` filled the way an `art` row's are. `model-registry.spec.ts`
fails a shipped row with no such record, and a `model` record that names no
registry row. Record in `provenance` how the model was made (the tool and
its version, or "modeled by hand"), what it was modeled from (a sprite, a
painting, a reference sheet) and whether it is Draco-compressed. Credit the
reference's own artists too: a model of a SpriteCollab Pokémon or a PMDO
object keeps that source's terms, as a repaint does. A generated model also
gets a row in `THIRD_PARTY_NOTICES.md` § Generated art and in the table above.

The Draco decoder that reads compressed models is not an asset of this kind.
It is three.js's own build of Google's decoder, copied from
`node_modules/three/examples/jsm/libs/draco/gltf/` to `/draco/` by
`angular.json` and listed in `THIRD_PARTY_NOTICES.md` with the libraries.

Shipped (2026-11-04): the Forest camp's `house_house`, `well`,
`stump_table`, `barrel`, `campfire` and `house_tent_mudkip`, each tiered.
Every other row is a placeholder. A tiered row's `sha256` is its desktop
tier's file.

## Planned art — not in the shipped inventory

| Planned asset | Status and provenance | Evidence required before marking published |
|---|---|---|
| Pokémon Square native-density pair: `feature/hub-world/square-v2.png`, `feature/hub-world/square-v2-above.png` | **Published 2026-10-21** to the CDN with the cloud-shadow mask, the decor manifest and the two decor sprites, behind the `?dev` Settings toggle (owner decision 2026-10-20, #2215). Painted 2026-10-20 with PixelLab Pro Flash from a 1.5× nearest enlargement of `5327.png`; the per-file records in `manual.json` carry the method, the hashes and the terms. The square's layout and landmarks remain the original game's (the `5327.png` record), the pixels are generator output under PixelLab's terms. | Recorded: author (the operator), tool and settings, source and edit records (`batch-record.json`, `tiles/jobs.tsv`, `tiles/rejected/`), per-file hashes, upload date. Still open: no individual artist credit exists for generator output, so `missingRoles` keeps `artist` and `editor`. |
| Pokémon Square v3: `feature/hub-world/square-v3.png`, `feature/hub-world/square-v3-above.png`, `feature/hub-world/square-v3-decor.json` | **Staged, not published** (2026-10-21, owner-approved concept style A). Composed by script from PixelLab `create_topdown_tileset` Wang tilesets and `create_map_object` buildings and props; the decor manifest is script-written and reuses the published v2 lamp and flower sheets and cloud shadow. Replaces v2 behind the `?dev` Settings toggle once uploaded. | Recorded: prompts, job ids, per-file hashes and generations in `pokemon-assets/custom/maps/square-v3-20261021/batch-record.json`. Still open: upload date, `manual.json` rows; no individual artist credit exists for generator output, so `missingRoles` keeps `artist` and `editor`. |

The source PNGs were downloaded and measured on 2026-10-14; doc 42 records
hashes, dimensions, color counts and block-uniformity evidence. The square
is not a simple 2× nearest-neighbor enlargement on those measurements.
Resizing it to 1416×1056 alone would not create new native art. Keep the
original game's provenance and the PMDO reference provenance distinct from
any subsequently established redraw credit. The published pair is in
runtime `manual.json` and the player-facing generated-art notices since
2026-10-21; the original's record and the repaint's stay separate rows.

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

After a capture that changes `spritecollab.json`, re-run
`pnpm run verify:spritecollab-bytes` and then `pnpm run generate:credits`.
Validate an update with `pnpm run test:asset-attribution` (ID3 parsing and
inventory integrity), `pnpm exec tsc --noEmit -p scripts/tsconfig.json`, and
the app's lint, app/editor/spec typechecks, full unit suite and Angular build.
The player wiki uses its existing native links and accessible table; browser
and screen-reader checks remain part of CI/review for fleet jobs.
