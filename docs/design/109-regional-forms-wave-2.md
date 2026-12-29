# 109. Galarian, Hisuian and Paldean Pokémon in the wild

_Provenance: **a plan, waiting for the owner's yes to the table in §2.**
Written by an automated job (fleet job 12374, 2026-12-29). The idea was
approved by the owner on 2026-12-26 (decision page w398). On 2026-12-29 the
owner asked for the plan now, how much it affects the game, and whether it is
simple enough for the next release. No game code is written. The code was read
at pmd-online `99c56f872` and pmd-shared `54ca305`, and the art was checked on
the live asset host on 2026-12-29._

## §1 The answer

**Yes, it is small enough for the next release: 25 of the 26, all at once.**
Galarian Stunfisk waits, because nobody has drawn its sprite.

- **Two conditions.** The server is deployed before the game, and the game is
  deployed on a **Sunday evening, New York time**. On any other day the Weekly
  Trial is closed to updated players until the next Monday (§4).
- **What players notice:** 25 of the 104 dungeons each get one new Pokémon.
  There, about 1 in 25 wild Pokémon is a new first stage, or 1 in 50 a new
  evolved form. Over the whole game it is under 1 in 100.
- **Difficulty barely moves.** The average strength of a changed dungeon moves
  by 5 base stat points at most, out of about 400. Nothing changes in the
  first ten dungeons.
- **Nothing is taken out.** Every Pokémon that lives in these dungeons stays.
- **Saves are safe.** No save change, no new server route, no database change.
- **What can go first:** six abilities that are not built yet (§3.2). That work
  moves no floor, so it can ship on any day.

**About the number 26.** The approved list says "26 first-stage". It is really
18 first stages and 8 evolved forms (Galarian Rapidash, Slowbro, Slowking,
Linoone and Darmanitan; Hisuian Arcanine, Electrode and Zoroark). The Alolan
wave had evolved forms in the wild too, so this plan does the same.

**The three Galarian birds are not in it.** They are legendary, and no wild
table holds one of ours.

## §2 Where they live, and the odds

The rules are the Alolan wave's:

- First stages are on every floor and "uncommon" at the Dungeon Gate.
- Evolved forms and the three Tauros are on the back half and "rare".
- Levels are the dungeon's own.
- Nothing goes in the Hometown Wilds (dungeons 1 to 8).

"Share" is how many of the wild Pokémon you meet are this one, over the whole
dungeon. For a back-half row it is about double on the floors where it lives.
"Joins" is the chance that one asks to join when a leader of level 30 / 50 /
99 knocks it out, before rank and held items.

### First stages, and Tauros

| # | Dungeon | New Pokémon | Type | Floors | Level | Share | Joins |
|---|---|---|---|---|---|---|---|
| 11 | Mt. Faraway | **Galarian Darumaka** | Ice | all 11 | 13–17 | 3.8% | 13 / 21 / 33% |
| 12 | Purity Forest | **Galarian Zigzagoon** | Dark, Normal | all 12 | 13–17 | 3.8% | 13 / 21 / 33% |
| 13 | Aegis Cave: Rock | **Paldean Wooper** | Poison, Ground | all 8 | 14–18 | 4.0% | 13 / 21 / 33% |
| 15 | Aegis Cave: Steel | **Galarian Meowth** | Steel | all 10 | 16–20 | 3.9% | 13 / 21 / 33% |
| 17 | Northern Range | **Galarian Farfetch'd** | Fighting | all 16 | 18–22 | 4.0% | 11 / 19 / 31% |
| 18 | Stormy Sea | **Galarian Slowpoke** | Psychic | all 17 | 19–23 | 3.9% | 13 / 21 / 33% |
| 19 | Magma Cavern | **Hisuian Growlithe** | Fire, Rock | all 22 | 20–24 | 4.1% | 11 / 19 / 31% |
| 24 | Quicksand Cave | **Galarian Yamask** | Ground, Ghost | all 11 | 25–29 | 5.7% | 13 / 21 / 33% |
| 25 | Crystal Crossing | **Galarian Ponyta** | Psychic | all 13 | 26–30 | 4.6% | 11 / 19 / 31% |
| 29 | Concealed Ruins | **Hisuian Zorua** | Normal, Ghost | all 22 | 30–34 | 3.6% | 11 / 19 / 31% |
| 35 | Sky Peak Summit | **Hisuian Sneasel** | Fighting, Poison | all 25 | 35–39 | 4.2% | 9 / 17 / 29% |
| 40 | Lush Prairie | **Hisuian Voltorb** | Electric, Grass | all 20 | 40–44 | 4.3% | 11 / 19 / 31% |
| 47 | Craggy Coast | **Hisuian Qwilfish** | Dark, Poison | all 20 | 47–51 | 3.9% | 9 / 17 / 29% |
| 51 | Dark Wasteland | **Galarian Corsola** | Ghost | all 26 | 51–55 | 4.4% | 11 / 19 / 31% |
| 55 | Steam Cave | **Paldean Tauros, Blaze** | Fighting, Fire | 15–28 | 56–58 | 1.9% | 9 / 17 / 29% |
| 59 | Water Maze | **Paldean Tauros, Aqua** | Fighting, Water | 16–30 | 60–62 | 1.9% | 9 / 17 / 29% |
| 60 | Sky Peak 7th Pass | **Paldean Tauros, Combat** | Fighting | 18–34 | 61–63 | 2.0% | 9 / 17 / 29% |

### Evolved forms

| # | Dungeon | New Pokémon | Type | Floors | Level | Share | Joins |
|---|---|---|---|---|---|---|---|
| 37 | Final Maze | **Galarian Linoone** | Dark, Normal | 13–24 | 39–41 | 2.1% | 1 / 9 / 21% |
| 54 | Deep Sealed Ruin | **Hisuian Zoroark** | Normal, Ghost | 14–27 | 55–57 | 1.6% | 0 / 3 / 15% |
| 58 | Grass Maze | **Hisuian Electrode** | Electric, Grass | 16–30 | 59–61 | 2.0% | 0 / 7 / 19% |
| 63 | Moonlit Courtyard | **Galarian Slowking** | Poison, Psychic | 18–35 | 64–66 | 1.6% | 0 / 7 / 19% |
| 68 | Hidden Highland | **Galarian Rapidash** | Psychic, Fairy | 20–38 | 69–71 | 2.0% | 0 / 7 / 19% |
| 74 | Chasm Cave | **Galarian Slowbro** | Poison, Psychic | 22–43 | 74–76 | 2.2% | 0 / 7 / 19% |
| 89 | Snow Path | **Galarian Darmanitan** | Ice | 28–54 | 89–91 | 2.0% | 0 / 7 / 19% |
| 96 | Golden Chamber | **Hisuian Arcanine** | Fire, Rock | 33–64 | 95–97 | 2.0% | 0 / 0 / 9% |

**Two rows are placed by home, not by type.** Slowpoke and Qwilfish live by the
sea, so Galarian Slowpoke is in Stormy Sea and Hisuian Qwilfish at Craggy
Coast, though neither is a Water type. The other 23 have a type their dungeon
already draws from. By type alone, Slowpoke would go to Meteor Cave (#22,
4.1%).

**Hisuian Zorua and Zoroark wear a disguise.** Their ability shows them as
another Pokémon of the floor until they are hit, as the usual Zorua does here
today.

### What they evolve into

Every step below already works at any Luminous Spring, and the server already
accepts it. Nothing needs building.

| From | Into | Needs |
|---|---|---|
| Galarian Zigzagoon | Galarian Linoone, then **Obstagoon** | level 20, then 35 |
| Galarian Meowth | **Perrserker** | level 28 |
| Galarian Corsola | **Cursola** | level 38 |
| Paldean Wooper | **Clodsire** | level 20 |
| Galarian Ponyta | Galarian Rapidash | level 40 |
| Hisuian Zorua | Hisuian Zoroark | level 30 |
| Galarian Farfetch'd | **Sirfetch'd** | Luminous Ribbon |
| Galarian Yamask | **Runerigus** | Luminous Ribbon |
| Hisuian Qwilfish | **Overqwil** | Luminous Ribbon |
| Hisuian Sneasel | **Sneasler** | Luminous Ribbon |
| Galarian Slowpoke | Galarian Slowbro or Slowking | Luminous Ribbon |
| Galarian Darumaka | Galarian Darmanitan | Luminous Ribbon |
| Hisuian Growlithe | Hisuian Arcanine | Luminous Ribbon |
| Hisuian Voltorb | Hisuian Electrode | Luminous Ribbon |

The eight in bold are already wild in late dungeons (Perrserker in #80,
Sirfetch'd in #79, Obstagoon in #49 and #95). What is new is that a player can
raise one from its first stage.

## §3 What each one needs

### §3.1 Art

23 of the 25 have everything a dungeon uses (idle, walk, attack, hurt, sleep),
in the plain and the shiny coat. All of it is SpriteCollab's and is already on
the asset host. The exceptions:

| Pokémon | Missing | What the player sees |
|---|---|---|
| **Galarian Stunfisk** | Its whole sprite. SpriteCollab has none either | **Left out.** It would be drawn as a usual Stunfisk, which itself has no walk, attack, hurt or sleep. The game does not catch this by itself, so its row must not be added |
| Galarian Meowth | The shiny sprite | A shiny one walks in the plain colors, with its shiny portrait and the ✨ mark |
| Galarian Darumaka | The shiny sprite | The same |
| Sirfetch'd (evolution only) | Attack, hurt and sleep | It stands still through those moments. True today in Mt. Steel (#79) |

That is three of the 26 with a gap, plus one evolution. The other evolutions
are complete.

When SpriteCollab draws Galarian Stunfisk, its place is Deep Boulder Quarry
(#80, Rock and Steel), on the back half.

### §3.2 Abilities and moves

All 26 have their own stats, types and level-up moves in the game.

**Six Galarian Pokémon have an ability the game has never built.** The check
that lists missing abilities skips every regional form, so it never reported
them. Two abilities of Alolan Pokémon that are already in the wild have the
same gap.

| Ability | Who | In the main series | Here today |
|---|---|---|---|
| **Gorilla Tactics** | Galarian Darmanitan | Attack ×1.5, but only its first move can be used | **The ×1.5 works and the limit does not** (measured: Ice Punch 94.5 against 63). It is this Pokémon's only ability |
| Pastel Veil | Galarian Ponyta, Rapidash | The holder and its team cannot be poisoned | Nothing |
| Quick Draw | Galarian Slowbro | Sometimes acts first | Nothing |
| Curious Medicine | Galarian Slowking | Clears its team's stat changes on arrival | Nothing |
| Mimicry | Galarian Stunfisk | Its type follows the terrain | Nothing. Waits with Stunfisk |
| Tangling Hair | Alolan Diglett, Dugtrio (wild today) | A Pokémon that touches it is slowed | Nothing |
| Surge Surfer | Alolan Raichu (wild today) | Twice as fast on Electric Terrain | Nothing |

This does not have to hold up the release: nothing breaks, and each of the
newcomers but Darmanitan has a second ability that works. The one worth fixing first is
Gorilla Tactics, since a caught Galarian Darmanitan hits half again as hard at
no cost. It lives in dungeon 89, so few players meet it early.

### §3.3 Everything else

| Part | Change |
|---|---|
| **Spawn tables** | 25 rows in `dungeon-spawn-overrides.ts` (doc 02 §5.1), then `apply:spawn-overrides` and the scripts it feeds |
| **Floor generator version** | **22 to 23**, by hand. The test that guards the version does not look at which Pokémon spawn, so it stays green without it |
| **Shared library** | The next row of `SEEDED_GENERATOR_PINS`, and two lists written again from the new tables: which Pokémon each dungeon has (`ACQUISITION_CATALOG`) and what a save may hold (`LEGALITY_TABLE`) |
| **Server** | Only the new library. No route, no table. **It goes first:** with the game ahead of it, wild recruits cannot be registered until it catches up, and a save holding a new one is flagged for review |
| **Save** | None. A Pokémon is stored by name, and these names already arrive from Minecraft |
| **Wiki** | 25 rows in the regional forms list (`REGIONAL_FORM_DUNGEONS`). The spawn finder reads the tables itself |
| **Text** | None new in the game. A patch note |
| **Tests** | `regional-form-spawns.spec.ts` gets a second wave, with the two missing shiny sprites named as exceptions |

## §4 The Daily Descent and the Weekly Trial

Both wear the dungeons' own Pokémon, so a new table would give two players
different Pokémon on the same day's run. The version number is what prevents
that, and it works like this:

- A run is tied to one version, and a game on another version may not play it.
- A new version starts on a fixed day: 02:00 New York time on the day after
  the deploy.
- **A week belongs to the version of its Monday.** A deploy in the middle of
  the week leaves updated players without a Weekly Trial until the next Monday.
  An attempt under way cannot be continued after the update either.

| Deploy | Daily Descent | Weekly Trial |
|---|---|---|
| **Sunday evening** | Closed for the last hours of that game day | **Closed for the same hours** |
| Wednesday evening | The same | Closed until Monday, 4 days |
| Monday evening | The same | Closed until Monday, 6 days |

**So: deploy on a Sunday evening, with the version starting that Monday.** The
next ones are January 3 (version 23 from 2027-01-04) and January 10. Runs that
were already played keep their results.

The other costs come with every new version, so they are paid once however many
changes share it:

- Shared seeds, rescue codes and open rescue requests from the old version are
  refused by name.
- Partners picking up items (Item Gatherer) starts in the daily and the weekly
  with version 23. That was already decided (doc 87 §4.3).
- An ordinary dungeon or Pit run that was paused goes on with the same floors
  and can meet the new Pokémon.
- A party with one player who has not reloaded can see different Pokémon in
  these 25 dungeons until they do.

**If the next release has a new version for another reason, this plan adds no
cost to it at all.**

## §5 Balance

- **Strength.** The largest change is Quicksand Cave, whose average goes from
  390 to 385 base stat points. Most move by 2 or less.
- **Newcomers fit their dungeon's level.** Hisuian Arcanine is the strongest at
  555, and is held to dungeon 96 because wild Pokémon over 540 are kept below
  level 80 by rule.
- **The Pit** evens out strength by floor (doc 106), so it gets no harder. Four
  of these can be a mini boss there, because they are among the three strongest
  on a floor: Galarian Ponyta, Hisuian Sneasel, Blaze Tauros and Hisuian
  Arcanine.
- **Eggs do not change.** A regional form comes from an Egg only when it has an
  egg move here, and none of these has one.
- **Fishing does not change.** The ponds hold usual forms only.
- **The café.** They can turn up as customers in a café decorated like one of
  these dungeons. The Weekly Shift's customers are a fixed list and stay.

## §6 Which part could go first

| Choice | For | Against |
|---|---|---|
| **A. All 25 together (recommended)** | One new version, one server deploy, one patch note | Needs the Sunday deploy |
| B. The 17 of the first table now, the 8 evolved later | A smaller first step | Pays the costs of §4 twice, for eight rows of data |
| C. Abilities now, Pokémon in a later release | Moves no floor and can ship on any day | Players wait for the Pokémon |

If the next release cannot go out on a Sunday and has no other reason for a new
version, C is the better choice.

**Basculin (White-Striped) is not in the 26 and not in this plan.** The scan put
it beside them because it evolves into Basculegion. But a female one becomes
Basculegion-F, and that step does not exist here yet: today she would turn into
the male form. When the step is built, its place is Waterfall Pond (#33), on
every floor, at about 4%. Basculegion itself is already wild in Dark Hill
Summit (#77).

## §7 Build steps

1. **Abilities** (can go first): make `audit:abilities` read every wild form,
   then build Gorilla Tactics' limit, Pastel Veil, Quick Draw, Curious
   Medicine, Tangling Hair and Surge Surfer.
2. **The table:** the 25 rows, version 23 with its history entry, the generated
   files, the wiki rows and the specs. One change in the game and one in the
   shared library. The version's day is the Monday after the planned deploy.
3. **Server:** take the new library and deploy.
4. **Game:** deploy on the Sunday evening. The build already refuses to ship
   when the version's day is not today or tomorrow.

## §8 For the owner

1. **Is the table in §2 right?** Any row can move without touching the others.
   Recommended: yes, as it is.
2. **All 25 in the next release, on a Sunday evening?** Recommended: yes (A in
   §6). Otherwise the abilities go first and the Pokémon wait.

## Open items

- none (waiting for the owner's answers in §8; proposed by fleet job 12374 as
  a ticket): the table, version 23 and the shared library's lists (§7, steps 2
  to 4).
- none (proposed by fleet job 12374 as a ticket): the six abilities of §3.2 and
  the ability audit's blind spot for regional forms (§7, step 1).
- none (waiting for SpriteCollab): Galarian Stunfisk and its ability Mimicry,
  and the shiny sprites of Galarian Meowth and Darumaka (§3.1).
- none (proposed by fleet job 12374 as a ticket): Basculin (White-Striped) in
  the wild, with the female step to Basculegion-F (§6).
- none (the owner's call, not asked here): where the Galarian Articuno, Zapdos
  and Moltres could be met.
