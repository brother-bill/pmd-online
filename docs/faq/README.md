# Explorers of Sky reference guides (not in the repository)

> **Looking for the player FAQ?** It is in the game's wiki: `/wiki#questions`
> ("Questions new players ask", `src/app/features/wiki/wiki.content.ts`).
> This folder is for maintainers: the community guides the data generators
> read, which the repository cannot carry.

The game's Explorers of Sky data (recruit rates, IQ skills, learnsets,
evolutions, move PP and descriptions, per-floor spawns) was first transcribed
from community guides. Those guides are their authors' copyrighted writing.
Several limit where they may be republished, and one forbids any
reproduction. So the repository does not carry them. This folder is
gitignored apart from this README.

The **generated tables are committed**, so you can build, test and play
without any of these files. You need them only to re-run a generator:

1. Get your own copy of a guide from its source below.
2. Save it here under the file name in the first column, or set
   `PMD_FAQ_DIR` to the folder that holds it.
3. Run the generator, for example `pnpm run generate:recruit-data`.

`scripts/faq-source.ts` resolves the files. A generator stops with a message
naming the missing file if it cannot find one. Code comments and design docs
still cite these files as `docs/faq/<file>`, sometimes with a line number.
Those citations point to your local copy of the guide listed below.

Guides are on GameFAQs'
[Explorers of Sky guide index](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs)
unless noted otherwise. Authors are named as each guide names itself.
Their contact details are left out on purpose.

| File | Guide | Author | Read by |
|---|---|---|---|
| `recruitment.txt` | Recruitment Guide (DS), v2.03 | Stargleam | `generate:recruit-data` |
| `iq skill.txt` | [IQ Skills FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/58391), v1.27 | FatRatKnight (Leeland Eric Kirwan) | `generate:iq-data` |
| `evolution.txt` | Evolution FAQ, v1.08 | FatRatKnight (Leeland Eric Kirwan) | `generate:evolution-data` |
| `learnset-guide.txt` | Pokémon Learnsets / Movepools. It credits the datamined movepools to Altissimo and the move data to the PMD community | Not named in the copy | `generate:learnset-data` |
| `movelist.txt` | Move List (DS), v1.0 | jamescom1 | `generate:move-data` (the J–R descriptions) |
| `pmd-eos-moves.raw.txt` | An Explorers of Sky move and ability reference, pasted by hand from a web page | Source page not recorded | `generate:move-data` |
| `dungeon-pokemon.txt` | Dungeon Pokemon FAQ, v1.2 | OgreGunner (Sean Snyder) | `generate:spawn-tables` |

These ones are cited in design notes and comments. No generator reads them:

| File | Guide | Author |
|---|---|---|
| `dungeon.txt` | Dungeon FAQ, v1.085 | OgreGunner (Sean Snyder) |
| `sos.txt` | SOS Mail FAQ, v1.07 | OgreGunner (Sean Snyder) |
| `level-up-stats.txt` | Level Up Stats FAQ, v1.01a | ZappedAmpharos |
| `wondermail.txt` | Wondermail S FAQ | sonictrainer |

What the game keeps from them is facts: numbers, rates, tables and which
Pokémon learns what. The guides' wording is not kept. The one exception is
the move descriptions in `pmd-move-data.generated.ts`. They read as
the original game's own move text, quoted by the pasted reference.
`THIRD_PARTY_NOTICES.md` lists them under the original games' rights
holders. The in-game wiki credits the guide authors under
*Credits & asset sources*.
