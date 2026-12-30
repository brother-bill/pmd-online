// GENERATED FILE — DO NOT EDIT BY HAND.
//
// Source: THIRD_PARTY_NOTICES.md and public/asset-attribution/{spritecollab,spritecollab-bytes,audio,manual}.json,
// through `buildCredits` (notice-credits.ts). Regenerate with `pnpm run generate:credits`;
// `notice-credits.spec.ts` fails when this file and its sources disagree.

import type { CreditsData } from './notice-credits';

export const CREDITS: CreditsData = {
    "notices": [
        {
            "heading": "Third-party notices",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "PMD Online is an unofficial, non-commercial fan game. Its source code is licensed under the GNU GPL v3 (LICENSE; NOTICE explains why GPL). That grant covers only the code and text written for this project. Everything listed under \"Art, audio, fonts and game text\" keeps its own owners and terms. The game loads most of it from its CDN at run time. Some third-party material is in this repository too: screenshots of the game under docs/, the tab icon and the Twitch mark under public/, and the two fonts. \"Third-party material in this repository\" below lists each of them."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Pokémon and every Pokémon character, name, design, sound and piece of music are the property of Nintendo, Creatures Inc., GAME FREAK inc. and The Pokémon Company. Pokémon Mystery Dungeon was developed by Chunsoft (now Spike Chunsoft). This project has no affiliation with any of them and no endorsement from them."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "The licenses in the first version of this file were read from each project's own repository or site on 2026-10-12, PixelLab's terms on 2026-10-13 and PMDO's clarification (below) on 2026-10-14. Rows added since (the Tripo3D models, the flowers, the later café art) carry no date of their own. Where no license could be found, the entry says so."
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Code included in this repository",
            "blocks": [
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "dungeon-mystery, the Explorers of Sky floor generator (modified)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "EpicYoshiMaster"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "GPL-3.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "src/app/shared/lib/floor-generator/"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/EpicYoshiMaster/dungeon-mystery",
                                            "href": "https://github.com/EpicYoshiMaster/dungeon-mystery"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/EpicYoshiMaster/dungeon-mystery/blob/main/LICENSE"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The fishing reel's band physics, ported to TypeScript from FriendSlop's hangout reel (FReelSim)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "This project's own developer: FriendSlop is another project of theirs"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "This project's own code, released under GPL-3.0 with the rest (NOTICE)"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "src/app/features/fishing/lib/reel-sim.ts"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "dungeon-mystery credits these sources of its own, and they are acknowledged here too. None of their code is copied into this repository directly:"
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "pmdsky-debug, Explorers of Sky reverse-engineering notes"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "UsernameFodder and contributors"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "GPL-3.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/UsernameFodder/pmdsky-debug",
                                            "href": "https://github.com/UsernameFodder/pmdsky-debug"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/UsernameFodder/pmdsky-debug/blob/master/LICENSE.txt"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "dungeon-eos, SkyTemple's Python dungeon generator"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "SkyTemple contributors"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "GPL-3.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/SkyTemple/dungeon-eos",
                                            "href": "https://github.com/SkyTemple/dungeon-eos"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/SkyTemple/dungeon-eos/blob/main/LICENSE"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Map generation notes"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "End45"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "Not stated"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "Linked from dungeon-mystery's README"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "The same author's "
                        },
                        {
                            "text": "pokemon-dungeoneer",
                            "href": "https://github.com/EpicYoshiMaster/pokemon-dungeoneer"
                        },
                        {
                            "text": " (GPL-3.0), a layout generation and analysis tool built on dungeon-mystery, is thanked as a reference. None of its code is included."
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Libraries the game is built with",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Installed from npm, not copied into this repository. The Version column is written from the installed packages, which the lockfile pins: the major version, or the minor one for a 0.x package (pnpm run generate:notice-versions; the unit suite fails when it no longer matches)."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Angular (@angular/*: core, common, forms, router and the platform packages, plus CDK, Aria and the service worker)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "21"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/angular/angular",
                                            "href": "https://github.com/angular/angular"
                                        },
                                        {
                                            "text": ", "
                                        },
                                        {
                                            "text": "https://github.com/angular/components",
                                            "href": "https://github.com/angular/components"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "NgRx Signals (@ngrx/signals)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "21"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/ngrx/platform",
                                            "href": "https://github.com/ngrx/platform"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "ngx-translate (@ngx-translate/core, @ngx-translate/http-loader)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "16"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/ngx-translate/core",
                                            "href": "https://github.com/ngx-translate/core"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Phaser (phaser)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "4"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/phaserjs/phaser",
                                            "href": "https://github.com/phaserjs/phaser"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "three.js (three)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "0.185"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/mrdoob/three.js",
                                            "href": "https://github.com/mrdoob/three.js"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Draco 3D decoder (Google), the glTF build three.js ships in examples/jsm/libs/draco/gltf/, served by the game at /draco/"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "the copy in three.js"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "Apache-2.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/google/draco",
                                            "href": "https://github.com/google/draco"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/google/draco/blob/main/LICENSE"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Basis Universal transcoder (Binomial LLC), the build three.js ships in examples/jsm/libs/basis/, served by the game at /basis/"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "the copy in three.js"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "Apache-2.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/BinomialLLC/basis_universal",
                                            "href": "https://github.com/BinomialLLC/basis_universal"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Trystero (trystero)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "0.27"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/dmotz/trystero",
                                            "href": "https://github.com/dmotz/trystero"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "RxDB (rxdb)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "17"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "Apache-2.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/pubkey/rxdb",
                                            "href": "https://github.com/pubkey/rxdb"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "RxJS (rxjs)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "7"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "Apache-2.0"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/ReactiveX/rxjs",
                                            "href": "https://github.com/ReactiveX/rxjs"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "@pkmn/data, @pkmn/dex (data from Pokémon Showdown)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "0.10"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/pkmn/ps",
                                            "href": "https://github.com/pkmn/ps"
                                        },
                                        {
                                            "text": ", "
                                        },
                                        {
                                            "text": "https://github.com/smogon/pokemon-showdown",
                                            "href": "https://github.com/smogon/pokemon-showdown"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "@smogon/calc, the damage calculator"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "0.10"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/smogon/damage-calc",
                                            "href": "https://github.com/smogon/damage-calc"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Sentry JavaScript SDK (@sentry/browser)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "10"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/getsentry/sentry-javascript",
                                            "href": "https://github.com/getsentry/sentry-javascript"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Zod (zod), the schema validator under the shared API contracts"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Version",
                                    "value": [
                                        {
                                            "text": "4"
                                        }
                                    ]
                                },
                                {
                                    "label": "License",
                                    "value": [
                                        {
                                            "text": "MIT"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/colinhacks/zod",
                                            "href": "https://github.com/colinhacks/zod"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Apache-2.0 and MIT are both compatible with GPL-3.0. Each package's own license file ships in its npm package."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "The build also compiles in this project's own workspace libraries: @singularity/ngx-ui, @singularity/ngx-utils, @singularity/ngx-auth, @singularity/pmd-contracts, @singularity/auth-contract and @singularity/http-contract, with @singularity/pmd-capture used by the browser tests only. They are developed in the same monorepo as the game and are not published on npm. Where they will be published, and under which license, is to be stated at publication. No license for them is stated here until then."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Tiled ("
                        },
                        {
                            "text": "https://github.com/mapeditor/tiled",
                            "href": "https://github.com/mapeditor/tiled"
                        },
                        {
                            "text": ", GPL; its libraries BSD) is used as an editor for the JSON maps. None of its code is in the game."
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Data and references",
            "blocks": [
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Explorers of Sky guides on "
                                },
                                {
                                    "text": "GameFAQs",
                                    "href": "https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs"
                                },
                                {
                                    "text": ": Stargleam (Recruitment Guide), FatRatKnight / Leeland Eric Kirwan (IQ Skills FAQ, Evolution FAQ), jamescom1 (Move List), OgreGunner / Sean Snyder (Dungeon Pokemon FAQ, Dungeon FAQ, SOS Mail FAQ), ZappedAmpharos (Level Up Stats FAQ), sonictrainer (Wondermail S FAQ), and a learnset compilation built on Altissimo's datamined movepools"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "What the game takes from it",
                                    "value": [
                                        {
                                            "text": "Facts: recruit rates, IQ groups and thresholds, learnsets, evolution methods, PP, spawn tables. The data generators read the guides, and only the resulting tables are committed (*.generated.ts). No wording is taken: the move descriptions (pmd-move-descriptions.ts), IQ-skill effect lines (pmd-iq-effects.ts) and ability descriptions (pmd-ability-effects.ts) are written in this project's own words, and moves and abilities those do not cover use @pkmn's shortDesc (MIT, above)"
                                        }
                                    ]
                                },
                                {
                                    "label": "Terms",
                                    "value": [
                                        {
                                            "text": "The guides are their authors' copyright and are not in this repository. docs/faq/README.md lists them"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "PokéAPI",
                                    "href": "https://github.com/PokeAPI/pokeapi"
                                },
                                {
                                    "text": "'s pokemon_species_names.csv"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "What the game takes from it",
                                    "value": [
                                        {
                                            "text": "Facts: the Spanish and Japanese species names the wiki's \"Where Pokémon live\" search matches. scripts/generate-species-names.ts reads the file at one pinned commit, and only the resulting table is committed (species-names.generated.ts)"
                                        }
                                    ]
                                },
                                {
                                    "label": "Terms",
                                    "value": [
                                        {
                                            "text": "PokéAPI's BSD-style license, © Paul Hallett and PokéAPI contributors. Pokémon names are trademarks of Nintendo"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Art, audio, fonts and game text (not covered by the GPL grant)",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "These are served from "
                        },
                        {
                            "text": "https://assets.tahatime.com/",
                            "href": "https://assets.tahatime.com/"
                        },
                        {
                            "text": ", except for the font. The per-file credit records are in public/asset-attribution/, and docs/asset-attribution.md explains what they do and do not prove."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Pokémon sprites and portraits"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "PMDCollab / SpriteCollab artists: original Chunsoft material plus fan-made sprites, portraits, emotions, forms and recolors. Each variant's artists are in public/asset-attribution/spritecollab.json"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The repository's license is CC BY-NC 4.0 (attribution, non-commercial). Material that originates in the games stays the rights holders'"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/PMDCollab/SpriteCollab",
                                            "href": "https://github.com/PMDCollab/SpriteCollab"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md"
                                        },
                                        {
                                            "text": "), "
                                        },
                                        {
                                            "text": "https://sprites.pmdcollab.org/",
                                            "href": "https://sprites.pmdcollab.org/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Dungeon tiles, particles, items, backgrounds, icons, objects, beams"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "PMD: Origins (PMDO), Audino (audinowho) and contributors, through PMDODump's DumpAsset and RawAsset"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "PMDO's own graphics: credited non-commercial reuse. In "
                                        },
                                        {
                                            "text": "a reply on PMDODump issue 560",
                                            "href": "https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871"
                                        },
                                        {
                                            "text": " (2026-10-14), Audino confirmed that contributors supplied PMDO's graphics for credited reuse in other non-commercial projects. Audino's map graphics and other setpieces are CC BY-NC (no version given). Custom sprites and portraits are CC BY-NC with their artists credited through SpriteCollab (the row above). SilverDeoxys563's trap, storage-box and custom-berry graphics are used under an earlier permission for credited use that Audino reports that artist gave, which is not a Creative Commons license. Game rips are not covered: the reply grants nothing for graphics that come from the original games, and DumpAsset's "
                                        },
                                        {
                                            "text": "credits",
                                            "href": "https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/README.txt"
                                        },
                                        {
                                            "text": " name Chunsoft, Nintendo, Creatures and GAME FREAK for the original resources. No per-file record says which of these images are PMDO's own and which are rips. PMDODump's tooling is MIT (\"Copyright (c) Audino 2021\"); "
                                        },
                                        {
                                            "text": "RawAsset",
                                            "href": "https://github.com/PMDCollab/RawAsset"
                                        },
                                        {
                                            "text": ", where these categories come from, has no license file. docs/asset-attribution.md has the full record"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://github.com/audinowho/PMDODump",
                                            "href": "https://github.com/audinowho/PMDODump"
                                        },
                                        {
                                            "text": " ("
                                        },
                                        {
                                            "text": "license",
                                            "href": "https://github.com/audinowho/PMDODump/blob/master/LICENSE"
                                        },
                                        {
                                            "text": ")"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Lookalike item icons (item/Berry_Oren.None.png, Gummi_Wander.None.png, Medicine_Mix.None.png, Rock_Gone.None.png, Rock_Gravely.None.png, Seed_Dough.None.png, Seed_Reviser.None.png, Seed_Slip.None.png, Seed_Via.None.png)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "painnodanna, a player, who drew them as subtly different copies of the items the lookalikes imitate and posted them to the game's Discord on 2026-12-16"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "Contributed for use in this game, after the owner said contributed sprites would be added. No license beyond that was stated. The item sprites they imitate keep the terms of the PMDO row above"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "docs/art/lookalikes/README.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Life Seed's item icon (item/Seed_Life.None.png)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "A recolor of PMDO's blue seed, made for this game on 2026-12-24 with a script that swaps its five colors"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The seed sprite it recolors keeps the terms of the PMDO row above"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "docs/art/orders/2026-12-04-berry-seed-icons.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Zone paintings (feature/zone/*.png: 58 friend areas and 11 boss arenas)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Scene captures of Pokémon Mystery Dungeon: Red/Blue Rescue Team (Nintendo, Spike Chunsoft, The Pokémon Company), taken from the "
                                        },
                                        {
                                            "text": "Rescue Team Friend Areas album",
                                            "href": "https://imgur.com/a/hAVkJ"
                                        },
                                        {
                                            "text": "; each file's imgur id is the source field of feature/zone/manifest.json. The capturer is not identified"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The original game's rights holders. No license: the same status as the PMDO world art above, open under the release-blockers ticket #2026"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "feature/zone/manifest.json; docs/reference/zone-paintings/README.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Music and jingles from Red/Blue Rescue Team, Explorers of Sky and Rescue Team DX, including the title menu's and the personality quiz's themes"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Composers named in the files' own tags: Arata Iiyoshi, Atsuhiro Ishizuna, Hideki Sakamoto, Keisuke Ito, Ken-ichi Saito, Yoshihiro Maeda. Album artist: The Pokémon Company. Encoder tag: Rat +_+"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The original games' rights holders. No license"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/audio.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Menu and fanfare sound effects (sound/menu/, sound/fanfare/Item.ogg, NewArea.ogg), the menu cursor and the menu border"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Byte-identical to files in PMDO's DumpAsset (the border is a crop of one, pixel-identical)"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The cursor and the border are graphics, under the PMDO row above. Audino's reply covers graphics only, so no reuse license is established for the sound effects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/manual.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "District paintings (feature/district/, except the café facade)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Rendered from PMDO's ground maps (DumpAsset Data/Ground)"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "As the PMDO row above: CC BY-NC where the map graphics are PMDO's own, and nothing for any part that is a game rip"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/manual.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Title paintings (feature/main-menu/1.png to 6.png), also seen in the title film"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Rescue Team DX's main-menu artwork, identified by what they show: the official site uses five of the six as \"Main Menu art\". Which copy was downloaded is not recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The original games' rights holders. No license"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/manual.json, "
                                        },
                                        {
                                            "text": "the official site's record",
                                            "href": "https://mysterydungeonwiki.com/wiki/Meta:Rescue_Team_DX_Official_Website_%28TPCi%29"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Sentry Duty's footprint cards (feature/sentry-duty/footprints/*.png: 42 prints)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "The main series' footprint art: 36 from Brilliant Diamond / Shining Pearl and 6 from the Generation V games, © Nintendo / Creatures Inc. / GAME FREAK inc., taken from each species' Bulbagarden Archives file page and recolored to one brown on a transparent card"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The original games' rights holders. No license; shipped with credit by the owner's decision (2026-12-20)"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/manual.json (one row per file, with its file page)"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Town square painting (feature/hub-world/5327.png), also seen in the title film"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Pokémon Square from Red Rescue Team, ripped by Mario's fan for The Spriters Resource. Ours is a pixel-identical crop of that sheet"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "The original games' rights holders. No license"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://www.spriters-resource.com/game_boy_advance/pokemonmysterydungeonredrescueteam/asset/5327/",
                                            "href": "https://www.spriters-resource.com/game_boy_advance/pokemonmysterydungeonredrescueteam/asset/5327/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Stadium Rave (sound/custom/stadium-rave.mp3), the Stadium's song"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "\"Stadium Rave A\" by Mark Governor, a production-library cue from APM Music (the one heard in SpongeBob SquarePants). Identified by matching the recording; the served file carries no tags"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "APM Music's library license, which this project does not hold. No license"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/manual.json, "
                                        },
                                        {
                                            "text": "https://archive.org/details/tvtunes_19937",
                                            "href": "https://archive.org/details/tvtunes_19937"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Wayfarer's Rest (sound/custom/wayfarers-rest.mp3), the base camp's music by day"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Olde World Melodies. Changed for this game: cut from a longer recording and made louder"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "Used with credit by the owner's decision (2026-12-26). No license is recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/audio.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Realm of Sovereign Grimoire (sound/custom/realm-of-sovereign-grimoire.mp3), the music at night"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "kamikazeC300. Changed for this game: trimmed at both ends, made louder, and cut to loop"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "Used with credit by the owner's decision (2026-12-26). No license is recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "public/asset-attribution/audio.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "“Pokemon Mystery Dungeon” font (public/fonts/pokemon-mystery-dungeon/pokemon-mystery-dungeon.otf), the game's main face"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "cheezonpeaz41, 2011, made with FontStruct. Modified: a \" glyph added (CHANGES.txt)"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "CC BY-SA 3.0; the archive's license.txt and readme.txt ship beside it"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://fontstruct.com/fontstructions/show/524357",
                                            "href": "https://fontstruct.com/fontstructions/show/524357"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Pixel Operator font (public/fonts/PixelOperator.ttf), the fallback for glyphs the main face lacks"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "Jayvee Enaguas (HarvettFox96), 2009–2018; version 2018.10.04-1"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "CC0 1.0 Universal; full text in public/fonts/LICENSE.txt"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source",
                                    "value": [
                                        {
                                            "text": "https://www.dafont.com/pixel-operator.font",
                                            "href": "https://www.dafont.com/pixel-operator.font"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Pokémon species, move, item and place names"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Author",
                                    "value": [
                                        {
                                            "text": "The original games' rights holders"
                                        }
                                    ]
                                },
                                {
                                    "label": "License or terms",
                                    "value": [
                                        {
                                            "text": "Trademarks and game text, used for a non-commercial fan work"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "PMD: Origins' engine code (RogueEssence, "
                        },
                        {
                            "text": "https://github.com/RogueCollab/RogueEssence",
                            "href": "https://github.com/RogueCollab/RogueEssence"
                        },
                        {
                            "text": ") and its game code (PMDC, "
                        },
                        {
                            "text": "https://github.com/PMDCollab/PMDC",
                            "href": "https://github.com/PMDCollab/PMDC"
                        },
                        {
                            "text": ") are both MIT. This game uses neither: it reuses PMDO's assets only."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "The guardian confrontation in the Bidoof boss cutscene follows the beats of \"Pokemon Mystery Dungeon Bosses in a Nutshell\" by PMD Gang ("
                        },
                        {
                            "text": "https://www.youtube.com/watch?v=5u6M-d2MBjM",
                            "href": "https://www.youtube.com/watch?v=5u6M-d2MBjM"
                        },
                        {
                            "text": "). The lines are this game's own (story.guardian.*). The scene's idea is credited to its author."
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Generated art",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Some of the game's art was made for this project with AI image generators. It is listed here so nobody takes it for hand-drawn work, or for PMDO's. Where a generator was given PMDO objects as style references, those objects keep the terms in the table above."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "PixelLab ("
                        },
                        {
                            "text": "https://pixellab.ai",
                            "href": "https://pixellab.ai"
                        },
                        {
                            "text": ") is an AI pixel-art generator. Its "
                        },
                        {
                            "text": "terms of service",
                            "href": "https://pixellab.ai/termsofservice"
                        },
                        {
                            "text": " (last updated 2025-11-23) give its output to whoever made it and ask for no credit. §1.3: \"You own the copyrights to your creations, permitting usage for both commercial and non-commercial purposes with no need for permission.\" §3.3: \"You retain ownership of any content you create using PixelLab. You are free to use, modify, and distribute the outputs from our tools for any purpose, except for training other models without our explicit permission.\" The terms draw no line between free and subscription output. §4 binds every use to the use restrictions of the "
                        },
                        {
                            "text": "Open RAIL-M license",
                            "href": "https://github.com/CompVis/stable-diffusion/blob/main/LICENSE"
                        },
                        {
                            "text": ". The credit here is given anyway."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Furniture: the 2026-10-04 collection (fifteen themed sets, extras and large pieces), its second batch, the crafted pieces and the long rug"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "154"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/ on the CDN, listed in src/app/shared/config/furniture-registry.ts"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture that used to draw a labeled square (aquarium, bed, bookshelf, lamps, paintings, window and 24 more)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "30"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Crafting stations (workbench, anvil, spinning wheel, loom, sewing machine, potter's wheel, tool rack)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "7"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Landing's island, ruins, palms and beach grass (2026-12-30)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, cleaned by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1 sheet"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/landing/v2/sprites.png, beside art from other sources (docs/asset-attribution.md)"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Starter tents, one per starter species"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "16"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Tent_*"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Crafting v2 furniture (2026-11-18): stone statues, rank trophies and guild and dungeon decorations"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "33"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/ on the CDN, listed in docs/art/orders/2026-11-18-crafting-art-order.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Turnaround sheets for the 3D home walk"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, from each piece's own 2D sheet"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "22"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Turn2_*, Turn4_*, Turn8_*"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Wardrobe accessories (hats, glasses, scarves and more)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, redrawn as pixel rows in the game's code"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "59"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "src/app/shared/lib/wardrobe/, from docs/art/wardrobe-src/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Item icons: crafting materials and tools, mega stones, evolution items, TM discs, café dishes"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "136"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/ on the CDN"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Rank badges, Normal to Master"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "6"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/Rank_Badge_*"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Item icons for crafting v2 (2026-11-18): stone, paper and dye, the meal box, berry snack, three drinks and three throwables"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "11"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/ on the CDN"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Flower stage strips (2026-11-18): a base strip and a petal strip for each of the seventeen flowers, seed to wilted"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "34"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Flower_* on the CDN, listed in docs/art/orders/2026-11-18-flower-art-order.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Item icons for flowers v2 (2026-11-18): ten picked blooms, compost, lucky clover, a honey jar, the copper and gold watering cans and a seed bag"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "16"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/ on the CDN"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Flower craft pieces (2026-11-18): a bouquet in a vase and a wrapped one, a flower wreath and a ribbon wreath, and a weed patch with a clover in it"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "5"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/ on the CDN, listed in docs/art/orders/2026-11-18-flower-craft-art.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Item icons for the flower crafts (2026-11-18): the bouquet, the flower wreath and the lucky charm"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "3"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/ on the CDN"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Item icons for five berries (2026-12-07): Pecha, Cheri, Chesto, Rawst and Aspear, which PMDO draws no sprite for"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled after PMDO's Oran Berry"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "5"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "item/Berry_Pecha, Berry_Cheri, Berry_Chesto, Berry_Rawst, Berry_Aspear on the CDN, listed in docs/art/orders/2026-12-04-berry-seed-icons.md"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture for the Hearthside Kitchen set (2026-11-24): a chimney hood, a sink, counter modules, a work table, cupboards, shelves, a pot rack, a chair, a lamp, a rag rug, a cutting board and a crock set"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "14"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Hearth_* on the CDN, listed in docs/art/furniture-sets-2026-11/art-order/hearth.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture for the Brookstone Washroom set (2026-11-24): a tub screen, a water heater, a stone stool, a linen cupboard, a bench, a wall shelf, a frosted window, a sconce, a bath mat and a soap dish"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "10"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Brook_* on the CDN, listed in docs/art/furniture-sets-2026-11/art-order/brook.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture for the Chartroom Study set (2026-11-24): a captain's chair, a map table, a map chest, a corner bookcase, a ship's lantern, a compass rug, a spyglass and an inkstand"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model (the set board's crop for the flat compass rug); some pieces finished by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "8"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Chart_* on the CDN, listed in docs/art/furniture-sets-2026-11/art-order/chart.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture for the Snug Burrow set (2026-11-24): a nightstand, a foot bench, a headboard shelf, a peg rail, a chair, a quilted cushion, a wall sconce, curtains, a bedside clock and a book stack"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model; some pieces finished by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "10"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Burrow_* on the CDN, listed in docs/art/furniture-sets-2026-11/art-order/burrow.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Furniture for the Emberglow Parlor set (2026-11-24): a chimney breast, a log hoop, a side table, a tufted cushion, a piano bench, a floor lamp, a candle sconce, drapes and photo frames"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, styled from PMDO objects and drawn over a render of each piece's own Tripo3D model (the set board's crop for the flat drapes); some pieces finished by hand"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "9"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/Ember_* on the CDN, listed in docs/art/furniture-sets-2026-11/art-order/ember.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Spinda's Café furniture, kitchen stations and stove"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "An AI image generator, recorded only as \"imagegen\" (the prompts were written for Retro Diffusion's RD Plus). The model is not recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "21"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "objects/, sources in docs/reference/restaurant-art/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Spinda's Café facade"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Generated by the project's operator. The tool is not recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/district/restaurant-facade.png"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Spinda's Café room and HUD (the 2026-11-06 set): tables, stools, the chopping board, plates, pan, bin, drying rack, Shuckle juice press, call bell, radio, window, menu board, potted plant, rug, Spinda's emblem, the café's front, the dialog panel and the menu buttons"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, with the Guild Grounds painting as the style reference. The rest of the café's art (counters, floors, walls, stove, crates, HUD icons) has no generator recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "18"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/cafe/v1/ (cafe-art.png, facade.png, ui/), carried into feature/cafe/v2/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Spinda's Café timed food: the steak and the hotcakes at five doneness stages each"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, with the Guild Grounds painting as the style reference"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "10"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/cafe/v2/cafe-art.png (the food_* frames)"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Marowak's Colosseum building"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, with the Guild Grounds' own buildings as the style reference"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/district/colosseum-facade.png"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Pokémon Square at native density (a dev-mode preview, not the square everyone walks on) and its animated lamp posts and flower beds"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab Pro Flash, painting tile by tile over an enlargement of the Red Rescue Team square above, so the layout and landmarks stay the original game's; the lamp and flowers with PixelLab's object and animation tools. Its cloud shadows are drawn by a script"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "2 + 2"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/hub-world/square-v2.png, square-v2-above.png, feature/hub-world/decor/"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The world map's moving sea (2026-12-22): seven of the strip's eight frames; the first is the map painting's own water"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, animated from the map's own painting, then cut to the water and put back on the painting's colors by a script"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/world-map/sea.png"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The world map's \"you are here\" arrow (2026-12-22)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "PixelLab, with its light rim and its second frame added by a script"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "feature/world-map/marker-party.png"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The tab icon's Psyduck image, which every tab and app icon is cut from"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Made by the project's owner with an AI image tool, as the owner recalls. The tool and the date are not recorded"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "scripts/assets/favicon-source.png in this repository, under \"Third-party material in this repository\" below"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Tripo3D ("
                        },
                        {
                            "text": "https://www.tripo3d.ai",
                            "href": "https://www.tripo3d.ai"
                        },
                        {
                            "text": ") is an AI 3D-model generator. Each model below was made for this project by its operator: a picture of the piece redrawn with Tripo's image tool, then turned into a model, then cut down to three sizes for the video settings. Mudkip's tent keeps its sprite's PixelLab credit above, and Mudkip's design is The Pokémon Company's."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "The Forest camp's house, well, stump table, barrel and campfire ring (the camp's 3D vertical slice)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, redrawn from the owner's camp concept paintings"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "5"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/ on the CDN, listed in src/app/shared/config/model-registry.ts"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Mudkip's starter tent"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, redrawn from its own PixelLab sprite in the concept paintings' style"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "1"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/house_tent_mudkip.*.glb"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The flowers (2026-11-18): the seed mound and the sprout every flower shares, and one bloom for each of the seventeen flowers"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each flower's own PixelLab stage strips"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "19"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/flower_*.glb, listed in src/app/shared/config/model-registry.ts"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Hearthside Kitchen set's furniture (2026-11-24): every new piece but the rag rug"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "13"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/hearth_*.glb, listed in src/app/shared/config/model-registry.ts; task ids in docs/art/furniture-sets-2026-11/art-order/provenance/hearth.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Brookstone Washroom set's furniture (2026-11-24): every new piece but the frosted window and the bath mat"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "8"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/brook_*.glb, listed in src/app/shared/config/model-registry.ts; task ids in docs/art/furniture-sets-2026-11/art-order/provenance/brook.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Chartroom Study set's furniture (2026-11-24): every new piece but the compass rug"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "7"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/chart_*.glb, listed in src/app/shared/config/model-registry.ts; task ids in docs/art/furniture-sets-2026-11/art-order/provenance/chart.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Snug Burrow set's furniture (2026-11-24): every new piece but the curtains"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "9"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/burrow_*.glb, listed in src/app/shared/config/model-registry.ts; task ids in docs/art/furniture-sets-2026-11/art-order/provenance/burrow.json"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The Emberglow Parlor set's furniture (2026-11-24): every new piece but the drapes"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "Tripo3D, from each piece's art-order prompt, its colors then baked to the set's palette"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "8"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "models/ember_*.glb, listed in src/app/shared/config/model-registry.ts; task ids in docs/art/furniture-sets-2026-11/art-order/provenance/ember.json"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Generated music",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Two of the game's tracks were made for this project with an AI music generator rather than taken from a game's soundtrack. They are listed here so nobody takes them for a rip. ElevenLabs ("
                        },
                        {
                            "text": "https://elevenlabs.io",
                            "href": "https://elevenlabs.io"
                        },
                        {
                            "text": ") made them, on the project owner's own subscription. The owner picked them on 2026-11-29 and leveled them to the rest of the library's loudness before the upload."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Night Town (a calm music-box night theme) and Sacred Shrine (a slow, reverent shrine theme)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Made with",
                                    "value": [
                                        {
                                            "text": "ElevenLabs, by the project's owner"
                                        }
                                    ]
                                },
                                {
                                    "label": "Pieces",
                                    "value": [
                                        {
                                            "text": "2"
                                        }
                                    ]
                                },
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "sound/original/ on the CDN, listed in src/app/shared/config/music-registry.ts"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Third-party material in this repository",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Everything below is committed in this repository and is not covered by the GPL grant. The two fonts are in the table above, with their licenses beside them."
                        }
                    ]
                },
                {
                    "kind": "entries",
                    "entries": [
                        {
                            "work": [
                                {
                                    "text": "Captures of this game (handoffs, reviews, art evidence)"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "Folders under docs/"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source and terms",
                                    "value": [
                                        {
                                            "text": "Captures of this game, showing the art above. Each piece of art shown keeps its own terms"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "The tab icon and logo mark: the favicons, the Apple touch icon, the Android icons, the 32×32 tile they are all cut from, and the Psyduck image the tile's face is cropped from"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "public/favicon.ico, public/favicon-*.png, public/apple-touch-icon.png, public/android-chrome-*.png, scripts/assets/favicon-tile.png, scripts/assets/favicon-source.png, docs/favicon/"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source and terms",
                                    "value": [
                                        {
                                            "text": "An image the project's owner made with an AI image tool, as the owner recalls; the tool and the date are not recorded (it is in the \"Generated art\" table above). Cropped and set on a teal tile with a gold rim by scripts/generate-favicons.sh. No third-party artist. It depicts Psyduck, a Pokémon character whose rights belong to Nintendo, Creatures and GAME FREAK, like the other Pokémon in the game"
                                        }
                                    ]
                                }
                            ]
                        },
                        {
                            "work": [
                                {
                                    "text": "Twitch's Glitch logo, on the Sign in with Twitch button"
                                }
                            ],
                            "fields": [
                                {
                                    "label": "Where it is",
                                    "value": [
                                        {
                                            "text": "public/twitch-glitch-white.svg"
                                        }
                                    ]
                                },
                                {
                                    "label": "Source and terms",
                                    "value": [
                                        {
                                            "text": "A trademark of Twitch Interactive, Inc., used only to label that button. Twitch's brand guidelines ("
                                        },
                                        {
                                            "text": "https://brand.twitch.com",
                                            "href": "https://brand.twitch.com"
                                        },
                                        {
                                            "text": ") govern its use"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        {
            "heading": "Explorers of Sky map backgrounds",
            "blocks": [
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Native map renders from Pokémon Mystery Dungeon: Explorers of Sky retain the original game and artwork rights of Nintendo, The Pokémon Company, GAME FREAK, Creatures and Chunsoft. Hosting or uploading a render does not establish original art authorship or a redistribution license."
                        }
                    ]
                },
                {
                    "kind": "text",
                    "text": [
                        {
                            "text": "Source host: "
                        },
                        {
                            "text": "Project Pokémon",
                            "href": "https://projectpokemon.org/home/gallery/album/878-map-backgrounds/"
                        },
                        {
                            "text": ". The "
                        },
                        {
                            "text": "APNG album",
                            "href": "https://projectpokemon.org/home/gallery/album/879-animated-map-backgrounds/"
                        },
                        {
                            "text": " credits uploader evandixon and ripper MegaMinerd. The "
                        },
                        {
                            "text": "GIF album",
                            "href": "https://projectpokemon.org/home/gallery/album/908-animated-map-backgrounds-gif/"
                        },
                        {
                            "text": " credits uploader Parakoopa and warns that animation speed may differ from the game. No original artist or GIF ripper is inferred. The still album was inaccessible when checked on 2026-10-14; its provenance follows the operator-verified catalog. Per-source filenames, byte hashes, observed item links and export delays are recorded in the staged zone manifest (docs/reference/explorers-backgrounds/staging/feature/zone/manifest.json), and the album evidence in docs/reference/explorers-backgrounds/gallery-evidence.json. The renders themselves are not in this repository; the game loads them from its CDN."
                        }
                    ]
                }
            ]
        }
    ],
    "spriteArtists": {
        "names": [
            "0palite",
            "3Monika4",
            "3P1C",
            "<ElGian>",
            "<SKREE>",
            "A_Lettuce",
            "Adrian",
            "Ajifer",
            "AlexGroeger",
            "AllPatchedUp",
            "Angels-Snack",
            "anomalocaris",
            "Anon",
            "Anonymous",
            "Ariakyu",
            "Audino",
            "avalancheman",
            "Avery",
            "Aviivix",
            "Axcel",
            "Azifel",
            "baronessfaron",
            "Blanca",
            "Blanky",
            "Bluetails_the_Buizel",
            "brookriver",
            "bwappi",
            "C_Pariah",
            "Caitemis",
            "CamusZekeSirius",
            "CeleryGuy",
            "Chesyon",
            "Chi",
            "chikorene",
            "chime",
            "CHUNSOFT",
            "CinderedPhoenix",
            "Cloudy",
            "Cocosquid.",
            "Coksi",
            "cosmosully",
            "cyboy_bit",
            "Darkrai",
            "Dasawkem",
            "DasK",
            "DavKriz",
            "Deeshura",
            "Dejais",
            "Deleca7755",
            "deltaflare",
            "DeltaL",
            "Deltex12",
            "distress",
            "dmDash",
            "drawsstuff",
            "EeveeandVulpix2000",
            "El_Pangoro_Parse",
            "electronvolt",
            "Eliza",
            "Emboarger",
            "Emmuffin",
            "estelstarlight",
            "EzerArt",
            "Fable",
            "FalafelPorpoise",
            "Fearless-Quit",
            "Felis-Licht",
            "felis_licht",
            "FerMrack",
            "Fingernails",
            "FissionCube",
            "fledermaus",
            "FlowerSnek",
            "Fresco",
            "FrivolousAqua",
            "Frostdrop1",
            "frostibirb",
            "Garbage",
            "Gayschlatt",
            "Gelius",
            "GenarftheUnfunny",
            "Ginnie",
            "Giru",
            "Grimlin",
            "gromchurch",
            "Gust",
            "GustavoMusinTG",
            "Hanbei",
            "Hemlock",
            "HopeBurnsBright2008",
            "Ichor",
            "Inv3rse",
            "jackolanternjackalope",
            "Jarleypeño",
            "jelEmerald",
            "Jelly",
            "JemDragons",
            "JFain",
            "Jhony-Rex",
            "Johanne2",
            "JuanmaSG",
            "JustAGunk",
            "Katach314",
            "Kawaiitron",
            "KCN015",
            "Keldaan",
            "Kevin",
            "Kevin0itachi",
            "LazerBlitz",
            "leafia_barrett",
            "LegendaryPhoenix",
            "Leif",
            "LightBlueBlaze",
            "Limomon",
            "lokatts",
            "lovefulpup",
            "Lovi",
            "LT",
            "Luca",
            "LuchuIsASquirrel",
            "lumiscosity",
            "Luna-Alex",
            "Magu",
            "Maruvert",
            "MeepTheMareep02",
            "Meganai",
            "metalbear",
            "Michael12",
            "Miju",
            "MilesFarber",
            "Mitsubachi",
            "mixy:3",
            "Mojo",
            "Mond",
            "MonochromeKirby",
            "Moo",
            "Mooncaller",
            "mosscoated",
            "Mr_L",
            "mucrush",
            "Murpi",
            "nataniel-sama",
            "Neat_Neato",
            "NeonCityRain",
            "NeroIntruder",
            "NickOnimura",
            "NikolaP",
            "Noivern",
            "NOLASMOR",
            "Noo",
            "Novie",
            "Okami",
            "Orange",
            "Pencil",
            "PhillipsYoung",
            "pi3.14",
            "Pink_no_tori",
            "PinkKecleon",
            "PixlHoopa",
            "Pokejavi.",
            "Pokenoice",
            "PoliteHoppip",
            "powercristal",
            "Prismatic",
            "programmedsleepstate",
            "RacieB",
            "radpeepo",
            "RaoKurai",
            "Ray2064",
            "Reimu\\_needs\\_$$$",
            "RelicCipher",
            "Reppamon",
            "rhys",
            "RibbonDove",
            "Richelieu",
            "Riodise",
            "RoyalRust",
            "Rudy",
            "Rustnuttie",
            "Sceptile",
            "Scizivire",
            "Semilia",
            "SethY",
            "Shadowcrafts",
            "Sharpen",
            "shimx",
            "Shitpost_Sunkern",
            "ShyStarryRain",
            "SilverDeoxys563",
            "silverfox88",
            "SingingMudkip",
            "SirViolet",
            "SkeleJ64",
            "skygummi",
            "Smalusion",
            "smartini",
            "Smingle",
            "snarbs",
            "Sonikku_A",
            "Soulja",
            "SpectrumStars",
            "Spikey-Valentine",
            "stressparticles",
            "Sugi",
            "Sunny",
            "SuperFabbioGuy",
            "Tacocoa",
            "Tainted#3886",
            "TawnySoup",
            "teddg",
            "Top_Kec",
            "Uni",
            "Vendily",
            "VersuS/CelestialDrago",
            "Vex",
            "VOID",
            "Vynnyal",
            "Waffluffe",
            "XModxGodX",
            "Xrit63",
            "XxWindpawxX",
            "Yari",
            "YoukaiMinori",
            "ZacianSword",
            "ZoroarkDX",
            "ZoZoBab",
            "◥θ┴θ◤"
        ],
        "unnamed": 26
    },
    "assetRoles": [
        {
            "role": "album artist",
            "names": [
                "The Pokémon Company"
            ]
        },
        {
            "role": "artist",
            "names": [
                "Arata Iiyoshi",
                "Atsuhiro Ishizuna",
                "Hideki Sakamoto",
                "Keisuke Ito",
                "Ken-ichi Saito",
                "painnodanna",
                "Yoshihiro Maeda"
            ]
        },
        {
            "role": "composer",
            "names": [
                "Arata Iiyoshi",
                "Atsuhiro Ishizuna",
                "Hideki Sakamoto",
                "kamikazeC300",
                "Keisuke Ito",
                "Ken-ichi Saito",
                "Mark Governor",
                "Olde World Melodies",
                "Yoshihiro Maeda"
            ]
        },
        {
            "role": "encoder",
            "names": [
                "Rat +_+"
            ]
        },
        {
            "role": "publisher",
            "names": [
                "APM Music"
            ]
        },
        {
            "role": "ripper",
            "names": [
                "Mario's fan",
                "MegaMinerd"
            ]
        },
        {
            "role": "sound designer",
            "names": [
                "amholma"
            ]
        },
        {
            "role": "source host",
            "names": [
                "Project Pokémon"
            ]
        },
        {
            "role": "uploader",
            "names": [
                "evandixon",
                "Parakoopa"
            ]
        }
    ]
};
