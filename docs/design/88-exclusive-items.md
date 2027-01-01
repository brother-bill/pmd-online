# 88 — Exclusive items: Explorers of Sky's, faithfully, and tracked

_Provenance: first written 2026-12-10 by fleet job 9102 as a plan of this
job's own (doc 87 then), from a Discord request (phearow: "Youngleaf Silk /
Grass Dust / Grass Gem / Soothe Globe; Scizor Wing / Card / Steel Charm / Red
Armlet") and the owner's brief (epic #84). **The owner did not approve it
(2026-12-12)** and asked for a redesign that "adheres faithfully to Explorers
of Sky's exclusive items" and TRACKS adherence. This is that redesign, written
the same day by fleet job 9129. It was renumbered 88 because two other
documents took 87 (move ranks #2651, seeded runs #2653). The fidelity rule in
§1 is the owner's, from the Bulbapedia page they pasted. The source table, the
engine map and the tracking are this job's, and they are built. The items land
through the tickets in §8, and each one's status is in
`docs/audit/exclusive-items.md`.
**The owner answered §10 on 2026-12-12 with changes** (fleet job 9193): Q1
and Q5 as recommended; eggs get a hatching plan and a ticket instead of being left
unbuilt (EX-8, §11); a Fairy family after mainline (§2.5); and the swap rule
written out in plain words (§2.3). This revision carries those answers._

## §0 In one screen

- **The rule** (§1, owner): build Explorers of Sky's exclusive items as EoS
  has them. Every item, its effect, who it helps and where it comes from
  follow EoS. Where EoS lacks something this game has, follow mainline
  Pokémon (owner, 2026-12-12): that adds one Fairy family (§2.5).
- **The source table is built** (§2): `EOS_EXCLUSIVE_ITEMS`, 906 items in 509
  families, generated from the Mystery Dungeon Wiki's per-item pages (ROM item
  id, rarity, compatible Pokémon, location, swap inputs and effect), plus the
  four Fairy items (`EXCLUSIVE_ITEM_ADDITIONS`): 910 to build.
  - 72 type items: 18 types × Silk, Dust, Gem and Globe (EoS's 17 and
    Fairy).
  - 790 species items: 108 full lines of 1★, 1★, 2★ and 3★; 340 single 3★
    items that any five exclusive items buy; and the Eevee and Tyrogue
    branches.
  - 33 legendary items, each at a fixed floor behind a Key.
  - 15 egg items.
  - Every effect sentence was read: none is left unclassified.
- **The engine map is built** (§4): 52 effect kinds, each marked as existing
  (most are ability effects the engine already runs, such as `typeAbsorb`,
  `contactStatus` and `critImmunity`), adaptable, or new.
  - By item: 629 effects exist, 195 adapt and 86 are new.
- **The tracking is built** (§7):
  - a generated table of every item with its status
    (`docs/audit/exclusive-items.md`);
  - a fidelity spec that fails when an implemented item differs from EoS in
    stars, who it helps or effect;
  - a counted ratchet (`EXCLUSIVE_ITEMS_NOT_BUILT`, 1 since EX-6g wired
    the last three `new` kinds, after EX-6f's seven on the combat path, EX-6e's six, EX-4c's `boxDropUp`, EX-6d's recovery and floor kinds, EX-6c's eleven that answer a hit or a
    throw, EX-6b's `counterStatus`, EX-1b to EX-1d wired EX-1's ten kinds, EX-6a six
    `adapt` kinds and EX-3a the type families' last three) that fails when an item loses its
    implementation, and that only goes down. All 72 type items are built;
  - every locked-chamber item's place in this game, computed and checked
    (§5.1).
- **Five sources give items today** (§8): sealed chambers hold the 18 type
  Silks (EX-3b) and each legend item whose effect works (EX-5), 5★ daily
  notices pay the type Dusts (EX-3c), and a hatched Egg can bring its egg
  item (EX-8). Foes on an expedition leave Treasure Boxes, whose 220 species
  1★ items Xatu appraises (EX-4). Croagunk's Swap Shop trades them up
  (EX-2). The 72 type items are in the item manifest and the wiki (EX-3d).
- **The first plan's Q1–Q5, re-answered by the rule** (§9):
  - Q1 (the set): all 910 items, in waves.
  - Q2 (co-op): the bag helps the whole team, as EoS's helps escort clients.
  - Q3 (faint): lost like any item.
  - Q4 (swaps): Croagunk's Swap Shop with EoS's recipes, at no extra cost.
  - Q5 (trading): kept off the market.
  - What changed from the first plan is in §9.
- **Owner questions answered** (§10, 2026-12-12):
  - chamber items go to our deepest dungeon of the item's theme, at the EoS
    floor number (§5.1);
  - eggs get a hatching plan and a ticket, EX-8 (§11);
  - a Fairy family, after mainline (§2.5);
  - stars follow the swap rule, which Serebii's Swap Shop table confirms for
    all nine disputed items (§2.3);
  - the Phione and Manaphy items stay any-five swaps.
- **Open items** (§11): eggs (EX-8), and the source facts still in
  question.

---

## §1 The rule (owner, 2026-12-12)

From the Bulbapedia "Exclusive item" page the owner pasted, restated:

1. **Two families of item.**
   - **Type items**, one family per type. A 1★ Silk sits in a specific
     post-game dungeon floor's locked chamber, behind a Key. A 1★ Dust is
     paid for job requests. A 2★ Gem is Silk + Dust at Croagunk's Swap
     Shop, and a 3★ Globe is Silk + Dust + Gem.
     - They help every party Pokémon of the type, dual types included.
     - Silk and Dust raise stats (Atk or Sp. Atk +10, Def or Sp. Def +7, by
       type).
     - A Gem guards against status in a weather, or raises speed in a
       weather.
     - A Globe guards against one type's damage.
   - **Pokémon items.**
     - A 1★ pair (Claw/Fang, Card, Dew and so on) comes from appraised boxes
       that foes drop.
     - The 2★ item is a trade of the pair, and the 3★ a trade of all three,
       with a special effect.
     - The effect is shared along the evolution line.
     - An item that came from hatching an Egg helps only that exact Pokémon.
     - Families with no 1★ and 2★ chain have a single 3★ item, bought by
       swapping any five exclusive items.
     - The Hitmons, the Eeveelutions and a few others have per-species 3★
       items, traded from the base form's items.
     - Each legendary has one 3★ item at a fixed dungeon floor (Zero Isle,
       Deep Miracle Sea, Concealed Ruins, Deep Spacial Rift) that helps only
       that legend.
2. **Different exclusive items stack; copies of one item do not.**
3. **Effects also reach temporary escort clients.**
4. **They work from the bag (the toolbox)** and are lost like any item when
   the team is defeated.
5. **Croagunk's Swap Shop does the trades.**
6. **Phione and Manaphy have event items.**

7. **Where EoS lacks something this game has, follow mainline Pokémon**
   (owner, 2026-12-12, answering §10 Q3). EoS has 17 types. This game has
   mainline's 18, so Fairy gets a family (§2.5).

**Fidelity means:** an item is implemented with exactly the source table's
stars, compatibility and effect, from EoS's sources, and the spec holds that
(§7). Where this game lacks the thing EoS uses (a dungeon, eggs, foe drops),
the gap is an owner question (§10), never a substitute this job picked. The
owner's answers are the rules for those gaps now: §5.1 for dungeons, §11 for
eggs, §2.5 for Fairy.

## §2 The source table

### 2.1 Where the facts come from

- **No checkout here holds EoS's item tables.** `docs/audit/loot-pool-sources.md`
  §1 found the same for loot. The authoritative data is in the ROM, which
  this repository cannot carry, and pmdsky-debug has the effect enum but not
  the per-item table.
- **Bulbapedia** sits behind a Cloudflare challenge for automated clients
  (403 to the fleet's fetcher and to a plain HTTP client). It was not
  pursued further.
- **The Mystery Dungeon Wiki** has one page per EoS exclusive item, in the
  category "Explorers of Sky Exclusive Items". Each page has an infobox (the
  ROM item id, rarity, price), the compatible Pokémon, the location (locked
  chamber floors, job rewards, Treasure Boxes, the Swap Shop's inputs, eggs,
  Special Episodes) and one sentence of effect with its numbers. The pages
  carry ROM ids, which is the sign of datamined facts.
  - It agrees with every row the owner's rules name: 17 Silks in chambers,
    17 Dusts as 5★ job rewards, the 2★/3★ swap shapes, the 33 legend floors
    and the 15 egg items.
- **The pipeline**, the docs/faq pattern (third-party writing stays local;
  the facts are committed):
  - `pnpm run fetch:exclusive-items` writes
    `docs/faq/eos-exclusive-items.wiki.json` (gitignored; about twenty API
    requests).
  - `pnpm run generate:exclusive-items` writes
    `src/app/shared/config/exclusive-items/eos-exclusive-items.generated.ts`.
    Its `--check` fails when the table would change.
  - The wiki's wording is never kept. Effects become `ExclusiveEffect`
    data, and the audit describes each in its own words.

### 2.2 What is in it

| Group | Items | Shape |
|---|---|---|
| Type | 72 | 18 families, EoS's 17 and Fairy (§2.5): Silk 1★ (locked chamber), Dust 1★ (5★+ job), Gem 2★ (Silk + Dust), Globe 3★ (all three) |
| Species | 790 | 108 lines of 1★, 1★, 2★, 3★; 340 single 3★ items for any five exclusive items; the Eevee and Tyrogue branches (one 3★ per evolution, traded from the base form's three); the Phione line also has the any-five Marine Cache |
| Legend | 33 | one 3★ item per legendary, a fixed floor of Zero Isle (N, E, S, W), Deep Miracle Sea, Concealed Ruins or Deep Spacial Rift |
| Egg | 15 | one per baby Pokémon (Pichu's Thundershard, Togepi's Egg Shard …), 3★, may come with that baby from an Egg |

By rarity, EoS's 906: 254 1★, 127 2★, 525 3★. Fairy adds two 1★, one 2★
and one 3★. The two families in the request are both
there:

- **Grass:** Grass Silk (Sp. Atk +10, Sp. Def +7; Mt. Mistral B15F
  chamber), Grass Dust (Def +7, Sp. Def +7; 5★ job), Grass Gem (speed +1 in
  Sunny), Soothe Globe (Fire moves do no damage).
- **Scizor:** Scizor Wing (Atk +5), Scizor Card (Sp. Def +3), Steel Charm
  (Atk +5, Sp. Def +3) and Red Armlet (Flying damage heals). Scyther's own
  line (Scyther Fang, Scyther Card, Ambush Rock, Strike Ruff) helps both
  species too.

### 2.3 Stars come from the swap rule

**The swap rule, in plain words.** Stars say how rare an exclusive item is,
and in EoS they follow from how you get the item:

- **1★ is found.** It sits in a locked chamber, is paid for a job, or comes
  out of a Treasure Box.
- **2★ is a trade of two.** Hand Croagunk a family's two 1★ items and he
  gives you its 2★ item. Grass Silk + Grass Dust → Grass Gem.
- **3★ is a trade of three.** Hand him the two 1★ items and the 2★ item and
  he gives you the 3★ item. Grass Silk + Grass Dust + Grass Gem → Soothe
  Globe.
- **3★ is also any five.** A family with no 1★ and 2★ chain has a single 3★
  item, and Croagunk gives it for any five exclusive items.
- **Legend and egg items are 3★**, and Croagunk never trades for them.

So the way to get an item fixes its stars, and the table takes stars from
the way, not from a rarity field.

**Checked against Serebii.** The wiki's rarity field disagrees with the
rule on nine pages: four are blank, four 2★ swaps are marked 1★, and a 3★
triple swap is marked 1★. Serebii's Croagunk Swap Shop table
(<https://www.serebii.net/dungeonsky/croagunk.shtml>, read 2026-12-12)
lists all nine. Its stars agree with the swap rule on every one: Dawn
Jewel, Endure Rock and Flash Tag are 2★, Kindle Scarf, Guard Sand and Value
Ruff are 3★, and Meowth Fang, Luxray Claw and Buizel Card are 1★. Serebii
calls Value Ruff "Playful Ruff", with the same effect and recipe. So the
owner does not need to paste anything for the stars. Each disagreement stays
on its row (`sourceRarity`) and in the audit's "Gaps in the source".

### 2.4 Who an item helps

- **Type item:** every team member of that type, either of its two types.
  The row says `{ type }`, never a species list, so a species EoS never had
  (generation 5 and later) is helped when it has the type. The type is the
  one this game gives the species, which is mainline's today. So Clefairy,
  Normal in EoS and Fairy here, is helped by the Fairy items and not the
  Normal ones.
- **Species item:** the listed species, EoS's spelling (formes in
  parentheses). A species EoS never had has no items.
  - Two wiki pages named a wrong Pokémon, so one member of the line got
    nothing (player report, corrected 2026-12-29): Impact Torc listed
    Nidorino for Nidorina, and Hail Scarf listed Snover for Snorunt. The
    lines' other items and Serebii's Swap Shop table give the whole line.
    The generator puts both right (`COMPATIBLE_CORRECTIONS`), and
    `exclusive-item-helps.spec.ts` holds every item to its whole line.
- **Egg item:** the one Pokémon that hatched with it, not its species.
- **Escort clients** count as team members while they travel with the team
  (rule 3).

### 2.5 The Fairy family (owner, 2026-12-12)

EoS has 17 types and no Fairy family. The owner's rule for a gap like this is
to follow mainline Pokémon, and mainline has Fairy, so the game adds one
family in the type families' exact pattern. The rows are
`EXCLUSIVE_ITEM_ADDITIONS` (`exclusive-item-additions.ts`), and each is
marked as an addition, so the audit and the spec keep EoS's 906 apart.

| Item | ★ | Effect | Source | Why this one |
|---|---|---|---|---|
| Pixie Silk | 1 | Sp. Atk +10, Sp. Def +7 | locked chamber, Side Path B15F | EoS gives this pair to the special-leaning types (Fire, Water, Grass, Electric, Ice, Psychic). B15F is where all four Silks outside Zero Isle sit. The dungeon is §5.1's rule for Fairy |
| Fairy Dust | 1 | Def +7, Sp. Def +7 | "???" reward, job of 5★ or more | the defensive Dust (Water, Grass, Ice, Rock, Steel) |
| Fairy Gem | 2 | no negative status in Fog | swap: Pixie Silk + Fairy Dust | mainline's Misty Terrain is the Fairy field that stops status, and Fog is EoS's misty weather |
| Pixie Globe | 3 | Poison moves do no damage | swap: all three | every EoS Globe guards against a type its own type is weak to. Fairy's weaknesses are Poison and Steel, and Rock's Globe already takes Steel |

The names are mainline's where it has one (the Fairy Gem, from generation
6), and otherwise follow the Pixie Plate, mainline's Fairy plate. The Fairy
family takes no species items: mainline has no exclusive items to copy, and
EoS's species lines stay EoS's.

### 2.6 The Spanish names

Every exclusive item with a registry row has `item_names.id.<itemId>` in
`en.json` (the registry's `name`) and `es.json`. Explorers of Sky came out in
Spanish, and WikiDex's "Objeto característico (Pokémon Mundo misterioso)"
lists its names per species with their stars
(<https://www.wikidex.net/wiki/Objeto_caracter%C3%ADstico_(Pok%C3%A9mon_Mundo_misterioso)>,
revision 3439773, read 2026-12-22). It has all 906. No second source was found
to check it against.

Of the 909 names, 889 are the game's own:

- 758 as WikiDex writes them. The game shortens a species its own way
  (Persian Claw is "Siangarra", Clefairy's is "Fairygarra"), and that stays.
- 125 with a word the DS screen cut short written out: "Pañ." is "Pañuelo",
  "Alh." is "Alhaja", "Elec." is "Eléctrico" or "Eléctrica".
- 6 with the spelling put right: Alhaja Algodón, Gema Lodo, Lazo Antojo, Lazo
  Cellisca, Lazo Vigilia, Toga Huida.

The other 20 are this game's:

- 15 where the Spanish game has a second word for a shape, and one shape is
  one word here (`item-name.spec.ts`, `SHAPES`). Eleven Capes are "Sayo" there
  and "Capa" here, as the other Capes are: Bouquet, Frozen, Glacier, Gliscor,
  Honch, Mirage, Rigid, Sala, Skar, Straw and Tenta. The rest are Banda Dragón
  ("Fajar Dragón" on WikiDex), Collar Pooch ("Dije Pooch"), Corona Gotas
  ("Florón Gotas") and Diente Oscuro ("Fauce Oscura").
- 1 WikiDex has wrong: it gives Zubat's Dodge Bow the name of Golbat's Absorb
  Scarf ("Pañ. Succión"). It is Lazo Esquiva here.
- 4 Fairy items (§2.5), which the Spanish game never had: Seda Duende, Ceniza
  Hada, Joya Hada and Globo Duende ("Duende" is the Pixie Plate's Spanish name).

Evolve Charm has no registry row yet (§11.2), so it has no name row either.
The Spanish game calls it "Amuleto Muda".

## §3 How bag items work

- **From the bag.** A copy in the player's bag works, and one that is held
  does nothing. The category is `exclusive`: never held, thrown, eaten or
  sold by a shop. Doc 53 §1.3's checklist is the list of sites a category
  touches.
- **Stacking** (rule 2). Different items add up. A second copy of one item
  does nothing.
- **Lost on defeat like any item** (rule 4). This game's rule for any item
  is the collapse cut (`collapseItemLossPct`, half of each, rounded down), so
  a lone copy is lost on a faint.
- **One hook.** The engine reads the bag's exclusive items through one
  function (pure over the bag and the team) on every bag change and on a
  member joining, the way held bonuses are added and removed with a sign
  today. Nothing reads the bag at a damage site.
- **Co-op** (§9 Q2). Every compatible Pokémon on the team, which in a party
  dungeon includes the other players' Pokémon. Copies held by two players
  are still one item. Only the set of item names crosses the wire, through a
  `parse*` validator in `multiplayer/lib/parse.ts`.

## §4 Effects mapped onto the engine

`EXCLUSIVE_EFFECT_ENGINE` (`exclusive-effects.ts`) has one row per kind:
`exists` (the engine has this exact mechanic, so the item only grants it),
`adapt` (a near mechanic needs a gate or a parameter) or `new`. The audit
carries the same table with each kind's path and whether it is wired yet.

| Kind | Items | Engine | Kind | Items | Engine |
|---|---|---|---|---|---|
| `statBoost` | 360 | exists | `berryHeal` | 6 | new |
| `typeAbsorb` | 176 | exists | `xpOnDamage` | 6 | adapt |
| `counterStatus` | 58 | adapt | `boxDropUp` | 5 | adapt |
| `maxHpBoost` | 30 | exists | `drainFull` | 5 | new |
| `weatherSpeed` | 26 | adapt | `hiddenStairsUp` | 5 | adapt |
| `statusImmunity` | 19 | exists | `ppSaver` | 5 | exists |
| `weatherEvasion` | 18 | exists | `thrownBounce` | 5 | adapt |
| `typeGuard` | 18 | adapt | `weatherDamageImmunity` | 5 | adapt |
| `explosionGuard` | 13 | new | `weatherDoubleStrike` | 5 | exists |
| `pierceScreens` | 13 | new | `extraPpCost` | 4 | exists |
| `weatherStatusGuard` | 13 | adapt | `kecleonShopUp` | 4 | adapt |
| `critImmunity` | 11 | exists | `thrownGuard` | 4 | adapt |
| `ppBoost` | 11 | new | `endureChance` | 3 | adapt |
| `physicalCounter` | 10 | adapt | `longToss` | 3 | new |
| `ppOnDamage` | 9 | new | `lowHpWarp` | 3 | adapt |
| `regenScale` | 9 | adapt | `pokeDropUp` | 3 | new |
| `damageTakenScale` | 8 | adapt | `allyPassThrough` | 2 | new |
| `typeMatchupUp` | 8 | adapt | `attackerSlow` | 2 | adapt |
| `xpScale` | 7 | new | `floorFullHeal` | 2 | new |
| `pickupUp` | 2 | adapt | `waterRegen` | 2 | new |
| `absorbTeamPoison` | 1 | new | `damageDealtScale` | 1 | adapt |
| `floorPpRestore` | 1 | new | `invisibleWhenHit` | 1 | adapt |
| `moveReflect` | 1 | adapt | `speedUpWhenHit` | 1 | adapt |
| `statDropImmunity` | 1 | exists | `statMovesShareParty` | 1 | new |
| `statusReflect` | 1 | adapt | `typeShiftResist` | 1 | new |
| `waterCure` | 1 | new | `weatherStatusImmunity` | 1 | adapt |

Four of these needed more than a hook:

- **`typeShiftResist`** (AI Brooch): the damage path typed both sides from
  the species. EX-6g tells it a body's changed type (§8).
- **`counterStatus`**: Seal, Constriction and a male-only infatuation were
  statuses or gates the engine did not have. EX-6b mapped all three (§8).
- **`xpScale`**: Evolve Charm gives no number in the source (§11.2). EX-6g
  built the kind without it (§8), and EX-6h gave the other six EoS's 12%.
- **`typeMatchupUp`**: the source says "more damage". EoS gives no
  multiplier: it reads the matchup as neutral (§8, EX-6c).

## §5 Sources onto this game

| EoS source | Items | Here |
|---|---|---|
| Locked chamber at a fixed floor, Key needed | 17 Silks, 33 legend items, the Pixie Silk | Built (§8, EX-3b and EX-5): each lies in the sealed chamber (doc 30 §1.3.3) of one fixed floor, and that floor always has a sealed staircase on an expedition. None of the ten EoS dungeons can hold its items here, so the floor is §5.1's rule |
| "???" reward on a 5★+ job, when the client's species has no 1★ item | 17 Dusts, the Fairy Dust | Built (§8, EX-3c): half of the 5★ daily notices that can carry one also pay a Dust, `boardDust`. Client-side like `boardTreasure`, chosen by the notice id, grant id `mission:<id>:exclusive`. The species rule reads the notice's client (`CLIENT_SPECIES`) |
| Treasure Box, appraised (foes drop them) | 220 species 1★ | A Treasure Box item of its own, which Xatu appraises beside the deposit boxes (built, §8 EX-4a). A foe the team knocks out on an expedition leaves one 2% of the time (built, §8 EX-4b). A Collector's 4% deposit box is a roll of its own beside it. A `boxDropUp` egg item doubles the Treasure Box's chance for its own Pokémon's knockouts (built, §8 EX-4c). Half of the exclusive items inside fit the foe that left the box, and 2 boxes in 10 hold an ordinary item (built, §8 EX-4d) |
| Croagunk's Swap Shop, named inputs | 264 | Built (§8, EX-2): Croagunk's counter on the Guild Grounds, behind the music stall, with EoS's recipes, inputs only (§9 Q4). The Fairy Gem's and Pixie Globe's swaps make 266 |
| Croagunk's Swap Shop, any five | 340 | The same counter. Any five exclusive items buy one, from the families the player's team can use, as in EoS |
| Hatched from an Egg | 15 | Built: a hatchling can bring its item (EX-8, [doc 91](91-eggs.md) §6) |
| Special Episode | 1 (Sun Scarf, also any-five) | No Special Episodes; the swap is enough |

### 5.1 Where the chamber items go (owner, 2026-12-12)

**The rule:** each chamber item goes to our deepest dungeon whose theme
matches the item's type, at the EoS floor number. It covers all 51 (17
Silks, 33 legend items and the Pixie Silk), because none of EoS's ten
chamber dungeons can hold its items here:

- 40 sit in dungeons this game does not have: Zero Isle's four (36) and
  Midnight Forest, Lake Afar, Mt. Mistral and Shimmer Hill (one Silk each).
- 6 sit in Deep Miracle Sea and Deep Spacial Rift. Our Miracle Sea and
  Spacial Rift are mid-game dungeons with no "Deep" post-game variant.
- 4 sit at Concealed Ruins B29F, and our Concealed Ruins has 22 floors.

How the rule reads, as `chamberPlacements()` computes it
(`exclusive-chamber-placements.ts`):

- **The item's type.** A type item's own type. A legend item's legend's
  primary type in this game (`LEGEND_TYPE`, which the spec holds to the
  species data).
- **The theme.** `TYPE_THEME` maps each type onto the registry's theme tags.
  Normal and Fairy go to meadow, Fighting to mountain, Ground to desert,
  Psychic to space, Bug to forest, Ghost and Dark to spooky, Dragon to sky,
  and every other type to the tag of the same name.
- **The deepest.** The most regular floors, the later unlock on a tie.
- **The floor.** The EoS number (B19F stays B19F, and "Deep Miracle Sea 3"
  is B3F). Every one fits its dungeon, and the spec fails the day one would
  not.

Where they land: Future Temporal Tower 14 (Psychic and Steel), Silent Chasm
6 (Ghost, Dark and Poison), Golden Chamber 5, Hidden Highland 5, Sealed Ruin
4, Water Maze 4, Ice Maze 3, Side Path 3, Desert Region 2, Rock Path 2,
Uproar Forest 2 and Northern Range Peak 1. Each item's row is in the audit's
"Locked-chamber placements", which also says whether the item lies there yet
(§8, "As built (EX-5)").

## §6 Bag impact

- **Slots.** Each copy takes one bag slot (exclusive items do not stack in
  EoS's bag either). Bags are 28 to 56 slots by rank (`rank.config.ts`), so
  a full type family is 4 slots. A swap spends its inputs, so a Globe is 1
  slot where its three inputs were 3. That is EoS's trade, kept.
- **Storage.** A shelf of their own since 2026-12-30, 2,000 spaces, one per
  copy (doc 57 §10). Until then Kangaskhan, one space per copy (doc 57 §1). Her ladder was
  sized against about 220 kinds, so on 2026-12-27 the owner raised it to 200
  at Normal and 1,000 at Guildmaster (doc 57 §2). That holds every exclusive
  item, but not one of everything she takes.
- **The bag row** (doc 85's `app-bag-row`) gets a "works from the bag"
  marker, in glyph and word. The item box names who it helps on the current
  team.
- **Who can use it** (owner, 2026-12-22): one plain line in the description,
  no portrait and no type icon, and no mark on the item's icon or by its
  name. A family is its base Pokémon alone ("Torchic and its evolutions can
  use it."), one species is "Only Lapras can use it.", an egg item "Only the
  Elekid that hatched with it can use it.", a type item "Any Water-type
  Pokémon can use it." Explorers of Sky stops at its own Pokédex, so an
  evolution the item does not help is named: "Eevee and its evolutions can
  use it, except Sylveon." Two items list Pokémon of no one family and name
  them all. `exclusiveWhoLine` says it, held to the bag hook's test for every
  item by its spec. It is in the bags' item box, the shared detail pane
  (`app-pmd-item-shelf`: storage, the shops, the Trade Post, trades) and
  Croagunk's Swap Shop. That line says whom, so the item box's description is
  the effect alone, and the pane's and the Swap Shop's is "Works from bag"
  and the effect. Pictures:
  [`previews/exclusive-who/`](previews/exclusive-who/).
- **The Status panel** (owner, 2026-12-29): "Items in the bag that help"
  lists the exclusive items that work for that Pokémon, each with what it
  does, right under the stats, in the dungeon and in town. It is absent
  when none helps. In a party an item from somebody else's bag says so.
  - In town the numbers count them too, by the dungeon's own bag hook
    (`rosterStatusSubject` over `exclusiveGrants`), and so do Chansey's desk's.
    A Pokémon in storage is read there as if it came along, so its numbers do
    not change when it joins the party.
  - On a floor the list is what the hook last worked from
    (`floorBagItems`), so it and the numbers change together. An item that
    makes Hidden Stairs or Kecleon Shops likelier is listed only when the run
    started with it: one picked up on the way does nothing until the next run.

## §7 Tracking (built)

| File | What it is |
|---|---|
| `shared/config/exclusive-items/eos-exclusive-items.generated.ts` | the source table, 906 rows (§2) |
| `shared/config/exclusive-items/exclusive-item-additions.ts` | the Fairy family (§2.5), and `EXCLUSIVE_ITEMS_TABLE`, the 910 rows the tracking reads |
| `shared/config/exclusive-items/exclusive-chamber-placements.ts` | where each chamber item sits here (§5.1), and `builtChamberPlacements()`, the ones that lie there now (§8 EX-5), with its spec |
| `shared/config/exclusive-items/exclusive-effects.ts` | the effect kinds and `EXCLUSIVE_EFFECT_ENGINE` (§4) |
| `shared/config/exclusive-items/exclusive-items.tracking.ts` | `EXCLUSIVE_ITEMS_NOT_BUILT` (1), `EXCLUSIVE_EFFECT_KINDS_WIRED` (`statBoost`, `maxHpBoost`, EX-1c's `typeAbsorb`, `statusImmunity`, `critImmunity`, `statDropImmunity`, `extraPpCost`, EX-1d's `weatherEvasion`, `weatherDoubleStrike`, `ppSaver`, and EX-6a's `weatherDamageImmunity`, `weatherStatusImmunity`, `pierceScreens`, `damageTakenScale`, `damageDealtScale`, `physicalCounter`, EX-3a's `weatherSpeed`, `weatherStatusGuard`, `typeGuard`, EX-6b's `counterStatus`, EX-6c's eleven, EX-4c's `boxDropUp`, EX-6d's four, EX-6e's six, EX-6f's seven and EX-6g's three, §8), `EXCLUSIVE_ITEMS_VERIFIED` (eighty-two: five EX-1b, six EX-1c, five EX-1d, one EG-7, eight EX-6a, nine EX-3a, nine EX-6b, thirteen EX-6c, one EX-4c, five EX-6d, seven EX-6e, ten EX-6f, three EX-6g) |
| `features/dungeon/lib/exclusive/` | the bag hook (§3, EX-1b): `exclusive-bag-hook.ts` (each member's grant, pure) and `exclusive-grant.ts` (putting it on a body); `exclusive-mechanics.ts` (EX-1c, EX-1d, EX-6a, EX-3a, EX-4c, EX-6e), the bag items that give an ability mechanic, PP Saver, one of EX-6a's readers (`exclusivePiercesScreens`, `exclusiveDamageDealtScalar`, `exclusiveDamageTakenScalar`, `exclusiveCounter`), a weather's speed (EX-3a, `exclusiveWeatherSpeeds`) or a better Treasure Box chance (EX-4c, `exclusiveBoxDropScalar`), an item's own amount (EX-6e, `exclusiveAmountOfKind`), an explosion's guard (EX-6f, `exclusiveExplosionGuard`), an Exp. award's share (EX-6g, `exclusiveXpScalar`), and `weatherHolds`, the weather rows' test with Clear in it; `exclusive-counter-status.ts` (EX-6b), the statuses laid on an attacker; `exclusive-on-hit.ts` (EX-6c), the other reactions to a hit; `exclusive-throw-guard.ts` (EX-6c), the throws turned away; `exclusive-type-shift.ts` (EX-6g), the type a hit gives its holder |
| `features/dungeon/lib/status/floor-bag-items.ts` | the bag items a body's Status panel lists on a floor (§6); in town `rosterStatusSubject` (`describe-status.ts`, beside it) works out the list and the numbers |
| `features/dungeon/lib/secret-room/exclusive-chamber.ts` | which exclusive items a floor's sealed chamber holds, and on which tiles (§8, EX-3b and EX-5) |
| `features/town/lib/missions/board-dust.ts` | which daily notices pay a type Dust, and which Dust (§8, EX-3c) |
| `features/town/lib/swap-shop/swap-shop.ts` | the Swap Shop's recipes, which are offered and what a swap spends (§8, EX-2a) |
| `shared/lib/items/exclusive-floor-boosts.ts` | what a run's bags raise on its floors (§8, EX-6d): which items, whom they must help, and the raised chances |
| `shared/lib/items/exclusive-item-helps.ts` | who an item helps (§2.4), the one test the hook and the bag share, and `gameSpeciesName`, EoS's spellings made this game's |
| `shared/config/exclusive-items/exclusive-items-status.ts` | each item's computed status |
| `ItemDef.exclusive` | `{ eosName, stars, appliesTo, effect }`: what a registry row claims to implement. Set on the 909 `exclusive` rows (EX-1a's 629, EX-6a's 38, EX-3a's 57, EX-6b's 58, EX-6c's 35, EX-6d's 20, EX-4c's 5, EX-6e's 23, EX-6f's 34, EX-6g's 10, §8) and on no other |
| `shared/config/exclusive-items/exclusive-item-defs.ts` | `EXCLUSIVE_ITEM_DEFS`, one registry row per source item of EX-1's ten kinds and each kind EX-6 and EX-3 wire (`EXCLUSIVE_ROW_KINDS`), built from the source row (§8, "As built (EX-1a)") |
| `shared/config/treasure-box.config.ts`, `shared/lib/items/treasure-box.ts` | the Treasure Box (§8, EX-4a): its id, name and sprite, and what is inside it with the draw |
| `shared/config/exclusive-items/exclusive-effect-text.ts` | the effect wording, one source for the items' Info text and the audit |
| `exclusive-items-fidelity.spec.ts` | the unit suite's gate (below) |
| `shared/config/exclusive-item-art.config.ts` | each item's icon (§8 EX-7): `EXCLUSIVE_ITEM_ART`, EoS's sprite and palette per item, and `exclusiveItemTexture(eosName)`, the `ItemDef.texture` its registry row draws with. `exclusive-items/exclusive-item-art.spec.ts` holds every row with `exclusive` to it, so the bag, storage, the dungeon floor and the asset map's Items tab show the table's look |
| `docs/audit/exclusive-items.md` | every item with its family, ROM id, ★, who it helps, effect, source and status; `pnpm run audit:exclusive-items -- --write`, `--check` in `scripts/audit-exclusive-items.spec.ts` |

**Statuses.** These are computed, never written by hand:

These statuses count effects, not sources: where a player gets an item is the
item manifest's to say (`features/dev-tools/lib/item-manifest/`, doc 43 M1),
and its spec holds each of the 72 type items to a source (§8, EX-3d).

- **Not started:** no registry row, or a row that differs from the source,
  or an effect kind the engine does not read from the bag yet.
- **Built:** the row equals the source, and its kind is wired.
- **Verified:** built, and named with the spec that checks it in play.

**What fails** (`exclusive-items-fidelity.spec.ts`):

- an item implemented with other stars, compatibility or effect than EoS's,
  or naming no source item, or implemented twice;
- the unbuilt count differing from `EXCLUSIVE_ITEMS_NOT_BUILT`. It is higher
  when an implementation went missing or the source grew. It is lower when an
  item was built, and then the number is lowered: a ratchet like
  `lib-allowlist.mjs`;
- a source sentence left unclassified, or an effect kind with no engine row;
- a verified item that is not built, or whose spec does not exist;
- the families drifting from EoS's shape: 17 EoS type families and the
  Fairy family, each of 1/1/2/3★, 33 legend chamber items, every swap input
  an item, and the request's Grass and Scizor rows;
- an addition other than the Fairy family's four, or one not marked;
- a chamber item with no place here, a floor that is not the EoS number or
  past the dungeon's end, or a dungeon that is not the deepest of the
  item's theme (`exclusive-chamber-placements.spec.ts`).

## §8 Children

| # | Ticket | Depends on |
|---|---|---|
| EX-1 | The `exclusive` category (doc 53 §1.3's sites), the bag hook (§3), the co-op name set, and the `exists` kinds wired (`statBoost`, `typeAbsorb`, `maxHpBoost`, `statusImmunity`, `weatherEvasion`, `critImmunity`, `weatherDoubleStrike`, `extraPpCost`, `ppSaver`, `statDropImmunity`: 627 items' effects) | owner approval |
| EX-2 | **Done** (as built below). Croagunk's Swap Shop: the counter, EoS's recipes, any-five | EX-1 |
| EX-3 | **Done** (as built below). The type families (72, Fairy included): `weatherSpeed`, `weatherStatusGuard` and `typeGuard` (EX-3a), chamber Silks where §5.1 puts them (EX-3b), Dusts on 5★ notices (EX-3c), and the item manifest and the wiki (EX-3d) | EX-2 |
| EX-4 | Foe-dropped Treasure Boxes and their appraisal, then the species lines wave by wave, most-used effects first. EX-4a is the box and its appraisal, EX-4b the foes that drop it, EX-4c the egg items that raise the chance, EX-4d what a box holds by the foe that left it (all built, below) | EX-2 |
| EX-5 | The legend items at their floors (§5.1) | EX-3 |
| EX-6 | The `adapt` kinds, then the `new` ones, each lowering the ratchet as its items land | EX-1 |
| EX-7 | Art: EoS's own icon for each item, its item sprite in its palette (98 looks for 910 items; EoS tints only the Silks by type), 52 of them PMDO files and 46 exported from the owner's Explorers of Sky (uploaded 2026-12-22). Table `exclusive-item-art.config.ts`, list `docs/art/exclusive-items/README.md` (#7097). Each registry row's `texture` is `exclusiveItemTexture(eosName)`, held by `exclusive-items/exclusive-item-art.spec.ts` (EX-7.3), which also named the one bag id another row held: `lucky_charm`, the garden's Lucky Charm (EX-1a gave EoS's the id `chansey_lucky_charm`, so the list is empty now). Pending the owner's upload, on `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`) until the CDN has them: `Belt_Purple`, `Belt_Red`, `Bottle_Blue`, `Brooch_Gold`, `Cape_White`, `Charm_DarkBlue`, `Charm_Gray`, `Charm_Yellow`, `Crystal_Pink`, `Fang_Gray`, `Hair_Brown`, `Hat_Blue`, `Hat_Gold`, `Hat_Gray`, `Hat_Yellow`, `Heart_2_Pink`, `Horn_DarkBlue`, `Horn_Tan`, `Key_LightBlue`, `Leaf_Green`, `Medal_Gray`, `Orb_LightPurple`, `Rock_2_Blue`, `Rock_2_Gold`, `Rock_2_Purple`, `Rock_2_Red`, `Rock_2_White`, `Rock_2_Yellow`, `Scarf_2_Blue`, `Seed_Pink`, `Silk_Clear`, `Silk_Magenta`, `Silk_Violet`, `Slab_Yellow`, `Song_Blue`, `Specs_Gray`, `Tail_2_White`, `Tail_Brown`, `Tooth_White`, `Torc_Blue`, `Torc_Gold`, `Torc_Gray`, `Torc_LightBlue`, `Torc_Red`, `Torc_Silver`, `Wing_LightBlue` (each `item/<key>.None.png`); until then those items' icons 404 and the bag draws its stand-in | in parallel |
| EX-8 | Eggs that hatch after one day: the plan (§11.1, [doc 91](91-eggs.md)), which makes the 15 egg items and egg moves on a hatched Pokémon possible | filed 2026-12-12 |

### As built (EX-1a, 2026-12-19, parent #7091)

EX-1a makes the items exist as items. It wires no effect kind, so
`EXCLUSIVE_EFFECT_KINDS_WIRED` is still empty and `EXCLUSIVE_ITEMS_NOT_BUILT`
is still 910: an item is built only when its kind is wired as well.

- **The category.** `exclusive` is an `ItemCategoryId`, and doc 53 §1.3's
  sites decide it: the legacy `ItemCategory` enum, trade (`never`, §9 Q5),
  the bag sort (last, after the Egg), the shop's kind label
  (`story.shop.kind.exclusive`) and the wiki's trade phrase. Storage needed
  no change then: the category fell into Kangaskhan's pool, one space a copy,
  until it got its own shelf (§6), and `storage-pools.spec.ts` pins it.
- **The rows.** `EXCLUSIVE_ITEM_DEFS` has one row per source item whose
  kind is one of EX-1's ten: 629, EoS's 627 and the Fairy family's Pixie
  Silk and Fairy Dust. Each is built from its source row (`exclusiveItemDef`)
  and shares that row's `appliesTo` and `effect` objects rather than copying
  them. The id is `exclusiveItemId(name)`, except Chansey's Lucky Charm,
  which is `chansey_lucky_charm` because the garden's Lucky Charm had
  `lucky_charm` first; it keeps EoS's name.
- **Never sold, stocked, held or thrown.** Buy and sell prices are 0, and so
  are the shop and stall weights. No row is floor loot, stacks or is
  vault-eligible, so none is listed or sent by Post Vault. Shops never stock
  or buy one: the town counter's buy-back skips a 0-Poké row, and the dungeon
  Kecleon refuses with `dungeon.log.shop.wont-buy`. Swalot offers no row
  for one and refuses an offer that names one. Using one, giving it to hold
  or throwing it is refused with `dungeon.log.item.exclusive`, and the item
  and the turn are kept. The market generator leaves the category out
  (`OFF_MARKET_CATEGORIES`), so the pmd-contracts market table did not
  change.
- **Words.** The Info text says the item works from the bag, whom it helps
  and what it does, in this game's words (`exclusive-effect-text.ts`, which
  the audit reads too). While its kind is unwired it adds "Its effect is not
  in the game yet."
- **The wiki's item tables and `/wiki/items/` leave them out** until EX-4
  lists the species lines (§11.6). The type items have a wiki topic of their
  own (EX-3d). The item manifest (doc 43 M1, `item-manifest.ts`) lists an
  exclusive row only when a source hands it out: the five egg items below
  under their hatch, since EX-5b each item in a sealed chamber and each Dust
  a daily notice pays, and since EX-3d the type Gems and Globes
  (`grant-tables.ts`).
- **The rows do nothing until their kind is wired** (EX-1's bag hook, then
  EX-6).
- **Egg items.** Five egg items use these kinds: Thundershard, the Yellow,
  Red and Blue Jewels and Guard Sand. A hatchling's item of those five is now
  handed over at the hatch, and one bound before reaches the bag at the next
  hub entry (`deliverOwedItems`). They start working when their kind is
  wired. The other ten still wait in their binding until their rows exist.
- **Icons.** Each row draws EoS's own look from EX-7's art table
  (`exclusiveItemTexture(eosName)`, `exclusive-item-art.config.ts`), as
  `exclusive-items/exclusive-item-art.spec.ts` requires. (EX-1a first drew
  one existing CDN texture per shape; that stand-in table went when EX-7.3
  landed.) `scripts/audit-item-assets.ts` reads the art table's keys and
  HEAD-checks each one. The last 46 were uploaded on 2026-12-22. Since `lucky_charm` stays the garden's item and EoS's is
  `chansey_lucky_charm`, the art guard's list of taken bag ids is empty.

### As built (EX-1b, 2026-12-21, parent #7091)

EX-1b builds the bag hook (§3) and wires its two stat kinds: 390 items, the
360 `statBoost` (the Fairy family's Pixie Silk and Fairy Dust among them)
and the 30 `maxHpBoost` (four of them egg items). `EXCLUSIVE_ITEMS_NOT_BUILT`
is 520.

- **One pure function.** `exclusiveGrants(set, team)`
  (`features/dungeon/lib/exclusive/exclusive-bag-hook.ts`) takes a set of
  `ExclusiveBagEntry`, the party channel's shape, so EX-1e can hand it the
  party's sets unchanged. Today the set is the player's own:
  `exclusiveBagEntries` over the bag's loose piles, the team's roster ids and
  the bindings from `CARRIED_EGG.itemBindings()`. An item counts only with an
  `exclusive` row and a wired kind; each item counts once per member, so a
  second copy adds nothing and different items add up; an egg item asks
  `eggItemHelps`, everything else `exclusiveItemHelps`.
- **Who it helps.** `exclusiveItemHelps` (`shared/lib/items/`) reads the
  species' types in this game for a type item, and compares base species for
  a species item, so a Mega or a move's forme is helped as its base.
  `gameSpeciesName` turns the source's spellings into this game's
  (`Nidoran♀` is `Nidoran-F`, every Unown letter is `Unown`, the Sandy Cloak
  is `Wormadam-Sandy`, the East Sea `Shellos-East`), and its spec resolves
  every `appliesTo` name in the table. `eggItemHelps` uses the same species
  test.
- **Applied with a sign.** `applyExclusiveGrant` brings a body from the grant
  it records (`EntityStats.exclusiveGrant`) to the new one. The four stats
  move with `addCombatBonus`, as a held band's do; max HP moves with HP, as
  `applyPermanentBoosts` does, and as it comes off HP is held to the new
  maximum. A body that is down stays at 0 HP. Since the record sits on the
  stats it changed, the stairs and a leader switch (`statsAfterRebuild`,
  the carried ally stats) copy both, and nothing is applied twice.
- **Where it runs.** `TurnEngine.syncExclusiveGrants`, the one path: as the
  floor starts, at the top of each round and before each body's turn, on the
  leader and the allies on the grid (never a teammate's mirror). The store
  makes a new `inventory` array on every change, so an unchanged bag and team
  cost one comparison. The scene turns it on for dungeon runs and boss floors
  (`setExclusiveBag`) and leaves it off in a dojo bout or a spar. It runs
  once more before a resumed run's saved HP is put back, so that HP is read
  against the maximum it was saved under. The Colosseum and the yard have no
  turn engine.
- **Behavior (decided).** Gastro Acid, Mold Breaker and Klutz do not touch
  it, and it draws no RNG: both golden replays are unchanged. A sticky pile
  does not work from the bag, as in Explorers of Sky. A party run's escort
  client is left out for now: its max HP crosses floors in the shared carry
  without the record, so a grant would be added on every floor. EX-1e
  brought the party's sets in and left the escort out too (§11.3). A dungeon Kecleon
  refuses exclusive items (EX-1a), so the only ways out of the bag in a run
  are putting one down, a Trip Trap and the collapse cut (and a swap, once
  EX-2 builds the Swap Shop).
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`, a real turn engine in
  `exclusive-bag-hook.engine.spec.ts`): Grass Silk and Grass Dust (a Grass
  member and not a Fire one, a dual type once, the two adding up, a second
  Silk adding nothing), Scizor Wing (Scyther and Scizor), Leafy Tie (a
  species `maxHpBoost`) and Yellow Jewel (the Elekid it is bound to, not
  another). The same spec takes the bonus off a put-down item and a Trip
  Trap's, and carries the stats down the stairs and across a switch.
- **Overlap with doc 91.** Doc 91 §13 lists "EX-1's hook calling
  `exclusiveBagEntries` and `eggItemHelps`" under EG-7 (#6573). That part is
  built here.

### As built (EX-1c, 2026-12-21, parent #7091)

EX-1c wires the five defensive `exists` kinds through the ability engine's
chokepoint: 211 items, 176 `typeAbsorb`, 19 `statusImmunity`, 11
`critImmunity`, 4 `extraPpCost` and 1 `statDropImmunity`.
`EXCLUSIVE_ITEMS_NOT_BUILT` is 309.

- **The hook names the items.** `exclusiveGrants` adds a `mechanics` list
  to each member's grant: the registry ids, in id order, of the items whose
  kind is one of the five (`EXCLUSIVE_MECHANIC_KINDS`). `applyExclusiveGrant`
  records it on `EntityStats.exclusiveGrant` beside the stats, as it is,
  since nothing in the stats moves for a mechanic; it keeps the same array
  while the items stay the same. The record rides the same carries as
  EX-1b's (the stairs, a leader switch).
- **The mechanics.** `exclusive-mechanics.ts` turns each item's effect into
  the `PMDAbilityMechanic` the ability engine already runs:
  - `typeAbsorb` is `{ kind: 'typeAbsorb', moveType, heal: true }`, Volt
    Absorb's heal.
  - `critImmunity` is Battle Armor's, and `statDropImmunity` is Clear
    Body's (every stat).
  - `extraPpCost` is Pressure's, with its `extra`
    (`BALANCE.abilities.pressureExtraPp`).
  - `statusImmunity` maps EoS's names onto `StatusType`. Sleep is sleep and
    Yawn, as Insomnia. Disable and infatuation are the statuses of those
    names. Seal (Spiritomb's Shadow Veil) maps to nothing, because this game
    has no Seal status: the immunity is built and never fires, and EX-6 maps
    it when `counterStatus` adds Seal.
- **The chokepoint.** `mechanicsOf` (`ability-engine.ts`) appends the bag's
  mechanics after the body's abilities, each named by its item, so
  `abilityAbsorbs`, `abilityBlocksStatus`, `abilityBlocksCrit`,
  `abilityBlocksStatDrop` and `abilityExtraPpCost` read them with no change,
  and the existing log lines name the item ("Scizor's Red Armlet absorbed
  the attack!", "Altaria's Tuft Bow prevents stat loss!"). A refused status
  and a refused critical hit print what they printed before. No line read
  wrong with an item's name, so no key was added.
- **Behavior (decided).**
  - An exclusive item is not an ability. Its mechanics sit outside
    `activeAbilities`, so Gastro Acid, Mold Breaker (and the moves that
    ignore abilities) and Neutralizing Gas leave them working.
  - No swap or copy moves them. Trace, Receiver and Wandering Spirit take
    from `activeAbilities`, Mummy and Lingering Aroma give their own
    ability, the swap door reads `heldAbilities`, and an ability swap's
    `abilityOverride` replaces the abilities, not the bag. Skill Swap and
    Role Play are withheld moves (`move-support.ts`); whatever builds them
    reads the same two.
  - An ability of the same kind answers first, since the bag's come after.
    Two sources of one kind do not add up (one Pressure is one extra PP).
  - `all` (Mew's Life Ring, Regigigas's Ancient Ring) is every affliction in
    `STATUS_META` but the three a body lays on itself as its own move's
    cost: Hyper Beam's recharge, Glaive Rush's Wide Open and Rest's nap.
    Otherwise the ring would make Hyper Beam free and Rest fail. The list
    is written out in `EXCLUSIVE_ALL_STATUSES`, because the status table's
    module imports the ability engine, and `exclusive-mechanics.spec.ts`
    holds it to the table, so a new affliction fails it until listed.
  - No RNG draw: the crit roll is drawn as before, and a body without these
    items reads exactly what it read. Both golden replays are unchanged.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-defensive-kinds.verified.spec.ts`): a real turn engine's bag
  hook gives the item, then a real `CombatResolver` strike or
  `StatusEngine.apply` meets it, each against the same body without it.
  Red Armlet (Scizor heals off Wing Attack and still takes Tackle, under
  Gastro Acid, against Mold Breaker and after an ability swap, and Trace
  copies Scizor's ability rather than the item), Wool Bow (Mareep refuses
  sleep and Yawn, still takes confusion), Life Ring (Mew refuses six
  afflictions, still takes Reflect and a recharge), Impish Band (a roll that
  crits Machop does not crit it with the Band), Tuft Bow (Growl leaves
  Swablu's Attack) and Silver Veil (a foe striking Lugia pays Pressure's PP).
### As built (EX-1d, 2026-12-21, parent #7091)

EX-1d wires the last three of EX-1's `exists` kinds: 28 items, 18
`weatherEvasion` (four of them in Clear), 5 `weatherDoubleStrike` (one in
Clear: Rayquaza's SkyHigh Veil) and 5 `ppSaver` (Pichu's Thundershard, an
egg item, among them). **That closes EX-1's kinds**: all ten are in
`EXCLUSIVE_EFFECT_KINDS_WIRED`, every one of the 629 registry rows EX-1a
made is built (613) or verified (16), and `EXCLUSIVE_ITEMS_NOT_BUILT` is
281, the items of the `adapt` and `new` kinds EX-3 to EX-6 build.

- **The weather kinds are EX-1c's path.** `EXCLUSIVE_MECHANIC_KINDS` takes
  both, so the hook records their items on the grant, and
  `exclusiveEffectMechanic` gives Sand Veil's mechanic
  (`{ kind: 'weatherEvasion', weather, stages }`, EoS's +2) and Swift
  Swim's (`{ kind: 'weatherDoubleStrike', weather }`) with the item's own
  weather. `abilityEvasionStageBonus` (the hit chance in
  `strike-inputs.ts`) and `abilityDoubleStrikes` (the leader's and a
  partner's repeat in `turn-engine.ts`, and a teammate's in
  `party-strike-resolver.ts`) read them through `mechanicsOf` like an
  ability's.
- **Clear.** This game keeps Clear as `weather: null` (`weather-type.ts`),
  so a `clear` row could never equal the floor's weather. Both readers now
  test a row with `weatherHolds` (`exclusive-mechanics.ts`): `clear` holds
  exactly when the floor has no weather (`null`, or `undefined` where
  `strike-inputs.ts` turned the floor's `null` into an absent field), and
  any other row holds under its own weather only, as `weather === row`
  did. No ability has a `clear` row, so no ability's behavior changes.
  Cloud Nine and Air Lock clear the floor's weather (`resolveWeatherVerdicts`),
  so a Clear item holds under them, as under EoS's `nullify_weather`.
- **The repeat's log line names the row that holds.** It used to name the
  first `weatherDoubleStrike` row whatever the sky, so a body with Swift Swim
  and Snow Brooch in hail would have printed "Swift Swim".
  `abilityDoubleStrikeName` returns the first row that holds, and the three
  repeat sites print it ("Delibird's Snow Brooch let it strike again!"). The
  key is the one the abilities print (`dungeon.log.ability.strike-again`),
  so no key was added.
- **PP Saver.** `ppSaver` is no ability mechanic. Its items ride the same
  grant record, and `iqPpSaver` (`iq-skills.ts`) answers true for the IQ
  skill OR the bag (`exclusivePpSaver`). The PP paths already ask it: the
  leader's cast and a host-resolved chain's PP in `turn-engine.ts`
  (`spendChainPp`, the owner's PP spent at decision time, doc 55 §4.1) and a
  partner's (`payEntityMovePp`). No other edit was needed there.
- **Behavior (decided).**
  - The IQ skill and the item together give ONE `PP_SAVER_CHANCE` roll,
    since they answer the same question. A body with neither draws nothing,
    as before, and a body with either draws once.
  - As EX-1c's kinds, the weather kinds are not abilities: Gastro Acid and
    the rest leave them working, and an ability of the same kind answers
    first (it does not add: Sand Veil and a sandstorm bow are +2, not +4).
  - A teammate's mirror carries the record (EX-1e), so the floor host reads
    a mirror's evasion and its second strike off it as it resolves the hit.
  - The golden replays are unchanged: a body without these items reads
    what it read and draws what it drew.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-weather-pp-kinds.verified.spec.ts`): a real turn engine's bag
  hook gives the item over a real `DungeonTurnStore` whose weather is set as
  a floor sets it, each against the same body without it. Damp Bow (a foe's
  hit chance on Poliwag is lower in the rain, unchanged under a clear sky or
  the sun), Intuit Bow (Meditite's is lower with no weather, unchanged in the
  rain or fog, by the same two stages as the rain bow), Snow Brooch (Delibird
  repeats Tackle in hail for one PP, named by the item even beside Swift
  Swim, and not in the rain or a clear sky), SkyHigh Veil (Rayquaza repeats
  with no weather, not in the sun) and Luck Brooch (Togetic's Tackle is free
  on a roll under the chance and paid over it, draws once as the IQ skill
  does, once with both, and a Pikachu with the Brooch in the bag pays).

### As built (EX-1e, 2026-12-21, parent #7091)

EX-1e brings the party's items into the hook (§3 Co-op, §9 Q2; doc 91 §6).
Every compatible Pokémon on the team is helped, the other players' included,
and copies held by two players are one item.

- **On the wire: a message, not a presence field.** `exSet`
  (`EXCLUSIVE_SET_ACTION`, `ExclusiveSetPayload` in `protocol.ts`) carries the
  player's set and the roster id of its leader. Presence goes out every
  100 ms and a set is up to 128 entries that change a few times a run, so the
  weather's precedent (presence `wab`, a short string read every tick) did not
  fit. The set is broadcast when it changes (`publishExclusiveSet` sends
  nothing for a recompute that finds the same set) and sent, targeted, to a
  peer as it joins or rejoins (`onPeerJoin`). It is party-only: not in
  `WORLD_ACTIONS` or `WORLD_PRESENCE_KEYS` (`protocol-surface.spec.ts`).
- **On receive.** `parseExclusiveSetMessage` reads the set through
  `parseExclusiveBagSet` and refuses the whole message on one bad entry.
  `PartyExclusiveSets` (`multiplayer/lib/party-exclusive-set.ts`, pure) keeps
  each peer's last set and drops it as the peer leaves. An empty set is kept
  as no set, so an older peer that sends nothing reads the same as an empty
  bag.
- **Who counts.** `PartySessionService.runExclusiveSets` returns the peers
  whose presence stands in a dungeon, the same one as this player's when
  both say which. A player who went back to town stops helping without
  having to send anything.
- **Into the hook.** `exclusiveSetFor(own, others)` is the set the hook reads
  for one player's bodies: that player's own set whole, plus every other
  player's non-egg items. An egg entry is the one with a `rosterId`, so a
  peer's egg entry never goes in (doc 91 §6: roster ids are unique only
  within one save), and a peer's egg item sent without one is a name no egg
  test matches. `TurnEngine.syncExclusiveGrants` reads the party through
  `ExclusiveBagSource.party`, tells the session this player's own set through
  `publish`, and adds the party's sets to the key it caches on.
- **Each screen applies the grant to its own bodies.** Those bodies own their
  stats, and presence (`atk`/`def`/`spa`/`spd`, `maxHp`) and the combat sheet
  already carry the granted numbers to the mirrors.
- **The mirrors.** Each screen gives a teammate's mirror the record of the
  same grant by the same rule, worked out from the owner's side (the owner's
  set whole, everyone else's non-egg items, its leader's roster id for the
  egg test): `recordMirrorExclusiveGrant` in `remote-peer-entity.ts`. It
  sets `stats.exclusiveGrant` and moves no stat, because moving the numbers
  as well would count the grant twice. The floor host is the reader: a
  capped sheet (`applyCombatSheet`) rebuilds the body from its species, and
  adds the bag's max HP back from the record (the four stats come back
  through `combatBonuses`). Each non-stat kind will read the same record
  when EX-6 wires it.
- **Behavior (decided).** A party run's escort client is still left out
  (§11.3). Its max HP crosses floors in the shared carry
  (`EscortLiveState`) without the record of what the bag gave it, so a
  grant would be added again on every floor. Taking it in means carrying
  that record in the shared state, which is in the floor hash and the
  snapshot.
- **Verified.** `party-exclusive-set.spec.ts` (the union and the per-owner egg
  rule), `exclusive-bag-hook.spec.ts` (the union through the hook),
  `exclusive-bag-hook.engine.spec.ts` (a guest's Grass Silk raises the host
  leader's stats, one copy across players adds nothing, a guest's item
  comes off as its set changes, another player's egg item never helps, the
  player's own set is what gets published, and a host mirror carries a guest
  Pokémon's grants with its numbers left to presence),
  `remote-peer-entity.spec.ts` (the record and the capped sheet's max HP),
  `parse-exclusive-bag.spec.ts` (a malformed set refused whole) and
  `party-session-exclusive-set.spec.ts` (sent on change, on a join and a
  rejoin, dropped on leave, read only in the same dungeon).

### EX-6: the plan (2026-12-21)

**What EX-6 builds.** The `adapt` kinds, then the `new` ones (§4), each
kind with its items' registry rows (`EXCLUSIVE_ROW_KINDS`), each wave
lowering `EXCLUSIVE_ITEMS_NOT_BUILT` by its items. Four `adapt` kinds are
other tickets' and stay out: `weatherSpeed`, `weatherStatusGuard` and
`typeGuard` belong to EX-3 (the type families' Gems and Globes, 57 items),
and `boxDropUp` to EX-4 (foe-dropped Treasure Boxes, 5 egg items; doc 91
§6 says the same). That leaves EX-6 with 19 `adapt` kinds (133 items) and
the 16 `new` kinds (86 items): 219 of the 281 left after EX-1.

**One rule for numbers.** A wave builds a kind only with EoS's numbers. Where
the source table gives one (a share, a scalar, an amount), that is the
number. Where it says only "sometimes" or "more often", the wave reads EoS's
number off Bulbapedia's item page or the EoS decomp's tables and cites it in
its As built. It never picks one.

**The waves**, in the order they are built. Each is one pull request, and
its As built goes below this plan:

| Wave | Kinds | Items | What it needs |
|---|---|---|---|
| EX-6a | `pierceScreens` 13, `physicalCounter` 10, `damageTakenScale` 8, `weatherDamageImmunity` 5, `weatherStatusImmunity` 1, `damageDealtScale` 1 | 38 | Nothing new: every number is in the source, and each kind is an ability mechanic or one reader beside one (built, below) |
| EX-6b | `counterStatus` 58 | 58 | EoS's chance for "sometimes". Its statuses mapped onto this game's (Shadow Hold, Constriction and Seal are new statuses or mappings; Seal also turns on Shadow Veil's immunity, EX-1c), and the male-only and other-gender gates (Cute Charm's test) |
| EX-6c | `typeMatchupUp` 8, `xpOnDamage` 6, `thrownBounce` 5, `thrownGuard` 4, `endureChance` 3, `lowHpWarp` 3, `attackerSlow` 2, `invisibleWhenHit` 1, `speedUpWhenHit` 1, `statusReflect` 1, `moveReflect` 1 | 35 | EoS's chance for each "sometimes" and the matchup multiplier (§4). Four egg items among them (three `typeMatchupUp`, Togepi's `thrownBounce`) |
| EX-6d | `regenScale` 9, `hiddenStairsUp` 5, `kecleonShopUp` 4, `pickupUp` 2 | 20 | EoS's rates for the floor ones, and what Heal Dew's "while walking" (Mantyke's egg item) means in a turn |
| EX-6e | `ppBoost` 11, `berryHeal` 6, `floorFullHeal` 2, `waterRegen` 2, `floorPpRestore` 1, `waterCure` 1 | 23 | `new`: floor-entry, tile and eat-path hooks |
| EX-6f | `explosionGuard` 13, `ppOnDamage` 9, `drainFull` 5, `longToss` 3, `allyPassThrough` 2, `absorbTeamPoison` 1, `statMovesShareParty` 1 | 34 | `new`: combat-path hooks, and a Long Toss status (built below as a longer flight) |
| EX-6g | `xpScale` 7, `pokeDropUp` 3, `typeShiftResist` 1 | 11 | `new`, each with a wall to move first: Evolve Charm's number (§11.2), a foe Poké drop roll, and the damage path typing bodies from the species |

### As built (EX-6a, 2026-12-21)

EX-6a wires six `adapt` kinds whose numbers the source gives, with their
registry rows: 38 items, 13 `pierceScreens`, 10 `physicalCounter`, 8
`damageTakenScale`, 5 `weatherDamageImmunity`, 1 `weatherStatusImmunity`
(Castform's Weather Cape) and 1 `damageDealtScale` (Palkia's Air Blade).
`EXCLUSIVE_ITEMS_NOT_BUILT` is 243, and the registry has 667 exclusive rows.

- **The same record.** The hook records the six kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), as EX-1c's, so they ride the same carries
  and a teammate's mirror (EX-1e).
- **Two ability mechanics** (`exclusiveEffectMechanic`):
  - `weatherDamageImmunity` is Overcoat's `weatherChipImmunity`, so
    sandstorm and hail pass the holder by (`abilityBlocksWeatherChip`).
  - `weatherStatusImmunity` is a `statusImmunity` over `all` (Life Ring's
    list) with the item's weather. `abilityBlocksStatus` reads a `clear` row
    through `weatherHolds`: it holds when the floor has no weather (`null`),
    which is also the case under Cloud Nine and Air Lock. A caller that
    passes no weather at all still gets no weather row, as before.
- **Three readers of their own**, since no ability does exactly this:
  - `exclusivePiercesScreens`: `screenScalarFor` lets the holder's moves
    through Reflect and Light Screen. Infiltrator also passes Safeguard and
    Mist; EoS's items name the screens alone, so those two still hold.
  - `exclusiveDamageDealtScalar`, the attacker's `damageDealtScale`, and
    `exclusiveDamageTakenScalar`, the target's `damageTakenScale` of the
    move's category (the regular attack is physical). They are new
    `landedDamage` layers, `bagDealtScalar` and `bagTakenScalar`, multiplied
    with the screens, the floor and Wide Open, after the tuning layer.
  - `exclusiveCounter`: `CombatResolver.reflectDamage` answers a physical
    hit with the item's share (all of it, or a quarter), flat, floored, at
    least 1.
- **Behavior (decided).**
  - `physicalCounter` is a permanent Counter status of the item's share,
    under the status's rules: a hit the holder survived, from an adjacent
    hostile attacker, a physical move or the regular attack. A Counter,
    Mirror Coat or Metal Burst status that answers the hit answers it
    alone: the status and the item are one question, as an ability and an
    item of one kind are (EX-1c). Its line is new,
    `dungeon.log.item.exclusive-counter` ("Hitmonlee's Counter Ruff struck
    back! Rattata took 20 damage!"), in all three packs, and a faint it
    causes names the item in the defeat report.
  - The damage layer leaves a fixed-damage or one-hit-KO move alone, as
    every layer does. Brick Break and a pierce take the screens away, never
    a bag item's halving. A halving item and a screen of its category
    together never let less than half through (owner, 2026-12-29;
    `BALANCE.screenWithItemMinScalar`); until then they let a quarter
    through. Different items multiply (rule 2); no Pokémon
    has two of these today. A body's own Air Blade does not strengthen a
    hit on itself (confusion).
  - The allies' move scoring reads the same layer (`ally-move-scoring.ts`).
    The wiki's damage calculator has no bag and leaves it out.
  - As in EX-1c, none of these is an ability: Gastro Acid, Mold Breaker
    and Neutralizing Gas leave them working, and no swap or copy takes them.
  - No RNG draw: both golden replays are unchanged.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-adapt-kinds.verified.spec.ts`): a real turn engine's bag hook
  gives the item, then a real strike, status or the engine's own weather
  chip meets it, each against the same body without it. Prism Ruff (a
  sandstorm chip passes Eevee by), Weather Cape (Castform refuses four
  afflictions under a clear sky, takes them in the rain or the sun or where
  no weather is told, and still takes Reflect), Volt Torc (Pikachu's Tackle
  through Reflect and Thunder Shock through Light Screen land as on a bare
  foe, and Safeguard still refuses its paralysis), Rock Sash (half a
  physical hit, all of a special one), Glowing Bow (the reverse), Air Blade
  (half again), Counter Ruff (all of a Tackle back, named by the item;
  nothing from a special hit; once beside a Counter status) and Anger
  Scarf (a quarter back).

### As built (EX-3a, 2026-12-22)

EX-3a wires the type families' last three effect kinds with their registry
rows: 57 items, 26 `weatherSpeed`, 13 `weatherStatusGuard` and 18
`typeGuard`. They are the 18 Gems and 18 Globes, the Fairy Gem and the Pixie
Globe among them, and 21 species items of the same kinds (Kindle Scarf,
Bright Tiara and so on). `EXCLUSIVE_ITEMS_NOT_BUILT` is 186, and the registry
has 724 exclusive rows. All 72 type items now work from the bag; how a player
gets one is EX-3b, EX-3c and EX-2 (below).

- **The same record.** The hook records the three kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), as EX-1c's, so they ride the same carries
  and a teammate's mirror (EX-1e).
- **Two ability mechanics** (`exclusiveEffectMechanic`):
  - `weatherStatusGuard` is the Weather Cape's (EX-6a): a `statusImmunity`
    over `all` with the item's weather, read through `weatherHolds`.
  - `typeGuard` is a `typeAbsorb` with no heal and no boost.
    `CombatResolver` already turns such a hit away, and the allies' move
    scoring already reads it as immune. The line is the abilities' own
    ("Tangela's Soothe Globe absorbed the attack!"), so there is no new
    i18n key.
- **One held speed.** `weatherSpeed` is a level held while its weather is on
  the floor. `exclusiveWeatherSpeeds` lists the rises, and
  `StatusEngine.syncHeldSpeed` lays and lifts them beside Quick Feet's and
  Protosynthesis's, each tagged with its item's name.
- **Behavior (decided).**
  - A heal beats a guard of the same type. `abilityAbsorbs` takes the first
    match and the record is in id order, so `exclusiveMechanicsOf` puts the
    guards last: Scizor with the Defend Globe and the Red Armlet still
    heals from a Flying move. An ability of the type still answers before
    either, as in EX-1c.
  - Two different speed items whose weather holds add up (Ledian's Morning
    Bow and Sky Gem under a clear sky: two levels, inside the ladder's 4x).
    A second copy adds nothing.
  - Clear holds when the floor has no weather (`null`). A status engine
    with no weather source at all gives no speed, not even Clear's.
  - The speed changes on the body's next speed tick, as Protosynthesis's
    does: after a change of weather or bag, and on the first tick of a new
    floor.
  - A guard stops a move's damage and what rides on the hit. It does not
    stop a status move of its type, as Volt Absorb here does not.
  - A teammate's mirror gets no speed from the record: its owner's presence
    carries the level.
  - As in EX-1c, none of these is an ability: Gastro Acid, Mold Breaker
    and Neutralizing Gas leave them working, and no swap or copy takes them.
  - Bright Tiara wears EoS's own look, a gray crown, which is also the
    No-Slip Cap's icon (doc 06 §3.12). Both keep it: the crown is the one
    headwear sprite the CDN has for the Cap, and the item registry's spec
    now asks only that no other ordinary item wears it.
  - No RNG draw: both golden replays are unchanged.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-type-kinds.verified.spec.ts`): a real turn engine's bag hook
  gives the item, then the engine's own speed tick or status, or a real
  strike, meets it, each against the same body without it. Grass Gem
  (Tangela, on and off with the sun and as the Gem leaves the bag), Sky Gem
  (Clear, off in the rain), Morning Bow (beside Sky Gem on Ledian), Aqua
  Gem, Guard Gem and Fairy Gem (four afflictions refused in rain, Clear and
  fog, and taken in another weather), Soothe Globe (no damage from Ember,
  Tackle as before), Pixie Globe (Clefairy and Sludge) and Defend Globe
  (alone and beside the Red Armlet). Dual types: Marill's two Gems and
  Bulbasaur's two Globes.

### As built (EX-3b, 2026-12-21, #7091)

Each of the 18 type Silks lies in the sealed chamber of one fixed floor, by
§5.1's rule (`exclusive-chamber.ts`). It wires no effect, so the ratchet did
not move.

- **Which floor.** `exclusiveChamberItems(dungeonId, floor)` answers from the
  placement table (`builtChamberPlacements` since EX-5), never a list of its
  own. It is a list because several legends share a floor.
- **The floor always has a sealed staircase**, whatever its seed rolls
  (`DungeonScene.placeSealedStairs`). The tile is still the floor seed's
  (`sealedStairsSite`), and a resumed floor keeps the seal it had.
- **Behavior (decided).**
  - The item is extra: the chamber keeps its deposit box and its rolled items.
  - It is there on every visit, and each visit costs a Key.
  - It depends on the dungeon and the floor alone, never on
    `floorContentsSeed`, so every party member sees the same item.
  - It lies there on an expedition only (`chamberExclusives`). The Pit, a
    raid, the dojo, a story, tutorial or seeded run and free roam get neither
    the guaranteed seal nor the item. Those keep the seal their seed rolls.
- **The tile.** `exclusiveChamberTiles` takes the free plain floor nearest
  the box, in scan order on a tie: never the entry, the exit, a rolled item's
  tile or the box's.
- **Nothing else moves.** There is no gameplay RNG draw and the room is not
  changed, so no tile, item or trap moved and `GENERATOR_VERSION` stays.
- **Held by** `exclusive-chamber.spec.ts` (the rule) and
  `exclusive-chamber-wiring.spec.ts` (through the scene).

### As built (EX-3c, 2026-12-21, #7091)

Some 5★ daily notices also pay one of the 18 type Dusts (`boardDust`,
`board-dust.ts`). It wires no effect, so the ratchet did not move.

- **Built like `boardTreasure`.** The Dust is the client's extra and no part of
  the notice's own reward, which api-time re-runs to check a claim. The
  notice alone decides it: every player sees the same Dust on it, the board
  shows it before the job is taken, and the thank-you scene hands it over.
  Its grant id is fixed (`mission:<id>:exclusive`), so a second turn-in press
  adds nothing.
- **Behavior (decided).**
  - **Which Dusts, and how many stars.** The table's rows with a `job-reward`
    source, whose `minDifficulty` (5) is the star rule. No list of its own.
  - **Which notices.** Daily ones whose client's species has no 1★ species
    item, as in EoS. That is 11 of the board's 16 clients: Wooper, Shroomish,
    Whismur, Budew, Buneary, Petilil, Sunkern, Sentret, Hoothoot, Poochyena
    and Spearow.
  - **Which Dust.** Any of the 18, evenly, by the notice's id. It is not
    matched to the client's type: those 11 clients cover only 7 types, and
    the other 11 families could never be finished.
  - **One surprise a notice.** None on a notice that already carries an Egg, a
    treasure or a rescued Pokémon who asks to join. The hash salts are this
    file's own, so those three stayed what they were.
- **Held by** `board-dust.spec.ts`, over made notices and a year of real
  boards.

A starting value, the owner's to tune (EoS's rate is not in the source):

| What | Value | Where |
|---|---|---|
| How often a notice that can carry a Dust does | 50%, about one Dust every two days over the real boards of 2026 to 2031 | `BALANCE.exclusiveItems.boardDustChance` |

### As built (EX-3d, 2026-12-22, #7091)

The type families are listed as things a player can get. No game behavior
changed.

- **The item manifest** lists all 72, each with its source: a Silk's chamber
  (`builtChamberPlacements`), a Dust's daily notice, and a Gem's or Globe's
  swap with what it takes (`offeredSwaps`, the counter's own list). EX-5b had
  added the first two. The species items Croagunk swaps for are left out
  (§11.6).
- **The wiki** has one topic, "Type items: Silks, Dusts, Gems and Globes", in
  "Keys, sealed chambers & deposit boxes", and so on that section's public
  page. Its table (`TYPE_ITEM_TABLE`) has a row for each type, built from the
  source table, `chamberPlacements` and `describeExclusiveEffect`. The Dust
  rate is read from `BALANCE`. "Sealed staircases" says these floors always
  have one. The table draws no icons: it was built before the last looks were
  uploaded on 2026-12-22 (EX-7).

### As built (EX-5, 2026-12-22, ticket #7096)

The legend items lie in their sealed chambers, beside the type Silks EX-3b
placed. A legend item lies there once its effect works from the bag: 17 of
the 33 on this date. The other 16 wait for their effect kinds (§11.4).

- **One list.** `builtChamberPlacements()` is `chamberPlacements()` without
  the items whose effect kind is not in `EXCLUSIVE_EFFECT_KINDS_WIRED`. An
  item of an unwired kind has no registry row, so it is never laid. When
  EX-6 wires a kind, its legends appear on their floors with no edit here.
  `exclusiveChamberItems` reads this list, and the scene did not change.
- **Behavior (decided).**
  - EX-3b's rules hold for legends. They lie there on an expedition only, on
    every visit, for one Key a visit. They are extra to the deposit box and
    the rolled items. There is no RNG draw and no `GENERATOR_VERSION` change.
  - Some floors hold two (Future Temporal Tower B17F: Havoc Robe and Life
    Ring; Water Maze B3F: Seabed Veil and Air Blade), and one Key gives both.
    The fullest, Future Temporal Tower B15F, will hold six once all 33 are
    built, and the chamber has room for them.
  - Shadow Veil lies at Silent Chasm B22F although this game has no Seal
    status yet, because the tracking counts it as built (EX-1c).
- **Tracked.** The audit's "Locked-chamber placements" table has a column,
  "In the chamber", read from the same list. `EXCLUSIVE_ITEMS_NOT_BUILT`
  stays 186: it counts effects, and this wires none.

### As built (EX-4a, 2026-12-22)

EX-4a adds the Treasure Box and lets Xatu open it. The 220 species 1★ items
with a `treasure-box` source come out of it. They were built already
(`statBoost`, EX-1), so `EXCLUSIVE_ITEMS_NOT_BUILT` stays 186. The foes that
drop the box are EX-4b (below).

- **One item, `treasure_box`**, category `box`, effect `deposit-box`, so its
  use text and its refusal already name Xatu. It is on no floor, shelf or
  stall. It is not one of `DEPOSIT_BOXES`: that list is what a sealed chamber
  draws, what Collector drops, what `TREASURE_RATES` counts and what the
  wiki's tier tables show. A bag row cannot remember where its box came
  from, so a foe's box needs its own id.
- **The sprite** is the Shiny Box's, `Box_Yellow.None`. The CDN has eight
  `Box_*` sprites and the deposit boxes use all of them. A Shiny Box never
  lies on a floor, so there a yellow box is always a Treasure Box.
- **The draw** (`openTreasureBox`). The pool is every row of
  `EXCLUSIVE_ITEMS_TABLE` with a `treasure-box` source and a registry row,
  read from the table. With the team share's chance the item is one that
  helps a species in the party when the box is opened
  (`exclusiveItemHelps`). Otherwise, or when no item helps anybody in the
  party, it is any item of the pool. Both draws are uniform.
- **The appraisal** is the deposit boxes' own dialog, free, in the same
  order: room in the bag first, then the box out, then the item in. A stuck
  box is not listed.
- **Between one player and their finds** (§9 Q5). The box has no row in
  pmd-contracts' market table (`generate-market-items.ts` leaves it out by
  id, so the table did not change), a rescue cannot carry it
  (`staysWithItsFinder`), and a party trade refuses its category.
- **The item manifest** lists the box (from defeated foes) and its 220
  items (from the box).

Starting values, the owner's to tune:

| What | Value | Where |
|---|---|---|
| How often the item is one for the team | 50% | `BALANCE.exclusiveItems.treasureBoxTeamShare` |
| Kecleon's price for one | 200 Poké | the registry row's `sellPrice` (a tier-1 deposit box's) |
| Its reference buy price (nothing sells one) | 700 Poké | the registry row's `buyPrice` |

### As built (EX-4b, 2026-12-22)

A foe the team knocks out on an expedition may leave a Treasure Box where it
fell. `EXCLUSIVE_ITEMS_NOT_BUILT` stays 128: this wires no effect.

- **The switch.** `TurnEngine.setTreasureBoxChance`, 0 by default. The scene
  sets `BALANCE.exclusiveItems.treasureBoxDropChance` on an expedition (the
  test `chamberExclusives` uses) and 0 everywhere else: the Pit, the dojo, a
  raid, a seeded, story or tutorial run, and free roam. At 0 nothing is
  drawn, so the golden replays and every seeded run keep their stream.
- **The roll** (`rollTreasureBoxDrop`) is one draw per knockout, after the
  recruit roll and Collector's (`rollBoxDrops`), at both places a knockout
  settles: the end of `defeatEntity`, and `settleOwnOrderedKill` for our own
  knockout that the floor host ordered back.
- **Behavior (decided).**
  - The leader's and a partner's knockouts count. A teammate's is rolled on
    their own screen, never on ours.
  - A boss, a decoy, and a faint nobody is credited with (a trap, a status,
    the weather, an Aftermath) leave none, and draw nothing.
  - Collector keeps its own 4% roll and its tier-1 deposit boxes. When both
    land, the second box lies on the next free tile.
  - The box goes down through `scatterItem`, so `ITEM_DROPPED` carries it to
    the party without `fromBag`, and the log says the line a thrown item's
    landing does. There is no new i18n key and no wire change.
- **The wiki** says where a box comes from, from the same number.

A starting value, the owner's to tune:

| What | Value | Where |
|---|---|---|
| How often a knockout leaves one | 2% | `BALANCE.exclusiveItems.treasureBoxDropChance` |

### As built (EX-4c, 2026-12-22)

EX-4c wires `boxDropUp` with its registry rows: five egg items, Fallen Star
(Cleffa), Fluff Dust (Igglybuff), Laugh Dust (Wynaut), White Jewel (Happiny)
and Brave Dust (Riolu). `EXCLUSIVE_ITEMS_NOT_BUILT` is 88, and the registry
has 822 exclusive rows. An Egg can now hand each of the five over at its
hatch (EX-8).

- **The same record.** The hook records the item on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), under the egg items' binding rule (doc 91
  §6): only the Pokémon that hatched with it, while it is still the baby.
- **The roll.** `rollTreasureBoxDrop` (EX-4b) multiplies its chance by
  `exclusiveBoxDropScalar` of the Pokémon that made the knockout, held to 1.
  It is still one draw per knockout. At a base chance of 0 nothing is drawn,
  so both golden replays and every seeded run keep their stream.
- **Behavior (decided).**
  - Only its own Pokémon's knockouts count. A teammate's keeps the base
    chance.
  - Collector's 4% roll for a deposit box is untouched.
  - A knockout that the floor host ordered back to us names the player, not
    the Pokémon, so it counts as the leader's (`settleOwnOrderedKill`), as
    Collector's does.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-box-drop.verified.spec.ts`): Fallen Star, through a real turn
  engine's bag hook and its own knockout. A roll between the base chance and
  twice it drops a box for the bound Cleffa. It drops none without the item,
  for another Cleffa, for the bound one evolved, or for a teammate's
  knockout.

A starting value, the owner's to tune (the source says "a higher chance" and
gives no number):

| What | Value | Where |
|---|---|---|
| What the item multiplies the chance by (2% becomes 4%) | ×2 | `BALANCE.exclusiveItems.treasureBoxDropUpScalar` |

### As built (EX-4d, 2026-12-22)

EX-4d is the owner's answer to page row w66-boxes (2026-12-22): "I like the
hunting option, otherwise we can keep the rest, or maybe add a 2/10 chance
for a regular item so a letdown can still happen." It wires no effect, so
`EXCLUSIVE_ITEMS_NOT_BUILT` does not move. The 2% drop, Xatu's free
appraisal, the prices and the trade rules are as EX-4a and EX-4b left them.

- **The draw** (`openFoeTreasureBox`), in this order:
  1. 20% of boxes are a letdown: an ordinary item a job pays. It comes from
     pmd-contracts' `BOARD_REWARD_POOLS`, by the bands of a 2★ notice (two
     common to one uncommon), so it is food, a berry, a seed, an orb and the
     like, never a deposit box. Explorers of Sky's share is about 4 in 10.
  2. Of the rest, half hold an item that helps the foe that left the box.
  3. The others, and every box whose foe has no item (a Pokémon of
     generation 5 or later), hold any of the 220.

  So a box is 20% ordinary, 40% for the foe and 40% any of the 220. Who is
  in the party does not count, alone or with friends.
- **How the box remembers its foe: in its item id.** A box is
  `treasure_box_<species>`, the base species' dex id
  (`treasure_box_mrmime`). A bag row, a storage row, a run's bag, a parked
  run and a floor tile each hold an item id and little else, so the foe goes
  wherever the box goes. A field beside the id would have needed a new
  version of three save schemas and of pmd-contracts' save blob, with the
  backend deployed first, or the server would have dropped it from every
  cloud save. `getItemDef`, `itemConfigOf` and `registryItemId`
  (`treasure-box.config.ts`) read such an id as the Treasure Box's own row,
  so its name, art, space, prices and trade rules are the same.
- **Co-op** (`floor-item-wire.ts`). A build refuses a message that holds an
  item id it does not know, a whole floor snapshot included. So that id
  never goes on the wire: every message says `treasure_box`, and a drop, its
  event and the floor ledger's entry carry the species beside it as
  `boxFoe`. An older build ignores the field and sees the box it always had.
  The field is not in `floorStateHash`, so a mixed party still agrees on the
  floor. When the floor host is the older build, a teammate's box reaches
  the others as a plain one.
- **An old box** (the plain `treasure_box` id) opens as it did: the team
  share, no letdown (`openTreasureBox`, unchanged).
- **A save on an older client.** The row is kept and synced back as it is.
  That client does not know the item, so it cannot open the box until it
  updates.
- **At Xatu's counter** each box says who left it ("Left by Pikachu"), a new
  line under the button's own, so two boxes can be told apart. An old box
  has no such line.

The numbers:

| What | Value | Where |
|---|---|---|
| How often a box is a letdown (owner) | 20% | `BALANCE.exclusiveItems.treasureBoxOrdinaryShare` |
| How often the item in the rest is one for the foe (owner) | 50% | `BALANCE.exclusiveItems.treasureBoxFoeShare` |
| Whose reward bands the letdown draws from (a starting value) | 2★ | `BALANCE.exclusiveItems.treasureBoxOrdinaryStars` |
| The team share, for an old box only | 50% | `BALANCE.exclusiveItems.treasureBoxTeamShare` |

### As built (EX-6b, 2026-12-22, parent #7096)

EX-6b wires `counterStatus` with its registry rows: 58 items that sometimes
give a status to a Pokémon that attacks the holder.
`EXCLUSIVE_ITEMS_NOT_BUILT` is 128, and the registry has 782 exclusive rows.

**No number here is ours.** The source table says only "sometimes", so the
rules were read off the decompilation (pret/pmd-sky at `0952645`, the commit
`docs/faq/README.md` already pins), as this plan's rule for numbers asks:

| Rule | EoS | Where |
|---|---|---|
| The chance | 30%, one constant for every item of the kind | `ov10_022C45B4`, `asm/overlay_10_rodata_022C4584.s` |
| Reach | The attacker is within one tile of the holder, at any hit | the reaction block of `src/overlay_29_02308FBC.c` |
| Physical hits only | Paralysis, burn, sleep, infatuation, and the poison, paralysis or sleep items | `ov29_0230D738`, `src/overlay_29_0230BBAC.c` |
| Any hit | Cringe, confusion, freeze, Blinker, Shadow Hold, Constriction, Seal, Nightmare, Perish Song | `ov29_0230D70C`, same file |
| Poison, paralysis or sleep | A second draw, a third each | the same block |
| Infatuation | The two genders differ, tested before the roll | `ov29_0230D76C` |

The chance is `BALANCE.exclusiveItems.counterStatusChance`. The turns of a
Shadow Hold (2 to 4) and a Constriction (3 to 5) are the EoS ranges
`move-rules/trapping.ts` already holds. Every other status lasts what its row
in `STATUS_META` says.

- **Where it runs.** `resolveDefenderOnHit` asks the holder's abilities, then
  the bag (`answerWithCounterStatus`, `exclusive-counter-status.ts`), off the
  same grant record as every other kind, so a teammate's mirror answers too.
- **The three statuses that were missing.**
  - **Shadow Hold** is `immobilized` with no author, as Mean Look lays it.
  - **Constriction** is `immobilized` with the holder as its binder, as Bind
    lays it: it squeezes, and lets go when the two part.
  - **Seal** is the Seal Trap's (`EntityStats.sealedMoves`): one more of the
    attacker's moves is shut until the floor ends. EoS runs one routine for
    the trap and the items (`TrySealMove`), so both call `sealOneMove`
    (`seal-move.ts`). It is no `StatusType`: nothing cures it, and it has no
    turns or badge.
- **Shadow Veil's immunity is on.** `exclusiveBlocksSeal` refuses a seal, from
  an item or a Seal Trap, for Shadow Veil, the two rings that stop every
  status, and a weather guard in its weather. It also answers for Predict
  Torc, Repel Scarf and Reli-Torc, whose text says Disable: EoS gives the four
  items one effect (`EXCLUSIVE_EFF_NO_MOVE_DISABLING`, in
  `EXCLUSIVE_ITEM_EFFECT_DATA`), and `TrySealMove` is what asks it.
- **Behavior (decided).**
  - An item and an ability each roll, as in EoS: Clefable's Cute Charm and
    Comet Ring are two chances. No Pokémon has two of these 58 items.
  - A male-only item (Heart Tiara) asks for a male attacker as well as the
    other gender. EoS tests the second alone, which is the same thing for
    Jynx and Smoochum, who are always female.
  - Whoever strikes the holder is answered, a confused teammate included, as
    EoS's code and this game's abilities do.
  - The attacker's own immunities hold, and so do this game's boss rules:
    bosses refuse holds and Perish Song. **A boss's moves are never sealed**
    (this game's departure): a seal has no clock, and every timed state is
    capped on a boss, so one item could otherwise shut a boss's whole moveset
    for the fight.
  - Hit-and-Runner slips past these items as it does past the abilities.
  - The log lines are the abilities' own, named by the item, with the Seal
    Trap's line for a seal. No i18n key was added.
  - In a party the floor host rolls. A seal it lays on a teammate (friendly
    fire) goes back to that player in the strike's `self.sealed`
    (`PeerSelfEffect`). An older client ignores it and keeps the move.
  - A body without one of these items draws nothing new, and neither does a
    hit that cannot set one off. Both golden replays are unchanged.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-counter-status.verified.spec.ts`): a real turn engine's bag hook
  gives the item, then a foe's real strike meets it, each against the same
  body without it. Aqua Collar (cringe, from a physical and a special hit),
  Volt Collar (paralysis, physical only), Virid Collar (each of the three),
  Marsh Torc, Nether Veil, Victory Belt (one move more each time, never a
  boss's), Shadow Veil (no seal and no draw), and Heart Tiara and Glameow Bow
  (each pairing of genders, and a genderless attacker). The same spec lays
  all 58 items' statuses once.

**For the owner.** No starting value was picked, so there is none to confirm.
The one departure from EoS is the boss rule above.

### As built (EX-6c, 2026-12-22, parent #7096)

EX-6c wires the eleven kinds that answer a hit or a throw, with their registry
rows: 35 items. `EXCLUSIVE_ITEMS_NOT_BUILT` is 93, and the registry has 817
exclusive rows. The nine legend items among them now lie in their sealed
chambers (EX-5), and the four egg items can hatch with their Pokémon (EX-8).

**No number here is ours.** The source table gives one number (5 Exp. Points).
The rest were read off the decompilation EX-6b used (pret/pmd-sky at
`0952645`):

| Kind | EoS | Where | Here |
|---|---|---|---|
| `typeMatchupUp` | No multiplier. Normal and Fighting read a Ghost slot as neutral, Psychic a Dark one. An "immune" slot is ×0.5 in EoS and here, so the hit doubles | `src/overlay_29_0230AB58.c`, `src/type_effectiveness.c` | `attackerMatchups` in `pmd-damage.ts` |
| `xpOnDamage` | 5 Exp. Points for a hit that took HP and left it standing | `ov10_022C45FC`, `src/overlay_29_02308FBC.c` | the source row's `amount` |
| `thrownGuard` | Every throw misses | `DoesProjectileHitTarget`, `asm/overlay_29_02348020.s` | `throwReach` |
| `thrownBounce` | Every throw turns round, with the range it has left; a lobbed one drops | `asm/overlay_29_02346834.s`, `src/dungeon_projectile_throw.c` | `throwReach`, `turnedThrowPath` |
| `endureChance` | 50% on a fatal hit, from 1 HP too | `ov10_022C4834` | `endureChance` |
| `lowHpWarp` | 50% while HP is under a quarter of the maximum | `ov10_022C45B0`, `HasLowHealth` | `lowHpWarpChance`, `lowHpWarpFraction` |
| `attackerSlow`, `invisibleWhenHit`, `speedUpWhenHit` | 30%, the counter statuses' own constant | `ov10_022C45B4`, the table `ov29_023535DC` | `hitReactionChance` |
| `statusReflect` | 60%, on the status moves Magic Coat turns | `ov10_022C483C`, `asm/overlay_29_0232E864.s` | `statusBounceChance` |
| `moveReflect` | 20%, the Mirror Move state for one move | `CHATOT_SCARF_BOUNCE_CHANCE`, `src/dungeon_parameters_1.c` | `moveBounceChance` |

The last column's plain names are in `BALANCE.exclusiveItems`.

- **The same record.** The hook records the eleven kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), so they ride the same carries and a teammate's
  mirror. None is an ability: Gastro Acid, Mold Breaker and Neutralizing Gas
  leave them working.
- **Reactions to a hit** (`answerStruckHolder`, `exclusive-on-hit.ts`) come
  after the abilities and EX-6b's statuses. They answer any hit from within
  one tile. As in EoS, a holder that is asleep, frozen, petrified, paralyzed,
  infatuated, cringing, paused or midway through a two-turn move does not
  react. Hit-and-Runner slips past them.
- **The warp** happens once the strike is over, by the Warp Trap's path, so
  Suction Cups and Ingrain hold it. The rest of a multi-hit move does not
  follow. The leader warps too, as in EoS.
- **Bounced moves** are turned beside Magic Bounce, from within one tile, and
  never twice. A status move goes back as Magic Bounce sends it. A damaging
  one hits its user with the user's own numbers, as EoS does.
- **Throws** are read by the thrower's half and the floor host's half of a
  throw. EoS asks the holder alone, so a friend's Oran Berry is turned away
  too, and drops to the floor.
- **In a party** the floor host rolls. A teammate's warp travels as
  `ReplicatedHit.warp` and its owner picks the tile; an older client ignores
  it and stays. Exp. Points are paid on the owner's own game.
- **Log lines.** Three are new, in all three packs: `exclusive-exp`,
  `exclusive-throw-guard` and `exclusive-throw-bounce`. The rest are the
  abilities' own, named by the item.
- **No new draw without an item.** Every test that needs no draw comes first,
  so both golden replays are unchanged.
- **Behavior (decided).**
  - **Rainbow Veil** bounces the status MOVE, as the ROM does
    (`EXCLUSIVE_EFF_MAY_BOUNCE_STATUS_MOVES`). The wiki's sentence says a
    status it receives is reflected. The item's Info text says what it does.
  - **Chatot Scarf** answers foes only, as the source sentence says. EoS's code
    would turn a teammate's move as well.
  - **A bounced throw never hits its thrower.** In EoS it can. Only the team
    throws items here, so the only body it could come back at is the player's
    own leader. It drops at the thrower's feet, or short of them when its range
    runs out.
  - **A caught item is still caught.** A teammate catching an Apple is this
    game's rule and no hit, so it comes before both guards.
  - Enemies throw nothing in this game, so today the nine throw items only
    matter for the team's own throws.
  - A foe knocked out by its own bounced move pays no Exp. Points, as one
    felled by Counter does not.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-on-hit.verified.spec.ts`): a real turn engine's bag hook gives
  the item, then a real strike or throw meets it, each against the same body
  without it. Emit Ring, Metang Scarf, Pep Sash, Freeze Veil, Heart Brooch, Eon
  Veil, Spina-Scarf, Edify Robe, Rainbow Veil, Chatot Scarf, Strike Ruff, Speed
  Scarf and Egg Shard.

**For the owner.** No starting value was picked, so there is none to confirm.
The departures from EoS are the foes-only Chatot Scarf and the bounced throw
that spares its thrower.

### As built (EX-6d, 2026-12-22, parent #7096)

EX-6d wires recovery and the three floor kinds, with their registry rows: 20
items, 9 `regenScale`, 5 `hiddenStairsUp`, 4 `kecleonShopUp` and 2 `pickupUp`.
`EXCLUSIVE_ITEMS_NOT_BUILT` is 68 with EX-4c's five beside them, and the registry has 842 exclusive rows.
Mantyke's Heal Dew can now hatch with it (EX-8).

EoS's rates were read off the decompilation EX-6b used (pret/pmd-sky at
`0952645`). All 20 items carry the effect there that the source table gives
them (`EXCLUSIVE_ITEM_EFFECT_DATA`, effects 73, 94, 95 and 97).

| Kind | EoS | Where | Here |
|---|---|---|---|
| `regenScale` | 100 off a recovery interval of 200: twice as fast | `TickStatusAndHealthRegen` (`asm/overlay_29_02311088.s`), `ov10_022C4674` | the source row's `scalar` |
| `kecleonShopUp` | The floor's chance × 0x133 / 0x100 (about 1.2), rounded down | `GetFinalKecleonShopSpawnChance`, `KECLEON_SHOP_BOOST_CHANCE_MULTIPLIER` | `kecleonShopChanceScale`: 10% is 11% |
| `hiddenStairsUp` | The same multiplier | `GetHiddenStairsType`, `HIDDEN_STAIRS_SPAWN_CHANCE_MULTIPLIER` | `hiddenStairsChanceScale`: 5% is 6% |
| `pickupUp` | 25% a floor becomes 33% (× 0x159 / 0x100) | `InitTeamMember`, `ov10_022C4520`, `ov10_022C4858` | no chance here to raise: `pickupFullHandsChance`, below |

The last column's plain names are in `BALANCE.exclusiveItems`.

- **"While walking" (Heal Dew) is every turn that passes.** The ROM gives Heal
  Dew the same effect as the other eight, and that effect has no test for a
  step. Natural recovery counts turns, so a turn spent waiting counts as a
  step does. What pauses recovery still does: an empty Belly, poison, a burn,
  Heal Block, and the leader's own attack. Its Info text now says "natural HP
  recovery ×2", as the others' does.
- **`regenScale`** is one more scalar on the recovery interval
  (`exclusiveRegenIntervalScalar`), beside Quick Healer's and Rain Dish's, so
  they multiply. EoS adds its bonuses and stops at 30, near seven times as
  fast. Wish recovers by a share of max HP instead, and the item leaves it
  alone, as Quick Healer does.
- **The floor kinds are decided once a run.** A floor is built from its seed on
  every screen of a party, and again on a resume, so it cannot read one
  player's bag as it is built. The run's starter works the boosts out before
  the first floor (`startingFloorBoosts`, `FloorBoosts`), the run holds them
  (`DungeonRunService.floorBoosts`), and the run start carries them to every
  member and rejoiner (`RunStartPayload.floorBoosts`), as it does the contents
  salt.
  - Each member tells the starter its leader and its floor items as it answers
    for its missions (`MissionPlanResponse.floorOffer`). Anyone's copy counts
    for everyone (§3).
  - As in EoS, a boost is a yes or no for the team: two such items raise the
    chance once.
  - Neither kind adds a draw. The shop's roll and the staircase's hash are the
    ones a floor always had, compared with a higher number. So a floor that
    has a hidden staircase keeps it, and most floors come out tile for tile
    the same.
- **Behavior (decided).**
  - EoS works its two floor boosts out again on each floor. Here a member
    recruited or fainted during the run changes nothing until the next run
    starts.
  - A resume works them out again, from the parked bag and the team still
    standing. The parked row does not keep them, which would be a save schema
    bump. So a bag or a team that changed during the run can bring the parked
    floor back with another layout.
  - A rescue takes none: the rescuer walks the floors of the fallen team's
    seed. A seeded run, the tutorial, a dojo bout and a spar take none either.
  - Members are asked for an expedition only. In a party's Pit, raid or story
    run, the starter's own bag and leader decide.
  - An escort client does not count for the floor kinds.
  - A hidden staircase's chance keeps its fraction. EoS keeps whole percents,
    and there 5% raised and rounded down is 5% again.
  - None of these is an ability: Gastro Acid, Mold Breaker and Neutralizing
    Gas leave the items working. Pickup itself is one, so a suppressed holder
    finds nothing.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-floor-kinds.verified.spec.ts`): Heal Pendant and Heal Dew (8 HP in
  the turns that gave 4, no draw), Merry Scarf (a real floor entry), Lively
  Scarf and Kecleon Torc (real floors, with and without the boost). Both golden
  replays are unchanged.

**For the owner (answered 2026-12-22: keep both).** One starting value, and the
rule it belongs to. Neither is EoS's:

- **`pickupUp`: with full hands, a 33% chance to send the nearest item to the
  Treasure Bag** (`pickupFullHandsChance`). In EoS Pickup is a chance, and the
  item raises it. Here Pickup always works when the holder's hands are empty,
  so the item adds the one case where it never does. The number is EoS's
  raised chance. It leaves Poké, Kecleon's wares and a request's item alone,
  and needs room in the bag.

### As built (EX-6e, 2026-12-22, parent #7096)

EX-6e wires the first six `new` kinds, the ones that work as a floor begins,
on a water tile or at a meal, with their registry rows: 23 items, 11
`ppBoost`, 6 `berryHeal`, 2 `floorFullHeal`, 2 `waterRegen`, 1
`floorPpRestore` and 1 `waterCure`. `EXCLUSIVE_ITEMS_NOT_BUILT` is 45, and the
registry has 865 exclusive rows. Wish Mantle, Searing Ring and Chrono Veil now
lie in their sealed chambers (EX-5).

**No number here is ours.** The source table gives four of them. The fifth,
the HP of a meal, was read off the decompilation EX-6b used (pret/pmd-sky at
`0952645`), and the other four were checked there. All 23 items carry the
effect there that the source table gives them (`EXCLUSIVE_ITEM_EFFECT_DATA`,
effects 71, 72, 74, 93, 100 and 101), and no other item does.

| Kind | EoS | Where | Here |
|---|---|---|---|
| `ppBoost` | +2 to every move's maximum PP | `EXCLUSIVE_ITEM_PP_BOOST_AMOUNT`, `GetMaxPp` (`src/moves.c`) | the source row's `amount` |
| `berryHeal` | 10 HP, after the item's own effect | `ov10_022C4864`, the end of `ApplyItemEffect` (`src/overlay_29_0231CBC8.c`) | `BALANCE.exclusiveItems.berryHealHp`, on everything eaten since EX-6h |
| `floorFullHeal` | 999 HP as a floor begins | `TryActivateNewFloorHpRestoration` | full HP |
| `floorPpRestore` | 1 PP to every move as a floor begins, after Deep Breather | `TryActivateNewFloorPpRestoration` | the source row's `amount` |
| `waterRegen` | 20 HP at the end of a turn on the tile | `ov10_022C4664`, `ActivateEndOfTurnEffects` (`src/overlay_29_02311010.c`) | the source row's `amount` |
| `waterCure` | Every negative status, at the same moment | `EndNegativeStatusConditionWrapper`, the same function | every affliction, as Hydration's |

- **The same record.** The hook records the six kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), as EX-1c's. None is an ability: Gastro Acid,
  Mold Breaker and Neutralizing Gas leave them working.
- **`ppBoost`** is a share of each slot's maximum that `PPTracker` keeps apart
  (`setItemPpBonus`), so it adds to Multitalent's and a move rank's, and a move
  learned on the floor has it too. A run starts full at the raised maximum. When
  the item comes or goes during a floor only the maximum moves, as in EoS: PP
  above the lower maximum is lost, and taking the item back refills nothing.
- **Floor entry** (`TurnEngine.applyFloorEntryItems`) and **water**
  (`applyWaterItems`) work on the bodies this client owns, the leader and its
  allies. A teammate's game does its own, and presence carries the HP.
- **`berryHeal`** comes after Cheek Pouch's heal (`eatingHeals`). On a party
  floor the host resolves an eaten Oran or Sitrus Berry, so the body it eats
  with now carries the eater's grant record.
- **Heal Block** stops the three HP kinds. PP and the cure still work.
- **One log line is new**, in all three packs: `exclusive-floor-pp`. The rest
  are the abilities' own, named by the item. Raised PP has no line.
- **No draw**, with the items or without them, so both golden replays are
  unchanged.
- **Behavior (decided).**
  - **A resumed run is not a new floor.** A parked run that comes back to a
    floor it had already walked gets no heal and no PP from these items, so
    Rest and resume is no free full heal. A leader switch gets none either.
  - **Seal is not washed off** by Marine Cache, as a Heal Seed does not lift it
    here. A Pokémon's own Reflect and other good states stay.
  - A share of the leader's berry (Nature Gifter) is not a berry its teammate
    ate, so it gives no `berryHeal`. Cud Chew's second helping does.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-entry-kinds.verified.spec.ts`): a real turn engine plays a floor
  with the item in the bag and the same floor without it. Shocker Cape,
  Cater-Belt, Wish Mantle, Ripple Cape, Tidal Cape, Chrono Veil and Marine
  Cache.

**For the owner.** No starting value was picked, so there is none to confirm.
Two items followed the source table's words where EoS's code is wider, and the
owner answered both on 2026-12-22:

- **What counts as a Berry or an Apple** (`berryHeal`): **match EoS**, whose
  list (`APPLES_AND_BERRIES_ITEM_IDS`) also has every seed, drink and Gummi.
  Built as EX-6h.
- **What counts as water** (`waterRegen`, `waterCure`): **keep**. EoS tests for any tile
  that is not ground, so lava and a chasm would count for a Pokémon that can
  stand there. Here it is water only, as the owner's call on water and burns
  was (#7048).

### As built (EX-6f, 2026-12-22, parent #7096)

EX-6f wires the seven `new` kinds on the combat path, with their registry rows:
34 items, 13 `explosionGuard`, 9 `ppOnDamage`, 5 `drainFull`, 3 `longToss`, 2
`allyPassThrough`, 1 `absorbTeamPoison` and 1 `statMovesShareParty`.
`EXCLUSIVE_ITEMS_NOT_BUILT` is 11, and the registry has 899 exclusive rows.
Lunar Veil now lies in its sealed chamber, so all 33 legend items do (EX-5).

**No number here is ours.** The source table gives the shares and Purify Veil's
10 HP. The rest was read off the decompilation EX-6b used (pret/pmd-sky at
`0952645`). All 34 items carry the effect there that the source table gives
them (`EXCLUSIVE_ITEM_EFFECT_DATA`, effects 6, 7, 36, 81, 85, 87, 92 and 96),
and no other item does.

| Kind | EoS | Where | Here |
|---|---|---|---|
| `explosionGuard` | 1 damage, or half, after every other rule | `CalcExplosionDamage`, `CalcAftermathExplosionDamage` (`src/overlay_29_02320764.c`) | the source row's `mode` |
| `ppOnDamage` | 30%: 1 PP to one random move that is missing some | `ov10_022C45C4`, `ApplyDamage` (`src/overlay_29_02308FBC.c`), `RestoreRandomMovePP` | `BALANCE.exclusiveItems.ppOnDamageChance`, `ppOnDamageAmount` |
| `drainFull` | The half that comes back is doubled | `DoMoveDamageDrain` (`asm/overlay_29_02326EB8.s`) | all the damage dealt |
| `longToss` | A straight throw flies 99 tiles, not 10 | `UseThrowableItem` (`asm/overlay_29_022F52CC.s`) | `BALANCE.exclusiveItems.longTossRange` |
| `allyPassThrough` | A line move and a thrown item step past teammates, as Gap Prober's do | `ov29_023230FC` (`asm/overlay_29_02322DDC.s`), `asm/overlay_29_02346834.s` | no number |
| `absorbTeamPoison` | At the end of the holder's turn the team's poison goes, and 10 HP come back once | `ov10_022C464C`, `ActivateEndOfTurnEffects` (`src/overlay_29_02311010.c`) | the source row's `heal` |
| `statMovesShareParty` | A move on the user reaches the party on the floor | `GetEntityMoveTargetAndRange` (`src/overlay_29_0231ACAC.c`) | no number; every such move since EX-6h |

- **The same record.** The hook records the seven kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`), so they ride the same carries and a teammate's
  mirror. None is an ability: Gastro Acid, Mold Breaker and Neutralizing Gas
  leave them working.
- **Explosions** are Explosion, Self-Destruct and Misty Explosion, the two
  explosion traps and Aftermath. EoS gives the items that name the holder's own
  Selfdestruct the same effect as those that do not, and its user stands in the
  blast like anyone else, so every guard covers the holder's own blast.
- **PP from damage** answers a hit, the holder's own explosion, a trap,
  Aftermath, a status, the weather and hunger. The seven items whose text says
  "PP" and the two that say "to one of their moves" do the same thing.
- **Long Toss** is a longer flight and no `StatusType`: EoS reads the item
  beside its Long Toss status, and nothing else here would give that status. A
  wall or the first body still stops the throw. A lob (a Gravelerock) flies as
  before, and ammunition still turns only towards a foe within its own range.
- **Shared moves.** Lunar Veil's holder keeps paying a move's HP price alone.
- **In a party** the floor host works out the explosions, drains, lines, throws
  and shared stat moves from the mirror's grant. Each player's own game rolls
  its PP and cures its own Pokémon. The host takes a drop from as far as a Long
  Toss flies while any bag on the run has one (`PartySessionService.throwReach`).
- **Log lines.** Three are new, in all three packs: `exclusive-explosion`,
  `exclusive-pp` and `exclusive-absorb-poison`.
- **No new draw without an item**, so both golden replays are unchanged. With
  one, only `ppOnDamage` draws, and only when a move is missing PP.
- **Behavior (decided).**
  - **Half an explosion is at least 1 damage.** EoS lets it reach 0. A blast
    always costs a teammate at least 1 HP here (doc 83 §3.16).
  - **`drainFull` gives back exactly the damage dealt**, which is the source
    sentence. EoS's doubled half is 1 HP less on an odd number. A move that
    drains three quarters gives all of it too. Liquid Ooze takes the move's own
    share, as in EoS.
  - **A teammate still gets what helps it.** A thrown Oran Berry or Apple stops
    at a teammate, as in EoS, whose throw asks whether the item is one for
    friends. Pollen Puff still heals.
  - **Recoil, a crash and a Counter's answer give no PP.** In EoS any damage
    can. In a party the same goes for what the floor host's copy of a player's
    own strike did to that player: its own explosion, or an Aftermath it set off.
  - **Another player's poison** is cured, but the holder gets HP only for its
    own player's Pokémon, since a mirror's poison is told late and would pay
    twice.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-combat-kinds.verified.spec.ts`): a real turn engine's bag hook
  gives the item, then a real strike, throw, trap or turn end meets it, each
  against the same floor without it. Rocky Torc, BubbleBangle, Ball Scarf, Lucky
  Scarf, Pulse Bow, Plant Torc, Cubone Scarf, Slip Scarf, Purify Veil and Lunar
  Veil.

**For the owner.** No starting value was picked, so there is none to confirm.
Two items where the source table's words and EoS's code differ:

- **Lunar Veil** shared only moves that raise a stat. The owner's answer
  (2026-12-22) is to **match EoS**, which shares every move on the user. Built
  as EX-6h.
- **Slip Scarf and Virtual Bow** pass a line and a throw, as EoS's code does.
  An area move (Earthquake) still hits a teammate, though the wiki says "the
  moves".

### As built (EX-6g, 2026-12-22, parent #7096)

EX-6g wires the last three `new` kinds, with their registry rows: 10 items, 6
`xpScale`, 3 `pokeDropUp` and 1 `typeShiftResist`. `EXCLUSIVE_ITEMS_NOT_BUILT`
is 1, and the registry has 909 exclusive rows. The one left is **Evolve
Charm**, whose question is still open (§11.2). All ten are Croagunk's trades
(EX-2), and the item manifest lists none of them yet (§11.6).

EoS's code was read in the decompilation EX-6b used (pret/pmd-sky at
`0952645`). The three kinds are effects 79, 98 and 39 of
`EXCLUSIVE_ITEM_EFFECT_DATA`, and no item but these ten and Evolve Charm has
one of them.

| Kind | EoS | Where | Here |
|---|---|---|---|
| `xpScale` | A share of the plain award, added beside Exp. Elite's | `AddExpSpecial` (`src/dungeon_logic_2.c`), `EXCLUSIVE_ITEM_EXP_BOOST` | `BALANCE.exclusiveItems.expBoost`, 12% since EX-6h (the source row's 1.1 before) |
| `pokeDropUp` | 10%, for a foe the holder knocks out that left nothing else | `TrySpawnEnemyItemDrop` (`src/overlay_29_0230F8AC.c`), `ov10_022C4650` | `BALANCE.exclusiveItems.pokeDropChance` |
| `typeShiftResist` | Conversion 2, always on: after a hit, the one type its table gives for the move's | `TryActivateConversion2` (`asm/overlay_29_022F9744.s`), `CONVERSION2_TYPE_TABLE` | `CONVERSION_2_TYPES` (`exclusive-type-shift.ts`) |

- **The same record.** The hook records the three kinds' items on the grant
  (`EXCLUSIVE_MECHANIC_KINDS`). None is an ability: Gastro Acid, Mold Breaker
  and Neutralizing Gas leave them working.
- **`xpScale`** adds its share to the multiplier Exp. Elite or a bright café
  meal gives (`exclusiveXpScalar`, `TurnEngine.grantPartyExperience`): 1.22 with
  Exp. Elite, not 1.232. Only the holder earns more. The Exp. of `xpOnDamage`
  and the Joy Ribbon stays flat, as Exp. Elite leaves it.
- **`pokeDropUp`** is rolled after the boxes (`TurnEngine.rollPokeDrop`), by the
  one client that rolls them, on the runs whose foes leave Treasure Boxes. The
  pile is one of the floor's ordinary ones, held to one stack as Pay Day's is.
  The three items say "a higher chance", but in EoS no foe leaves Poké without
  one, so the base chance here stays 0.
- **`typeShiftResist`: the wall that moved.** `pmd-damage.ts` builds each body
  from its species. It now also takes a body's changed types
  (`attackerRetyped`, `defenderRetyped`, shared with doc 98's type states and
  filled by `retypedContext` in `live-types.ts`), in place of all its species'
  types, so both the matchup and the same-type bonus follow. The change is also
  written into `EntityStats.types` (`shiftBodyType`), so the AI, a status a type
  refuses and the weather's chip read it too. `EntityStats.typeShift` keeps the
  holder's own types.
- **In a party** the floor host changes its mirror as it resolves the hit, and
  the hit tells every copy (`ReplicatedHit.typeShift`). The combat sheet
  (`CombatSheet.typeShift`) and presence (`ty`) restate it. An older client
  ignores all three. A spar has no bag, so a seat's claim is dropped
  (`sealed-fighter.ts`).
- **Log lines.** Two are new, in all three packs: `exclusive-poke` and
  `exclusive-type-shift`. The type's name has keys of its own
  (`dungeon.log.type.*`), because a strike's log crosses the wire and only the
  log's own keys pass `parseLogLine`. A spec holds the words to the other
  screens'.
- **No new draw without an item**, so both golden replays are unchanged. With
  one, only `pokeDropUp` draws: once a knockout, and once more for the pile.
- **Behavior (decided).**
  - **Only a move that took HP changes the type.** EoS runs its check after a
    status move and a miss too; the source sentence says "when hit". The regular
    attack has no type and changes nothing, as in EoS.
  - **The hit lands first.** The change comes after it, so a multi-hit move
    meets the new type from its second strike on, as in EoS.
  - **It lasts until another move changes it, the item leaves the bag or the
    floor ends.** A leader switch keeps it. A forme change ends it.
  - **What it can walk on does not change.** A Porygon turned into a Ghost does
    not pass through walls.
  - **Beside a type a move laid** (Soak and the others of doc 98 §5), the
    latest change wins. A Soak after the hit makes the holder Water until it
    ends, and then the item's type is back. A hit after the Soak gives the
    item's type and takes the Soak off, on every copy in a party. A holder that
    is purely that type already is left as it is.
- **Verified** (`EXCLUSIVE_ITEMS_VERIFIED`,
  `exclusive-last-kinds.verified.spec.ts`): a real turn engine's bag hook gives
  the item, then its own award, its own knockout or a real strike meets it, each
  against the same floor without it. Growl-Scarf, Spring Bow and AI Brooch. The
  party's half is `exclusive-type-shift.spec.ts`.

**For the owner (answered 2026-12-22).** One starting value, which is not
EoS's, and one number where the two sources differ:

- **Keep: AI Brooch against a Fairy move turns its holder into Steel**
  (`fairyResistType`). EoS has no Fairy type, so its table has no answer. Fire,
  Poison and Steel resist Fairy, and Steel is what that table gives for two
  other types.
- **Match EoS: `xpScale`** was 1.1, the source table's number, and EoS's code
  adds 12% (`EXCLUSIVE_ITEM_EXP_BOOST`). Built as EX-6h.

### As built (EX-6h, 2026-12-22, parent #7096)

The owner's answer to three of the questions above (2026-12-22): "Update the
text, wiki and anything else relevant. We need to be as close to EoS as
possible." No item was added. The code is the decompilation EX-6b used
(pret/pmd-sky at `0952645`), with its move table (`files/BALANCE/waza_p.bin`).

| Kind | Was | Is now, as in EoS | Here |
|---|---|---|---|
| `xpScale` | 10% more Exp. Points | 12% (`EXCLUSIVE_ITEM_EXP_BOOST`, 12) | `BALANCE.exclusiveItems.expBoost` |
| `berryHeal` | This game's berries and the four apples | Everything eaten or drunk (`APPLES_AND_BERRIES_ITEM_IDS`) | the categories `food`, `berry`, `seed` and `drink` (`eatingHeals`) |
| `statMovesShareParty` | Moves that raise a stat | Every move used on the user itself (`GetEntityMoveTargetAndRange`) | `isSharedSelfMove` (`move-support.ts`) |

- **`xpScale`.** The source table keeps the wiki's 1.1. The engine, the item's
  text and the save checks' rate spec read EoS's number.
- **`berryHeal`: the mapping.** EoS's list has 65 items, and this game has 60
  of them. The five it does not have are Ginseng and the X-Eye, Hunger, Pure
  and Vanish Seeds.

  | Family | EoS's list, by this game's names |
  |---|---|
  | Berries | Oran, Sitrus, Rawst, Pecha, Cheri, Chesto, Oren |
  | Seeds | Heal, Eyedrop, Reviver, Blinker, Doom, Life, Quick, Totter, Sleep, Plain, Warp, Blast, Joy, Stun, Golden, Vile, Violent, Dropeye, Reviser, Slip, Via, Dough |
  | Drinks | Max Elixir, Protein, Calcium, Iron, Zinc, Mix Elixir |
  | Food | Nectar, Apple, Big Apple, Huge Apple, Golden Apple, Grimy Food, Gravelyrock |
  | Gummis | White (Normal), Red (Fire), Blue (Water), Grass, Yellow (Electric), Clear (Ice), Orange (Fighting), Pink (Poison), Brown (Ground), Sky (Flying), Gold (Psychic), Green (Bug), Gray (Rock), Purple (Ghost), Royal (Dragon), Black (Dark), Silver (Steel), Wonder |

- **`berryHeal`: this game's own food**, which EoS never had, follows its
  family: the Lum, Aspear and Leppa Berries; the Max Reviver Seed; Elixir,
  Dream Juice, and the Power, Guard and Swift Drinks; the Fairy, Rainbow and
  Wander Gummis; the Meal Box and the Berry Snack. A spec holds both lists to
  the registry, so a new food has to be placed.
- **`berryHeal` answers the eating, not the effect.** A Blast Seed eaten at
  nobody heals, and so does a seed thrown into a teammate's mouth, as in EoS.
  A Reviver Seed cannot be eaten from the bag here, and one that revives its
  holder is not a meal. On a party floor the host adds the heal to the seeds
  whose status it lays, as it did to an Oran Berry.
- **Lunar Veil: which moves.** EoS widens a move whose range line is its plain
  "User" and whose target is the user. Every one this game has on the user and
  performs is shared: Recover, the screens, Protect, Rest, Future Sight,
  Teleport and the rest. Self moves newer than EoS follow (Shore Up, Quiver
  Dance, Spiky Shield). Cresselia itself can learn Calm Mind, Double Team,
  Endure, Future Sight, Light Screen, Mist, Protect, Reflect and Rest, and it
  can call others.
- **Behavior (decided).**
  - **Substitute is not shared**, because EoS does not share it. There it is
    aimed at the Pokémon in front and not at its user (`waza_p.bin`: target 2,
    range line 30), so `GetEntityMoveTargetAndRange` never widens it. The task
    had named it as shared by mistake, and the owner's rule is to match EoS
    (corrected 2026-12-23). Here Substitute stands a decoy up for its user
    alone, with Lunar Veil or without. Shed Tail, newer than EoS, stands the
    same decoy and follows it.
  - **Five more moves on the user are not shared**, and Cresselia learns none of
    them. EoS leaves out Curse by name, Synthesis and Swallow (whose "User"
    line is another one) and Charge (a two-turn move there). It does widen
    Belly Drum, but the first Pokémon spends the Belly the next would need.
  - **Vital Throw, Bide, Revenge and Avalanche** are moves on the user in EoS
    and strikes at the foe in front here, so there is nothing to share.
  - **Rest puts the whole team to sleep**, and Teleport scatters it, as in EoS.
  - **One roll and one price.** Protect's odds are rolled once for everybody,
    and a price in HP is the user's alone. A price not paid shares nothing.
  - **A teammate that already has the state is passed over.** The move fails
    only when nobody took it.
- **In a party** the floor host lays all of it, and each hit carries its half to
  the other player's game. For a shared Teleport the owner's game picks the
  tile (`ReplicatedHit.warp`). An older client stays where it is.
- **Draws.** `xpScale` and `berryHeal` draw nothing. A shared state draws its
  length once for each teammate, and a shared Teleport its tile, only with
  Lunar Veil in the bag, so both golden replays are unchanged.
- **Text.** The three effect lines (`describeExclusiveEffect`) feed the items'
  Info text, the wiki's table and the audit. They are English only, as every
  item description is.
- **Kept, by the same answer:** `pickupUp`'s rule and its 33% (EX-6d), AI
  Brooch's Steel against a Fairy move (EX-6g), and water only for the two
  water kinds (EX-6e).

### Plan (EX-2, #7092, 2026-12-21)

EX-2 is Croagunk's Swap Shop (§2.3, §5): the rules, the counter and the
keeper, built in three parts the way EX-1 was:

- **EX-2a: the rules and the swap itself.** Every recipe comes from the
  source table. A swap spends from the bag and storage in one write, and the
  item is owed before the inputs leave, as at the crafting bench.
- **EX-2b: the counter dialog.**
- **EX-2c: Croagunk's station.**

Planning turned up three things EoS does that this doc did not say. The
sources are Bulbapedia's Swap Shop page, read through search excerpts, and
community guides; Serebii's page does not cover them. The owner answered
all three on 2026-12-21, each from what this doc already said:

- **A fee: none** (§9 Q4, "the inputs only"). EoS's sources give 150 Poké per
  swap. That is a known difference from EoS, recorded in §11.2.
- **The any-five list: every single 3★ item that helps a Pokémon on the
  current team** (§5). EoS instead offers a few "specials" each day, more
  often for the Pokémon on the previous day's expedition, and no source we
  can read gives the count or the weights.
- **Where: behind a stall on the Guild Grounds.** The first answer was the
  square, and the shop was built there. On seeing it, the owner moved him the
  same day: "We should place croagunk behind one of the stalls in the guild
  grounds. aren't there pokemon there that don't do anything like voltorb? or
  maybe behind the stall where kricketune was?" EoS keeps its Swap Shop on the
  guild's lowest floor.

### As built (EX-2a, 2026-12-21, #7092)

- **The recipes.** `SWAP_RECIPES` (`features/town/lib/swap-shop/swap-shop.ts`)
  has one swap for each `swap` or `swap-any` source in `EXCLUSIVE_ITEMS_TABLE`:
  266 named swaps (EoS's 264 and the Fairy Gem's and Pixie Globe's) and 340
  any-five swaps. Nothing is written by hand. `swap-shop.spec.ts` holds the
  swap rule on every recipe: two 1★ items for a 2★, the pair and the 2★ for
  a 3★, and five for a single 3★. It also checks that no legend or egg item
  is ever an output. (§5's table said 263 named swaps until this count; the table has 264.)
- **What is offered.** A swap is offered only when this build has a registry
  row for its output and for each named input (`offeredSwaps`). An item
  without a row cannot be held or handed over. With EX-3's and EX-6's rows
  that is 127 two-item swaps (the 18 Gems among them), 130 three-item swaps
  (the 18 Globes among them) and 340 any-five items. The nine left are Evolve
  Charm's own and the eight that take it (§11.2).
- **Who it helps.** `swapHelpsTeam` asks the bag hook's own test
  (`exclusiveItemHelps`) whether an output helps one of the team's species.
  It is what decides §5's any-five list.
- **The payment.** `swapPlan` spends one copy of each named input, or
  exactly the five copies picked for an any-five swap. The five may be any
  exclusive items, any stars, and the same item more than once (each copy
  is its own item, §6). An ordinary item is refused. Which copies count is
  the crafting bench's rule (`ingredientSpendPlan`): a bag copy unless it is
  stuck, then storage, locked copies included. EoS lists the bag and
  storage together at the counter.
- **The swap.** `SwapShopService.swap(outputId, { picks })` follows the same
  three steps as `CraftingService`: check, then pay with one
  `SaveService.spendItems` write that queues the ledger row
  (`swap:<item>:<nonce>`, source `swap`) before the first removal, then
  deliver through `ItemGrantService`. A refusal writes nothing. Of two
  racing swaps, only one pays. A failed delivery leaves the item owed for
  the next drain.
- **What there is to trade.** Silks (EX-3b), Dusts (EX-3c) and the Treasure
  Box's 1★ items (EX-4a). The ratchet does not move: a status counts a
  registry row and a wired kind, and EX-2 adds neither.

### As built (EX-2b and EX-2c, 2026-12-22, #7092)

- **The counter** (`SwapShopDialogComponent`,
  `features/town/ui/dialog/swap-shop-dialog/`) has two tabs:
  - **Swaps** lists the named swaps whose inputs the bag and storage hold at
    least one of, so the list shows what the player can work towards, not
    all 266. Each input says Held or Missing.
  - **Any five** lists every offered single 3★ item that helps a Pokémon on
    the team (`SaveService.getParty`). The detail pane lists every
    exclusive item the player holds, with a - and a + to choose copies, and
    "Chosen: n of 5".
  - The detail pane gives the item's stars in words ("2★ (two stars)"), whom
    it helps on the team, what it does (the item's Info text) and why Swap
    is refused.
  - It follows the crafting dialog's control model. Pressing a row moves
    focus to Swap, and pressing Swap swaps, so a mis-tap never spends an
    item.
  - Swap and the picker's ends use `aria-disabled` with a visible reason,
    never `disabled`.
  - The pane is the dialog's one scroll region beside its windowed list, and
    Swap stays below it.
  - Its words are `story.swapshop.*` in all three packs. The Guild Grounds
    open it lazily, as they do the move relearner's: a player who never
    trades never loads it.
- **Croagunk** (`guild-grounds-stations.ts`, station `swapshop`) stands behind
  PMDO's music stall on the north road, west of the post office, on the map's
  own `music` marker (248, 152). The counter stood empty. Kricketune, whose
  stall it was, only talked on the road in front of it, so Voltorb's counter
  was not needed and Voltorb is untouched.
  - It is the relearner's and Smeargle's counter on another road, so he is
    drawn the same way (`behindCounter`): the counter over his feet, the
    player served from the road, no trading places (`swappable` absent).
    His prompt reads "Swap Shop".
  - **Kricketune and Nosepass step aside together**, to the verge east of the
    stall at (304, 176) and (328, 176). The road is the only way to this
    counter. From where the two stood it kept 17% of the ground its prompt
    is offered from, and `townsfolk-reach.spec.ts` asks for 65%. Nosepass came
    along because he took half of it by himself, and because the two talk
    about each other as neighbors.
  - Kricketune keeps his three lines. Nosepass's third said "The music stall
    beside me plays in the wrong key", which is Croagunk's stall now, so it
    says "The musician next door" in all three packs.
  - **Nothing of him is left in the square**: no station, light, prompt zone or
    map mark on either painting.
- **The previews** are the owner's (`scripts/capture-swap-shop.cjs`): the stall
  by day and by night, and the counter open, in the records
  (`records/review/swap-shop/`).

## §9 The first plan's questions, answered by the rule

| # | Question | Answered by fidelity | What changes from 2026-12-10 |
|---|---|---|---|
| Q1 | The set | All 906 EoS items and the Fairy family, delivered in waves and tracked to the last one | was 18 type families plus Scizor, with a starter wave later; now EoS's whole set, every species line and legend, and 18 type families again because the owner added Fairy after mainline (§2.5) |
| Q2 | Whose team a bag helps in co-op | The whole team, other players' Pokémon included. EoS has no co-op, but rule 3 says an escort client, a Pokémon the player does not own, is helped because it is on the team. So being on the team is the test, not ownership. Copies across players are one item (rule 2) | was the bag owner's Pokémon only; now the team, and the item names cross the wire |
| Q3 | Lost on a faint | Like any item (rule 4): the collapse cut | unchanged |
| Q4 | Swap cost | Croagunk's Swap Shop (rule 5), EoS's recipes, the inputs only. EoS also charges 150 Poké a swap; the owner kept the inputs only (2026-12-21, §11.2) | was a crafting recipe costing a crystal shard or stardust; the crafting tie-in is dropped |
| Q5 | Trading | Off the market: EoS has no player market for them | unchanged |

Also changed:

- **Sources.** The first plan dropped 1★ items as floor loot in late
  dungeons and put them in tier-1 boxes. EoS gives them only from chambers,
  jobs and appraised boxes dropped by foes, so floor loot is gone and foe
  drops are a new mechanic (§5).
- **Effects.** The first plan's four effect kinds are now EoS's 52 (§4).
- **Fairy.** The first plan's Fairy family was invented. This one is the
  owner's call (§10 Q3), built in EoS's pattern and marked as an addition
  (§2.5).

## §10 Questions for the owner (answered 2026-12-12)

| # | Question | Owner's answer | Where it lives now |
|---|---|---|---|
| Q1 | Chambers in dungeons this game does not have | As recommended: our deepest dungeon whose theme matches, at the EoS floor number | §5.1, `chamberPlacements()`, the audit's placement table |
| Q2 | Egg items (15). The game hatches no eggs | Do not just leave them unbuilt. Record them under Open items with a ticket, and plan egg hatching (an egg hatches after one real-life game day), so egg moves and egg items become possible | §11.1, ticket EX-8 |
| Q3 | Fairy | Follow mainline Pokémon where EoS lacks something. This game has Fairy Pokémon, so add a Fairy family: 18 types, not 17 | §2.5, `EXCLUSIVE_ITEM_ADDITIONS` |
| Q4 | Source gaps (stars, the Kindle Scarf's ROM id, Evolve Charm) | Explain the swap rule in plain words; check Serebii's Croagunk page and ask for a paste only if needed | §2.3. Serebii confirms all nine; no paste needed. The Kindle Scarf is keyed by name. Evolve Charm is in §11.2 |
| Q5 | Phione and Manaphy | As recommended: any-five swaps, as the source says | unchanged; Serebii's disagreement is in §11.2 |

## §11 Open items

### 11.1 Eggs: ticket EX-8 (owner, 2026-12-12)

**What waits on it.** The 15 egg items (Pichu's Thundershard, Togepi's Egg
Shard and the rest, the audit's "Egg items") stay "not started" in the
tracking until eggs exist. They are counted in `EXCLUSIVE_ITEMS_NOT_BUILT`
like every other item, so they cannot be dropped in silence.

**The plan EX-8 designs and builds** (the full plan is
[doc 91](91-eggs.md), approved by the owner on 2026-12-13; its build
tickets EG-1 to EG-9 are children of #6449):

- #6449 **How an Egg hatches** (the owner's rule, 2026-12-13): at the first
  daily roll after roughly a day has passed since it arrived (an hour of
  slack, not a hard 24 hours), timed by the server clock, never the device
  clock, AND once it has been walked 250 steps in a dungeon in the bag. It
  waits in the bag or in a storage tab of its own. Everything else follows
  Explorers of Sky.
- #6449 **Where eggs come from.** A daily notice's "???" reward, as in EoS.
  The species comes from the base forms on the mission's floor and the
  gender from the floor number. One Egg at a time.
- #6449 **What hatches.** That species at level 1, with random egg moves in
  its empty slots from EoS's own egg-move lists (the owner's list for
  species newer than EoS).
- #6449 **The egg item.** In EoS a baby sometimes hatches holding its egg item
  (here by a random chance, owner 2026-12-13),
  and the item helps only that exact Pokémon, not its species (§2.4). So the
  item records the roster entry it belongs to, and the bag hook (EX-1)
  checks the entry, not the species. A female of a two-gender species never
  hatches with one.
- #6449 **What it touches.** A save-schema version bump for the egg's record
  (`database.schema.ts`), the dungeon's step count, the hatch dialog and its
  i18n keys, the board's "???" reward, the storage dialog's Eggs tab, and a
  generated egg-move table.

### 11.2 Source facts still in question

Nothing here blocks EX-1 to EX-3. Each is settled before its own item is
built.

- #7096 **Evolve Charm** (Eevee line, 2★), the one item not built. The wiki says it raises Exp. Points and
  gives no number. Serebii says Def +3 and Sp. Def +3, which is what every
  other 2★ species item does. The table keeps the wiki's `xpScale` until the
  owner pastes Bulbapedia's row. If none comes, EX-6 takes Serebii's, since
  it fits the pattern. EX-6g (2026-12-22) left it out and read the ROM, which
  sides with the wiki: item 768 has the Exp. effect of the other six (79, the
  same bonus as theirs) and no stat boost (`EXCLUSIVE_ITEM_EFFECT_DATA`). With
  the owner's yes, it is a `scalar` in the source table like the rest, and pays
  the same 12% (EX-6h).
  Until then nobody can get the Eevee line's eight 3★ items either (Prism Ruff
  and the seven Collars): they are built, but each swap takes an Evolve Charm,
  so Croagunk does not offer it.
- none (settled in the item's own build ticket, EX-6 to EX-8) **Marine Cache** (Phione). The wiki gives it as an any-five swap, and Q5
  keeps that. Serebii lists it as "held by hatched Phione", which would make
  it an egg item. EX-8 revisits it once eggs exist. Serebii also lists the
  Tidal Cape (Manaphy) as "location currently unknown".
- none (settled in the item's own build ticket, EX-6 to EX-8) **Kindle Scarf** (Charmeleon line). No ROM id in the source. It is keyed
  by name, as every row is. Serebii confirms the item, its recipe and its
  stars.
- #7096 **Speed Scarf** (Mudkip line). The wiki says thrown items bounce off,
  which is what the table and the game do. The ROM gives it the other effect,
  protection from thrown items (`EXCLUSIVE_ITEM_EFFECT_DATA`, id 693, effect
  83). The other 34 items of EX-6c agree with the ROM.
- none (settled in the item's own build ticket, EX-6 to EX-8) **Names.** Serebii calls Value Ruff "Playful Ruff". The table keeps the
  wiki's names, which come with ROM ids.

- none (owner's decision, 2026-12-21: a known difference, kept) **The
  Swap Shop's fee and its daily specials** (EX-2). EoS charges 150 Poké a
  swap and lists only a few any-five "specials" a day. This game charges the
  inputs only (§9 Q4) and lists every any-five item that helps the team
  (§5).

- #7092 done: **when the Swap Shop opens.** No gate: he is there from a
  player's first visit to the Guild Grounds.

### 11.3 Co-op

- #7091 **The party escort client.** The bag hook still skips it in a party
  run (`DungeonScene.exclusiveMember`), as EX-1b and EX-1e left it: its max
  HP crosses floors in `EscortLiveState` without the record of what the bag
  gave it. The fix carries `exclusiveGrant` in the shared escort carry (the
  floor hash and the snapshot with it), and then every screen can apply the
  party's non-egg items to it, since the union is the same on every screen.

### 11.4 EX-6's later waves

The plan is in §8 ("EX-6: the plan"); EX-6a to EX-6h are built.

- #7096 done: **EX-6b**, `counterStatus` (58 items), with Seal and Shadow
  Veil's immunity (§8, "As built (EX-6b)").
- #7096 done: **EX-6c**, the on-hit chances and reactions (35 items), with
  EoS's chances (§8, "As built (EX-6c)").
- #7096 **EX-6b's items on a holder that cannot act.** EoS's reaction block is
  skipped for a holder that is asleep, paralyzed, cringing and so on
  (`ov29_02300D50`). EX-6c follows that; the 58 `counterStatus` items still
  answer.
- #7096 done: **EX-6d**, `regenScale` and the floor kinds (20 items), with
  EoS's rates (§8, "As built (EX-6d)").
- #7096 done: **`pickupUp`'s rule and its 33%** are this game's, and the owner
  kept them on 2026-12-22 (§8, "As built (EX-6d)", "For the owner").
- #7096 **A parked run's floor boosts** are worked out again on the resume
  rather than kept on the row (§8, "As built (EX-6d)"). Keeping them is one
  optional field and a `pmdRunState` bump.
- #7096 done: **EX-6e**, PP, floor entry, water and eating (23 items), with
  EoS's numbers (§8, "As built (EX-6e)").
- #7096 done: **EX-6h**, the owner's answers of 2026-12-22: `xpScale`,
  `berryHeal` and Lunar Veil match EoS (§8, "As built (EX-6h)").
- #7096 done: **What the two water kinds count** stays water only, which the
  owner kept on 2026-12-22 (§8, "As built (EX-6e)", "For the owner").
- #7096 done: **EX-6f**, the combat path and Long Toss (34 items), with EoS's
  numbers (§8, "As built (EX-6f)").
- #7096 **What Slip Scarf and Virtual Bow reach** follows EoS's code and not the
  wiki's words, for the owner to confirm (§8, "As built (EX-6f)", "For the
  owner").
- #7096 **PP from recoil, a crash or a Counter's answer.** EoS gives it for any
  damage (§8, "As built (EX-6f)").
- #7096 done: **EX-6g**, Exp., Poké and a changed type (10 of its 11 items; the
  eleventh is Evolve Charm, §11.2), with the source's numbers (§8, "As built
  (EX-6g)").
- #7096 done: **AI Brooch's answer to a Fairy move** stays Steel, which the owner
  kept on 2026-12-22 (§8, "As built (EX-6g)", "For the owner").
- #7096 **Color Change** can be built now: the damage calc takes a body's changed
  type (`EntityStats.typeShift`). Its row in `pmd-ability-effects.ts` still
  declines it, for the reason EX-6g removed, and so does Forecast's, whose
  sprites are a second question.
- #7096 done: **every legend item is in its chamber** (§8, "As built (EX-5)").
  Lunar Veil was the last, and EX-6f wired it.

### 11.5 The rest of EX-3

EX-3 is built (§8): the type families' effects (EX-3a), the Silks in their
sealed chambers (EX-3b), the Dusts on 5★ daily notices (EX-3c), and the item
manifest and the wiki (EX-3d).

- #7091 done: **the Gems and Globes** are trades at Croagunk's Swap Shop (§8,
  "As built (EX-2a)").

### 11.6 The rest of EX-4

The box and its appraisal (§8, EX-4a), the foes that leave it (§8, EX-4b) and
the egg items that raise the chance (§8, EX-4c) are built.

- #7091 **The species items in the manifest and the wiki.** The item manifest
  leaves out the species items Croagunk swaps for, by name and for any five,
  and the wiki's item tables and `/wiki/items/` leave out every exclusive
  item. The 1★ items those swaps take do come out of Treasure Boxes now.
- #7091 done: **EX-4d**, a Treasure Box remembers the foe that left it, and 2
  in 10 hold an ordinary item (§8, "As built (EX-4d)").
- none (advisory only, the backend's to take when it next regenerates its
  item list) **The save checks do not know a box's id.** pmd-contracts'
  `checkSavePlausibility` flags `treasure_box` as an unknown item today, and
  will flag `treasure_box_<species>` too. A flag is for a person to read and
  refuses nothing.
- #7091 done: **EX-4c**, `boxDropUp` (5 items), raises the chance that a foe
  leaves a Treasure Box (§8, "As built (EX-4c)").
