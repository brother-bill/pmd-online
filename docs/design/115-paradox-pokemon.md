# 115. Paradox Pokémon: where players could meet them

_Provenance: **a plan, approved by the owner on 2027-01-01 with every recommendation of §8**, written by
fleet job 12692 on 2027-01-01. **The game's part (§7, steps 1 and 2) is built, as floor
version 24, and merges after the server's part (§6).** §2 and "today" below are from
before it. The game was read and measured at pmd-online `60c62a642`, the shared library at
pmd-shared `f429afb`, and the art on the asset host the same day. What the plan
settles itself is marked **(decided)**; the owner can overrule any of it._

## §1 The answer

**Yes, all 16 can live in the wild, in one release.** They work in the game
already; they only have no home.

- **Where:** 16 of the last 23 dungeons, one Pokémon in each (§3).
- **How rare:** about 1 in 50 of a dungeon's wild Pokémon, only on its back half.
  A full run meets two to six.
- **Nothing is taken out**, and the average strength of a changed dungeon rises by
  3 base stat points at most, out of about 400 to 520.
- **The server goes first** (§6). No save change, no new route, no database change.
- **One side effect to decide:** the Pit would use 15 of them as mini bosses by
  itself, so an early player could meet one there (§5, Q4).

## §2 Checked: none can be met today

| Where a Pokémon can be met | Paradox Pokémon in it |
|---|---|
| The 104 dungeons' wild Pokémon | None |
| Dungeon bosses, Pit trials, the weekly raid | None |
| The Pit's mini bosses | None |
| Fishing | None, left out by rule |
| Eggs | None. They could not be one either: an Egg needs an egg move, and they have none |
| The server's list of wild recruits | None |

**It is on purpose.** One rule in the table generator (`isNeverWild`) keeps
legendaries, Ultra Beasts and Paradox Pokémon out. Ultra Beasts are bosses, so
players do meet them. Paradox Pokémon got no place at all.

**Two ways to own one exist:** it travels in from Minecraft, or an admin gives it.
The gift list has the 14 with a sprite.

**The family has 20, not 16.** The request leaves out Gouging Fire, Raging Bolt,
Iron Boulder and Iron Crown. The first two were wild in Future Temporal Tower by
accident until the owner had them taken out on 2026-12-23, as legendary Pokémon.
They are not in this plan (Q2).

## §3 Where they live

The rules are those of the regional forms (doc 109):

- **Level 80 and deeper.** They have 570 or 590 base stat points, and a wild Pokémon
  over 540 is kept out of dungeons below level 80 by rule. That leaves dungeons 82
  to 104.
- **One to a dungeon**, so no dungeon turns into a wall and each is a hunt of its
  own.
- **The back half only**, at the dungeon's own levels, "rare" at the Dungeon Gate.

"Share" is how many of the dungeon's wild Pokémon are this one; on the floors where
it lives it is about double.

| # | Dungeon | New Pokémon | Type | Floors | Level | Weight | Share |
|---|---|---|---|---|---|---|---|
| 82 | Howling Forest Depths | **Brute Bonnet** (doll) | Grass, Dark | 26–50 | 82–84 | 4 | 2.0% |
| 83 | Barren Valley | **Sandy Shocks** | Electric, Ground | 27–52 | 83–85 | 13 | 2.1% |
| 84 | Mt. Travail | **Great Tusk** | Ground, Fighting | 21–40 | 84–86 | 4 | 1.7% |
| 86 | Mystery Jungle Depths | **Slither Wing** | Bug, Fighting | 27–52 | 86–88 | 4 | 2.0% |
| 87 | Sealed Ruin | **Iron Hands** | Fighting, Electric | 28–54 | 87–89 | 9 | 2.0% |
| 88 | Southern Cavern Pit | **Roaring Moon** | Dragon, Dark | 29–56 | 88–90 | 4 | 2.1% |
| 90 | Dusk Forest | **Iron Jugulis** (doll) | Dark, Flying | 29–56 | 90–92 | 8 | 1.9% |
| 92 | Tiny Meadow | **Scream Tail** | Fairy, Psychic | 28–55 | 91–93 | 7 | 1.9% |
| 93 | Deep Dusk Forest | **Flutter Mane** | Ghost, Fairy | 31–60 | 92–94 | 7 | 2.1% |
| 94 | Ice Maze | **Iron Bundle** | Ice, Water | 31–60 | 93–95 | 4 | 2.0% |
| 95 | Desert Region | **Iron Treads** | Ground, Steel | 32–62 | 94–96 | 4 | 2.1% |
| 96 | Golden Chamber | **Iron Moth** | Fire, Poison | 33–64 | 95–97 | 4 | 1.9% |
| 97 | Deep Limestone Cavern | **Walking Wake** | Water, Dragon | 35–68 | 96–98 | 4 | 2.1% |
| 98 | Future Temporal Tower | **Iron Leaves** | Grass, Psychic | 37–72 | 97–99 | 4 | 2.0% |
| 99 | Rock Path | **Iron Thorns** | Rock, Electric | 38–74 | 98–100 | 8 | 2.0% |
| 103 | Crystal Cave Depths | **Iron Valiant** | Fairy, Fighting | 46–90 | 100 | 4 | 2.1% |

- **15 have a type their dungeon already draws from.** Walking Wake is placed by
  home instead: Deep Limestone Cavern is Koraidon's, the past. Iron Leaves is in
  Miraidon's tower, the future.
- **Eight come from the past and eight from the future**, mixed along the way.

### How likely one joins

The same for all 16, by the game's own rule for their strength. It counts when the
leader lands the last hit.

| Leader's level | Plain | With the best rank, a Friend Bow and Fast Friend |
|---|---|---|
| 30 | 0% | 19% |
| 50 to 98 | 7% | 27% |
| 99 or 100 | 19% | 39% |

At three knockouts a floor, Brute Bonnet is met about three times in a full run. A
level 80 leader without bonuses then gets one in about five runs, a level 99 leader
in about two. **A shiny one always asks**, and comes as often as any wild shiny
(1 in 1,024). Paradox Pokémon do not count as legendary, so the better legendary
shiny odds are not theirs.

## §4 What each one needs

### Art

Nothing was drawn or uploaded. All 16 have a portrait, plain and shiny.

| Pokémon | Missing | What the player sees |
|---|---|---|
| **Brute Bonnet, Iron Jugulis** | The whole sprite | **The Substitute doll** under its own name, with its own portrait, stats, types and ability (owner, 2026-12-31). A shiny one looks the same and keeps the ✨ mark |
| **Iron Treads** | Walk, attack and hurt | It glides in its standing pose, as it does today for players who own one. **(decided)** Not the doll: it would change bodies at every step |
| The other 13 | Nothing a dungeon uses | Complete, plain and shiny |

**The doll needs a small code change.** A species with no sprite is filtered out of
every floor today (`canLiveWild`), and the owner's exception of 2026-12-29 covers
forms only. A short list beside it, `SPRITELESS_WILD` in `substitute-art.ts`, names
these two. When real art lands, the row goes. Nobody else without a sprite comes in
with them.

### Abilities and moves

- **Protosynthesis and Quark Drive are built**, and so are all but two of their
  level-up moves: Iron Thorns cannot use Stealth Rock, nor Iron Leaves Ally Switch.
  No Pokémon here can.
- **In the wild they will rarely switch on (decided: leave it).** Protosynthesis
  needs sun, and of its eight homes only Barren Valley can have sun. Quark Drive
  needs Electric Terrain, which no dungeon lays by itself. They are for the player's
  team. The Booster Energy of the main series does not exist here.
- **Two sing Perish Song** at these levels: Scream Tail and Flutter Mane. Lapras, Jynx
  and Altaria already do in the same stretch. Brute Bonnet knows Spore.

### IQ groups

All 16 are in group C today, only because nobody chose: they have no egg group, and
that falls to C. The owner fixed the same thing for legendaries on 2026-12-19.

**Proposal: each takes the group of the Pokémon it resembles.** One sentence explains
it, and it spreads them over seven groups.

| Group | Who | Because of |
|---|---|---|
| A | Sandy Shocks; Slither Wing, Iron Moth | Magneton; Volcarona |
| B | Scream Tail; Iron Bundle | Jigglypuff; Delibird |
| C | Iron Jugulis; Iron Thorns | Hydreigon; Tyranitar |
| D | Walking Wake; Iron Leaves | Suicune; Virizion |
| E | Great Tusk, Iron Treads; Iron Hands; Roaring Moon | Donphan; Hariyama; Salamence |
| F | Brute Bonnet; Iron Valiant | Amoonguss; Gallade |
| G | Flutter Mane | Misdreavus |

A player who already owns one of the 14 that move sees other IQ skills after the
update. Its IQ points stay. That is why this goes in the same release, before many
players have one.

## §5 What else changes by itself

| Part | What happens |
|---|---|
| **The Pit's mini bosses** | Each is one of the three strongest wild Pokémon of the floor above. **15 of the 16 would be among them** (not Iron Leaves: three in its tower are stronger). Any dungeon can be early in the Pit's daily order, so a level 13 Flutter Mane can guard floor 10. Its stats are scaled to the floor, and it asks to join 20 to 40% of the time. About 1 mini boss in 21 would be a Paradox Pokémon. Goodra and Metagross work like this already (Q4) |
| **The Pit's wild Pokémon** | They appear there at their share. Strength is evened out by floor (doc 106), so it gets no harder |
| **Daily Descent, Weekly Trial** | They use the same tables, so both start again on new floors when the game goes live (doc 87 §12). Everyone gets a fresh attempt, and no reward is lost |
| **Shared seeds and rescue codes** | Codes from before the update are refused by name, as at every floor change |
| **The café** | A café decorated like one of these dungeons can have them as customers |
| **Spawn finder, Dungeon Gate** | They show up by themselves |
| **The weekly raid, fishing, Eggs, the board** | No change |

## §6 What has to be live first

The server checks a recruit against its own copy of the game's lists. With the game
ahead of it, **every wild recruit, not only these, stays unregistered** until it
catches up, and a save holding a new one is flagged for review.

| List | Where | What it does | Without it |
|---|---|---|---|
| `ACQUISITION_CATALOG` | pmd-shared | Which Pokémon each dungeon has, by floor | No recruit can be registered |
| `LEGALITY_TABLE` | pmd-shared | Who can be a mini boss, what a save may hold | A mini boss that joined is flagged |
| `GIFT_CATALOG` and its moves | pmd-shared | What an admin may give. Gains the two dolls | They cannot be given |

1. **Game, not merged:** §7's change, finished and checked on its branch.
2. **pmd-shared:** the three lists, generated from that branch's commit
   (`--candidate`), then merged.
3. **Server (api-time):** takes that library and deploys. It goes on accepting the
   old list beside the new one, so players who have not updated lose nothing.
4. **Game:** points at the merged library, merges and deploys. Any day of the week.

No row in `SEEDED_GENERATOR_PINS`: since doc 87 §12 the server reads the version from
the live game.

## §7 Build steps

S is one small pull request with its tests, M is one of ordinary size.

| # | Step | Where | What | Size |
|---|---|---|---|---|
| 1 | `paradox-wild` | game | 16 `add` rows in `dungeon-spawn-overrides.ts`, then `apply:spawn-overrides`; the doll list, also read by `validate-dungeon-registry.ts`; floor version 23 to 24 with `public/generator.json`; rule 5 of doc 02 §5; a patch note in English, Spanish and Japanese | M |
| 2 | `paradox-iq` | game | The 16 IQ groups, in the same release | S |
| 3 | `paradox-lists` | pmd-shared | The three lists of §6 | S |
| 4 | `paradox-server` | api-time | Takes step 3 and deploys before the game | S |

`isNeverWild` stays as it is **(decided)**: the generator goes on leaving them out, and
each place is a row somebody chose.

**Tests that matter most:**

- Each row of §3 holds its floors, its share and "rare", as
  `regional-form-spawns.spec.ts` does for the regional forms.
- No other dungeon names one of them, and the other four stay out.
- Brute Bonnet and Iron Jugulis stand on a floor as the doll. The other species
  without a sprite still do not.
- `sprite-sets.spec.ts` lists the two dolls, so it fails the day their art lands.
- `floor-purity.spec.ts` keeps its fingerprints: no tile, item or trap moves.

### As built (fleet job 12763)

- The rows are `PARADOX` in `dungeon-spawn-overrides.ts`, the groups `PARADOX_IQ`
  (`pmd-iq-paradox.ts`), and `paradox-spawns.spec.ts` holds §3's table.
- **The spawn shares of old rows moved by a rounding step.** Hisuian Arcanine is 1.9%
  of Golden Chamber (2.0%), and Explorers of Sky's own Pokémon are 56, 61 and 51% of
  Tiny Meadow, Deep Dusk Forest and Rock Path (57, 62 and 52%).
- **Version 24 is the number `BALANCE.zygardeComplete.seededGenerator` was waiting
  for.** Complete Zygarde is off, so nothing changes for players. But the Daily
  Descent and the Weekly Trial no longer hold it back: turned on later under version
  24, it would change a day or week that has begun. So either it is turned on in the
  release that brings 24, and the number stays, or the number goes to 25. Until one
  of the two, one test of `zygarde-complete.spec.ts` fails on purpose.
- Seen in the running game: [Brute Bonnet on B26F of Howling Forest
  Depths](previews/paradox-pokemon/1-brute-bonnet.png) and [Iron Jugulis on B29F of
  Dusk Forest](previews/paradox-pokemon/2-iron-jugulis.png), each the doll under its
  own name.

### The patch note

For the release that carries version 24.

- **English:** Sixteen Paradox Pokémon now live in the wild, one in each of sixteen
  late dungeons, from Howling Forest Depths on. They are rare, and only on the deeper
  half of the floors. Brute Bonnet and Iron Jugulis have no sprite yet, so they look
  like a Substitute doll. Each of the sixteen now belongs to the IQ group of the
  Pokémon it resembles, so one you already own may know other IQ skills. Its IQ stays.
  Today's Daily Descent and this week's Weekly Trial start again on new floors, and
  rescue codes and shared seeds from before the update no longer work.
- **Español:** Dieciséis Pokémon Paradoja viven ahora en estado salvaje, uno en cada
  una de dieciséis mazmorras avanzadas, desde Fondo del Bosque Aullido. Son raros y
  solo aparecen en la mitad más profunda de los pisos. Brute Bonnet (Furioseta) e Iron
  Jugulis (Ferrocuello) aún no tienen sprite, así que aparecen como Sustituto. Cada uno
  de los dieciséis pertenece ahora al grupo de CI del Pokémon al que se parece, así que
  uno que ya tengas puede conocer otras habilidades de CI. Su CI se conserva. El
  Descenso diario de hoy y la Prueba semanal de esta semana empiezan de nuevo en pisos
  nuevos, y los códigos de rescate y las semillas compartidas de antes de la
  actualización ya no sirven.
- **日本語:** パラドックスポケモン16種が野生で登場します。とおぼえのもり 奥地から先の
  16のダンジョンに1種ずつ、後半のフロアだけにまれに現れます。Brute
  Bonnet（アラブルタケ）とIron Jugulis（テツノコウベ）はまだドット絵がないため、
  みがわりの姿で登場します。16種それぞれのIQグループは、似ているポケモンと同じに
  なりました。すでに仲間にいる場合、使えるIQスキルが変わることがありますが、IQは
  そのままです。今日のデイリー ダンジョンと今週のウィークリー しれんは新しいフロアで
  最初からになり、アップデート前の救助コードと共有シードは使えなくなります。

## §8 Questions for the owner

| # | Question | Recommendation | Why | The other way |
|---|---|---|---|---|
| Q1 | Do they live in the wild, one in each of the 16 dungeons of §3? | **Yes** | No new system, and each late dungeon gets a reason to go back | All of the past with Koraidon and all of the future with Miraidon. Easier to remember, but two dungeons get far harder |
| Q2 | May Walking Wake and Iron Leaves be wild? They are forms of Suicune and Virizion, as Gouging Fire and Raging Bolt are of Entei and Raikou | **Yes, and the other four stay out for now** | Both have full art, and the game does not count them as legendary. Of the other four, two have no sprite and two have no walk | All six stay out, and the plan has 14 |
| Q3 | Is about 1 in 50 on the back half the right rarity? | **Yes** | The same as the evolved regional forms, and it still takes several long runs | 1 in 100, so about ten runs for a level 80 leader |
| Q4 | May they be mini bosses in the Pit, which lets early players win one? | **Yes** | It is the rule for every strong wild Pokémon, and the Pit gives players who are not at dungeon 82 a chance | Keep them out there. A small rule in the game and in the shared library |
| Q5 | Does each take the IQ group of the Pokémon it resembles? | **Yes** | Easy to explain, and not all 16 alike | All stay in group C |

## Open items

- #8411 done: `paradox-wild` and `paradox-iq`, floor version 24. It merges after the
  next two.
- #8412 `paradox-lists`.
- none (the operator's server batch takes it once #8412 is merged) `paradox-server`.
- none (the operator's call when this merges: `zygardeComplete.seededGenerator`, 24 or
  25, §7 "As built")
- none (waiting for SpriteCollab: the sprites of Brute Bonnet and Iron Jugulis, and
  Iron Treads' walk, attack and hurt)
- none (the owner's call, Q2: a place for Gouging Fire, Raging Bolt, Iron Boulder and
  Iron Crown)
