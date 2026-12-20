# Explorers of Sky reference guides (not in the repository)

> **Looking for the player FAQ?** It is in the game's wiki: `/wiki#questions`
> ("Questions new players ask", `src/app/features/wiki/wiki.content.ts`).
> This folder is for maintainers: the community guides the data generators
> read, which the repository cannot carry.

The game's Explorers of Sky data (recruit rates, IQ skills, learnsets,
evolutions, move PP, per-floor spawns) was first transcribed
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

A linked title opens that guide on GameFAQs. Where no direct page could be
confirmed (jamescom1's Move List and sonictrainer's Wondermail S FAQ), find it
by title and author on the index. Each guide's own legal section says how it
may be used. Several allow personal use only, and FatRatKnight's guides may not be
reproduced anywhere. So link to them; don't mirror them.

| File | Guide | Author | Read by |
|---|---|---|---|
| `recruitment.txt` | [Recruitment Guide (DS)](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/79065), v2.03 | Stargleam | `generate:recruit-data` |
| `iq skill.txt` | [IQ Skills FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/58391), v1.27 | FatRatKnight (Leeland Eric Kirwan) | `generate:iq-data` |
| `evolution.txt` | [Evolution FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/59252), v1.08 | FatRatKnight (Leeland Eric Kirwan) | `generate:evolution-data` |
| `pmd-eos-moves.raw.txt` | An Explorers of Sky move and ability reference, pasted by hand from a web page | Source page not recorded | `generate:move-data` |
| `dungeon-pokemon.txt` | [Dungeon Pokemon FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/58067), v1.2 | OgreGunner (Sean Snyder) | `generate:spawn-tables` |
| `eos-egg-moves.csv` | [PMD Info Spreadsheet](https://docs.google.com/spreadsheets/d/18utO_lCpWQ7iXY9wpbtxXpgmzebEI2IRjADp6IrUKZ0), tab "[EoX] Eggs/Egg Moves", saved as CSV (File → Download → CSV with that tab open, or the sheet's `export?format=csv&gid=199542627` link). Explorers of Sky's egg-move list per species. The generator's other source, the owner's list for newer species, is committed (`docs/audit/egg-move-list-source.txt`) | ShinxHijinx | `generate:egg-moves` (doc 91 §5.1) |
| `eos-exclusive-items.wiki.json` | The Mystery Dungeon Wiki's Explorers of Sky exclusive item pages (category "Explorers of Sky Exclusive Items"), as wikitext. Not a guide: `pnpm run fetch:exclusive-items` downloads it | Mystery Dungeon Wiki contributors | `generate:exclusive-items` (doc 88 §2) |
| `eos-item_p.bin` | Explorers of Sky's item table, `BALANCE/item_p.bin` (US), as carried by the [pret/pmd-sky](https://github.com/pret/pmd-sky) decompilation at commit `0952645` (`files/language-specific/US/BALANCE/item_p.bin`; sha256 `232448b2…4e584012`, which the generator checks). Not a guide: binary game data, read for each exclusive item's sprite and palette ids | Nintendo / Chunsoft (via pret/pmd-sky) | `generate:exclusive-item-art` (doc 88 §8 EX-7) |

These ones are cited in design notes and comments. No generator reads them:

| File | Guide | Author |
|---|---|---|
| `dungeon.txt` | [Dungeon FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/58190), v1.085 (v1.09 is current) | OgreGunner (Sean Snyder) |
| `sos.txt` | [SOS Mail FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/58604), v1.07 | OgreGunner (Sean Snyder) |
| `level-up-stats.txt` | [Level Up Stats FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/77718), v1.01a | ZappedAmpharos |
| `wondermail.txt` | Wondermail S FAQ | sonictrainer |
| `movelist.txt` | Move List (DS), v1.0 | jamescom1 |

What the game keeps from them is facts: numbers, rates, tables and which
Pokémon learns what. The guides' wording is not kept, and neither is the
game's own text that some of them quote. The generators read past the
prose: the move descriptions (`pmd-move-descriptions.ts`), the IQ-skill
effect lines (`pmd-iq-effects.ts`) and the ability descriptions
(`pmd-ability-effects.ts`) are hand-written in this project's words, so a
new one is written fresh, never pasted. The in-game wiki credits the guide authors under
*Credits & asset sources*.
