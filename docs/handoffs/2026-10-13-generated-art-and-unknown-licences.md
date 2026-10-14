# Generated-art credits, the fanfare 404s, the SpriteCollab byte check, and the unknown-licence list — 2026-10-13

Job: a beta prerequisite from the 2026-10-13 pre-beta scan. PixelLab and
imagegen art shipped with no credit a player could see; the notices listed
assets with no known licence and nobody had decided what to do about them.

## What changed

- **Generated art is credited.** `THIRD_PARTY_NOTICES.md` has a new
  § Generated art: PixelLab's terms, quoted (§1.3, §3.3, §4), and every
  group of generated art with its tool and piece count (419 PixelLab pieces,
  21 café pieces from "imagegen", the café facade). The Credits screen is
  generated from the notices, so it shows the section too
  (`pnpm run generate:credits`). `docs/asset-attribution.md` § Generated art
  records where each group's tool is written down, which three groups are
  PixelLab only by inference, and which operator uploads have no tool on
  record at all. The wiki's credits page has a matching topic.
- **The 24 fanfare "404s" were wrong keys, not missing files.** The bucket
  keeps jingles at `sound/fanfare/<game>/`, and the attribution capture read
  them at `sound/<game>/`. `generate-asset-attribution.ts` now reads the
  served path. All 24 now carry their tags in `audio.json`. The re-capture
  also picked up Stadium Rave (`sound/custom/stadium-rave.mp3`), which the
  manifest lists and which carries no tags at all.
- **The SpriteCollab byte check ran.** `pnpm run verify:spritecollab-bytes`
  compares every served sprite and portrait PNG with the same file at both
  candidate commits. It writes `public/asset-attribution/spritecollab-bytes.json`.
  The Credits screen now credits only the commit a variant's bytes match
  (`spriteArtists`). Results are in `docs/asset-attribution.md`.
- **Two more provenance facts went into the records.** The menu border is a
  pixel-identical crop of DumpAsset's `Content/UI/MenuBorder.png`. The menu
  theme's own tags show it is a YouTube download, and @ShinxHijinx is most
  likely the uploader, not the composer. `manual.json` and the notices say
  both now.

## Behaviour (decided)

- **Byte-check verdicts change the sprite credit list.** A variant whose
  every file matches one commit is credited from that commit alone. One
  that matches neither commit whole keeps both candidates, because dropping
  a real artist is worse than naming one extra.
- **PixelLab output is credited although the terms do not require it.**
  The notices say so in those words.
- **Three furniture groups are listed as PixelLab by inference.** These are
  the second batch, the `Crafted_*` pieces and the long rug. Their JSON says
  only "same rules as" the first batch's. The evidence table marks them that
  way.
- **The café tool is "imagegen".** The README says imagegen and doc 42's
  prompts say RD Plus, so the notices name neither as the model.

## Unknown-licence list — as put to the owner on 2026-10-13

The original scan below is historical; the dated follow-up under the
current open items records the graphics clarification received afterward.

Each group with no known licence, where it came from, and the choice. The
recommendation is mine; the choice is yours. "Keep with credit" is what
ships today.

| # | Group | What and how much | Where it came from | Recommend |
|---|---|---|---|---|
| 1 | PMDO art and sound | Dungeon tiles, particles, item art, backgrounds, icons, objects and beams. Also the 12 district paintings (rendered from PMDO ground maps), the cursor and menu border, 6 menu/fanfare SFX, and ~759 battle SFX (`sound/battle/`, including the café's 9 stand-ins) | PMDODump pipeline. Pinned in `versions.lock.json`: DumpAsset 7e04e2ae, RawAsset 7ab5fafd (dirty). First referenced in `269098a7` (2024-11-25, tilesets) and `1e9691ad` (2026-07-08, battle SFX). DumpAsset and RawAsset carry no licence file. | **Keep with credit**, and ask Audino / PMDCollab for terms (Q3 of the 2026-10-12 handoff). Replacing it would replace the game's look. |
| 2 | Original-game music | 297 tracks + 24 jingles from Red/Blue Rescue Team, Explorers of Sky and Rescue Team DX, plus the quiz theme | "Manually acquired" (`asset-pipeline.md`). The tags credit the composers and the encoder "Rat +_+". First referenced in `de666af6` (2025-01-15). | **Keep with credit** (the same position as the sprites). |
| 3 | Title-menu theme | `feature/main-menu/002-TopMenuTheme.mp3` | A YouTube download: https://www.youtube.com/watch?v=Yx1OWa8NM30, uploaded by @ShinxHijinx on 2015-02-20, titled as Explorers of Sky's "Top Menu Theme". First referenced in `de666af6` (2025-01-15). | **Replace** with `explorers_of_sky/1-2-top-menu-theme`, already on the CDN. That is a one-line `MENU_BGM` change (`music-registry.ts`), and it moves the track into group 2. Check the loop by ear. |
| 4 | Title paintings, square painting, quiz dream layers | `feature/main-menu/1.png`–`6.png` (1280×720), `feature/hub-world/5327.png`, `feature/personality-quiz/dream{back,front}loop.png` | No source recorded, and no blob match in DumpAsset. By look, 1.png is Rescue Team DX's painted art and 5327.png is Rescue Team's Pokémon Square. "5327" reads like a Spriters Resource sheet id. First referenced in `e1d9eca7` (2025-01-27) and `3f8faf7e` (2025-02-02). | **Keep with credit, if you can say where they were downloaded from.** Credit the original games, plus the ripper if it was a rip site. **Replace** any you cannot place. |
| 5 | Stadium Rave | `sound/custom/stadium-rave.mp3` (154 s), the Stadium's song and chart | No tags and no source record. Your 2026-09-20 ask named "stadium rave song". First referenced in `6d415c6d` (2026-09-20). | **Keep with credit, if you can name the maker** (or the generator, and its terms). Otherwise **replace** it and re-run `beatmap.py`. |
| 6 | Café art and facade | 21 café sheets ("imagegen") and `feature/district/restaurant-facade.png` | Generated by the operator, with the model unrecorded. The facade was approved 2026-09-27 (#873). | **Keep with credit**, and name the tool so the notices can cite its terms. |
| 7 | Move descriptions | 464 lines in `pmd-move-data.generated.ts` | Transcribed from a web page that was not recorded (`docs/faq/README.md`). They read as the original game's own text. | **Keep** (game text, like species names). Rewrite them only if the source turns out to be a fan translation. |

The font (FontStruct Non-Commercial) has a known licence and is Q2 of the
2026-10-12 handoff, so it is not repeated here.

## Owner's decision, applied (2026-10-13)

Approved as recommended. KEEP with credit: PMDO art and SFX (ask Audino for
terms; credit meanwhile), the game music rips, the café art (name the tool)
and the move texts. REPLACE the YouTube menu theme with
`explorers_of_sky/1-2-top-menu-theme`. Title paintings, `5327.png`, the
quiz dream layers and Stadium Rave: KEEP where a source can be named,
otherwise REPLACE before beta.

| Group | Outcome | How it was settled |
|---|---|---|
| 3. Title-menu theme | **Replaced** | `MENU_BGM` is `explorers_of_sky/1-2-top-menu-theme`; the old row left `manual.json` and the notices |
| 4a. Square painting `5327.png` | **Kept, credited** | Pixel-identical crop of The Spriters Resource asset 5327 (Red Rescue Team's Pokémon Square, ripped by Mario's fan). The ripper is credited; the map is the game's |
| 4b. Title paintings 1–6 | **Kept, credited** | Rescue Team DX's main-menu artwork, identified by subject (five of the six are named "Main Menu art" in the official site's record). Not byte-verified; the copy's origin is not recorded |
| 4c. Quiz dream layers | **Replaced** | No source found. `personality-quiz-overlay/dream-layers.ts` draws both layers as SVG, at the old strips' sizes, colours and band widths, so the overlay's scroll and hue cycle are unchanged |
| 5. Stadium Rave | **Kept, credited** | "Stadium Rave A" by Mark Governor (APM Music), matched by recording (envelope correlation 0.957 against archive.org's copy; 0.234 control). See the note below |
| 1, 2, 6, 7 | Kept, credited, as before | No change needed beyond this PR's credits |

**Clarification received and remaining owner items — 2026-10-14:**
- The PMDO-original graphics clarification is now received: see the
  [2026-10-14 reply](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871) and
  `../asset-attribution.md`. Audino identifies his maps/setpieces as
  CC-BY-NC and custom sprites/portraits as CC-BY-NC with SpriteCollab artist
  credits; SilverDeoxys563's traps, storage boxes and custom berries have
  reported prior broad credited-use permission, without an invented CC
  licence. No individual recontact is needed for that credited noncommercial
  graphics reuse. This does not settle third-party game art or music/SFX.
- Name the café's generator and model (group 6). The notices still say
  "recorded only as imagegen" until someone who ran it says which model it was.
- Stadium Rave is commercial production-library music. APM licenses it for
  a fee and enforces it, which is a different risk from fan rips of the
  games. Your rule kept it, because its source can be named. Replacing it
  means a new track plus a re-cut chart (`scripts/README-beatmap.md`).
- The retired menu theme and dream-layer PNGs are still in the bucket,
  unrequested. Deleting them is a bucket write.

## Not done here

- No file was deleted from the bucket.
- The CDN was not written to. The capture and the byte check only read the
  public CDN and GitHub.
