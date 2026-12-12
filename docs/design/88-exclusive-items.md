# 88 — Exclusive items: type and species items that work from the bag

_Provenance: written 2026-12-10 by automated fleet job 9102, from a Discord
request (phearow, "Youngleaf Silk / Grass Dust / Grass Gem / Soothe Globe;
Scizor Wing / Card / Steel Charm / Red Armlet") and the owner's brief, which
the owner approved for planning in the Discord sync of 2026-12-10 (epic #84):
"plan the item set, sources, and bag impact; owner approves before content
lands". **Plan only. No code has changed.** Every recommendation below is
this job's. None of it is an owner decision until §11 is answered. Code
references were read at `52c20b092`. Line numbers drift, so a child re-reads
the lines before building on them._

## §0 In one screen

- **What they are.** Explorers of Sky's exclusive items: items that do
  nothing in a Pokémon's paws and work **from the bag**, for every team
  member of one TYPE (type-exclusive) or one evolution line
  (species-exclusive). They come in rarity tiers of 1★, 2★ and 3★. The 2★
  and 3★ items are made only by trading lower ones in at Croagunk's Swap
  Shop. §1 has the source game's rules and numbers.
- **The set, recommended** (§2): the four-tier type family for all 18 types
  (72 rows), plus Scizor and Scyther's species family as the pilot for
  species items (4 rows). More species families are a later wave, starting
  with the choosable starters' lines.
- **How "works from the bag" works here** (§3): one new item category,
  `exclusive`. These items are never held, thrown, eaten or sold by a shop.
  While one sits clean (not sticky) in a player's dungeon bag, it applies to
  that player's own team members of its type or line. Duplicates do nothing
  extra. Stat bonuses go through the existing `combatBonuses` path. The 3★
  type effects reuse the type-keyed reaction path Volt Absorb already uses.
- **Bag impact** (§4): each copy takes a bag slot, like any held item (bags
  are 16 to 56 slots by rank). Merging three items into a 3★ frees two
  slots, which is the reason to merge. They are lost on a faint by the
  normal collapse rule unless the owner exempts them (§11 Q3).
- **Sources** (§5): only 1★ items come from the world. They are rare floor
  loot in late dungeons (chain index above 55), part of the sealed chambers'
  treasure, the tier-1 deposit boxes' "exclusive item", and an extra on
  4★ and 5★ daily notices, chosen by the notice's id like `boardTreasure`.
  The 2★ and 3★ items are only **combined**: a "Swap" recipe kind in the
  crafting dialog (§6).
- **Kept out of the market in v1** (§7). Like evolution items, they are left
  out of `TRADE_RULES`, so the Import stall, the board's reward pools and
  api-time stay byte-identical. There is no save-schema change.
- **Delivery** (§10): mechanics plus the Grass and Scizor families first
  (8 rows, the request's own examples), then the other 17 types, then the
  later species waves.

---

## §1 What Explorers of Sky does

Source: the Mystery Dungeon Wiki's Explorers of Sky item pages, read
2026-12-10:
[Grass Silk](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Grass_Silk),
[Grass Dust](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Grass_Dust),
[Grass Gem](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Grass_Gem),
[Soothe Globe](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Soothe_Globe),
[Scizor Card](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Scizor_Card),
[Steel Charm](https://mobile.mysterydungeonwiki.com/wiki/Explorers_of_Sky:Steel_Charm),
[Red Armlet](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Red_Armlet),
and [Scizor Wing](https://mysterydungeonwiki.com/wiki/Explorers_TD:Scizor_Wing)
(its Time/Darkness page). Bulbapedia refused the fetch (403).

**The rule.** An exclusive item applies while it is in the Treasure Bag, to
every compatible team member. Its description says which type or species is
compatible.

**The Grass family.** The request's "Youngleaf Silk" is the Japanese name of
the Grass Silk (わかくさシフォン). Every row is bought for 9,500 and sold
for 350.

| Item | ★ | Effect in the bag | How you get it |
|---|---|---|---|
| Grass Silk | 1 | Grass types: Sp. Atk +10, Sp. Def +7 | a locked chamber (Mt. Mistral B15F, Key needed); 5★-and-up job rewards |
| Grass Dust | 1 | Grass types: Def +7, Sp. Def +7 | a "???" reward on a job of 5★ or more |
| Grass Gem | 2 | Grass types: movement speed +1 level in Sunny weather | Swap Shop: Grass Silk + Grass Dust |
| Soothe Globe | 3 | Fire-type moves do not damage Grass types | Swap Shop: Grass Silk + Grass Dust + Grass Gem |

**The Scizor family.** It is compatible with Scizor and Scyther.

| Item | ★ | Effect in the bag | How you get it |
|---|---|---|---|
| Scizor Wing | 1 | Atk +5 | found (the wiki lists no source) |
| Scizor Card | 1 | Sp. Def +3 | found (the wiki lists no source) |
| Steel Charm | 2 | Atk +5, Sp. Def +3 | Swap Shop: Scizor Wing + Scizor Card |
| Red Armlet | 3 | Flying-type damage taken heals instead | Swap Shop: Wing + Card + Steel Charm |

**Shapes to keep.** Each family has two 1★ items that the world gives,
plus a 2★ and a 3★ that only a swap makes. A swap **spends** its inputs.
The 2★ item trades raw stats for a conditional effect. The 3★ is a type
immunity or a type absorb. So merging is a choice and not a pure upgrade:
two 1★ items give more stats than the 2★ they make.

**Not settled from the wiki.** The 2★ and 3★ effects of the other 17 types
were not read row by row. Child EX-3 reads each type's four pages and maps
every effect onto §3.3's effect kinds before writing a row.

## §2 The item set (recommended)

| Wave | Families | Rows |
|---|---|---|
| v1, pilot (EX-2) | Grass (type), Scizor and Scyther (species) | 8 |
| v1, rest (EX-3) | the other 17 types | 68 |
| later (EX-5) | species families for the choosable starters' lines (`CHOOSABLE_STARTER_SPECIES`, 20 starters), one wave per handful, with EoS's own items wherever EoS made them | about 4 a line |

- **Why all 18 types first.** Every team has types, so a type item is never
  a dead find. A species item is dead in the bag of anyone without that
  line. That is fine as a rare reward and not fine as most of the drop
  table.
- **Why Scizor in the pilot** even though it is not a starter: it is the
  request's own example, and four rows are enough to prove the species path
  (compatibility by evolution line, not by type).
- **Row count against storage.** Doc 57 §2 sized Kangaskhan's top tier at
  "a little above one pile of every kind" of about 220 item kinds. 76 more
  kinds make that true only at about 300, and a hoarder of exclusive items
  will hit the limit sooner. That is intended: one space per copy, the same
  as held items and TMs. Doc 57's numbers are not changed here.
- **Fairy.** EoS has no Fairy type. Fairy's family is new, with effects
  chosen from §3.3's kinds and named in EoS's pattern. It is marked as an
  addition in the wiki (§8), the same way Klefki is marked as a starter from
  outside the table.

## §3 How "works from the bag" works here

### 3.1 Whose bag, whose team

- **Only the leader has a bag** (`BALANCE` Sticky Trap note:
  "Only the LEADER has a bag"). In a run the bag is the player's.
- **It applies to that player's own team.** That means the leader and the
  allies the player brought or recruited, on the floor, who match the type
  (either of their types) or the line. In a co-op party, **a player's bag
  does not reach another player's Pokémon.** EoS had no co-op, so this is
  this plan's choice. It keeps every bonus a fact about the player who owns
  the item, and nothing about the bag crosses the wire (§3.4).
- **Only in dungeons**, where combat is. The Colosseum does not read the bag
  (its tokens are not bag items, doc 64 §4.3), and nothing in town fights.
- **One copy counts.** A second Grass Silk does nothing. Different items of
  one family add up (Silk + Dust is +10 Sp. Atk, +7 Def, +14 Sp. Def).
  Without this rule, a full bag of Silks would be a stat stack.
- **A sticky copy does nothing** until it is cleansed (Cleanse Orb). That
  matches what a sticky held item does today, and it gives the Sticky Trap
  real weight against these items.

### 3.2 The category

**Recommended: a new category, `exclusive`.** Doc 53 §1.3's checklist is
the list of sites to touch: the legacy `ItemCategory` enum, the registry
spec's category loop, `storage-dialog`'s `kindOf` (as "Dungeon items"),
`BAG_SORT_CATEGORY_RANK` (between held items and TMs), the wiki tables, the
dungeon stall's candidates and `sellableHere`.

- **Why not `held`.** A held row can be handed to a teammate to hold, and
  storage files it under held items. Both are wrong for an item that works
  only from the bag. Doc 53 moved the Watering Can out of `held` for the
  same reason.
- **Never held, thrown or used.** Using one from the bag says what it does
  and who it helps, in place of doing nothing. That is the `sealed-key`
  treatment (`ItemEffect`'s `{ kind: 'exclusive' }`).
- **Not stackable.** Each copy takes its own slot, like every held item
  (`itemStackCap`'s note).

### 3.3 Effect kinds

Every row's effect is one or two of these. A new kind needs a new engine
hook, so the list is meant to stay short.

| Kind | Example | Engine path |
|---|---|---|
| `stat` (flat atk, def, spAtk, spDef) | Grass Silk, Scizor Wing | `addCombatBonus`, the path held bands and vitamins use (`entity-stats-factory.ts`) |
| `weather-speed` (+1 travel level in a weather) | Grass Gem (Sunny) | the travel level `team-speed` steps (`CombatResolver.stepTravelSpeed`), checked when the weather changes and on each floor start |
| `type-guard` (moves of type X do no damage) | Soothe Globe (Fire) | the type-keyed reaction in `strike-inputs.ts`, where Volt Absorb and Flash Fire read the strike's move type |
| `type-absorb` (damage of type X heals) | Red Armlet (Flying) | the same reaction, healing in place of damage, as Volt Absorb does |

EX-3 maps each EoS row onto these. A row whose EoS effect has no engine
verb gets the nearest kind, and the wiki says so, the way doc 30 adapted the
last five IQ skills.

### 3.4 Recomputing, determinism, co-op

- **One function owns it.** `exclusiveBonusesFor(bag, entity)` lives in
  `shared/lib/items/`. It is pure over the bag rows and the entity's
  species, types and line. The engine applies the difference whenever the
  bag changes (a pickup, a throw, a Sticky Trap, a cleanse, a Kecleon sale,
  a full-bag swap) and when a team member joins. It works like the held
  item delta in `turn-engine.ts`, which already adds and removes held
  bonuses with a sign. Nothing reads the bag at a damage site.
- **Co-op.** In party dungeons, a strike resolves on the attacker's client
  (doc 55). The bonuses live on the entity (`combatBonuses`, plus a
  `typeGuards` field for the two type kinds), and a teammate's body reaches
  the resolver the way it does today. EX-1 confirms that the defender-side
  fields (`typeGuards`, defense bonuses) are on the mirror the strike reads.
  If they are not, it adds them to that mirror's `parse*` validator in
  `multiplayer/lib/parse.ts`. Never an unvalidated field.
- **Golden replay.** `combat-replay.golden.spec.ts` keeps identical outputs:
  its bags hold no exclusive item, and the new hook adds nothing for an
  empty set.

## §4 Bag impact

- **Slots.** A bag is 16 slots at Normal rank and 56 at Guildmaster
  (`rank.config.ts`). One full type family is 4 slots, or a quarter of a
  Normal bag. In practice a player carries the one or two items that match
  their team. Merging Silk + Dust + Gem into a Globe turns 3 slots into 1.
  That is the reason to merge, and the reason not to: it costs the 1★
  items' stats.
- **Taking them in.** Entering a dungeon moves the whole home bag into the
  run (doc 53 §1.5), so an exclusive item works only if it is in the bag
  when the player enters. Kangaskhan holds the rest (the `kangaskhan` pool,
  one space per copy, doc 57 §1).
- **Faint.** By the normal rule a collapse keeps half of each item, rounded
  down (`collapseItemLossPct`), so a single exclusive item is lost on a
  faint. The recommendation is to keep that rule (§11 Q3). EoS lost the
  whole bag on a faint. Deposit boxes and evolution items already follow
  the rule. A 3★ item that is never at risk would also be one more thing
  every player carries for free.
- **The bag row** (doc 85's `app-bag-row`) shows a small "works from the
  bag" marker, in glyph and word. The item box names the type or line, and
  then which members of the current team it is helping now ("Helping:
  Chikorita, Bayleef"). An item that helps nobody on this team says so.

## §5 Sources (1★ only)

| Source | What changes | Determinism |
|---|---|---|
| **Late dungeons' floors** | every 1★ row is floor loot only in dungeons past chain index 55 (where 4★ notices begin, `difficultyFor`), at a weight like a vitamin's (`BALANCE.vitaminSupply`) split across the 1★ rows, and weighted toward the dungeon's types | the floor loot pool grows, which is a `GENERATOR_VERSION` bump (doc 30 §1.3.4 did the same for vitamins) |
| **Sealed chambers** (the vault rooms) | `chamberTreasure` gains an exclusive-item row next to its box tiers. EoS's Grass Silk sits in exactly such a chamber | the chamber's own seed, as today |
| **Tier-1 deposit boxes** | Xatu's tier-1 pool (`depositBoxPrizesFor`) gains the 1★ rows. Doc 30 §1.3.4 says EoS's boxes held "species-locked held items, a category this game does not have", and this is that category | Xatu opens with `Math.random`, as today |
| **Daily notices** | a 4★ or 5★ daily notice can pay one 1★ item on top of its reward. If the notice's client species has a family, it is that family's item; otherwise it is a type item of the client's type. Built like `boardTreasure`: client-side, chosen by the notice's id, shown on the board before the job is taken, with grant id `mission:<id>:exclusive` | the notice's id only. `rollBoardReward` and api-time are untouched |
| **Kecleon** | never sold (`shopWeight: 0`). He buys one back at its `sellPrice` (EoS: 350) | — |

The rates go in one `BALANCE.exclusiveItems` block. `treasure-rates.ts`
reports them beside the box odds. EX-4 sets the target: about one 1★ find
per late-dungeon clear across all sources, so that a matching pair for a
player's own team takes several runs and is not handed out by one.

## §6 Combining (the Swap Shop, through crafting)

**Recommended: a `swap` recipe kind in the existing crafting dialog**, at
the Crafting Table, under a new "Exclusives" filter (doc 53 §15's radio
row). It is not a new Croagunk counter.

- **Two recipes per family.** 1★ + 1★ → 2★, and 1★ + 1★ + 2★ → 3★, as in
  EoS. 76 rows give 38 recipes.
- **No scrolls.** A family's swap recipes show once the player has owned any
  member of it. Before that they are silhouettes, as undiscovered recipes
  are now. Scrolls would add a second hunt on top of a find that is already
  rare.
- **Material cost: one rare haul material** (1 `crystal_shard` for a 2★,
  1 `stardust` for a 3★). This is what "tie into crafting" buys: the haul
  matters to the swap, and a swap is something to decide on rather than a
  button. (§11 Q4 has the alternative, a free swap as in EoS.)
- **The "never craftable" rule** (doc 53 §15) lists "every held item". These
  rows are not held items, and no recipe makes one from materials alone: a
  swap's main inputs are exclusive items. `NEVER_CRAFTABLE_ITEMS` gains a
  clause saying exactly that, and its spec sweeps it: an exclusive output
  needs an exclusive input.
- **The craft transaction is unchanged** (doc 53 §3.4): the output is owed
  before the inputs leave, and the inputs come out of storage before the
  bag.

**The Colosseum.** Its "something similar" is the 18 type items among its
kit pieces (`KIT_TYPE_ITEMS`, doc 64 §4.2), which are relics for one run
and never bag items. Nothing is shared in v1, and the names stay separate:
the Colosseum's Charcoal is a kit piece, and Soothe Globe is a bag item. A
later bridge (owning a Globe could unlock its type piece as a Colosseum
Spoils option) is listed in §10 only.

## §7 Market, save, contracts

- **Left out of `TRADE_RULES`** in v1, like mega stones and evolution items.
  The market generator gains one clause (category `exclusive`), so
  `VAULT_ELIGIBLE_ITEM_IDS`, the Import stall, `BOARD_REWARD_POOLS` and
  `priceBoundsFor` are byte-identical (doc 53 §1.4 did the same for
  materials). Trading them later is the owner's call (§11 Q5).
- **No save-schema change.** Bag and storage rows are `{itemId, qty}`, and
  the category is computed from the id. No RxDB bump and no api-time change.
- **Grants** go through `grantDestination` and arrive bag first, as every
  non-home item does.

## §8 Words, wiki, accessibility, art

- **i18n.** Each row has a name and a description in en, es and ja. That is
  152 strings for v1, plus the bag marker, the "Helping:" line and the
  "Exclusives" filter. Item names are in #5348's scope, so v1 follows
  whatever #5348 has settled by then.
- **Wiki.** A new `EXCLUSIVE_TABLE`, one row per item: ★, compatibility,
  effect, sources and swap. `wiki.content.spec.ts` requires every item in
  exactly one table.
- **Accessibility.** The bag marker is a glyph and a word, never a color
  alone. The "Helping" line is in the item box's accessible description.
  The swap recipes use the crafting dialog's existing list and Craft button,
  which work with keyboard, pad and touch.
- **Art.** On the CDN, `Silk_Green`, `Silk_Red`, `Silk_Gray`, `Silk_Pink`,
  `Stone_Green`, `Orb_Green` and `Fang_White` returned 200 on 2026-12-10.
  `Dust_*`, `Gem_*`, `Globe_*`, `Wing_*`, `Card_*`, `Charm_*` and
  `Armlet_*` returned 404. Silks use the PMDO silk in the type's color.
  Dust, Gem, Globe, Wing, Card, Charm and Armlet each need one PixelLab
  icon, tinted per type in code from `TYPE_COLOURS` (`type-colours.config.ts`). Orb sprites are not
  reused for Globes, because a Globe drawn as an orb reads as an orb you can
  use. The order goes in `docs/art/orders/`, with vector fallbacks so no
  child waits on art (doc 85 §6's pattern).

## §9 Tests

- `exclusive-bonus.spec.ts`: compatibility by type (either type) and by
  line, one copy counts, a sticky copy does nothing, different members add
  up, and the bonus goes when the item leaves the bag.
- Engine specs: a Soothe Globe makes a Fire move do 0 to a Grass ally and
  full damage to a non-Grass one; a Red Armlet heals; the Grass Gem steps
  speed only in Sunny weather.
- `craft-recipes.config.spec.ts`: every family has exactly its two swap
  recipes, and no exclusive output is made without an exclusive input.
- The registry, market-generator and board-pool specs prove the trade
  tables are byte-identical.
- `combat-replay.golden.spec.ts` is unchanged.

## §10 Children

| # | Ticket | Depends on |
|---|---|---|
| EX-1 | The mechanics: the `exclusive` category and doc 53 §1.3's sites, `exclusiveBonusesFor`, the engine delta, the four effect kinds, the co-op mirror check (§3.4) and the market generator clause. No rows. | owner's §11 answers |
| EX-2 | Pilot content: the Grass and Scizor families (8 rows), their four swap recipes, the wiki table, the bag marker and item box line, the i18n | EX-1 |
| EX-3 | The other 17 type families (68 rows, Fairy new). Read each EoS page first and map its 2★ and 3★ effects onto §3.3 | EX-2 |
| EX-4 | Sources: floor loot in late dungeons (`GENERATOR_VERSION`), the chamber row, the tier-1 box pool, notice extras; `BALANCE.exclusiveItems`, `treasure-rates.ts` | EX-2 (EX-3 widens what the pools hold) |
| EX-5 | Species waves: the choosable starters' lines, a few at a time | EX-4 |
| EX-6 | Art: the PixelLab order (§8) and wiring | in parallel; fallbacks until then |
| later | Market eligibility (§11 Q5), a Colosseum bridge (§6) | owner |

## §11 Questions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | **The set for v1** | all 18 type families (72) plus Scizor and Scyther (4), shipped in waves; starters' species lines later | the Grass and Scizor families only, until a playtest |
| Q2 | **Whose team a bag helps in co-op** | only the bag owner's own Pokémon | every party member's compatible Pokémon (stronger co-op, and the bag's contents cross the wire) |
| Q3 | **Lost on a faint?** | yes, by the normal collapse rule (half of each, rounded down) | exempt the `exclusive` category from collapse loss |
| Q4 | **Swap cost** | the exclusive inputs plus one rare haul material (crystal shard for 2★, stardust for 3★) at the Crafting Table | EoS's free swap: the inputs only, at a Croagunk counter in the square |
| Q5 | **Trading** | out of the Post Vault and market in v1 | vault-eligible from day one (moves the Import stall and the board's reward pools, and needs an api-time bump) |
