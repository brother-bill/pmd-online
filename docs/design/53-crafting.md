# 53 — Crafting: materials, tools, recipes and the stations that make them

<!-- doc-followups-baseline: 4 -->

_Provenance: written 2026-10-04 by the planning run of ticket #1438,
from the owner's request of 2026-10-04 for an Animal Crossing / Hello Kitty
Island Adventure-style crafting table. **Plan only. No code has changed.**
(Written as a plan. **Since built — 2026-10-12 note:** the record and schema
v7 (#620), CR-1 (#625), the recipe table and resolver (#629), the biome
haul and pond flotsam (#630), `CraftingService` (#632), CR-4's dialog
(#634), the stations and workshop shelf (#638), the §10 content (#641) and
the §13 Q2 gate (#644) landed on 2026-10-04/05, and haul recipe discovery
on 2026-10-07 (#749, doc 58). The *As built* notes below record where the
build departed from the plan. The paths in this doc are the built ones:
the haul is `shared/lib/material-haul/material-haul.ts`, the recipes
`shared/config/craft-recipes.config.ts`.)
Every claim below was read in the code at `6d69a925`. Line numbers drift, so
a child re-reads its lines before building on them. The decisions this doc
makes are the planning run's, and each one is marked **Decided**. The two
questions in §13 are the owner's, and this doc answers neither. The build
keeps today's behavior on both until the owner answers. (The owner answered
both on 2026-10-04 and reversed Q2 on 2026-10-05; §13 records it.) The ticket body of
#1438 could not be read from the planning worktree (the job CLI is not
signed in there), so §10's art list is built from the brief's own nouns plus
what §1–§4 add. The art child reconciles it against #1438 before it generates
anything. `apps/api-time` is an empty submodule in this worktree, so what this
doc says about the server comes from `libs/pmd-shared/pmd-contracts`, which both sides
build from._

> **Owner request (2026-10-04, via #1438):** a crafting table in the style of
> Animal Crossing and Hello Kitty Island Adventure. You gather materials, learn
> recipes, and make furniture and tools at stations in your home.

---

## §0 In one screen

- **Materials and tools are ordinary items** (§1). `ItemCategoryId` gains
  `material` (stackable, 99 per slot, the existing `BALANCE.itemStackCap`) and
  `tool` (one per slot, never consumed). **Decided:** the Watering Can moves
  from `held` to `tool`. Today a teammate can be handed it to hold
  (`team-management-dialog.component.ts:2229`).
- **Sources in v1** (§2):
  - A **biome haul** paid when a run ends in a clear. It is keyed on
    `DungeonDef.themeTags` and seeded from `hashString` of the dungeon id and
    the run seed. It never draws from `gameplayRng`.
  - A `material` kind on the **fishing junk** table.
  - A Kecleon **workshop shelf** at the Wares counter, built on the
    `gardenShelf` pattern. It sells the Crafting Table (and, since
    2026-10-05, every other station), basic tools, wood and fiber in bulk,
    and recipe scrolls.
  - Harvesting trees and breaking furniture down are follow-ups. Nothing is
    harvested in the game today.
- **Recipes** (§3). A starter set becomes known once you own a Crafting Table.
  Every other recipe is learned from a **recipe scroll**: from the shelf, a
  rare haul roll, or a prize wall (since 2026-12-21 the story and the rank
  ladder teach ten, §15). A scroll goes straight into the known set
  and is never a bag item.
- **Stations** (§4) are furniture with a seventh interact verb, `craft`:

  | Station | Makes |
  |---|---|
  | Crafting Table | furniture, tools, planks and nails |
  | Anvil | ingots and metal pieces |
  | Spinning Wheel | string and yarn |
  | Loom | cloth |
  | Sewing Machine | wardrobe pieces and soft furnishings |
  | Potter's Wheel | clay and glass |

  The Tool Rack is decor and crafts nothing.
- **Save** (§5): `pmdTownRecords.crafting = { v: 1, known: string[] }`, with a
  v6→v7 identity migration. There is no api-time change and no save-contract
  change, because town records travel as `z.unknown()`
  (`libs/pmd-shared/pmd-contracts/src/save-schema.ts:233`).
- **Multiplayer** (§6): crafting is personal and works offline. Nothing is
  synced over P2P. **Decided:** a visitor may use the `craft` verb on the
  host's stations, because it writes only the crafter's own save. `play`
  works the same way.
- **Economy** (§7) lives in a nested `BALANCE.crafting` section with no
  `ByTier` suffix. Two invariants hold, and a spec enforces both:
  - A material always sells for less than the piece it makes. Power-ups
    turn this round: their inputs sell for at least the output's shop price
    (§15).
  - No recipe turns workshop-bought materials into a profit.
- **UI** (§8): a `PmdDialogFrame` dialog with station tabs. It has one
  `appPmdCursorList` of known recipes (doc 29 §7a, one control per row), a
  have/need panel, one Craft button and an always-present live region. It
  works with keyboard, pad and touch, to WCAG 2.2 AA.
- **Board rewards** (§9) exclude `material` and `tool`. `BOARD_REWARD_POOLS`,
  the Import stall and the daily-board golden all stay byte-identical.
- **Found here, not in the request** (§14): the boss drop already rolls
  `gameplayRng` at run end, and two code comments wrongly say town records do
  not sync. The green counter also buys the Watering Can back for 0 Poké, and
  doc 42's placeholder count is stale.

---

## §1 Items: two new categories

### 1.1 `material` and `tool`

`ItemCategoryId` is an eleven-member union at
`src/app/shared/config/item-registry.ts:110-143` (`food`, `berry`, `seed`,
`orb`, `drink`, `held`, `tm`, `throwable`, `key`, `box`, `furniture`). It
gains two members:

```ts
    /**
     * Crafting stock (doc 53 §1): gathered, bought or crafted, and SPENT
     * at a station. Never used from the bag, never thrown, never held.
     */
    | 'material'
    /**
     * A thing you own that lets you DO something (doc 53 §1) — a verb
     * gate, never consumed: the Watering Can at a flower, the Saw and
     * Hammer a recipe names.
     */
    | 'tool'
```

Both are ordinary `ItemDef`s (`item-registry.ts:189-246`). Doc 22 §5.1 made
the same choice for furniture, so the bag, storage, the Kecleon buy-back and
the grant ledger handle both with no special case. The row fields are:

| Field | `material` | `tool` |
|---|---|---|
| `stackable` | `true`, which means 99 per slot. That is `stackCapFor` (`shared/lib/items/item-stacking.ts:43-46`) over `BALANCE.itemStackCap: 99` (`balance.config.ts:812`). No new cap and no per-category rule: stacking is a per-row flag today (`item-stacking.ts:39-41`). | `false`, so each copy takes its own slot |
| `effect` | `{ kind: 'none' }`. Using one from the bag falls through to the existing "unusable" branch (`item-use-handler.ts:979-982`). | `{ kind: 'none' }`. The behavior lives at the verb, as it already does for the can (`item-registry.ts:512-517`). |
| `shopWeight` | `0`. A weighted row would join the green counter's daily roll, because `dailyShopStock` sends every non-furniture, non-TM row there (`shop.config.ts:214-220`). The workshop shelf (§2.3) is the only counter. | `0` |
| `floorLoot` | never (§2.1) | never |
| `sellPrice` | `> 0`, from `BALANCE.crafting.materialPrice` (§7) | `> 0` for the Saw and Hammer, `0` for the Watering Can (unchanged) |

**Never consumed** is a property of the code, not a flag. No path removes a
`tool` from the bag except selling or dropping it. A recipe names its tools in
a separate `tools` list (§3.1), and the craft transaction (§3.4) never passes
that list to a remove call. A spec asserts that.

### 1.2 The Watering Can moves from `held` to `tool` — Decided

The row is at `item-registry.ts:550-563`. Its comment (`:508-529`) explains
why it is `held`:

- The can is "a TOOL, and the only one in the game".
- Its behavior lives at the verb (`plot.scene.ts:1162` refuses `water`
  without it).
- `held` rather than `furniture` keeps it out of the editor palette and the
  Wares daily roll.
- Inventing a tool shape "for a single row would be worse".

With crafting there are three tool rows (§10), so that last objection no
longer holds. `held` also costs four things today:

1. **A teammate can be handed the can to hold.** The give-held picker lists
   every `held` row in the bag
   (`team-management-dialog.component.ts:2229`).
2. **The wiki files it as equipment.** `HELD_TABLE` is titled "Held items and
   tools" for this one row (`features/wiki/wiki.content.ts:467-474`, the
   title at `:474`).
3. **Storage files it under "Held items"** (`storage-dialog.component.ts:61-71`).
4. **The green counter buys it back for 0 Poké.** `sellableHere` accepts every
   non-TM, non-furniture row (`kecleon-shop-dialog.component.ts:1571-1579`),
   and the can's `sellPrice` is 0.

`tool` keeps both of the reasons that are load-bearing. A tool is not
`furniture`, so the editor palette and the Wares roll
(`shop.config.ts:217`) still skip it. `gardenShelf()` (`shop.config.ts:318`)
and `GardenService.hasWateringCan()` (`garden.service.ts:111-114`) match the
can by id, not by category, so neither changes.

The move needs no save migration. Bag and storage rows store `itemId` and
`qty` only (`database.schema.ts:266`, `:306`), and the category is read from
the registry. On the contracts side, the one ineligible `watering_can` row
leaves the generated market table (§1.4). Nothing reads that row.

### 1.3 What a new category must touch

The research sweep found every place that branches on item category. The
child that adds the categories edits each of these and nothing else:

| Site | Change |
|---|---|
| `shared/types/dungeon-item-types.ts:9-26, 37-49`: the legacy `ItemCategory` enum and the exhaustive `CATEGORY_MAP` | add `Material` and `Tool`. `tsc` fails until it is done. |
| `item-registry.spec.ts:19` (the category-exists loop) | add both |
| `storage-dialog.component.ts:61-71` (`kindOf`) | `material` and `tool` go to `'base'` ("Base & garden", `public/i18n/en.json:4150-4156`). Otherwise they fall through to "Dungeon items". |
| `kecleon-shop.config.ts:89-98` (the in-dungeon stall's candidates) | exclude both. `shopWeight: 0` already does this; the explicit line stops a later weight from moving tools into a dungeon. |
| `kecleon-shop-dialog.component.ts:1571-1579` (`sellableHere`) | the green counter buys materials and tools back, except `sellPrice === 0` rows. That fixes the 0-Poké can (§14). |
| `wiki.content.ts:467-487` | a new `MATERIAL_TOOL_TABLE`, and `HELD_TABLE` loses "and tools". `wiki.content.spec.ts:263-277` requires every non-furniture item in exactly one table, so it fails until this is done. |
| `team-management-dialog.component.ts:2229` | no edit. The can drops out of the list because it is no longer `held`. |

These do **not** branch on item category, even though they match a `case
'key'` or `'furniture'`. Leave them alone: `progression/unlock.ts:146`,
`gate.ts:94`, `lock-reason-label.ts:50`, `wiki.content.ts:650` (gate kinds),
`restaurant-quests.ts:246` and `fishing.service.ts:642, 660` (reward kinds).

### 1.4 The market table: why new rows would move contract values, and the filter that stops it

`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` is generated from
`ITEM_REGISTRY` by `scripts/generate-market-items.ts`. It includes every row.
A row is `vaultEligible` when it is not a mega stone, not an evolution item,
not Poké, and has `sellPrice > 0` (`generate-market-items.ts:55-63`). Two
contract values are then drawn **by index over sorted id lists**:

- the Kecleon Import stall: `importStockForDayKey` splices from
  `[...VAULT_ELIGIBLE_ITEM_IDS]` (`libs/pmd-shared/pmd-contracts/src/market.ts:222-245`,
  pool at `:231`);
- the daily board's item pools: `BOARD_REWARD_POOLS`
  (`libs/pmd-shared/pmd-contracts/src/board-rewards.ts:104-120`).

A material with a sell price would therefore be vault-eligible on day one. The
Import stall would start selling wood, every future day's stall would
reshuffle, and the board's pools would shift. That would answer §13 Q1
("yes") just by adding the rows.

**Decided: the generator skips every crafting-family row.** That is any row
whose category is `material` or `tool`, and any furniture row whose
`source` is `'crafted'` or `'workshop'` (§4.1). Skipped rows are omitted from
`TRADE_RULES` entirely, so:

- `VAULT_ELIGIBLE_ITEM_IDS`, the Import stall, `BOARD_REWARD_POOLS` and
  `priceBoundsFor` (`market.ts:181-191`) are **byte-identical** for every id
  that exists today;
- the only diff in the generated file is the `watering_can` row
  (`market-items.generated.ts:559`, `vaultEligible: false`) disappearing.
  For it, `priceBoundsFor` returned `null` before (ineligible) and returns
  `null` after (unknown).

The filter is a comment-and-one-line change in the generator. It keeps §13 Q1
open: a material reaches the market only when somebody deletes this filter,
and that is the owner's call. Regeneration happens when the superproject bumps
`apps/pmd-online`. That is the established chore (`eebeeb17a`, `902cbe19d`,
`3cd70edcf`), not a contract change.

### 1.5 Materials in the bag and the dungeon

Entering a dungeon **moves** the whole home bag into the run
(`save.service.ts:1706-1708`). A collapse then keeps only
`1 − collapseItemLossPct` of each stack (`expedition-settlement.ts:62-81`).
So a stack of wood in the bag uses a dungeon slot and pays the collapse
penalty, and there is nothing to do with it down there.

**Decided:**

- The haul (§2.1) is delivered **storage-first**.
- The craft transaction (§3.4) spends storage copies before bag copies.

**As built (ticket #1580 part 7, 2026-10-06):** there is no `prefer` flag.
Once home storage became its own limit of 500+ stacks (doc 57), the order
became a property of the item rather than of the request: `grantDestination`
(`core/services/grant/grant-space.ts`) sends every item whose `storagePoolFor`
is `home` (furniture, materials, tools) storage → bag → owed, and every other
item bag → storage → owed. So the haul, crafting output, fishing materials
and furniture, yard prizes, restaurant milestones and mission rewards all
deliver base items storage-first with no call-site change, and the make-room
panel plans the same order (`planGrants`). The grant id and the ledger are
unchanged. A player who wants materials in the bag can still withdraw them.
A full home storage spills into the bag and then into "owed". Since
2026-12-04 materials have a limit of their own, the materials shelf
(doc 57 §7, `storageFirst` is every pool but Kangaskhan's), and the craft
transaction still reads the same `pmdStorage` rows: the shelf is a limit, not
a container, so nothing about how crafting finds or spends a material
changed. A Kecleon
purchase is not a grant and still lands in the bag, as does dungeon loot
coming home (`returnLootToBag`). The rows that said an item went to storage
"because the bag was full" (crafting, the pond's material and furniture
catches) were reworded in en/es/ja.

---

## §2 Sources in v1

### 2.1 The biome haul: what you bring home from where you went

**What.** When an expedition ends in `endReason === 'clear'`, the player
receives a handful of materials themed on the dungeon. This happens in the
clear branch of `DungeonScene.returnToHub()` (`dungeon.scene.ts:4823-4891`),
next to the boss drop (`:4860-4871`). A Tiny Woods clear brings home wood and
plant fiber. A cave brings home stone and iron ore.

**Where the theme comes from.** `DungeonDef.themeTags`
(`dungeon-registry.ts:116`) is a list over the 19-member `ThemeTag` union
(`:18-37`). It already drives spawn tables, weather (`:249`, `:264-273`),
music (`music-registry.ts:230`) and, until 2026-12-19, secondary terrain
(now read from the tileset, `secondary-terrain.config.ts`). All 104 registry dungeons carry at
least one tag, and many carry two. Raids inherit their source dungeon's tags
(`raid-config.ts:65-73`).

**The roll.** Here is the pure function as planned. It was built in
`shared/lib/material-haul/material-haul.ts` as `haulFor(themeTags, floorsCleared,
runSeed, dungeonId, known)`: the materials come from `mixSeed(runSeed,
HAUL_SEED_SALT)` and the scroll from its own
`hashString('crafting:scroll:<dungeon>:<runSeed>')` stream, neither from
`gameplayRng` (2026-10-12 note; the sketch below is the plan's):

```ts
export function rollBiomeHaul(
    def: DungeonDef,
    runSeed: number,
    known: ReadonlySet<string>,
): { materials: { itemId: string; qty: number }[]; scroll: string | null } {
    const rng = mulberry32(hashString(`haul:${def.id}:${runSeed >>> 0}`));
    // pool = union over def.themeTags of HAUL_TABLE[tag], highest weight wins per id
    // rolls = min(rollsMax, rollsBase + floor(def.floors / floorsPerExtraRoll))
    // each roll: one weightedIndex draw for the id, one randInt draw for the qty
    // then exactly one draw for the scroll gate, and one for the scroll pick
}
```

The function rules:

- **The draw count is fixed.** It is `2 × rolls + 2` whether or not a scroll
  drops, the same discipline as `BOARD_REWARD_DRAWS`
  (`board-rewards.ts:121-126`). Retuning `scrollChance` then cannot shift
  which materials a seed yields.
- **The scroll pick is deterministic given the known set.** It draws among
  scroll recipes tagged for any of the dungeon's tags that the player does
  **not** yet know, sorted by id. If none are left, no scroll drops.
- **The function is pure.** No `Date.now()`, no service reads, and no
  `Math.random()`.

**Why `hashString(dungeon id + run seed)`, never `gameplayRng`.**

- `gameplayRng` (`shared/lib/util/rng.ts:13-18`) is the stream that "a
  floor seed reproduces the entire simulation" from (`rng.ts:6-10`). It is
  re-seeded per floor (`dungeon.scene.ts:5192-5194`). The combat golden
  pins it (`combat-replay.golden.spec.ts:59`, `:117-118`), and so does the
  floor fingerprint (`src/testing/floor-fingerprint.ts:181`).
- A haul drawn from it at run end would depend on how many draws the boss
  floor happened to use, so the same seed could pay different hauls. A haul
  drawn inside the run would shift every later roll.
- The precedent for staying off the stream is in the code twice: a board
  game must not re-seed it (`rng.ts:39-43`), and the kitchen keeps its own
  RNG because "a parked dungeon run may be sitting on" the global one
  (`kitchen-rng.ts:4-11`).
- The precedent for a seeded side stream is
  `mulberry32(hashString(...))` with a namespaced key: the pond's daily
  stream (`fishing.config.ts:352`) and rock-paper-scissors
  (`minigames/rock-paper-scissors.ts:118`). `mixSeed` (`rng.ts:54-68`)
  is the sub-seed idiom for "a floor of a run". The haul is not a floor, and
  it wants the dungeon id in the key, so it uses `hashString`.

**Why it is not floor loot.** Floor loot would be the obvious route. It is
the expensive one, for three linked reasons:

1. **`FLOOR_LOOT_POOL` would have to be re-pinned.** The pool is indexed by a
   seeded draw (`dungeon-state.ts:241-246`) over
   `Object.values(ITEM_REGISTRY).filter(item => item.floorLoot)`, weighted by
   repetition (`item-registry.ts:924-927`). The registry's own warning
   (`:707-712`) and the owner's ruling of 2026-09-20
   (`item-registry.spec.ts:69-82`) say that adding any row "changes both the
   array's length and its index mapping: every existing floor seed in the
   game draws different items".
2. **`GENERATOR_VERSION` would have to be bumped.** It must be bumped when
   "`FLOOR_LOOT_POOL`" changes (`generator-version.ts:15-27`, the loot line
   at `:25`), in the same commit as the re-pin of `floor-purity.spec.ts:42-62`
   (`generator-version.ts:29-33`). Bumps v2, v4 and v5 were caused by
   loot-pool rows alone (`:46-93`).
3. **Every outstanding rescue code would die.** A rescue code carries the
   generator version that minted it (`rescue-code.ts:21-31`). A different
   version is refused: "its floors would come out different"
   (`rescue-code.ts:357-362`). "Bumping invalidates every outstanding code"
   (`generator-version.ts:35-37`). A crafting feature would cancel every SOS
   in flight.

Floor loot is also the wrong shape for the feature, for three more reasons:

- An item on a floor is one object, and in co-op only one player picks it
  up. A haul is per player.
- Floor loot rides the dungeon bag, so it pays the collapse penalty (§1.5).
- A per-dungeon themed pool would mean per-dungeon floor pools, which is a
  second loot system inside the generator.

**Exactly once per run.** Each material is granted through the ledger with
id `haul:<dungeonId>:<runSeed>:<itemId>`, `source: 'haul'`,
and `interactive: false` (a material goes storage-first on its own, §1.5). The run-end teardown is not a
place to open a modal (`item-grant.service.ts:44-49`, and the boss drop's
comment at `dungeon.scene.ts:4855-4859`). The boss drop already uses the same
"run seed makes it once per run" idea (`boss:${def.id}:${runSeed}`, `:4866`).
A scroll is not a grant. It is unioned into `crafting.known` (§5) in the same
awaited block, and that write is idempotent.

**Decided edge cases:**

| Case | Haul? | Why |
|---|---|---|
| Clear of a registry dungeon | yes | the feature |
| Clear of a raid | yes, on the source dungeon's tags | the def inherits them (`raid-config.ts:65-73`) |
| The Pit | no | the boss drop skips it too (`dungeon.scene.ts:4860`, `!this.run.isPit()`). The Pit has its own prizes. |
| Dojo bout or spar | no | both leave `returnToHub` before settlement (`dungeon.scene.ts:4786-4799`) |
| Collapse or SOS | no | a defeat pays nothing new. The SOS rescue's eventual clear is what pays. |
| A replayed pinned seed (rescue code, mission) | no second haul | same dungeon and seed, so same grant ids and one delivery. This is the anti-farm property the boss drop already has. |
| Co-op | every member rolls the same haul into their own save | the party shares the run seed (`protocol.ts:87`). Nothing is sent. |

**The results dialog** gets one line after "Boss drop", for example
"🪵 Materials: Wood ×4, Plant Fiber ×2" and "📜 Learned: Plank Shelf". It is
i18n-keyed under `story.crafting.haul.*`. `ExpeditionResultsData`
(`expedition-results-dialog.component.ts:25-68`) gains
`haul?: { itemId: string; qty: number }[]` and `haulScroll?: string`. The
dialog stays a "pure recap" (`:70-74`): the grants are written before it
opens.

**The tag table** (planned as its own config file; built as
`BALANCE.crafting.haul.table` in `shared/config/balance.config.ts`, whose
rows differ from the plan's table below — read them there). Weights come
from `BALANCE.crafting.haul.weight` (§7): common 6, uncommon 3, rare 1. A
dungeon's pool is the union over its tags. Tag counts are from the registry:
cave 23, forest 16, spooky 15, mountain 15, ruin 11, sky 9, poison 9, meadow 9,
space 8, electric 8, water 7, fire 7, steel 6, ice 6, desert 6, rock 5,
grass 4, crystal 4, jungle 3.

| Tag | Common | Uncommon | Rare |
|---|---|---|---|
| forest | `wood`, `plant_fiber` | `hardwood` | — |
| meadow | `plant_fiber`, `cotton_fluff` | `wood` | — |
| jungle | `hardwood`, `plant_fiber` | `wood` | — |
| grass | `plant_fiber` | `cotton_fluff` | — |
| ice | `stone` | `crystal_shard` | — |
| electric | `scrap_metal` | `wool_tuft` | — |
| fire | `coal`, `stone` | `iron_ore` | — |
| water | `sand`, `clay` | `driftwood` | — |
| cave | `stone`, `clay` | `iron_ore`, `coal` | `crystal_shard` |
| rock | `stone` | `iron_ore` | — |
| crystal | `stone` | `crystal_shard` | — |
| mountain | `stone`, `wood` | `iron_ore`, `feather` | — |
| desert | `sand` | `clay` | — |
| steel | `scrap_metal`, `iron_ore` | `coal` | — |
| ruin | `stone`, `clay` | `scrap_metal` | — |
| sky | `feather`, `cotton_fluff` | — | `stardust` |
| spooky | `wood`, `spider_silk` | — | — |
| space | `stone` | `crystal_shard` | `stardust` |
| poison | `spider_silk`, `plant_fiber` | — | — |

A spec asserts that every tag in `ThemeTag` has a row, so a twentieth tag
fails until it is themed. It also asserts that every raw material is
reachable from at least one tag, the pond (§2.2) or the shelf (§2.3).

### 2.2 Fishing: a `material` junk kind

`FishingJunkKind` is `'money' | 'berry' | 'furniture' | 'lines'`
(`fishing.config.ts:138`). The junk table is `FISHING_JUNK` (`:175`).
There is no boot, can or bottle in the code; doc 22 §5.2's "boot, bottle,
driftwood" was a sketch. The kind gains `'material'`, with one row:

```ts
{ id: 'material', kind: 'material', nameKey: 'story.pond.junk.material',
  weight: BALANCE.fishJunkWeights.material,
  itemIds: ['driftwood', 'clay', 'sand'], qty: 2 }
```

- **The roll keeps its draw count.** `rollBite` picks a berry with draw 3
  (`fishing-roll.ts:58-75`) and burns that draw for every other kind. A
  material uses draw 3 to pick from `itemIds`, exactly as a berry does, so
  `DRAWS_PER_ROLL = 5` (`:44`) is unchanged. `qty` is fixed rather than
  rolled for the same reason.
- **Granting.** `FishingService.resolveJunk` (`fishing.service.ts:630`)
  grants a material with the berry branch's ledger call (`:645`), plus
  `qty` (storage-first by its pool, §1.5).
- **Weights.** `fishJunkWeights` (`balance.config.ts:2165`) gains
  `material: 20`. The other four weights are unchanged, so each one's share
  falls proportionally. Pearls still pay money, and materials now pay into
  crafting.
- **Specs.** The pond's specs that read the table (`fishing.config.spec.ts`,
  `fishing.service.spec.ts`, `fishing-catch-lands.spec.ts`) are re-read by
  the child. Junk outcomes for a given stream position move, because the
  weighted index's mapping moves. Nothing pins a junk outcome to a seed
  across builds, so this is a re-read, not a re-pin.

### 2.3 The Kecleon workshop shelf

This is a fixed shelf at the **Wares** counter, built the same way as
`gardenShelf()` (`shop.config.ts:304-349`). It is never a daily roll: "a tool
the whole feature needs must never be something you wait out a rotation for"
(`item-registry.ts:524-526`). It gets its own tab, `workshop`, in
`WARES_CATEGORIES` (`shop.config.ts:87-104`). `waresCategory()`
(`:128-144`) routes shelf ids there.

```ts
export function workshopShelf(options: {
    ownsCraftingTable: boolean;          // bag, storage, or placed (§3.2)
    ownedTools: ReadonlySet<string>;     // bag or storage
    known: ReadonlySet<string>;          // crafting.known
}): ShopStockEntry[]
```

| Row | Shown when | Price | What buying does |
|---|---|---|---|
| Crafting Table (`crafting_table`) | `!ownsCraftingTable` | its furniture band (§7) | the ordinary buy path (`kecleon-shop-dialog.component.ts:1380-1431`), **plus** the starter set unioned into `known` (§3.2) |
| Saw, Hammer | not owned | `BALANCE.crafting.toolPrice` | ordinary buy path, one copy |
| Wood ×10, Plant Fiber ×10 | always | `materialPrice` × `workshopBundle` | ordinary buy path with `qty = BALANCE.crafting.workshopBundle`. A bundle is fixed, unlike the throwables' `Math.random` handful (`:1412-1416`). |
| Recipe scrolls (`shelf: true` recipes not yet known) | the recipe is not in `known` | `BALANCE.crafting.scrollPrice[band]` | **not a bag item** (§3.3): money, then the known set |

A scroll row follows `buyEmote` (`kecleon-shop-dialog.component.ts:1455-1471`),
the existing precedent for a shelf row that is not a bag item. `buy()`
branches on it before the bag-cap dance (`:1382-1395`). The flow is
`spendMoney` first, so a player who is short is never granted, and then
`CraftingService.learn(id)`. The window between the two writes is the one
`buyEmote` already accepts. §3.4 says why that is tolerable here. A shelf row
is not a roll, so `bookSale` skips it, as it skips the garden, swatch, emote
and ground rows (`:1419-1424`).

Every row leaves the shelf once you own it, the same "one-time" rule the can
has (`shop.config.ts:314-316`). The only exception is the bulk material rows.
Ownership is read from the bag **and** storage, as the can's is
(`kecleon-shop-dialog.component.ts:1626-1631`).

**As built (2026-10-05, the stations + shelf ticket).** The shelf is the
`workshop` tab, after Floor. Where the build differs from the table above:

- **Tools:** Hammer, Saw **and Tongs** (`WORKSHOP_TOOLS`). The Tongs are the
  one tool between a new table and its first nails (plank → ingot → nails).
- **Bulk materials:** Wood, Plant Fiber **and Leather** (`WORKSHOP_MATERIALS`),
  Leather because no dungeon hauls it. A bundle row carries `bundle` on its
  `ShopStockEntry`, and the bag-cap check asks for the whole bundle.
- **Scrolls:** a daily ROTATION, 8 a day today (`WARES_CONFIG.scrollsPerDay`
  in pmd-contracts' `wares.ts`, which api-time rolls the shelf from; it began
  as the client's `BALANCE.crafting.workshopScrolls`, 3 a day), walked like
  the Wardrobe shelf's (the two share `rotation()`), with known recipes
  dropped after the roll. One `scrollPrice` (250): recipe rows carry no band.
  A scroll row's id is `scroll:<recipeId>`. The rotation covers EVERY scroll
  recipe, so it is the scroll source each one has (`shop.config.spec.ts`
  walks one cycle and sees them all). The content ticket raised it to 5 a day
  when §10's pieces took the pool from 24 scroll recipes to 55, which kept a
  cycle near eleven days rather than nineteen. v2's 126 scroll recipes made
  that cycle about twenty-six days, and its wired art order's 198 about forty
  (§15). On 2026-12-21, with the shelf paging and about 219 scroll recipes,
  it went to 8 a day, so a cycle is about twenty-eight days rather than
  forty-four.
- **Ownership** of the table reads bag, storage and every placed room
  (`isFurniturePlaced`); a tool reads bag and storage.
- **Every station, not just the table (2026-10-05, §13 Q2).** The shelf
  stocks all six stations (`WORKSHOP_STATIONS`: the table, then the Anvil,
  Spinning Wheel, Loom, Sewing Machine and Potter's Wheel) at their
  furniture band, each until you own one, read the table's way. The five a
  recipe also makes stay `source: 'craft'`, so they are still off the
  market. The Tool Rack crafts nothing and is not a station, so it is
  crafted only.

### 2.4 Follow-ups, not v1

- **Gardening and tree harvest.** Nothing in the game is harvested today.
  The garden waters and cross-pollinates flowers (`garden.service.ts`,
  doc 31 §2.1), and no plot object yields an item. "Shake a tree, get wood"
  needs a harvestable object, a regrowth clock and a tool verb (an axe), so
  it is its own design. The `tool` category and the storage-first grant are
  what it would reuse.
- **Breaking furniture down.** This would refund a share of a crafted
  piece's inputs. It needs a verb in the editor and a rule for pieces that
  were bought rather than crafted, which is a money source to price. It is
  deferred until the v1 economy has been played.

---

## §3 Recipes

### 3.1 The recipe row

The recipe table lives in `shared/config/craft-recipes.config.ts`, as data
(built as `CRAFT_RECIPES: readonly CraftRecipeDef[]`, with the stations
`table | anvil | spinning | loom | sewing | potter`; the sketch below is the
plan's, 2026-10-12 note, with `learn` and `taughtBy` as built since
2026-12-21, §15. As built, a scroll row carries `themeTags` and no `scroll`
object):

```ts
export type CraftingStation =
    | 'table' | 'anvil' | 'spinning-wheel' | 'loom' | 'sewing-machine' | 'potters-wheel';

export interface RecipeDef {
    /** Registry key; snake_case like item ids. Usually the output's id. */
    id: string;
    station: CraftingStation;
    /** Spent. Item ids of any category except `tool`. */
    inputs: readonly { itemId: string; qty: number }[];
    /** Owned (bag or storage), never spent. `tool` ids only. */
    tools?: readonly string[];
    output:
        | { kind: 'item'; itemId: string; qty: number }
        | { kind: 'accessory'; accessoryId: string };
    /** How the recipe becomes known (§3.2, §3.3). */
    learn: 'starter' | 'scroll' | 'story' | 'rank';
    /** The beat or rank that teaches it — only on `story` and `rank` rows (§15). */
    taughtBy?: { kind: 'beat'; beat: string } | { kind: 'rank'; tier: number };
    /** Where its scroll comes from — only on `scroll` rows. */
    scroll?: {
        band: 'common' | 'rare';
        shelf?: true;                      // the workshop sells it (§2.3)
        tags?: readonly ThemeTag[];        // the haul's rare roll can drop it (§2.1)
        prize?: 'yard' | 'pond';           // a prize wall stocks it (§3.3)
    };
}
export const RECIPES: readonly RecipeDef[];
```

`craft-recipes.config.spec.ts` asserts these rules:

- every input, tool and item output resolves in `ITEM_REGISTRY`;
- every accessory output resolves in `ACCESSORIES`;
- a `tools` id is a `tool` row, and no `inputs` id is;
- a `scroll` recipe has at least one source;
- a `story` or `rank` recipe has a `taughtBy` of its own kind and no
  `themeTags`, and a rank tier is a real `RANK_TIERS` row;
- every starter PIECE is a `table` recipe, so the first table can make it;
- whatever another recipe needs is a starter (§3.2, 2026-12-23);
- the station graph has no cycle that only crafting can enter. For example,
  the Anvil is made from raw stone and ore, never from ingots (§10);
- the §7 invariants.

An `accessory` output is granted with `WardrobeOwnershipService.grant`
(`core/services/wardrobe/wardrobe-ownership.service.ts:31`). That grant is
already idempotent, so a recipe whose accessory you own shows as "Owned" and
cannot be crafted twice. The accessory rows are `unlock: 'earned'`, with
`earnedBy: 'craft:<recipeId>'` (`accessories.config.ts:127`,
`isEarnedAccessory` at `:261`). That fits the earned/free split doc 45 §16.7
settled.

### 3.2 The starter set and the Crafting Table

**Decided:** the starter set becomes known the first time you own a Crafting
Table. It is **stored**, not computed. Selling the table later does not make
you forget how to make a plank.

`CraftingService.learnStarterSet()` unions the starter ids into `known` with
one `mutateTownRecords` call (`save.service.ts:1129`). It runs:

- after a workshop purchase of the table (§2.3);
- idempotently, every time the crafting dialog opens at a table **you own**.
  This self-heals a table that arrived another way (the F3 debug grant, or a
  future route), without each route having to remember.

The v1 starter set has eight `table` recipes: `plank`, `nails`, `hammer`,
`saw`, `rustic_stool`, `fiber_mat`, `twig_wreath` and `woven_basket`. That is
enough to make a first piece of furniture from one Tiny Woods clear plus the
shelf's bulk fiber.

**As built (2026-10-05, the content ticket):** exactly those eight. The four
pieces landed with §10's rows; none of them spends nails, so a first piece
needs no Anvil. `CraftingService.known` is the starter set unioned with the
save, so a save from before the content ticket knows the four new starters
with no write.

**Changed (2026-12-23):** the starter set is now 23 recipes: the eight above,
and every material and tool another recipe needs (`iron_ingot`, `cloth`,
`string`, `glass`, `paper`, `dye`, and the tongs, axe, pickaxe, shovel,
chisel, needle, scissors, paintbrush and ruler). Each still needs its trade
open at the table. Before, 177 of the 214 scroll recipes could not be made when
they were learned, because each waited on a second scroll, and one of those
took 160 to 490 clears to turn up. Now only the golden Watering Can waits, on
the copper one. The haul's `basicRecipes` weighting went with the basics.

### 3.3 Recipe scrolls go straight into the known set

A scroll is **never a bag item**. Buying, finding or winning one adds its
recipe id to `crafting.known`, and the source names it ("📜 Learned: …").

**Why not an item:**

- An unread scroll in the bag is a slot, a dungeon carry and a collapse loss
  (§1.5), for an object whose only use is being read.
- A tradeable scroll is a market question, which is §13 Q1 again.
- A duplicate scroll needs a sell-back rule.

Animal Crossing's DIY cards are items, and the duplicates are exactly the
clutter this avoids.

| Source | Mechanism | Duplicate handling |
|---|---|---|
| Workshop shelf | §2.3. `scroll.shelf: true` recipes, while not known. | the row is gone once known, so a duplicate cannot be bought |
| Biome haul rare roll | §2.1. Drawn among **unknown** recipes tagged for the dungeon's tags. | cannot drop a known one. Nothing drops if none are left. |
| Prize walls | a new `'recipe'` prize kind on the Play Yard wall (`YardPrizeKind` at `yard-prizes.ts:17`, sale list at `:125`) and the pond wall (`FishingPrizeKind` at `fishing.config.ts:244`). It carries a `recipeId`. | the wall shows it as owned once known, the same way furniture prizes read `prizesOwned` |

The dojo's prize wall (since 2026-12-27, doc 25 §2.2) sells a hat and
furniture and no recipe, and the casino has no prize exchange. Neither is a
v1 source. The unlock ledger's `prizeSource` is
**not** involved: it is a two-value enum for Pokémon recruits
(`libs/pmd-shared/pmd-contracts/src/unlock-ledger.ts:144-158`).

### 3.4 The craft transaction

`CraftingService.craft(recipeId, context)` runs these steps:

1. **Re-read** the known set, bag and storage. Refuse if any of these hold,
   with no write:
   - the recipe is unknown;
   - a tool is missing;
   - an input is short;
   - the station is not placed on this plot.
2. **Spend inputs** storage-first (§1.5), then bag. Storage spends free copies
   before `lockedQty` copies. Locked copies are withdraw-only, and spending is
   a withdrawal, so they count. The bag spends only non-sticky copies. A
   sticky copy "can't be used, thrown, given, dropped or sold"
   (`database.schema.ts:278-281`, `removeFromBag` at `save.service.ts:1448`),
   so it does not count as "have" either.
3. **Deliver the output.**
   - An item output goes through the grant ledger, with id
     `craft:<recipeId>:<uuid>`, `source: 'craft'` and `interactive: true`.
     The dialog is a safe place for the make-room panel.
   - An accessory output goes through `WardrobeOwnershipService.grant`.
4. **Announce** the result in the live region (§8).

Bag and storage are separate RxDB collections, one document per item
(`pmdBagSchema` `primaryKey: 'itemId'`, `database.schema.ts:266-268`). RxDB
has no cross-document transaction (`save.service.ts:381-393`).

**Superseded by the CraftingService ticket (2026-10-05):** a crash between
spend and delivery must never lose the output. The spend is
`SaveService.spendItems`, one queued write over bag and storage that
re-checks the plan, then runs a `record` hook BEFORE its first removal. For
an item, that hook writes the owed-grant row (`craft:<recipeId>:<uuid>`). For
an accessory, it owns the piece in the wardrobe. A process killed anywhere
after that point leaves the output owed, and the next drain hands it over.
The window that remains is between the record and the last removal, and it
errs toward the player: the output is owed while some inputs may still be
held. `crafting.service.spec.ts` kills the tab mid-spend and after the spend
to prove it. The first draft's order (inputs first, a crash costs one craft's
inputs) is what this replaced. If the free-craft window ever matters, the
furniture-transfer journal (`pmdFurnitureTransferSchema`) is the pattern for
a roll-forward record.

---

## §4 Stations

### 4.1 A station is furniture with the `craft` verb

`FurnitureDef` (`furniture-registry.ts:93-191`) gains
`station?: CraftingStation`. A `station` implies the verb, in the same way a
`table` implies `play` (`:128-133`, `interactVerbOf` at
`home-interact.ts:72-73`). `InteractVerb` (`furniture-registry.ts:79`) gains
`'craft'`.

`FurnitureSource` (`:91`) gains two values:

- `'workshop'`: the Crafting Table, sold on the shelf;
- `'crafted'`: every piece a recipe makes, stations included.

Both kinds of row have `shopWeight: 0` and never `floorLoot`. The Wares daily
roll and `FLOOR_LOOT_POOL` filter on those fields (`shop.config.ts:217`,
`item-registry.ts:924-927`), so new rows change neither. Each row is built
with `placeholder()` (`furniture-registry.ts:288-298`) until its art lands
(§10). A placeholder row is "a first-class state, not a bug" (`:21-25`).

**As built (2026-10-05):** the source values are `'wares'` for the Crafting
Table (Kecleon sells it, so it is an ordinary market row) and `'craft'` for
every recipe-made piece, which the market generator omits. The station rows
use the live CDN art (`ownedBy` in `docs/art/new-furniture-2026-10-04.json`),
not `placeholder()`, and file under a new `workshop` `FurnitureCategory`. The
stations' recipes are `table` scroll recipes in `craft-recipes.config.ts`.

Crafting happens **at a placed station** on a plot. It never happens from the
bag, and never at a station that is still an item in storage. Walking to the
bench is the whole point of the fiction.

**With the art packs (owner 2026-12-27, built 2026-12-29):** the Crafting
Table is a piece of the packs (`CRAFTING_TABLE_PIECE`), placed in the house
and in the yard from the one furniture list. Using it opens the dialog in
either place, for a visitor too, and never while decorating. An old
`crafting_table` is converted like the other old furniture, except that its
owner is told nothing and one that stood in the yard keeps its place
(`features/home/lib/crafting-table.ts`). The Workshop shelf sells it straight
to the home's list, at the same price, until the player has one. A build
without the packs keeps the station row above.


**Nobody who could craft is left without one (player report, 2026-12-30).**
The five other stations are paid back and nothing takes their place, so a
player who owned only those, or whose table was upgraded and is gone, is given
one Crafting Table, once, and is told (`craftedBefore` in
`features/home/lib/furniture-conversion.ts`). The simple 2D camp shows nothing
the player placed, so their table stands beside the house there
(`plainCampTable`, `features/home/scenes/base-ground.ts`); the save is not
changed by it.

**A table that is not out is easy to find.** While a player has one and none
stands in the house or the yard, the house has a "Set up Crafting Table"
button that opens the editor with it in hand, it is first in the editor's
furniture list, and the Workshop shelf and Kangaskhan Storage say where it is
(`PrizeHomeLoader.tableWaits`).

### 4.2 Station → recipe map

| Station (`id`) | `CraftingStation` | Recipes | How you get it |
|---|---|---|---|
| Crafting Table (`crafting_table`) | `table` | furniture, tools, `plank`, `nails`, and the other stations | workshop shelf |
| Anvil (`anvil`) | `anvil` | `iron_ingot`, `metal_fittings` (the "metal pieces") | workshop shelf, or `table` recipe, scroll from the shelf |
| Spinning Wheel (`spinning_wheel`) | `spinning-wheel` | `string` (fiber), `yarn` (wool) | workshop shelf, or `table` recipe, scroll from the shelf |
| Loom (`loom`) | `loom` | `cloth` (from string or yarn) | workshop shelf, or `table` recipe, scroll from the shelf |
| Sewing Machine (`sewing_machine`) | `sewing-machine` | wardrobe accessories, cushions, quilts, banners (cloth-based) | workshop shelf, or `table` recipe, scroll (rare, haul or prize) |
| Potter's Wheel (`potters_wheel`) | `potters-wheel` | `glass` (sand + coal), clay pieces | workshop shelf, or `table` recipe, scroll from the shelf |
| Tool Rack (`tool_rack`) | — | **none**: decor only | `table` recipe |

The "workshop shelf" on the five crafted stations is the owner's ruling of
2026-10-05 (§13 Q2): a learned recipe must never be unusable for want of a
station nobody sells.

The textile stations are a **chain**: wheel → loom → machine. The brief
listed "sewing machine / loom / spinning wheel: cloth/string/wool +
wardrobe", and the chain gives each of the three something only it does.

**Decided:** the Tool Rack is a wall-layer decor piece that crafts nothing.
The brief's "tool rack: decor only" reads as exactly that. If it were a
seventh station tab with only decor in it, it would duplicate the table's
tab. It does not display the tools you own, because that would need a
per-placement data read the editor does not have.

### 4.3 Which tabs the dialog shows — Decided

The dialog opens with **one tab per station kind placed anywhere on this
plot** (house rooms and yard). The station you walked up to is selected.

This means one trip to a room with an anvil beside the table can do the whole
ingot → fittings → lamp chain. It also means the dialog never shows a tab
whose recipes you cannot make here.

Only known recipes are listed. A one-line "n more to discover" tells the
player that more exist, without a list of locked rows to page through.
Animal Crossing works the same way: you see only the DIY recipes you own.

---

## §5 Save

**Where saves live.**

- RxDB on IndexedDB through Dexie, database `pmd_online_db`
  (`core/services/database/database.service.ts:711-715`), with AJV
  validation.
- It is opened only through `openSaveDatabase`
  (`open-save-database.ts:241`), which migrates one collection at a time
  (`:268-288`).
- That local database is the authority, and the game is fully playable
  offline (README "Offline" row).
- The backup is api-time's `pmd/save` snapshot. `SyncService` reads
  `getSyncExtra('townRecords')` (`core/services/sync/sync.service.ts:191`)
  and PUTs it to `/pmd/save` (`:210`, `:271`).
- The contract types town records as **`z.unknown().optional()`**
  (`libs/pmd-shared/pmd-contracts/src/save-schema.ts:233`), and the comment at
  `:226-232` gives the reason: "Typing the shape HERE would strip the next
  facility's keys until api-time redeployed … so the client owns it and the
  wire carries it." So a new town-records field needs **no contract change
  and no api-time deploy**. The server stores the blob opaquely
  (`save.service.ts:136-144`).

**The field.** `pmdTownRecords` is at version 6
(`database.schema.ts:765-766`). Each feature has its own top-level field
holding an opaque object, such as `restaurant` (`:855-857`) and `wardrobe`
(`:863`). The schema rejects unknown keys, which is why `shopRefreshes` cost
a day of rejected writes (`:832-834`). Crafting follows that pattern:

```ts
// database.schema.ts, pmdTownRecordsSchema.properties
/** Crafting (doc 53 §5): `{ v: 1, known }`, opaque like `restaurant` —
 *  `craftingRecordOf` sanitizes it. Added in v7. */
crafting: { type: 'object' },

// database.service.ts, PmdTownRecords
crafting?: PmdCraftingRecord;   // { v: 1; known: string[] }
```

**The migration** is v6→v7 identity, the seventh identical entry in
`saveCollections()` (`database.service.ts:600-627`): `7: (d: unknown) => d`.
An absent `crafting` means the player knows no recipes, which is exactly what
a save from before crafting means. The checklist the CLAUDE.md save rule and
the specs enforce:

- exactly one `7:` strategy, in `pmdTownRecords` and nowhere else. A missing
  one is DM4 (`database.service.ts:546-547`), and one in the wrong
  collection is COL12 (`:580-583`), as #436 found;
- `pnpm run generate:save-schema-fixture`, which records v7's fingerprint
  and v6 from git (`scripts/generate-save-schema-fixture.ts:8`, `:23-27`);
- `town-records-schema.spec.ts`: add `crafting` to `everyField` (`:27`) and
  move the version pin (`:59`);
- `database.migration-round-trip.spec.ts`: add `crafting` to the town-records
  sample (`:104-127`), so the v6→v7 path is tested with a real v6 save.

**`craftingRecordOf(raw: unknown)`** is modeled on `restaurantRecordOf`
(`features/restaurant/lib/economy/restaurant-records.ts:103`):

- it reads `v`;
- it keeps `known` as a sorted, de-duplicated array of strings, capped at a
  sane length;
- **Decided:** it **keeps ids this build does not know**. A save written by
  a newer build on a phone and opened by an older build on a laptop would
  otherwise lose the newer recipes, and then push the loss back up on the
  next sync. Unknown ids are filtered when the list is displayed, never when
  it is stored.

**Two devices: `known` is union-merged on restore (2026-11-18).** The
snapshot is a whole blob, and every other town record is still "last push
wins". `known` is not, because a recipe is never unlearned. When
`SyncService.restoreFromServer` replaces the local save with the SAME
account's cloud save (the local owner is that account and no restore is
pending), it passes `importBlob(blob, { keepKnownRecipes: true })`.
`SaveService` reads the local `crafting.known` before the wipe and, after the
snapshot's town records are in, unions it into the restored record
(`learnRecipes`, so it stays sorted, de-duplicated and capped). A town-records
doc is created for it if the snapshot carried none. So a recipe learned on
device B and not yet pushed survives B taking device A's newer snapshot,
silently or through the conflict prompt's "use the cloud save".

- `importBlob` resolves to how many recipes it kept that the snapshot lacked.
  When that is above 0, `restoreFromServer` queues a checkpoint push
  (`markDirty`). The sync stamp it has just written describes the merged
  save, so nothing else would send the union up before the next change.
- A "keep this device's save" fork still pushes only B's set over A's. A's
  recipes are not lost: A keeps them locally, and A's next restore of the
  fork unions them back and pushes.
- Nothing else merges. Another account's save, a guest's save, a parked save
  coming back (`unpark`), a pending restore being finished, the recovery
  screen's empty database and the dev tools' snapshots are restored whole.
  Unioning there would hand one account's recipes to another, or keep what
  a map preview learned.
- Spec: `core/services/sync/save-round-trip.spec.ts`, "known recipes across
  two devices".

---

## §6 Multiplayer

Crafting is **personal and offline**. It has no P2P channel, no party action,
no `parse*` validator (there is no payload), no world-room action, and no
api-time route. Your bag, storage, wardrobe and known set are yours, and the
craft writes only those.

**The `craft` verb's visitor rule. Decided: allowed.**

`HOME_INTERACT` (`features/home/lib/home-interact.ts:55-62`) offers a visitor
only the verbs that "write NOTHING" of the owner's (`:44-47`): `sit`, `read`
and `play`. `play` is allowed because its table "pays whoever sat at it out of
their OWN save" (`:18-24`). `craft` has the same shape. A visitor at the
host's Crafting Table spends **their own** materials into **their own** save,
and the host's save is never touched.

The visit store has no write path into the owner's data at all
(`features/home/services/home-visit.store.ts:13-20`). The row becomes:

```ts
craft: { verb: 'craft', nameKey: 'story.home.interact.verb.craft', visitor: true },
```

Here is what a visitor sees and uses:

- **Tabs** are the **host's** placed stations (§4.3). This is the social
  reason to visit: a friend with a loom.
- **Recipes** are the visitor's **own** known set.
- **The starter self-heal** (§3.2) does **not** run at someone else's table.
  It runs only at a table you own, so a visitor with no table of their own
  sees the "get your own Crafting Table at Kecleon's workshop" line.
- **Nothing is sent.** The host does not see the craft. Visitor interactions
  are not relayed today either: a sit is local, and only `play` goes through
  the table channel (`party-session.service.ts:1269-1274`).

`homeSnap` (`party-session.service.ts:1343-1351`) already carries the placed
layout to the visitor. That is how the visitor's client knows which stations
exist, so no new message is needed.

---

## §7 Economy: `BALANCE.crafting`

All the numbers go in one nested section, in the shape of `BALANCE.casino`
(`balance.config.ts:541`) and `BALANCE.restaurant` (`:2765`), under a
`// ─── Crafting (doc 53) ───` banner. No key ends in `ByTier`.
`balance.config.spec.ts:22-25` treats every `*ByTier` key as a home-tier
table and asserts an exact list, so a crafting key with that suffix would
fail it.

```ts
crafting: {
    /** Raw material price bands; sell is ~1/4 of buy like furniture (:2309-2320). */
    materialPrice: {
        common:   { buy: 12,  sell: 3 },
        uncommon: { buy: 40,  sell: 10 },
        rare:     { buy: 160, sell: 40 },
    },
    /** Intermediates (plank, nails, ingot, …) — priced per row, ≥ the sum of their inputs' sell. */
    workshopBundle: 10,
    toolPrice: { buy: 300, sell: 75 },
    scrollPrice: { common: 250, rare: 900 },
    haul: {
        weight: { common: 6, uncommon: 3, rare: 1 },
        rollsBase: 2,
        floorsPerExtraRoll: 5,
        rollsMax: 6,
        qtyMin: 1,
        qtyMax: 3,
        scrollChance: 0.04,
    },
},
```

Crafted furniture is priced by its `size` through the existing
`furniturePriceBand` (`balance.config.ts:2309-2320`, `furniturePrice()` at
`furniture-registry.ts:1707-1709`). So a crafted small piece sells for 65,
like any other small piece. The Crafting Table is `medium` (850 / 210).

**The two invariants.** `craft-recipes.config.spec.ts` checks both (its
"first invariant" and "second invariant" cases) over every
`item` recipe:

1. **A found material is worth more crafted:**
   `Σ sellValue(inputs) < sellPrice(output)`. Intermediates are valued
   recursively, by their own inputs. Example: a `rustic_stool` is 3 planks
   (6 wood at 3 = 18) plus 4 nails (1 scrap at 10) = 28 < 65. Crafting
   always adds value, so selling raw is never the better move.
2. **No money pump:** for each recipe whose inputs can all be bought at the
   workshop, `Σ workshopBuyCost(inputs) ≥ sellPrice(output)`. Example: the
   stool's wood is bought at 72, so buy → craft → sell loses money. Scrap
   is not on the shelf, so only the wood half is buyable, and that half alone
   already covers the 65.

The haul cannot outpay the clear. A Tiny Woods clear yields about 2 rolls ×
2 units × 3 Poké, which is roughly 12 Poké of materials at sell price.
`clearMoney` is `dungeonLevel × BALANCE.clearMoneyPerDL` (25, so 75 for
Tiny Woods; `expedition-settlement.ts`).
Materials are worth something because they are crafted, not because they are
sold.

`item-registry.spec.ts:26` requires `buyPrice > sellPrice` on every row. The
bands satisfy it, and so does the can, whose `buyPrice` is 400 and
`sellPrice` 0.

---

## §8 UI: the crafting dialog

**Since 2026-12-23** the recipe list and the recipe each scroll on their own,
with the amount and Craft under the recipe (doc 29 §8a), so `pageSize="auto"`
and the pager below are history. The component's own doc says what the layout
rests on. On a phone held sideways the filter stands over the list alone, the
piece is one line and the refusal is said beside Craft, so at least two
materials show in full.

`features/town/ui/dialog/crafting-dialog/crafting-dialog.component.ts`
is opened by `PlotScene`'s verb dispatcher (`plot.scene.ts:1900-1946`) with
`DialogService.open<CraftingDialogComponent, CraftingDialogData, void>`. Its
data is `{ station, stationsOnPlot, ownPlot }`.

**Structure.** The dialog follows the Dojo dialog
(`dojo-dialog.component.ts:81-136`), which is the closest existing template:
frame, tab strip, cursor list and live region.

```html
<app-pmd-dialog-frame [label]="t('story.crafting.title')" scroll="none">
  <h2 class="title" pmdDialogHeader>…</h2>
  <app-pmd-tab-strip #strip="pmdTabStrip" [tabs]="stationTabs()" … />
  <div role="tabpanel" [id]="strip.panelId(tab())" class="crafting">
    <ul [appPmdCursorList]="recipes()" pageSize="auto" #list="appPmdCursorList">
      <li [appPmdCursorRow]="r"><!-- name + "Ready" / "2 short" in TEXT --></li>
    </ul>
    <section class="detail" aria-labelledby="…">
      <ul class="needs"><!-- have/need rows: "Wood 4 / 6", tool rows "Saw ✓ owned" --></ul>
      <button class="pmd-button" (click)="craft()" [attr.aria-disabled]="!canCraft()">…</button>
      <p class="why">{{ refusalReason() }}</p>
    </section>
  </div>
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ announcement() }}</p>
</app-pmd-dialog-frame>
```

- **Frame:** `PmdDialogFrameComponent` (`pmd-dialog-frame.component.ts:447`)
  with `.pmd-button`. No hand-written panel chrome (CLAUDE.md). The live
  region and the refusal line live **outside** every `@if`, because content
  inside `@if` cannot reach projection slots.
- **The list follows doc 29 §7a, row 1.** Each recipe row holds exactly one
  control, the row itself, which selects the recipe. So it is
  `appPmdCursorList` + `appPmdCursorRow`
  (`shared/components/cursor-list/pmd-cursor-list.directive.ts:122`), and
  the directive owns the arrows through `data-pmd-arrow-owner`. The have/need
  rows are not interactive (§7a's last row: nobody owns the arrows), and the
  Craft button is one control outside the list. That makes no third roving
  model (§7a, `29-retro-lists.md:1223`).
- **Moving the cursor** updates the detail pane. **Pressing a row** (Enter,
  pad A, or tap) moves focus to Craft. **Pressing Craft** crafts. Crafting
  takes two deliberate presses, so a mis-tap never spends materials.
- **Tabs** come from `app-pmd-tab-strip`
  (`pmd-tab-strip.component.ts:161`), which gives LB/RB and Q/E for free
  (`:537-542`, bindings at `input-bindings.config.ts:124-125`) and shows the
  device's hint (`:121-127`).
- **Keyboard:** arrows in the list. Left and Right are declined and handed to
  `DialogService.walkFocus`, so the detail pane and Craft are reachable. There
  is no keyboard trap (doc 29 §7a). Esc closes.
- **Pad:** the d-pad is forwarded as arrows to the arrow owner
  (`dialog.service.ts:276-289`). A presses, B closes, LB/RB switch tabs, and
  LT/RT page the list (`input-bindings.config.ts:139-140`).
- **Touch:** tap a row, then tap Craft. Every target is at least 24 CSS px
  (2.5.8). The pager chevrons come from the directive.

**The live region** is the always-rendered `role="status"` element from
`casino-table.component.ts:191-193`. There is no `LiveAnnouncer` anywhere in
the app. After a craft it says, for example, "Crafted Rustic Stool. Plank 0
of 3 left." After a refusal it says "Not enough Wood: 4 of 6." Notice-style
regions that render only while a notice is shown (`kecleon-shop-dialog`
`:414-416`) are the pattern to avoid, because a region that appears with its
text is often not announced.

**WCAG 2.2 AA specifics:**

- **1.4.1:** "Ready" and "short" are words, not only color.
- **4.1.2:** Craft uses `aria-disabled` plus a visible reason, never a bare
  `disabled`, so a keyboard or screen-reader user can still reach it and
  learn why it is unavailable.
- **2.4.3:** after a craft, focus stays on Craft, so making three planks is
  three presses.
- **3.3.1:** a refusal names the exact shortfall.

**Screen space.** CDK panes author real px and need an explicit unitless
`line-height` for text whose size varies (CLAUDE.md "Line boxes in screen
space"). The heading uses the shared `h2.title` / `pmdDialogHeader` idiom, so
it inherits `UI_FONT_LINE_HEIGHT` from styles.scss. A title carrying 🪵 or 📜
takes `class="title fallback-face"`. `ui-scale.config.spec.ts` fails if a
title carries such a glyph without that class.

**i18n.** Every string is under `story.crafting.*` in en, es and ja. That
covers the station names, verb, refusals, live-region sentences and the
"n more to discover" line. Recipe names are the output item's name, and
accessory names come from the wardrobe's keys. A key built by a template
literal (`story.crafting.station.${station}`) is registered in
`i18n-keys.spec.ts`'s `FAMILIES` with the `CraftingStation` members.

---

## §9 Board rewards stay byte-identical

`BOARD_REWARD_POOLS` (`libs/pmd-shared/pmd-contracts/src/board-rewards.ts:104-120`) is
built from `TRADE_RULES`. It skips ineligible rows and
`EXCLUDED_REWARD_CATEGORIES` (`:89`, today `['furniture']`), and sorts each
band, because "their ORDER is part of the determinism contract between this
client and api-time" (`:101-102`). The daily-board golden
(`src/testing/goldens/daily-board.golden.json`, compared in
`features/dungeon/lib/missions/pmd-contracts.spec.ts:15-43`) pins a real day's rewards.

Two things keep the pools byte-identical:

1. **§1.4's generator filter** keeps material and tool rows out of
   `TRADE_RULES`, so they never reach the pools. This is what actually holds
   the line.
2. **`EXCLUDED_REWARD_CATEGORIES` becomes
   `['furniture', 'material', 'tool']`.** This is a no-op today, because the
   rows are already absent. It keeps "a board never pays in wood" true on the
   day the owner answers §13 Q1 "yes" and the generator filter is deleted.
   The constant's own reason for excluding furniture applies here too
   (`board-rewards.ts:83-88`): "rescue this Pichu" should not be answered
   with a stack of sand.

**The acceptance check** is that the daily-board golden and
`board-rewards.spec.ts:152-191` pass unchanged, with no fixture regenerated.

---

## §10 Art list

The list is mapped to ids. Every row ships first as a placeholder (furniture:
`placeholder()`. Bag icons: an existing, CDN-verified `item/` sprite, as the
can uses `Bottle_Gray.None`, `item-registry.ts:553-557`, because the asset
audit HEAD-checks every texture). Art replaces stand-ins row by row, using
doc 42's procedure (`placeholder('id', …)` → `prop('id', 'Sheet.None', …)`).
Ids are snake_case for furniture and items, and kebab-case for accessories
(`accessories.config.ts:54-243`).

**Stations and the rack** (furniture art, authored on doc 42's 24 px grid):

| id | Label | Footprint | Layer | Size | Notes |
|---|---|---|---|---|---|
| `crafting_table` | Crafting Table | 2×1 | object | medium | the hero piece. Saw and hammer on top, shavings. |
| `anvil` | Anvil | 1×1 | object | medium | on a stump |
| `spinning_wheel` | Spinning Wheel | 1×1, art taller | object | medium | `art` overhangs upward (`furniture-registry.ts:106-120`) |
| `loom` | Loom | 2×1 | object | medium | |
| `sewing_machine` | Sewing Machine | 1×1 | object | medium | treadle model, freestanding |
| `potters_wheel` | Potter's Wheel | 1×1 | object | medium | |
| `tool_rack` | Tool Rack | 2×1 | wall | small | decor only (§4.2) |

**Crafted furniture, v1** (all `source: 'crafted'`):

| id | Label | Station | Wares shelf (`category`) | Size |
|---|---|---|---|---|
| `rustic_stool` | Rustic Stool | table | seating | small |
| `plank_shelf` | Plank Shelf | table | storage | small |
| `plank_table` | Plank Table | table | tables | medium |
| `woven_basket` | Woven Basket | table | storage | decor |
| `twig_wreath` | Twig Wreath | table | wall-art | decor |
| `fiber_mat` | Fiber Mat | table | rugs | small |
| `iron_lantern` | Iron Lantern | table (uses `metal_fittings`) | outdoor | small |
| `glass_lamp` | Glass Lamp | table (uses `glass`) | tables | small |
| `clay_vase` | Clay Vase | potters-wheel | plants | small |
| `clay_planter` | Clay Planter | potters-wheel | outdoor | small |
| `yarn_cushion` | Yarn Cushion | sewing-machine | rugs | small |
| `patchwork_quilt_bed` | Patchwork Bed | sewing-machine | seating (beds ride with seating, `furniture-registry.ts:49-53`) | large |
| `cloth_banner` | Cloth Banner | sewing-machine | wall-art | small |

**As built (2026-10-05, the content ticket).** All thirteen are rows, on
the `craftedForDoc53` art of `docs/art/new-furniture-2026-10-04-b.json`
(`source: 'craft'`, `shopWeight: 0`, never floor loot). The intermediates the
table above assumed (`metal_fittings`, `yarn`) do not exist in CR-1's material
list, so the lamp takes an ingot and glass, and the cushion and the bed take
wool. Stations: the potter's wheel makes the vase and the planter, the sewing
machine the cushion, the bed and the banner, the table the rest.

**Second routes (the content ticket).** Eighteen Wares pieces from #609's
thirty also have a recipe: `banner`, `bed`, `bookshelf`, `candle` (the
Anvil's), `chair_soft`, `clock`, `cushion`, `flowerbed`, `lamp`, `mailbox`,
`painting_large`, `painting_small`, `plant_leafy`, `plant_tall`, `rug_round`
(the Loom's), `vase`, `well` and `window`. Each keeps its `shopWeight`: the
owner ruled that crafting does not gate (§13 Q2), and a recipe is a second
way to the piece, never the only one. The other twelve get none. Eleven are a
prize wall's or the pond's (`aquarium`, `bidoof_plaque`, `card_table`,
`chess_table`, `driftwood_table`, `fish_mount`, `gummi_table`,
`lantern_paper`, `lantern_stone`, `punching_bag`, `trophy_shelf`), and a
recipe would route around an earned prize the way a café piece's would. The
twelfth is `weeds`, which is what a thirsty flower becomes.

§7's second invariant (no money pump) is now a spec over every item recipe,
with workshop cost taken recursively through the intermediates. It caught
one pump already in the table: the Ruler, one plank (24 Poké of workshop
wood) for a tool that sells at 75. It is now two planks and a copper ore.

**Tools** (bag icons): `saw` (Saw), `hammer` (Hammer), and `watering_can`
(Watering Can). The can's icon is optional, since it already has a stand-in.

**Materials** (bag icons, 24 rows):

- Raw: `wood`, `hardwood`, `plant_fiber`, `cotton_fluff`, `wool_tuft`,
  `spider_silk`, `feather`, `stone`, `clay`, `sand`, `iron_ore`, `coal`,
  `crystal_shard`, `stardust`, `driftwood`, `scrap_metal`.
- Crafted: `plank`, `nails`, `iron_ingot`, `metal_fittings`, `string`,
  `yarn`, `cloth`, `glass`.

None of these ids collides with a registry id today. `iron` is a vitamin,
which is why the ore is `iron_ore`. `driftwood_table` is a different id.

**Wardrobe** (on the 15×23 accessory rig, `unlock: 'earned'`): `knit-beanie`
(hat, from yarn) and `cloth-scarf` (neck, from cloth).

**As built (2026-10-05):** four code-drawn pieces, each inside its slot's
`ACCESSORY_ART_BOX` and posed like the Wares pieces of the same slot:
`knit-beanie` and `feather-headband` (hats), `shell-necklace` (neck), all
sewn, and `cloth-scarf` (neck), woven at the Loom. Each one's `earnedBy` is
`craft:<recipeId>` (`craftedAccessoryEarnedBy`), no milestone fires it, and it
has no `waresTier` because nobody sells it. The wardrobe's locked row names
the station (`story.wardrobe.earn.craft`). The café's earned pieces have no
recipe, and a spec holds that.

**UI:** one recipe-scroll glyph for the shelf cell, the "Learned" line and the
prize-wall cell. It is not an item.

**Total:** 7 stations, 13 crafted pieces, 3 tool icons, 24 material icons,
2 accessories and 1 UI glyph, which is 50 rows. Doc 42's batches are the
template for the generation prompts. Furniture art goes on the 24 px
authoring grid with 16 px placement cells, using the half-cell overhang rule.

---

## §11 Tests

| Spec | Holds |
|---|---|
| `material-haul.spec.ts` | same `(def, runSeed, known)` gives the same haul. Fixed draw count. **`gameplayRng` is untouched**: seed it, roll a haul, and assert the stream's next value is unchanged. Unknown-only scroll pick. Every `ThemeTag` has a row. |
| `craft-recipes.config.spec.ts` | §3.1's referential and graph rules. The starter set is all `table`. |
| `craft-recipes.config.spec.ts` | §7's two invariants over every recipe |
| `crafting.service.spec.ts` | refusal cases write nothing. Storage-first spend. Sticky bag copies are not "have". **Tools are never removed.** The output goes through the ledger with a `craft:` id. An accessory output is idempotent. |
| `crafting-records.spec.ts` | `craftingRecordOf` keeps unknown ids, de-duplicates and sorts |
| `town-records-schema.spec.ts`, `database.migration-round-trip.spec.ts`, `database.schema-migrations.spec.ts` | v7, the sample field, one strategy per version (§5) |
| `home-interact.spec.ts` | `craft` is offered to a visitor. `interactVerbOf` derives it from `station`. |
| `shop.config.spec.ts` (workshop shelf) | rows leave once owned (bag **or** storage). Bundle size. A scroll row is not a bag buy. |
| `fishing-roll` specs | `DRAWS_PER_ROLL` is still 5 with a material row |
| `board-rewards.spec.ts` + the daily-board golden | **unchanged and green**: §9's acceptance check |
| `generate-market-items` / `validate:market-items` | crafting-family rows are absent from `TRADE_RULES`. `VAULT_ELIGIBLE_ITEM_IDS` is unchanged. |
| `wiki.content.spec.ts` | every material and tool is in exactly one table |
| e2e, **none new** | a crafting e2e would only read a store. The dialog's input is the shared cursor-list and tab-strip seams, which their own specs cover (CLAUDE.md "a browser test has to need a browser"). If a layout fact is needed, it goes into `ui-scale-probe.spec.ts`. |

`combat-replay.golden.spec.ts` and `floor-purity.spec.ts` must stay green
**with no re-pin**. That is the proof that the haul stayed off the floor.

---

## §12 Tickets

| # | Ticket | Touches | Depends on |
|---|---|---|---|
| CR-1 | **Categories.** `material` and `tool`. The §1.3 sites. The Watering Can → `tool`. The generator filter (§1.4). `EXCLUDED_REWARD_CATEGORIES` (§9). The green counter's 0-Poké sell fix. The wiki table. | `item-registry.ts`, `dungeon-item-types.ts`, `storage-dialog`, `kecleon-shop*`, `wiki.content.ts`, `scripts/generate-market-items.ts`, superproject `libs/pmd-shared/pmd-contracts/src/board-rewards.ts` | — |
| CR-2 | **Save + service.** `pmdTownRecords` v7, `crafting`, `craftingRecordOf`, `CraftingService` (`known`, `learn`, `learnStarterSet`, `craft`). Storage-first base items (§1.5, built as pool order, not `GrantRequest.prefer`). | `database.schema.ts`, `database.service.ts`, fixture, `features/town/services/`, `item-grant.service.ts` | CR-1 |
| CR-3 | **Recipes + stations.** `craft-recipes.config.ts`, the material, tool and crafted-furniture rows (placeholders), `FurnitureDef.station`, the `craft` verb + `HOME_INTERACT` row, the `PlotScene` dispatch, `BALANCE.crafting`, the economy spec. | `shared/config/craft-recipes.config.ts`, `furniture-registry.ts`, `home-interact.ts`, `plot.scene.ts`, `balance.config.ts` | CR-1, CR-2 |
| CR-4 | **Crafting dialog** (§8) + `story.crafting.*` in en/es/ja | `features/town/ui/dialog/crafting-dialog/`, `public/i18n/*.json` | CR-3 |
| CR-5 | **Workshop shelf** (§2.3) | `shop.config.ts`, `kecleon-shop-dialog` | CR-2, CR-3 |
| CR-6 | **Biome haul** (§2.1) + the results-dialog line | `shared/lib/material-haul/material-haul.ts`, `BALANCE.crafting.haul` (`balance.config.ts`), `dungeon.scene.ts` clear branch, `expedition-results-dialog` | CR-2, CR-3 |
| CR-7 | **Pond material junk** (§2.2) | `fishing.config.ts`, `fishing-roll.ts`, `fishing.service.ts`, `balance.config.ts` | CR-1, CR-2 |
| CR-8 | **Recipe prize kind** on the yard and pond walls (§3.3) | `yard-prizes.ts`, `yard-prize.service.ts`, `fishing.config.ts`, pond overlay | CR-2, CR-3 |
| CR-9 | **Art** (§10), in doc 42 batches, reconciled against #1438 first | CDN `objects/`, `item/`, the accessory sheets; registry rows lose `placeholder` | CR-3 |

CR-6, CR-7 and CR-8 are independent of each other once CR-3 lands. CR-1 is
the only ticket that touches the superproject. Its pmd-contracts edit is the
no-op constant in §9. The regenerated market table follows at the next
pointer bump, as usual.

---

## §13 Questions for the owner — ANSWERED 2026-10-04 (Q2 reversed 2026-10-05)

**Owner, 2026-10-04:** "materials should not be tradeable on the market, but
players can trade between each other in a session. crafting should not gate."

- **Q1: no market, yes player-to-player.** Materials, tools and crafted-only
  pieces stay off the Post Vault market and Kecleon Imports: §1.4's generator
  filter is permanent, not a v1 holding position. Players CAN hand materials
  to each other inside a live session (party / world room). No such trade
  exists today (the dungeon's thrown gift is the nearest relative), so it is
  a separate feature with its own plan: a P2P offer/accept exchange with
  validated payloads (`parse*`), exactly-once delivery and no duplication on
  disconnect. Crafting v1 ships without it; the bag rows must not assume
  materials are untradeable. **That plan is [doc 54](54-player-trade.md)**
  (#1467). Its `TRADE_CATEGORY_RULES` is a `Record<ItemCategoryId, …>`, so
  whichever of CR-1 and TR-1 lands second adds the rows `material: 'yes'`
  and `tool: 'owner'` (doc 54 §11.1). TR-1 landed second (2026-10-05) and
  added `material: 'yes'`, `tool: 'never'` — the owner had by then ruled
  tools untradeable (doc 54 §10 Q1).
- **Q2: ~~no gating.~~ REVERSED 2026-10-05: crafting gates.** The owner,
  2026-10-05: "I don't like how most craftables can be purchased. The
  crafting table sure, but others should be gated behind their recipes
  more. You can sell them, but not buy them typically." As built:
  - **One rule.** `isCraftGated` (`shop.config.ts`) is true for every
    furniture or wardrobe piece a `CRAFT_RECIPES` row makes, except a
    station. The Wares daily roll (`dailyShopStock`) and the Wardrobe shelf
    skip a gated piece, so a new recipe takes its piece off the counter with
    no row edited. The rows keep their `shopWeight` and `source`: a zeroed
    weight would also move `FLOOR_LOOT_POOL` for the two `floorLoot` pieces
    (it falls back to `shopWeight`), and moving a `source` to `craft` would
    drop the piece from the generated market table and reshuffle the Import
    stall.
  - **What left the counter:** the eighteen Wares pieces that had a second
    route (`banner`, `bed`, `bookshelf`, `candle`, `chair_soft`, `clock`,
    `cushion`, `flowerbed`, `lamp`, `mailbox`, `painting_large`,
    `painting_small`, `plant_leafy`, `plant_tall`, `rug_round`, `vase`,
    `well`, `window`). The crafted-only pieces and wardrobe pieces were
    never sold. Every recipe among them is a scroll on the workshop
    rotation, at a station the shelf sells, with tools the shelf sells or a
    recipe makes (`shop.config.spec.ts`, "leaves no gated piece
    unobtainable"). Tools and refined materials are crafting stock, not
    pieces, and are not gated.
  - **Stations stay buyable**, all six now (§2.3): the five a recipe also
    makes joined the Crafting Table on the workshop shelf.
  - **Selling is unchanged.** An owned piece sells back at the Wares counter
    at its band's price, and nothing a player owns is touched.
  - **Not gated:** `candle` and `cushion` are still `floorLoot`, so a floor
    can drop one and the Secret Bazaar can trade one back; neither is a
    buy. Kecleon Imports (api-time) can still stock any vault-eligible
    piece, these eighteen included, and the Post Vault still lists them
    between players: taking them off is a market-table regeneration and an
    api-time contract change, so it is a separate ticket.
  - **The roll stays full.** `BALANCE.wareStockSize` is unchanged; the spec
    holds the remaining weighted catalog to at least three full rolls
    (`3 × wareStockSize.max`) and a rank-20 roll to exactly `max`.

The original questions are kept below for the record.

### The questions as asked


(Answered above.) The generator filter (§1.4) keeps materials off the
market, and no Wares row changes.

**Q1. Can materials be traded on the market and sold at Kecleon Imports?**
The same question covers tools and crafted-only furniture, which §1.4's
filter also holds back.

- *Yes:* materials become Post Vault goods. The Import stall can stock wood
  and scrolls' outputs, and rare materials (`stardust`, `crystal_shard`)
  become a reason to trade. The cost:
  - the Import stall reshuffles for every future day;
  - the market table regenerates with ~40 rows;
  - api-time's `market-contracts.spec` sees new eligible rows;
  - crafted-only pieces stop being crafted-only.
- *No:* crafting stays a personal loop. Materials sell back only to the green
  counter, at material prices.
- **Recommendation: no for v1.** Watch how the haul economy plays first.
  Saying yes later is one deleted filter line plus a regeneration.

**Q2. Should crafting gate any item the Wares counter sells today?** That
would make an existing piece craft-only, or add recipes for pieces you can
already buy.

- *Yes:* crafting becomes the route to part of the existing catalog, which
  is closer to Animal Crossing.
- *No:* everything buyable stays buyable. Recipes make only the new
  crafted-only pieces (§10), and no recipe competes with a Wares price.
- **Recommendation: no.** Taking something off the shelf that players can buy
  today is a regression for them. Recipes for buyable pieces would also need
  a third economy invariant, so that a recipe never undercuts its own Wares
  price.

---

## §14 Found here, not in the request

1. **The boss drop already rolls `gameplayRng` at run end.**
   `bossDropItem(this.run.dl(), gameplayRng())` (`dungeon.scene.ts:4861`)
   draws from the stream after the boss floor's last turn. The drop therefore
   depends on how many draws that floor used, not on the run seed alone. The
   code accepts this because "drops are per-player local, no MP determinism
   requirement" (`rank-engine.ts:88-93`). The haul (§2.1) is designed not to
   repeat this. A follow-up could reseed the boss drop with
   `hashString('boss:' + id + ':' + runSeed)`. It is not part of this
   feature.
2. **Two comments say town records do not sync, and they do.**
   `sync.service.ts:193-200` says "`pmdTownRecords` is deliberately NOT in the
   blob yet", and `database.schema.ts:760-763` says "NOT in the pmd-contracts
   save blob yet". Both are contradicted by `sync.service.ts:191, 210` and
   `save-schema.ts:233`. CR-2 should correct them while it is in those files.
3. **The green counter buys the Watering Can back for 0 Poké**
   (`kecleon-shop-dialog.component.ts:1571-1579`, `sellPrice: 0`). CR-1 fixes
   it (§1.3).
4. **Doc 42's placeholder count is stale.** `42-art-backlog.md:8` says "44
   stand-ins — 39 furniture rows". The registry has two `placeholder(` rows
   today (`rug_long`, `furniture-registry.ts:1241`; `floor_tiles`, `:1486`).
   #609 drew thirty of them. CR-9 should not use doc 42's counts as its
   baseline.
5. **`team-log-dialog.component.ts:44` says "eight entries"** for
   `TOWN_FEATURES`, which has seven rows (`town-features.ts:95`). This is
   unrelated to crafting. It is noted because the sweep passed it.
6. **The results dialog is English-literal**
   (`expedition-results-dialog.component.ts:85-120`). CR-6's new line is
   keyed. Keying the rest of the dialog is its own ticket.

---

## §15 v2 (2026-11-18): a fuller book on a sturdier bench

_Owner request (2026-11-18): make crafting "much more robust": cosmetics,
power-ups (nothing rare), statues, base decorations, and anything else from
the Mystery Dungeon series. This section says what changed. The sections
above still hold except where it says so._

**The bench.**

- **Filter by what you make.** The station tabs stay. Under them, one ngx-ui
  radio row filters the list: All, Furniture, Statues, Wardrobe, Power-ups,
  Tools, Materials (only the ones that station makes). The category is
  derived from the output (`craftCategory`, `shared/lib/craft-resolver/
  craft-catalog.ts`), so no recipe row names one. Tools also holds the
  stations and the Tool Rack. A radio row, not a second tab strip: the
  shoulders already switch station, and the dialog walk steps over a radio
  row in one press.
- **Craft several at once.** A - / + amount picker on every known item or
  furniture recipe. Its top is `craftCountLimit`: what the inputs cover, one
  full stack of the output, and the room `grantDestination` finds in the bag
  and storage. One craft is always offered, because an output with no room
  is owed, never lost; the note under the picker says so. A batch is ONE
  `spendItems` write and ONE owed ledger row of `count × output.qty`
  (`CraftOptions.count`), so it lands whole or not at all. A Wardrobe piece
  is made once.
- **Say where a short ingredient comes from.** Under a short input or a
  missing tool: the station that makes it, the haul biomes, the pond, the
  Workshop shelf at Sudowoodo Wares, Sudowoodo Wares itself for a watering
  can, Kecleon's counter, dungeon floors (`materialSources`).
  The haul is said as kinds of place, never as dungeon names (owner
  2026-12-23). Since then "craft it under ..." is a button that goes to that
  recipe.
- **Undiscovered recipes are silhouettes.** The row says only what kind of
  thing it makes ("Undiscovered statue"), the art is a dark shape, and the
  detail names the shelf and the biomes whose clears can teach the scroll.
  Its materials are still listed.
- **Kept:** the output is owed before the inputs leave (§3.4), the union
  merge of known recipes across devices (#1487), and the cursor list with
  one control per row.

**The book.** 134 recipes, 126 learned from scrolls, every station with at
least six and two kinds of thing:

| Station | Its trade, with v2's additions |
|---|---|
| Crafting Table | woodwork and guild gear: the sign, the mission board, a treasure chest, a Kecleon crate, berry baskets, a scarecrow, an explorer's map and globe, the four plain seeds, Gravelerocks and Geo Pebbles, the flower crown |
| Anvil | metal: Iron Thorns, Silver Spikes, a lantern post, fireplace tools, a wind chime, a compass, the bell collar and clover pin |
| Spinning Wheel | yarn and knits: string from plant fiber, a beanie, a striped scarf, a flower lei, a kite |
| Loom | woven cloth: the guild tapestry, a picnic blanket, a long rug, the red scarf |
| Sewing Machine | soft things: the eight starter plush and a plush toy, an explorer's bag, bandanas, a leaf hat, a pith helmet, a feather pin |
| Potter's Wheel | clay, stone and glass: the three guild and dungeon statues, crystals, a sandcastle, a gravestone, a daruma, Wonder and Switch tiles, a bird bath, a guild block, six plain orbs, goggles and round glasses |

- **Power-ups turn the first invariant round.** A power-up's inputs SELL
  for at least what the shop asks for the output (`craft-recipes.config.
  spec.ts`, "prices every power-up"), so a crafted orb never beats the
  counter's and crafting then selling always loses. They are the reason to
  spend a crystal haul, never a way to make Poké.
- **Never craftable** (`NEVER_CRAFTABLE_ITEMS` and `isNeverCraftable`):
  Reviver and Max Reviver Seeds, Joy, Golden, Life and Doom Seeds, Protein,
  Iron, Calcium, Zinc, Max Elixir, the special Gummis and every Gummi, the
  rank-up orbs (Wonder, Luminous, All-Mach), the Link Box, the Key, every
  Golden item, every held item, TM, deposit box, evolution item and mega
  stone. A spec also sweeps every first-clear and rank-up reward. There is
  no premium currency in the game, so that clause of the request has
  nothing to exclude; prize-wall and pond pieces stay earned (§13 Q2).
- **A recipe still gates its piece** (§13 Q2): 42 more Wares pieces and 14
  Wardrobe-shelf pieces left their counters for their recipes. Each of the 14
  now names its recipe in `earnedBy` (`craft:<id>`), so the wardrobe says
  which station makes it.
- The shelf's scroll count (`BALANCE.crafting.workshopScrolls` then,
  `WARES_CONFIG.scrollsPerDay` in pmd-contracts' `wares.ts` since api-time
  rolls the Wares stock) stayed 5 here, so a shelf cycle was about forty
  days with the art order wired. Eight was tried and overflowed the Workshop
  shelf's first page of twelve cells, so raising it waited on that shelf
  paging. The shelf has paged its tiles since 2026-11-20, and the count is 8
  since 2026-12-21 (§2.3). Haul discovery (§2.1) still teaches themed
  scrolls on clears.

**New art** for statues, decorations, cosmetics and power-ups was ordered in
`docs/art/orders/2026-11-18-crafting-art-order.md` and is now wired: 51 craft-only
furniture rows (its 33 pieces, the sixteen starter tents, the juice press and
the signal tile), stone, paper and dye, eight power-ups, ten Wardrobe looks and
72 recipes, 206 in all and 198 from scrolls. Stone is a haul find in
rock, cave, mountain and ruin dungeons.

**Story and rank recipes (2026-12-21).** Ten of the order's recipes were
scrolls until their learn sources existed. Each now has `learn: 'story'` or
`'rank'` and a `taughtBy` gate (`shared/lib/progression-gate/gate.ts`), so the
haul never drops one and the Workshop never sells one:

| Recipe | Taught by |
|---|---|
| Guild badge | `act1.guild-induction` |
| Manaphy statue | `square.pond`, the scene where Manaphy opens the pond (it has no beat of its own) |
| Lugia statue | `act1.lugia` |
| Groudon statue | `act2.groudon` |
| Jirachi statue | `act2.jirachi-day-7`, the last day of its week |
| Bronze, Silver, Gold and Diamond trophies | rank tiers 2, 3, 4 and 5 |
| Master trophy | rank tier 9 |

- `CraftingService.learnTaught()` reads the profile, asks `recipesTaughtBy`
  (`shared/lib/craft-resolver/craft-teaching.ts`) and unions the answer into
  `crafting.known`. The crafting dialog calls it each time it opens, so a save
  that passed a beat or a rank before this gets its recipes there.
- The rank read is the highest tier ever held (`highestTierReached`: today's
  tier, or a higher `rank-paid:<tier>` flag), so a Kecleon theft takes no
  recipe back.
- A recipe learned from a scroll before this stays known: `known` only grows.
- **Said when learned (2026-12-22).** A first-time rank's ceremony adds a
  line ("📜 New recipe: Bronze Trophy", `MissionPayoutService.showRankUps`).
  Everything else is one screen notice in the square ("📜 Learned: …",
  `TaughtRecipesNoticeService`), asked after the owed grants are placed and
  again after the entry's story beat. That covers a beat, a rank reached with
  no ceremony (a first clear's points) and a save already past either. While
  another notice is up nothing is learned there, so the recipes are named on
  the next call. The crafting dialog still learns in silence, for a player who
  opens it first: its list shows the recipe.
- An undiscovered rank recipe names its rank. A story one says only that it is
  learned as the story goes on, so the silhouette gives nothing away.

**The old furniture's recipes are gone (2027-01-01, doc 22 §5.2a).** 148 of
them, the four statues and the five trophies of the table above among them. So
the Guild badge is the one recipe the story teaches, no rank teaches any, and
the `'rank'` learn source, its ceremony line and its lock text went with them.
What is left makes materials, tools, clothes, everyday items, garden beds, two
floor tiles and the art packs' pieces. A scroll for an old recipe that was
learned and paid for is still counted by the conversion (`OLD_SCROLLS`).


---

## §16 Open items

What the v1 plan and the v2 book leave undone. Of §12's tickets, every one
but CR-8 landed (see the provenance note).

- none (proposed as a fleet ticket by job 10667) CR-8, the `'recipe'` prize
  kind on the Play Yard and pond walls (§3.3, §12): it was never built (doc 58
  §5 and §8 item 3 say so too; no `'recipe'` kind exists in
  `yard-prizes.ts` or `fishing.config.ts`).
- none (done 2026-12-21 by fleet job 11031) A `story` and a `rank`
  recipe learn source (§15): the Lugia, Jirachi, Manaphy and Groudon statues
  and the guild badge are learned from story beats, and the five rank
  trophies at rank-ups (`docs/art/orders/2026-11-18-crafting-art-order.md`
  rows 9 to 19 and 43).
- none (done 2026-12-21 by fleet job 11029) Page the Kecleon workshop
  shelf, then raise the daily scroll count above 5 (§15: eight overflowed
  the shelf's first page of twelve cells). The shelf has paged its tiles
  since 2026-11-20, and `WARES_CONFIG.scrollsPerDay` (pmd-contracts'
  `wares.ts`) is 8; players see 8 once api-time pins that pmd-shared.
- none (proposed as a fleet ticket by job 10667) Take the craft-gated pieces
  off Kecleon Imports (§13 Q2): the owner's 2026-10-05 ruling took them off
  the Wares counter, but Imports can still stock them; the doc calls it a
  market-table regeneration plus an api-time contract change.
- none (idea, needs its own design; not approved) Gardening and tree
  harvest: a harvestable object, a regrowth clock and an axe verb (§2.4).
- none (held by §2.4 until the v1 economy has been played; not approved)
  Breaking furniture down for a share of its inputs (§2.4).
- none (a finding outside this feature, not approved) Reseed the boss drop
  from `hashString('boss:' + id + ':' + runSeed)` instead of `gameplayRng`
  (§14.1).
