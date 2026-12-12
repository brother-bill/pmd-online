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
engine map and the tracking are this job's, and they are built. No item is in
the game yet: content waits for the owner's approval (§10)._

## §0 In one screen

- **The rule** (§1, owner): build Explorers of Sky's exclusive items as EoS
  has them, and nothing else. Every item, its effect, who it helps and where
  it comes from follow EoS.
- **The source table is built** (§2): `EOS_EXCLUSIVE_ITEMS`, 906 items in 509
  families, generated from the Mystery Dungeon Wiki's per-item pages (ROM item
  id, rarity, compatible Pokémon, location, swap inputs and effect).
  - 68 type items: 17 types × Silk, Dust, Gem and Globe.
  - 790 species items: 108 full lines of 1★, 1★, 2★ and 3★; 340 single 3★
    items that any five exclusive items buy; and the Eevee and Tyrogue
    branches.
  - 33 legendary items, each at a fixed floor behind a Key.
  - 15 egg items.
  - Every effect sentence was read: none is left unclassified.
- **The engine map is built** (§4): 52 effect kinds, each marked as existing
  (most are ability effects the engine already runs, such as `typeAbsorb`,
  `contactStatus` and `critImmunity`), adaptable, or new.
  - By item: 627 effects exist, 193 adapt and 86 are new.
- **The tracking is built** (§7):
  - a generated table of every item with its status
    (`docs/audit/exclusive-items.md`);
  - a fidelity spec that fails when an implemented item differs from EoS in
    stars, who it helps or effect;
  - a counted ratchet (`EXCLUSIVE_ITEMS_NOT_BUILT = 906`) that fails when an
    item loses its implementation, and that only goes down.
- **§11 Q1–Q5 re-answered by the rule** (§9):
  - Q1 (the set): all 906 items, in waves.
  - Q2 (co-op): the bag helps the whole team, as EoS's helps escort clients.
  - Q3 (faint): lost like any item.
  - Q4 (swaps): Croagunk's Swap Shop with EoS's recipes, at no extra cost.
  - Q5 (trading): kept off the market.
  - What changed from the first plan is in §9.
- **Owner questions left** (§10): what EoS has that this game lacks or the
  source cannot settle. That covers where the chamber items go when the
  dungeon is not ours, eggs, Fairy, one missing ROM id, nine rarity
  disagreements, and the Phione and Manaphy items.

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

**Fidelity means:** an item is implemented with exactly the source table's
stars, compatibility and effect, from EoS's sources, and the spec holds that
(§7). Where this game lacks the thing EoS uses (a dungeon, eggs, foe drops),
the gap is an owner question (§10), never a substitute this job picked.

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
| Type | 68 | 17 families (EoS has no Fairy): Silk 1★ (locked chamber), Dust 1★ (5★+ job), Gem 2★ (Silk + Dust), Globe 3★ (all three) |
| Species | 790 | 108 lines of 1★, 1★, 2★, 3★; 340 single 3★ items for any five exclusive items; the Eevee and Tyrogue branches (one 3★ per evolution, traded from the base form's three); the Phione line also has the any-five Marine Cache |
| Legend | 33 | one 3★ item per legendary, a fixed floor of Zero Isle (N, E, S, W), Deep Miracle Sea, Concealed Ruins or Deep Spacial Rift |
| Egg | 15 | one per baby Pokémon (Pichu's Thundershard, Togepi's Egg Shard …), 3★, may come with that baby from an Egg |

By rarity: 254 1★, 127 2★, 525 3★. The two families in the request are both
there:

- **Grass:** Grass Silk (Sp. Atk +10, Sp. Def +7; Mt. Mistral B15F
  chamber), Grass Dust (Def +7, Sp. Def +7; 5★ job), Grass Gem (speed +1 in
  Sunny), Soothe Globe (Fire moves do no damage).
- **Scizor:** Scizor Wing (Atk +5), Scizor Card (Sp. Def +3), Steel Charm
  (Atk +5, Sp. Def +3) and Red Armlet (Flying damage heals). Scyther's own
  line (Scyther Fang, Scyther Card, Ambush Rock, Strike Ruff) helps both
  species too.

### 2.3 Stars come from the swap rule

A found item is 1★, a two-item swap makes 2★, and a three-item or any-five
swap makes 3★. Legend and egg items are 3★. The wiki's rarity field
disagrees on nine pages: four are blank, four 2★ swaps are marked 1★, and a
3★ triple swap is marked 1★. Each disagreement is kept on the row
(`sourceRarity`) and listed in the audit's "Gaps in the source" (§10 Q4).

### 2.4 Who an item helps

- **Type item:** every team member of that type, either of its two types.
  The row says `{ type }`, never a species list, so a species EoS never had
  (generation 5 and later) is helped when it has the type.
- **Species item:** the listed species, EoS's spelling (formes in
  parentheses). A species EoS never had has no items.
- **Egg item:** the one Pokémon that hatched with it, not its species.
- **Escort clients** count as team members while they travel with the team
  (rule 3).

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
| `statBoost` | 358 | exists | `berryHeal` | 6 | new |
| `typeAbsorb` | 176 | exists | `xpOnDamage` | 6 | adapt |
| `counterStatus` | 58 | adapt | `boxDropUp` | 5 | adapt |
| `maxHpBoost` | 30 | exists | `drainFull` | 5 | new |
| `weatherSpeed` | 26 | adapt | `hiddenStairsUp` | 5 | adapt |
| `statusImmunity` | 19 | exists | `ppSaver` | 5 | exists |
| `weatherEvasion` | 18 | exists | `thrownBounce` | 5 | adapt |
| `typeGuard` | 17 | adapt | `weatherDamageImmunity` | 5 | new |
| `explosionGuard` | 13 | new | `weatherDoubleStrike` | 5 | exists |
| `pierceScreens` | 13 | new | `extraPpCost` | 4 | exists |
| `weatherStatusGuard` | 12 | adapt | `kecleonShopUp` | 4 | adapt |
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

Four of these need more than a hook:

- **`typeShiftResist`** (AI Brooch): the damage path types both sides from
  the species. That is why the ability table declines Color Change.
- **`counterStatus`**: Seal, Constriction and a male-only infatuation are
  statuses or gates the engine does not have.
- **`xpScale`**: Evolve Charm gives no number in the source (§10 Q4).
- **`typeMatchupUp`**: the source says "more damage". EX-1 confirms EoS's
  multiplier before it ships.

## §5 Sources onto this game

| EoS source | Items | Here |
|---|---|---|
| Locked chamber at a fixed floor, Key needed | 17 Silks, 33 legend items | Sealed chambers exist (doc 30 §1.3.3). Of the ten EoS dungeons named, three are ours: Miracle Sea, Concealed Ruins and Spacial Rift (no "Deep" variants, and mid-game here, not post-game). Mt. Mistral, Midnight Forest, Lake Afar, Shimmer Hill and Zero Isle's four are not (§10 Q1) |
| "???" reward on a 5★+ job, when the client's species has no 1★ item | 17 Dusts | Daily notices of 5★ exist (chain index > 85). Built like `boardTreasure`: client-side, chosen by the notice id, grant id `mission:<id>:exclusive`. The species rule reads the notice's client (`CLIENT_SPECIES`) |
| Treasure Box, appraised (foes drop them) | 220 species 1★ | Xatu appraises deposit boxes, but foes drop nothing today except a Collector's 4% box. A foe box drop is a new mechanic (it is also what `boxDropUp` needs) |
| Croagunk's Swap Shop, named inputs | 263 | A Croagunk counter in the square with EoS's recipes, inputs only (§9 Q4) |
| Croagunk's Swap Shop, any five | 340 | The same counter. Any five exclusive items buy one, from the families the player's team can use, as in EoS |
| Hatched from an Egg | 15 | The game hatches no eggs (§10 Q2) |
| Special Episode | 1 (Sun Scarf, also any-five) | No Special Episodes; the swap is enough |

## §6 Bag impact

- **Slots.** Each copy takes one bag slot (exclusive items do not stack in
  EoS's bag either). Bags are 16 to 56 slots by rank (`rank.config.ts`), so
  a full type family is 4 slots. A swap spends its inputs, so a Globe is 1
  slot where its three inputs were 3. That is EoS's trade, kept.
- **Storage.** Kangaskhan, one space per copy (doc 57 §1). 906 kinds is four
  times what doc 57 sized her top tier against (about 220). Nobody holds
  them all, and the limit stays a choice for a hoarder.
- **The bag row** (doc 85's `app-bag-row`) gets a "works from the bag"
  marker, in glyph and word. The item box names who it helps on the current
  team.

## §7 Tracking (built)

| File | What it is |
|---|---|
| `shared/config/exclusive-items/eos-exclusive-items.generated.ts` | the source table, 906 rows (§2) |
| `shared/config/exclusive-items/exclusive-effects.ts` | the effect kinds and `EXCLUSIVE_EFFECT_ENGINE` (§4) |
| `shared/config/exclusive-items/exclusive-items.tracking.ts` | `EXCLUSIVE_ITEMS_NOT_BUILT` (906), `EXCLUSIVE_EFFECT_KINDS_WIRED` (empty), `EXCLUSIVE_ITEMS_VERIFIED` (empty) |
| `shared/config/exclusive-items/exclusive-items-status.ts` | each item's computed status |
| `ItemDef.exclusive` | `{ eosName, stars, appliesTo, effect }`: what a registry row claims to implement. No row has one yet |
| `exclusive-items-fidelity.spec.ts` | the unit suite's gate (below) |
| `docs/audit/exclusive-items.md` | every item with its family, ROM id, ★, who it helps, effect, source and status; `pnpm run audit:exclusive-items -- --write`, `--check` in `scripts/audit-exclusive-items.spec.ts` |

**Statuses.** These are computed, never written by hand:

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
- the families drifting from EoS's shape: 17 type families of 1/1/2/3★,
  33 legend chamber items, every swap input an item, and the request's
  Grass and Scizor rows.

## §8 Children

| # | Ticket | Depends on |
|---|---|---|
| EX-1 | The `exclusive` category (doc 53 §1.3's sites), the bag hook (§3), the co-op name set, and the `exists` kinds wired (`statBoost`, `typeAbsorb`, `maxHpBoost`, `statusImmunity`, `weatherEvasion`, `critImmunity`, `weatherDoubleStrike`, `extraPpCost`, `ppSaver`, `statDropImmunity`: 627 items' effects) | owner approval |
| EX-2 | Croagunk's Swap Shop: the counter, EoS's recipes, any-five | EX-1 |
| EX-3 | The type families (68): chamber Silks where §10 Q1 says, Dusts on 5★ notices, `weatherSpeed`, `weatherStatusGuard`, `typeGuard` | EX-2 |
| EX-4 | Foe-dropped Treasure Boxes and their appraisal, then the species lines wave by wave, most-used effects first | EX-2 |
| EX-5 | The legend items at their floors (§10 Q1) | EX-3 |
| EX-6 | The `adapt` kinds, then the `new` ones, each lowering the ratchet as its items land | EX-1 |
| EX-7 | Art: an icon per shape (Silk, Dust, Gem, Globe, Claw, Fang, Card, Scarf …), tinted per type; PMDO's `Silk_*` exist on the CDN | in parallel |
| later | Eggs (§10 Q2), Fairy (§10 Q3) | owner |

## §9 The first plan's questions, answered by the rule

| # | Question | Answered by fidelity | What changes from 2026-12-10 |
|---|---|---|---|
| Q1 | The set | All 906 EoS items, delivered in waves and tracked to the last one | was 18 type families plus Scizor, with a starter wave later; now EoS's whole set, 17 types (no Fairy, §10 Q3), every species line and legend |
| Q2 | Whose team a bag helps in co-op | The whole team, other players' Pokémon included. EoS has no co-op, but rule 3 says an escort client, a Pokémon the player does not own, is helped because it is on the team. So being on the team is the test, not ownership. Copies across players are one item (rule 2) | was the bag owner's Pokémon only; now the team, and the item names cross the wire |
| Q3 | Lost on a faint | Like any item (rule 4): the collapse cut | unchanged |
| Q4 | Swap cost | Croagunk's Swap Shop (rule 5), EoS's recipes, the inputs only | was a crafting recipe costing a crystal shard or stardust; the crafting tie-in is dropped |
| Q5 | Trading | Off the market: EoS has no player market for them | unchanged |

Also changed:

- **Sources.** The first plan dropped 1★ items as floor loot in late
  dungeons and put them in tier-1 boxes. EoS gives them only from chambers,
  jobs and appraised boxes dropped by foes, so floor loot is gone and foe
  drops are a new mechanic (§5).
- **Effects.** The first plan's four effect kinds are now EoS's 52 (§4).
- **Fairy.** The first plan's invented Fairy family is gone (§10 Q3).

## §10 Questions for the owner

Each names what the source or the game cannot settle.

| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | **Chambers in dungeons this game does not have.** Five Silks (Normal at Zero Isle East B40F, Fire at Midnight Forest B15F, Water at Lake Afar B15F, Grass at Mt. Mistral B15F, Electric at Shimmer Hill B15F) and 36 more of the 50 chamber items sit in Zero Isle N/E/S/W, which is not ours. Six are in Deep Miracle Sea and Deep Spacial Rift, whose plain dungeons are ours but at mid-game. Only Concealed Ruins' four (the Regis) have a dungeon of the same name | Put each in our deepest dungeon whose theme matches, at its EoS floor number or the dungeon's last floor, and list every placement in the audit | Add the missing EoS dungeons first; or leave those items unbuilt |
| Q2 | **Egg items** (15, one per baby Pokémon). The game hatches no eggs | Leave them unbuilt (tracked as not started) until eggs exist | Give each baby its item when recruited |
| Q3 | **Fairy.** The pasted page says 18 types; Explorers of Sky has 17 and no Fairy family | No Fairy items (fidelity); Fairy dual types use their other type's | A Fairy family made in EoS's pattern, marked as an addition |
| Q4 | **Source gaps.** The Kindle Scarf (Charmeleon's 3★) has no ROM id on its page. Nine pages' rarity disagrees with their swap rule (`docs/audit/exclusive-items.md`, "Gaps in the source"). Evolve Charm gives no number | Stars by the swap rule, as built; the Kindle Scarf keyed by name; paste Bulbapedia's rows for the Charmeleon, Chikorita, Wobbuffet, Shinx, Phanpy and Eevee families if they say otherwise | Take the wiki's rarity field as written |
| Q5 | **Phione and Manaphy** (rule 6, "event items"). The source lists the Marine Cache (Phione) and Tidal Cape (Manaphy) as any-five swaps, and Phione's own line (Phione Song, Phione Card, Wave Jewel, Ripple Cape) as an ordinary line | As the source says: any-five swaps, no event | Paste Bulbapedia's Phione and Manaphy rows if they name an event; a reward for a fixed story beat would stand in for it |
