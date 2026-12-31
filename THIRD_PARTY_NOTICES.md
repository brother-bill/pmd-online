# Third-party notices

PMD Online is an unofficial, non-commercial fan game. Its source code is
licensed under the GNU GPL v3 (`LICENSE`; `NOTICE` explains why GPL). That
grant covers **only the code and text written for this project**. Everything
listed under "Art, audio, fonts and game text" keeps its own owners and terms.
The game loads most of it from its CDN at run time. Some third-party material
is in this repository too: screenshots of the game under `docs/`, the tab
icon and the Twitch mark under `public/`, and the two fonts. "Third-party
material in this repository" below lists each of them.

**Pokémon** and every Pokémon character, name, design, sound and piece of
music are the property of Nintendo, Creatures Inc., GAME FREAK inc. and The
Pokémon Company. **Pokémon Mystery Dungeon** was developed by Chunsoft (now
Spike Chunsoft). This project has no affiliation with any of them and no
endorsement from them.

The licenses in the first version of this file were read from each project's
own repository or site on 2026-10-12, PixelLab's terms on 2026-10-13 and
PMDO's clarification (below) on 2026-10-14. Rows added since (the Tripo3D
models, the flowers, the later café art) carry no date of their own. Where
no license could be found, the entry says so.

## Code included in this repository

| Work | Author | License | Where it is | Source |
|---|---|---|---|---|
| dungeon-mystery, the Explorers of Sky floor generator (modified) | EpicYoshiMaster | GPL-3.0 | `src/app/shared/lib/floor-generator/` | https://github.com/EpicYoshiMaster/dungeon-mystery ([license](https://github.com/EpicYoshiMaster/dungeon-mystery/blob/main/LICENSE)) |
| The fishing reel's band physics, ported to TypeScript from FriendSlop's hangout reel (`FReelSim`) | This project's own developer: FriendSlop is another project of theirs | This project's own code, released under GPL-3.0 with the rest (`NOTICE`) | `src/app/features/fishing/lib/reel-sim.ts` | — |

dungeon-mystery credits these sources of its own, and they are acknowledged
here too. None of their code is copied into this repository directly:

| Work | Author | License | Source |
|---|---|---|---|
| pmdsky-debug, Explorers of Sky reverse-engineering notes | UsernameFodder and contributors | GPL-3.0 | https://github.com/UsernameFodder/pmdsky-debug ([license](https://github.com/UsernameFodder/pmdsky-debug/blob/master/LICENSE.txt)) |
| dungeon-eos, SkyTemple's Python dungeon generator | SkyTemple contributors | GPL-3.0 | https://github.com/SkyTemple/dungeon-eos ([license](https://github.com/SkyTemple/dungeon-eos/blob/main/LICENSE)) |
| Map generation notes | End45 | Not stated | Linked from dungeon-mystery's README |

The same author's [pokemon-dungeoneer](https://github.com/EpicYoshiMaster/pokemon-dungeoneer)
(GPL-3.0), a layout generation and analysis tool built on dungeon-mystery, is
thanked as a reference. None of its code is included.

## Libraries the game is built with

Installed from npm, not copied into this repository. The Version column is
written from the installed packages, which the lockfile pins: the major
version, or the minor one for a 0.x package (`pnpm run
generate:notice-versions`; the unit suite fails when it no longer matches).

| Package | Version | License | Source |
|---|---|---|---|
| Angular (`@angular/*`: core, common, forms, router and the platform packages, plus CDK, Aria and the service worker) | 21 | MIT | https://github.com/angular/angular, https://github.com/angular/components |
| NgRx Signals (`@ngrx/signals`) | 21 | MIT | https://github.com/ngrx/platform |
| ngx-translate (`@ngx-translate/core`, `@ngx-translate/http-loader`) | 16 | MIT | https://github.com/ngx-translate/core |
| Phaser (`phaser`) | 4 | MIT | https://github.com/phaserjs/phaser |
| three.js (`three`) | 0.185 | MIT | https://github.com/mrdoob/three.js |
| Draco 3D decoder (Google), the glTF build three.js ships in `examples/jsm/libs/draco/gltf/`, served by the game at `/draco/` | the copy in three.js | Apache-2.0 | https://github.com/google/draco ([license](https://github.com/google/draco/blob/main/LICENSE)) |
| Basis Universal transcoder (Binomial LLC), the build three.js ships in `examples/jsm/libs/basis/`, served by the game at `/basis/` | the copy in three.js | Apache-2.0 | https://github.com/BinomialLLC/basis_universal ([license](https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE)) |
| Trystero (`trystero`) | 0.27 | MIT | https://github.com/dmotz/trystero |
| RxDB (`rxdb`) | 17 | Apache-2.0 | https://github.com/pubkey/rxdb |
| RxJS (`rxjs`) | 7 | Apache-2.0 | https://github.com/ReactiveX/rxjs |
| `@pkmn/data`, `@pkmn/dex` (data from Pokémon Showdown) | 0.10 | MIT | https://github.com/pkmn/ps, https://github.com/smogon/pokemon-showdown |
| `@smogon/calc`, the damage calculator | 0.10 | MIT | https://github.com/smogon/damage-calc |
| Sentry JavaScript SDK (`@sentry/browser`) | 10 | MIT | https://github.com/getsentry/sentry-javascript |
| Zod (`zod`), the schema validator under the shared API contracts | 4 | MIT | https://github.com/colinhacks/zod |

Apache-2.0 and MIT are both compatible with GPL-3.0. Each package's own
license file ships in its npm package.

The build also compiles in this project's own workspace libraries:
`@singularity/ngx-ui`, `@singularity/ngx-utils`, `@singularity/ngx-auth`,
`@singularity/pmd-contracts`, `@singularity/auth-contract` and
`@singularity/http-contract`, with
`@singularity/pmd-capture` used by the browser tests only. They are developed
in the same monorepo as the game and are not published on npm. Where they
will be published, and under which license, is to be stated at publication.
No license for them is stated here until then.

Tiled (https://github.com/mapeditor/tiled, GPL; its libraries BSD) is used as an
editor for the JSON maps. None of its code is in the game.

## Data and references

| Source | What the game takes from it | Terms |
|---|---|---|
| Explorers of Sky guides on [GameFAQs](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs): Stargleam (Recruitment Guide), FatRatKnight / Leeland Eric Kirwan (IQ Skills FAQ, Evolution FAQ), jamescom1 (Move List), OgreGunner / Sean Snyder (Dungeon Pokemon FAQ, Dungeon FAQ, SOS Mail FAQ), ZappedAmpharos (Level Up Stats FAQ), sonictrainer (Wondermail S FAQ), and a learnset compilation built on Altissimo's datamined movepools | Facts: recruit rates, IQ groups and thresholds, learnsets, evolution methods, PP, spawn tables. The data generators read the guides, and only the resulting tables are committed (`*.generated.ts`). No wording is taken: the move descriptions (`pmd-move-descriptions.ts`), IQ-skill effect lines (`pmd-iq-effects.ts`) and ability descriptions (`pmd-ability-effects.ts`) are written in this project's own words, and moves and abilities those do not cover use @pkmn's `shortDesc` (MIT, above) | The guides are their authors' copyright and are **not** in this repository. `docs/faq/README.md` lists them |
| [PokéAPI](https://github.com/PokeAPI/pokeapi)'s `pokemon_species_names.csv` | Facts: the Spanish and Japanese species names the wiki's "Where Pokémon live" search matches. `scripts/generate-species-names.ts` reads the file at one pinned commit, and only the resulting table is committed (`species-names.generated.ts`) | PokéAPI's BSD-style license, © Paul Hallett and PokéAPI contributors. Pokémon names are trademarks of Nintendo |

## Art, audio, fonts and game text (not covered by the GPL grant)

These are served from `https://assets.tahatime.com/`, except for the font. The
per-file credit records are in `public/asset-attribution/`, and
`docs/asset-attribution.md` explains what they do and do not prove.

| Material | Author | License or terms | Source |
|---|---|---|---|
| Pokémon sprites and portraits | PMDCollab / SpriteCollab artists: original Chunsoft material plus fan-made sprites, portraits, emotions, forms and recolors. Each variant's artists are in `public/asset-attribution/spritecollab.json` | The repository's license is **CC BY-NC 4.0** (attribution, non-commercial). Material that originates in the games stays the rights holders' | https://github.com/PMDCollab/SpriteCollab ([license](https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md)), https://sprites.pmdcollab.org/ |
| Dungeon tiles, particles, items, backgrounds, icons, objects, beams | PMD: Origins (PMDO), Audino (audinowho) and contributors, through PMDODump's DumpAsset and RawAsset | **PMDO's own graphics: credited non-commercial reuse.** In [a reply on PMDODump issue 560](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871) (2026-10-14), Audino confirmed that contributors supplied PMDO's graphics for credited reuse in other non-commercial projects. Audino's map graphics and other setpieces are CC BY-NC (no version given). Custom sprites and portraits are CC BY-NC with their artists credited through SpriteCollab (the row above). SilverDeoxys563's trap, storage-box and custom-berry graphics are used under an earlier permission for credited use that Audino reports that artist gave, which is not a Creative Commons license. **Game rips are not covered:** the reply grants nothing for graphics that come from the original games, and DumpAsset's [credits](https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/README.txt) name Chunsoft, Nintendo, Creatures and GAME FREAK for the original resources. No per-file record says which of these images are PMDO's own and which are rips. PMDODump's tooling is MIT ("Copyright (c) Audino 2021"); [RawAsset](https://github.com/PMDCollab/RawAsset), where these categories come from, has no license file. `docs/asset-attribution.md` has the full record | https://github.com/audinowho/PMDODump ([license](https://github.com/audinowho/PMDODump/blob/master/LICENSE)) |
| Lookalike item icons (`item/Berry_Oren.None.png`, `Gummi_Wander.None.png`, `Medicine_Mix.None.png`, `Rock_Gone.None.png`, `Rock_Gravely.None.png`, `Seed_Dough.None.png`, `Seed_Reviser.None.png`, `Seed_Slip.None.png`, `Seed_Via.None.png`) | painnodanna, a player, who drew them as subtly different copies of the items the lookalikes imitate and posted them to the game's Discord on 2026-12-16 | Contributed for use in this game, after the owner said contributed sprites would be added. No license beyond that was stated. The item sprites they imitate keep the terms of the PMDO row above | `docs/art/lookalikes/README.md` |
| The Life Seed's item icon (`item/Seed_Life.None.png`) | A recolor of PMDO's blue seed, made for this game on 2026-12-24 with a script that swaps its five colors | The seed sprite it recolors keeps the terms of the PMDO row above | `docs/art/orders/2026-12-04-berry-seed-icons.md` |
| Zone paintings (`feature/zone/*.png`: 58 friend areas and 11 boss arenas) | Scene captures of Pokémon Mystery Dungeon: Red/Blue Rescue Team (Nintendo, Spike Chunsoft, The Pokémon Company), taken from the [Rescue Team Friend Areas album](https://imgur.com/a/hAVkJ); each file's imgur id is the `source` field of `feature/zone/manifest.json`. The capturer is not identified | The original game's rights holders. **No license**: the same status as the PMDO world art above, open under the release-blockers ticket #2026 | `feature/zone/manifest.json`; `docs/reference/zone-paintings/README.md` |
| Music and jingles from Red/Blue Rescue Team, Explorers of Sky and Rescue Team DX, including the title menu's and the personality quiz's themes | Composers named in the files' own tags: Arata Iiyoshi, Atsuhiro Ishizuna, Hideki Sakamoto, Keisuke Ito, Ken-ichi Saito, Yoshihiro Maeda. Album artist: The Pokémon Company. Encoder tag: Rat +_+ | The original games' rights holders. No license | `public/asset-attribution/audio.json` |
| Menu and fanfare sound effects (`sound/menu/`, `sound/fanfare/Item.ogg`, `NewArea.ogg`), the menu cursor and the menu border | Byte-identical to files in PMDO's DumpAsset (the border is a crop of one, pixel-identical) | The cursor and the border are graphics, under the PMDO row above. Audino's reply covers graphics only, so **no reuse license is established** for the sound effects | `public/asset-attribution/manual.json` |
| District paintings (`feature/district/`, except the café facade) | Rendered from PMDO's ground maps (DumpAsset `Data/Ground`) | As the PMDO row above: CC BY-NC where the map graphics are PMDO's own, and nothing for any part that is a game rip | `public/asset-attribution/manual.json` |
| Title paintings (`feature/main-menu/1.png` to `6.png`), also seen in the title film | Rescue Team DX's main-menu artwork, identified by what they show: the official site uses five of the six as "Main Menu art". Which copy was downloaded is not recorded | The original games' rights holders. No license | `public/asset-attribution/manual.json`, [the official site's record](https://mysterydungeonwiki.com/wiki/Meta:Rescue_Team_DX_Official_Website_%28TPCi%29) |
| Sentry Duty's footprint cards (`feature/sentry-duty/footprints/*.png`: 42 prints) | The main series' footprint art: 36 from Brilliant Diamond / Shining Pearl and 6 from the Generation V games, © Nintendo / Creatures Inc. / GAME FREAK inc., taken from each species' Bulbagarden Archives file page and recolored to one brown on a transparent card | The original games' rights holders. No license; shipped with credit by the owner's decision (2026-12-20) | `public/asset-attribution/manual.json` (one row per file, with its file page) |
| Town square painting (`feature/hub-world/5327.png`), also seen in the title film | Pokémon Square from Red Rescue Team, ripped by Mario's fan for The Spriters Resource. Ours is a pixel-identical crop of that sheet | The original games' rights holders. No license | https://www.spriters-resource.com/game_boy_advance/pokemonmysterydungeonredrescueteam/asset/5327/ |
| Stadium Rave (`sound/custom/stadium-rave.mp3`), the Stadium's song | "Stadium Rave A" by Mark Governor, a production-library cue from APM Music (the one heard in SpongeBob SquarePants). Identified by matching the recording; the served file carries no tags | APM Music's library license, which this project does not hold. No license | `public/asset-attribution/manual.json`, https://archive.org/details/tvtunes_19937 |
| Wayfarer's Rest (`sound/custom/wayfarers-rest.mp3`), the base camp's music by day | Olde World Melodies. Changed for this game: cut from a longer recording and made louder | Used with credit by the owner's decision (2026-12-26). No license is recorded | `public/asset-attribution/audio.json` |
| Realm of Sovereign Grimoire (`sound/custom/realm-of-sovereign-grimoire.mp3`), the music at night | kamikazeC300. Changed for this game: trimmed at both ends, made louder, and cut to loop | Used with credit by the owner's decision (2026-12-26). No license is recorded | `public/asset-attribution/audio.json` |
| “Pokemon Mystery Dungeon” font (`public/fonts/pokemon-mystery-dungeon/pokemon-mystery-dungeon.otf`), the game's main face | cheezonpeaz41, 2011, made with FontStruct. Modified: a `"` glyph added (`CHANGES.txt`) | **CC BY-SA 3.0**; the archive's `license.txt` and `readme.txt` ship beside it | https://fontstruct.com/fontstructions/show/524357 |
| Pixel Operator font (`public/fonts/PixelOperator.ttf`), the fallback for glyphs the main face lacks | Jayvee Enaguas (HarvettFox96), 2009–2018; version 2018.10.04-1 | **CC0 1.0 Universal**; full text in `public/fonts/LICENSE.txt` | https://www.dafont.com/pixel-operator.font |
| Pokémon species, move, item and place names | The original games' rights holders | Trademarks and game text, used for a non-commercial fan work | — |

PMD: Origins' engine code (RogueEssence, https://github.com/RogueCollab/RogueEssence)
and its game code (PMDC, https://github.com/PMDCollab/PMDC) are both MIT. This
game uses neither: it reuses PMDO's **assets** only.

The guardian confrontation in the Bidoof boss cutscene follows the beats of
"Pokemon Mystery Dungeon Bosses in a Nutshell" by PMD Gang
(https://www.youtube.com/watch?v=5u6M-d2MBjM). The lines are this game's
own (`story.guardian.*`). The scene's idea is credited to its author.

## Generated art

Some of the game's art was made for this project with AI image generators.
It is listed here so nobody takes it for hand-drawn work, or for PMDO's. Where a generator was
given PMDO objects as style references, those objects keep the terms in the
table above.

PixelLab (https://pixellab.ai) is an AI pixel-art generator. Its
[terms of service](https://pixellab.ai/termsofservice) (last updated
2025-11-23) give its output to whoever made it and ask for no credit. §1.3:
"You own the copyrights to your creations, permitting usage for both
commercial and non-commercial purposes with no need for permission." §3.3:
"You retain ownership of any content you create using PixelLab. You are free
to use, modify, and distribute the outputs from our tools for any purpose,
except for training other models without our explicit permission." The terms
draw no line between free and subscription output. §4 binds every use to the
use restrictions of the
[Open RAIL-M license](https://github.com/CompVis/stable-diffusion/blob/main/LICENSE).
The credit here is given anyway.

| Art | Made with | Pieces | Where it is |
|---|---|---|---|
| Furniture: the 2026-10-04 collection (fifteen themed sets, extras and large pieces), its second batch, the crafted pieces and the long rug | PixelLab, styled from PMDO objects | 154 | `objects/` on the CDN, listed in `src/app/shared/config/furniture-registry.ts` |
| Furniture that used to draw a labeled square (aquarium, bed, bookshelf, lamps, paintings, window and 24 more) | PixelLab, styled from PMDO objects | 30 | `objects/` |
| Crafting stations (workbench, anvil, spinning wheel, loom, sewing machine, potter's wheel, tool rack) | PixelLab | 7 | `objects/` |
| The Landing's island, ruins, palms and beach grass (2026-12-30) | PixelLab, cleaned by hand | 1 sheet | `feature/landing/v2/sprites.png`, beside art from other sources (`docs/asset-attribution.md`) |
| Starter tents, one per starter species | PixelLab | 16 | `objects/Tent_*` |
| Crafting v2 furniture (2026-11-18): stone statues, rank trophies and guild and dungeon decorations | PixelLab, styled from PMDO objects | 33 | `objects/` on the CDN, listed in `docs/art/orders/2026-11-18-crafting-art-order.md` |
| Turnaround sheets for the 3D home walk | PixelLab, from each piece's own 2D sheet | 22 | `objects/Turn2_*`, `Turn4_*`, `Turn8_*` |
| Wardrobe accessories (hats, glasses, scarves and more) | PixelLab, redrawn as pixel rows in the game's code | 59 | `src/app/shared/lib/wardrobe/`, from `docs/art/wardrobe-src/` |
| Item icons: crafting materials and tools, mega stones, evolution items, TM discs, café dishes | PixelLab | 136 | `item/` on the CDN |
| Rank badges, Normal to Master | PixelLab | 6 | `item/Rank_Badge_*` |
| Item icons for crafting v2 (2026-11-18): stone, paper and dye, the meal box, berry snack, three drinks and three throwables | PixelLab | 11 | `item/` on the CDN |
| Flower stage strips (2026-11-18): a base strip and a petal strip for each of the seventeen flowers, seed to wilted | PixelLab, styled from PMDO objects | 34 | `objects/Flower_*` on the CDN, listed in `docs/art/orders/2026-11-18-flower-art-order.md` |
| Item icons for flowers v2 (2026-11-18): ten picked blooms, compost, lucky clover, a honey jar, the copper and gold watering cans and a seed bag | PixelLab | 16 | `item/` on the CDN |
| Flower craft pieces (2026-11-18): a bouquet in a vase and a wrapped one, a flower wreath and a ribbon wreath, and a weed patch with a clover in it | PixelLab, styled from PMDO objects | 5 | `objects/` on the CDN, listed in `docs/art/orders/2026-11-18-flower-craft-art.md` |
| Item icons for the flower crafts (2026-11-18): the bouquet, the flower wreath and the lucky charm | PixelLab | 3 | `item/` on the CDN |
| Item icons for five berries (2026-12-07): Pecha, Cheri, Chesto, Rawst and Aspear, which PMDO draws no sprite for | PixelLab, styled after PMDO's Oran Berry | 5 | `item/Berry_Pecha`, `Berry_Cheri`, `Berry_Chesto`, `Berry_Rawst`, `Berry_Aspear` on the CDN, listed in `docs/art/orders/2026-12-04-berry-seed-icons.md` |
| Furniture for the Hearthside Kitchen set (2026-11-24): a chimney hood, a sink, counter modules, a work table, cupboards, shelves, a pot rack, a chair, a lamp, a rag rug, a cutting board and a crock set | PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand | 14 | `objects/Hearth_*` on the CDN, listed in `docs/art/furniture-sets-2026-11/art-order/hearth.json` |
| Furniture for the Brookstone Washroom set (2026-11-24): a tub screen, a water heater, a stone stool, a linen cupboard, a bench, a wall shelf, a frosted window, a sconce, a bath mat and a soap dish | PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand | 10 | `objects/Brook_*` on the CDN, listed in `docs/art/furniture-sets-2026-11/art-order/brook.json` |
| Furniture for the Chartroom Study set (2026-11-24): a captain's chair, a map table, a map chest, a corner bookcase, a ship's lantern, a compass rug, a spyglass and an inkstand | PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model (the set board's crop for the flat compass rug); some pieces finished by hand | 8 | `objects/Chart_*` on the CDN, listed in `docs/art/furniture-sets-2026-11/art-order/chart.json` |
| Furniture for the Snug Burrow set (2026-11-24): a nightstand, a foot bench, a headboard shelf, a peg rail, a chair, a quilted cushion, a wall sconce, curtains, a bedside clock and a book stack | PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand | 10 | `objects/Burrow_*` on the CDN, listed in `docs/art/furniture-sets-2026-11/art-order/burrow.json` |
| Furniture for the Emberglow Parlor set (2026-11-24): a chimney breast, a log hoop, a side table, a tufted cushion, a piano bench, a floor lamp, a candle sconce, drapes and photo frames | PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model (the set board's crop for the flat drapes); some pieces finished by hand | 9 | `objects/Ember_*` on the CDN, listed in `docs/art/furniture-sets-2026-11/art-order/ember.json` |
| Spinda's Café furniture, kitchen stations and stove | An AI image generator, recorded only as "imagegen" (the prompts were written for Retro Diffusion's RD Plus). The model is not recorded | 21 | `objects/`, sources in `docs/reference/restaurant-art/` |
| Spinda's Café facade | Generated by the project's operator. The tool is not recorded | 1 | `feature/district/restaurant-facade.png` |
| Spinda's Café room and HUD (the 2026-11-06 set): tables, stools, the chopping board, plates, pan, bin, drying rack, Shuckle juice press, call bell, radio, window, menu board, potted plant, rug, Spinda's emblem, the café's front, the dialog panel and the menu buttons | PixelLab, with the Guild Grounds painting as the style reference. The rest of the café's art (counters, floors, walls, stove, crates, HUD icons) has no generator recorded | 18 | `feature/cafe/v1/` (`cafe-art.png`, `facade.png`, `ui/`), carried into `feature/cafe/v2/` |
| Spinda's Café timed food: the steak and the hotcakes at five doneness stages each | PixelLab, with the Guild Grounds painting as the style reference | 10 | `feature/cafe/v2/cafe-art.png` (the `food_*` frames) |
| Marowak's Colosseum building | PixelLab, with the Guild Grounds' own buildings as the style reference | 1 | `feature/district/colosseum-facade.png` |
| Pokémon Square at native density (a dev-mode preview, not the square everyone walks on) and its animated lamp posts and flower beds | PixelLab Pro Flash, painting tile by tile over an enlargement of the Red Rescue Team square above, so the layout and landmarks stay the original game's; the lamp and flowers with PixelLab's object and animation tools. Its cloud shadows are drawn by a script | 2 + 2 | `feature/hub-world/square-v2.png`, `square-v2-above.png`, `feature/hub-world/decor/` |
| The world map's moving sea (2026-12-22): seven of the strip's eight frames; the first is the map painting's own water | PixelLab, animated from the map's own painting, then cut to the water and put back on the painting's colors by a script | 1 | `feature/world-map/sea.png` |
| The world map's "you are here" arrow (2026-12-22) | PixelLab, with its light rim and its second frame added by a script | 1 | `feature/world-map/marker-party.png` |
| The tab icon's Psyduck image, which every tab and app icon is cut from | Made by the project's owner with an AI image tool, as the owner recalls. The tool and the date are not recorded | 1 | `scripts/assets/favicon-source.png` in this repository, under "Third-party material in this repository" below |

Tripo3D (https://www.tripo3d.ai) is an AI 3D-model generator. Each model
below was made for this project by its operator: a picture of the piece
redrawn with Tripo's image tool, then turned into a model, then cut down to
three sizes for the video settings. Mudkip's tent keeps its sprite's
PixelLab credit above, and Mudkip's design is The Pokémon Company's.

| Model | Made with | Pieces | Where it is |
|---|---|---|---|
| The Forest camp's house, well, stump table, barrel and campfire ring (the camp's 3D vertical slice) | Tripo3D, redrawn from the owner's camp concept paintings | 5 | `models/` on the CDN, listed in `src/app/shared/config/model-registry.ts` |
| Mudkip's starter tent | Tripo3D, redrawn from its own PixelLab sprite in the concept paintings' style | 1 | `models/house_tent_mudkip.*.glb` |
| The flowers (2026-11-18): the seed mound and the sprout every flower shares, and one bloom for each of the seventeen flowers | Tripo3D, from each flower's own PixelLab stage strips | 19 | `models/flower_*.glb`, listed in `src/app/shared/config/model-registry.ts` |
| The Hearthside Kitchen set's furniture (2026-11-24): every new piece but the rag rug | Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette | 13 | `models/hearth_*.glb`, listed in `src/app/shared/config/model-registry.ts`; task ids in `docs/art/furniture-sets-2026-11/art-order/provenance/hearth.json` |
| The Brookstone Washroom set's furniture (2026-11-24): every new piece but the frosted window and the bath mat | Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette | 8 | `models/brook_*.glb`, listed in `src/app/shared/config/model-registry.ts`; task ids in `docs/art/furniture-sets-2026-11/art-order/provenance/brook.json` |
| The Chartroom Study set's furniture (2026-11-24): every new piece but the compass rug | Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette | 7 | `models/chart_*.glb`, listed in `src/app/shared/config/model-registry.ts`; task ids in `docs/art/furniture-sets-2026-11/art-order/provenance/chart.json` |
| The Snug Burrow set's furniture (2026-11-24): every new piece but the curtains | Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette | 9 | `models/burrow_*.glb`, listed in `src/app/shared/config/model-registry.ts`; task ids in `docs/art/furniture-sets-2026-11/art-order/provenance/burrow.json` |
| The Emberglow Parlor set's furniture (2026-11-24): every new piece but the drapes | Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette | 8 | `models/ember_*.glb`, listed in `src/app/shared/config/model-registry.ts`; task ids in `docs/art/furniture-sets-2026-11/art-order/provenance/ember.json` |

## Generated music

Two of the game's tracks were made for this project with an AI music
generator rather than taken from a game's soundtrack. They are listed here
so nobody takes them for a rip. ElevenLabs (https://elevenlabs.io) made
them, on the project owner's own subscription. The owner picked them on
2026-11-29 and leveled them to the rest of the library's loudness before
the upload.

| Music | Made with | Pieces | Where it is |
|---|---|---|---|
| Night Town (a calm music-box night theme) and Sacred Shrine (a slow, reverent shrine theme) | ElevenLabs, by the project's owner | 2 | `sound/original/` on the CDN, listed in `src/app/shared/config/music-registry.ts` |

## Third-party material in this repository

Everything below is committed in this repository and is **not** covered by the
GPL grant. The two fonts are in the table above, with their licenses beside
them.

| Material | Where it is | Source and terms |
|---|---|---|
| Captures of this game (handoffs, reviews, art evidence) | Folders under `docs/` | Captures of this game, showing the art above. Each piece of art shown keeps its own terms |
| The tab icon and logo mark: the favicons, the Apple touch icon, the Android icons, the 32×32 tile they are all cut from, and the Psyduck image the tile's face is cropped from | `public/favicon.ico`, `public/favicon-*.png`, `public/apple-touch-icon.png`, `public/android-chrome-*.png`, `scripts/assets/favicon-tile.png`, `scripts/assets/favicon-source.png`, `docs/favicon/` | An image the project's owner made with an AI image tool, as the owner recalls; the tool and the date are not recorded (it is in the "Generated art" table above). Cropped and set on a teal tile with a gold rim by `scripts/generate-favicons.sh`. No third-party artist. It depicts Psyduck, a Pokémon character whose rights belong to Nintendo, Creatures and GAME FREAK, like the other Pokémon in the game |
| Twitch's Glitch logo, on the Sign in with Twitch button | `public/twitch-glitch-white.svg` | A trademark of Twitch Interactive, Inc., used only to label that button. Twitch's brand guidelines (https://brand.twitch.com) govern its use |

## Explorers of Sky map backgrounds

Native map renders from Pokémon Mystery Dungeon: Explorers of Sky retain the
original game and artwork rights of Nintendo, The Pokémon Company, GAME FREAK,
Creatures and Chunsoft. Hosting or uploading a render does not establish original
art authorship or a redistribution license.

Source host: [Project Pokémon](https://projectpokemon.org/home/gallery/album/878-map-backgrounds/).
The [APNG album](https://projectpokemon.org/home/gallery/album/879-animated-map-backgrounds/)
credits uploader evandixon and ripper MegaMinerd. The
[GIF album](https://projectpokemon.org/home/gallery/album/908-animated-map-backgrounds-gif/)
credits uploader Parakoopa and warns that animation speed may differ from the game.
No original artist or GIF ripper is inferred. The still album was inaccessible
when checked on 2026-10-14; its provenance follows the operator-verified catalog.
Per-source filenames, byte hashes, observed item links and export delays are
recorded in the staged zone manifest
(`docs/reference/explorers-backgrounds/staging/feature/zone/manifest.json`),
and the album evidence in
`docs/reference/explorers-backgrounds/gallery-evidence.json`. The renders
themselves are not in this repository; the game loads them from its CDN.
