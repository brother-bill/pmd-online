# Third-party notices

PMD Online is an unofficial, non-commercial fan game. Its source code is
licensed under the GNU GPL v3 (`LICENSE`; `NOTICE` explains why GPL). That
grant covers **only the code and text written for this project**. Everything
listed under "Art, audio, fonts and game text" keeps its own owners and terms.
Most of it is not in this repository at all: the game loads it from its CDN at
run time.

**Pokémon** and every Pokémon character, name, design, sound and piece of
music are the property of Nintendo, Creatures Inc., GAME FREAK inc. and The
Pokémon Company. **Pokémon Mystery Dungeon** was developed by Chunsoft (now
Spike Chunsoft). This project has no affiliation with any of them and no
endorsement from them.

Each licence below was read from the project's own repository or site on
2026-10-12. Where none could be found, the entry says so.

## Code included in this repository

| Work | Author | Licence | Where it is | Source |
|---|---|---|---|---|
| dungeon-mystery, the Explorers of Sky floor generator (modified) | EpicYoshiMaster | GPL-3.0 | `src/app/shared/lib/dungeon-mystery/` | https://github.com/EpicYoshiMaster/dungeon-mystery ([licence](https://github.com/EpicYoshiMaster/dungeon-mystery/blob/main/LICENSE)) |

dungeon-mystery credits these sources of its own, and they are acknowledged
here too. None of their code is copied into this repository directly:

| Work | Author | Licence | Source |
|---|---|---|---|
| pmdsky-debug, Explorers of Sky reverse-engineering notes | UsernameFodder and contributors | GPL-3.0 | https://github.com/UsernameFodder/pmdsky-debug ([licence](https://github.com/UsernameFodder/pmdsky-debug/blob/master/LICENSE.txt)) |
| dungeon-eos, SkyTemple's Python dungeon generator | SkyTemple contributors | GPL-3.0 | https://github.com/SkyTemple/dungeon-eos ([licence](https://github.com/SkyTemple/dungeon-eos/blob/main/LICENSE)) |
| Map generation notes | End45 | Not stated | Linked from dungeon-mystery's README |

The same author's [pokemon-dungeoneer](https://github.com/EpicYoshiMaster/pokemon-dungeoneer)
(GPL-3.0), a layout generation and analysis tool built on dungeon-mystery, is
thanked as a reference. None of its code is included.

## Libraries the game is built with

Installed from npm, not copied into this repository. Versions are the ones
installed on 2026-10-12.

| Package | Licence | Source |
|---|---|---|
| Angular (`@angular/*`, incl. CDK and Aria) 21 | MIT | https://github.com/angular/angular |
| NgRx Signals (`@ngrx/signals`) 21 | MIT | https://github.com/ngrx/platform |
| ngx-translate (`@ngx-translate/core`, `http-loader`) 16 | MIT | https://github.com/ngx-translate/core |
| Phaser 4.2.1 | MIT | https://github.com/phaserjs/phaser |
| three.js 0.185 | MIT | https://github.com/mrdoob/three.js |
| Trystero 0.25 | MIT | https://github.com/dmotz/trystero |
| RxDB 16 | Apache-2.0 | https://github.com/pubkey/rxdb |
| RxJS 7 | Apache-2.0 | https://github.com/ReactiveX/rxjs |
| `@pkmn/data`, `@pkmn/dex` 0.10 (data from Pokémon Showdown) | MIT | https://github.com/pkmn/ps, https://github.com/smogon/pokemon-showdown |
| `@smogon/calc` 0.10, the damage calculator | MIT | https://github.com/smogon/damage-calc |
| Sentry JavaScript SDK (`@sentry/browser`) 10 | MIT | https://github.com/getsentry/sentry-javascript |
| PostHog JS (`posthog-js`) | Apache-2.0 | https://github.com/PostHog/posthog-js |

Apache-2.0 and MIT are both compatible with GPL-3.0. Each package's own
licence file ships in its npm package. The build also uses `@singularity/*`
workspace packages. Those are this project's own code and live in the
monorepo it is developed in.

Tiled (https://github.com/mapeditor/tiled, GPL; its libraries BSD) is used as an
editor for the JSON maps. None of its code is in the game.

## Data and references

| Source | What the game takes from it | Terms |
|---|---|---|
| Explorers of Sky guides on [GameFAQs](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs): Stargleam (Recruitment Guide), FatRatKnight / Leeland Eric Kirwan (IQ Skills FAQ, Evolution FAQ), jamescom1 (Move List), OgreGunner / Sean Snyder (Dungeon Pokemon FAQ, Dungeon FAQ, SOS Mail FAQ), ZappedAmpharos (Level Up Stats FAQ), sonictrainer (Wondermail S FAQ), and a learnset compilation built on Altissimo's datamined movepools | Facts only: recruit rates, IQ groups, learnsets, evolution methods, PP, spawn tables. The data generators read them, and only the resulting tables are committed (`*.generated.ts`) | The guides are their authors' copyright and are **not** in this repository. `docs/faq/README.md` lists them |
| Explorers of Sky move descriptions in `src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts` | 464 short move descriptions, transcribed from a hand-pasted web reference whose source page was not recorded | The text reads as the original game's own, so it belongs to the game's rights holders (above). It is **not** covered by this project's GPL grant |

## Art, audio, fonts and game text (not covered by the GPL grant)

These are served from `https://assets.tahatime.com/`, except for the font. The
per-file credit records are in `public/asset-attribution/`, and
`docs/asset-attribution.md` explains what they do and do not prove.

| Material | Author | Licence or terms | Source |
|---|---|---|---|
| Pokémon sprites and portraits | PMDCollab / SpriteCollab artists: original Chunsoft material plus fan-made sprites, portraits, emotions, forms and recolours. Each variant's artists are in `public/asset-attribution/spritecollab.json` | The repository's licence is **CC BY-NC 4.0** (attribution, non-commercial). Material that originates in the games stays the rights holders' | https://github.com/PMDCollab/SpriteCollab ([licence](https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md)), https://sprites.pmdcollab.org/ |
| Dungeon tiles, particles, items, backgrounds, icons, objects, beams | PMD: Origins (PMDO), Audino (audinowho) and contributors, through PMDODump's DumpAsset and RawAsset | PMDODump's tooling is MIT ("Copyright (c) Audino 2021"). Neither [DumpAsset](https://github.com/audinowho/DumpAsset) nor [RawAsset](https://github.com/PMDCollab/RawAsset) has a licence file, so **no reuse licence has been granted** for the art itself. Its [credits](https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/README.txt) name Chunsoft, Nintendo, Creatures and GAME FREAK for the original resources | https://github.com/audinowho/PMDODump ([licence](https://github.com/audinowho/PMDODump/blob/master/LICENSE)) |
| Zone paintings (`feature/zone/*.png`: 58 friend areas and 11 boss arenas) | Scene captures of Pokémon Mystery Dungeon: Red/Blue Rescue Team (Nintendo, Spike Chunsoft, The Pokémon Company), taken from a third-party imgur album; each file's imgur id is the `source` field of `feature/zone/manifest.json`. The capturer is not identified | The original game's rights holders. **No licence**: the same status as the PMDO world art above, open under the release-blockers ticket #2026 | `feature/zone/manifest.json`; `docs/reference/zone-paintings/README.md` |
| Music from Red/Blue Rescue Team, Explorers of Sky and Rescue Team DX | Composers named in the files' own tags: Arata Iiyoshi, Atsuhiro Ishizuna, Hideki Sakamoto, Keisuke Ito, Ken-ichi Saito, Yoshihiro Maeda. Album artist: The Pokémon Company. Encoder tag: Rat +_+ | The original games' rights holders. No licence | `public/asset-attribution/audio.json` |
| Title-menu theme (`feature/main-menu/002-TopMenuTheme.mp3`) | Artist tag: @ShinxHijinx | No licence known | `public/asset-attribution/manual.json` |
| Menu and fanfare sound effects, the cursor, UI and title art, district paintings | Byte-matched to PMDO's DumpAsset where the record says so. Otherwise unknown | No licence known | `public/asset-attribution/manual.json` |
| PKMN Mystery Dungeon font (`public/fonts/PKMN-Mystery-Dungeon.ttf`, in this repository) | David Fens, 2013, built with FontStruct | **FontStruct Non-Commercial License**, as the font's own metadata states | https://fontstruct.com/fontstructions/show/877600 |
| Pokémon species, move, item and place names | The original games' rights holders | Trademarks and game text, used for a non-commercial fan work | — |
| Screenshots under `docs/` (handoffs, art evidence) | Captures of this game, showing the art above | Each piece of art shown keeps its own terms | — |

PMD: Origins' engine code (RogueEssence, https://github.com/RogueCollab/RogueEssence)
and its game code (PMDC, https://github.com/PMDCollab/PMDC) are both MIT. This
game uses neither: it reuses PMDO's **assets** only.

The guardian confrontation in the Bidoof boss cutscene follows the beats of
"Pokemon Mystery Dungeon Bosses in a Nutshell" by PMD Gang
(https://www.youtube.com/watch?v=5u6M-d2MBjM). The lines are this game's
own (`story.guardian.*`). The scene's idea is credited to its author.
