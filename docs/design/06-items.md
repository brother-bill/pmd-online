# 06 — Items

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

Today: 11 hard-coded items in `shared/types/dungeon-item-types.ts` with
effects in `turn-system/item-use-handler.ts`. Target: a data-driven registry
covering the classic PMD item families, all working and animating, feeding
the shop (doc 08), rewards (docs 04/05), and boss/recruit modifiers (doc 03).

## §1 Item registry

New file: `shared/config/item-registry.ts` (splits into per-category files if
it grows past ~600 lines). Every item:

```ts
export interface ItemDef {
  id: string;
  category: 'food' | 'berry' | 'seed' | 'orb' | 'drink' | 'held' | 'tm' | 'throwable';
  // 'money' (Poké floor pickup) waits on a coin texture reaching the CDN;
  // 'key' is post-launch.
  texture: string;               // CDN item/{texture}.png
  buyPrice: number; sellPrice: number;
  effect: ItemEffect;            // discriminated union, executed by item-use-handler
  throwable?: { pierce?: boolean; damage?: number; applyEffectOnHit?: boolean }; // arc is the default; pierce = whole-line spikes
  shopWeight: number;            // 0 = never in Kecleon stock; may be fractional (a rare row)
  stallWeight?: number;          // weight on a dungeon stall when it differs from shopWeight
  maxPerStock?: number;          // most copies one stock lists (1 for every passive held item)
  floorLoot?: boolean;           // appears in dungeon floor loot pools (replaces minDL gating)
  particle?: string;             // particle/manifest.json base name played on use (orbs)
}
```

## §2 Launch item set (~60 items)

| Category | Items |
|---|---|
| Food | Apple, Big Apple, Grimy Food (belly + status risk: poison, sleep or muzzled), Gummis: 18 type Gummis, the Wonder Gummi (+15 IQ) and Nectar (+10 IQ), each raising IQ and, eaten in a dungeon, restoring 20 belly (`GUMMI_DUNGEON_BELLY`). The Rainbow Gummi is a Gummi of every type (`allTypes`): any eater gets its own type's +5 IQ, and eaten in a dungeon it restores its own 30 belly (`belly`) |
| Berries | Oran, Sitrus, Pecha (cure poison and bad poison), Cheri (cure paralysis), Chesto (cure sleep and yawning), Rawst (cure burn), Aspear (cure freeze) — cures land with doc 07's status system |
| Seeds | Reviver (auto-revive, consumed — checked before faint), Blast, Sleep, Stun, Warp, Heal, Doom (level −1, classic trap loot), Joy (level +1, rare) |
| Drinks | Elixir, Max Elixir (exist), Protein/Iron/Calcium/Zinc (+1 permanent stat, rare) |
| Orbs (room/floor scope) | Escape (exists), Petrify (exists), Luminous (reveal map), All-Mach (the whole team at double travel speed for `BALANCE.travelSpeedBoostTurns` turns), Foe-Hold, Totter (confuse room), Warp (warp foes), Cleanse (unstick, shipped with doc 30 §1.4), Rescue-signal (MP flare, doc 10) |
| Held | Power Band (+atk), Special Band (+spatk), Defense Scarf, Zinc Band, Pecha Scarf (immune poison and bad poison), Sleepless (shipped as the Insomniscope: immune sleep and yawning), **Friend Bow** (+10% recruit), Joy Ribbon (XP on hit taken), **X-Ray Specs** (§3.7), **Farsight Specs** (§3.8) |

_Corrected 2026-12-03 (item effects audit, #5448): the Food, Berries, Orbs and
Held rows above now say what the registry ships. The table was the launch
plan and named the first version of each row._
| TMs | Single-use, teach compatible move (learnset check via `@pkmn/dex`); launch with ~10 classics (Dig, Thunderbolt, Ice Beam…) |
| Throwables | Gravelerock (stack, 10 dmg arc), Iron Thorn (pierce line), Silver Spike |
| Money/keys | Poké (floor pickup → wallet), Key (locked chambers — later) |

_Added 2026-12-04 (#5509, EoS parity): every berry, seed and drink eaten from
the bag also restores `BALANCE.eatenItemBelly` (5) belly, Explorers of Sky's
"Fullness: +5" (sources in that row's docstring). The rule is
`fillsBellyWhenEaten` (`item-registry.ts`): not an item whose effect is
already `heal-belly` (Dream Juice), not the Reviver Seeds, not food. It is
applied once per bag use in `ItemUseHandler.useItem` (before the send on a
party floor's host-resolved branch, since the belly is the owner's), never
in `execute`, so Nature Gifter's shares and Item Master's held-item eats add
nothing. A thrown item fills nobody. The team has one belly, so a berry fed
to a partner fills it, as an Apple does. The Gummi's 20 is
`BALANCE.gummiDungeonBelly` now._

## §3 Mechanics to build

1. **Bag limit** — inventory store gains a cap from team rank (16→56, doc 04).
   Full bag → step-over prompt (swap/leave), classic behavior.
2. **Throwing** — new `ThrowHandler` in the turn system (corrected
   2026-10-12: no `ThrowHandler` was built. Throwing is
   `ItemUseHandler.throwItem`, `turn-system/item-use-handler.ts:451`, with
   the flight and its targets from `itemThrowPath`, `item-throw-path.ts:11`;
   on a host-combat floor a throw that reaches a host-owned body goes
   through `throwViaHost` / `resolveHostThrow`, `item-use-handler.ts:661`/`:700`,
   doc 55 ticket 8): arc items
   (Gravelerock, seeds) fly to first entity within 10 tiles; piercing thorns
   travel the line. Thrown seeds apply their *eat* effect to the target
   (Sleep Seed → sleeps the enemy) — this is the PMD-critical interaction
   and already half-exists for Sleep Seed.
   **Catching (owner, 2026-09-25).** An item a throw does nothing with — no
   `throwable.damage`, no `applyEffectOnHit`: Apples, Gummis, orbs, TMs,
   held items — is CAUGHT by the first teammate it reaches, never eaten on
   hit (`isCatchableThrow`; `heal-belly` is not a supportive throw effect).
   A local ally shares the bag, so nothing is spent. A remote teammate's bag
   is on their client: the item leaves the thrower's bag once and lands as a
   floor item at their feet, the `dropItem` naming them as `catcher`, and
   their client picks it up through the ordinary pickup — one ordered drop,
   one host claim (doc 10 §2), so no retry or race puts it in two bags. A
   full bag, a KO or a catcher who left leaves it on the floor for anyone.
   Ammunition and on-hit berries/seeds keep their hit semantics: rocks
   bounce off teammates, supportive berries go off on them via
   `itemHitPeer`, and enemies never catch.
3. **Orb effects** — room/floor scope resolution reusing `range-resolver.ts`
   `room`/`floor` ranges.
4. **Reviver Seed** — intercept in the faint path before defeat handling
   (corrected 2026-12-03: it lives in `turn-engine.ts`, not
   `combat-resolver.ts`. The leader's faint spends a bag seed at once,
   `TurnEngine.tryReviverIntercept`; an ally's faint asks first, in
   `defeatEntity`; an ally with Item Master uses its own held seed,
   `reviveFromHeldSeed`. Each gives full HP and clears every status, and
   then half PP from a Reviver Seed or all PP from a Max Reviver Seed. A
   party teammate is stood up by the floor host at half HP and half PP from
   either seed, doc 10 §5).
   **Belly (2026-12-04, #5509):** a seed that revives the LEADER fills the
   team's Belly to max, as Explorers of Sky does (its `ApplyDamage` sets
   `belly = max_belly` on the revive, pret/pmd-sky
   `src/overlay_29_02308FBC.c`). That covers the leader's own bag seed
   (`tryReviverIntercept`) and a teammate's seed on a downed party player
   (`reviveDownedPlayer(hp, { refillBelly: true })` from
   `DungeonScene.handleCoopRevive`). Before, a leader who starved stood up
   at full HP on an empty Belly and starved again on the next turn. Waking
   on a new floor spends no seed and refills nothing, and an ally's revive
   (the prompt, or Item Master's held seed) leaves the team's Belly alone:
   allies have none of their own here, where EoS gives each member one.
5. **Held items** — `held` slot on party members; hooks: damage calc
   modifiers (bands/scarves feed `calculatePMDDamage` extras), status
   immunity checks (doc 07), recruit bonus (doc 03).
6. **Animations** — throw arc tween (Phaser), orb room-flash particle (665
   particle effects available — map each orb to one in the registry), item
   sparkle on floor (exists), eat/drink bounce + message.

## §3.7 X-Ray Specs — the minimap is a rule, not a redraw

`xray_specs`, `Specs_Red.None`, 2,400 / 700, `shopWeight: 1`, held.

**What it reveals: items and Pokémon. Not stairs, not traps.**

The source game is the argument for the first half and the second half is
ours:

- **Items — yes.** Both the owner's ask ("X-Ray specs to see items on
  minimap") and the source game, whose text across Rescue Team and the
  Explorers line is "see the location of items and Pokémon on the map".
- **Pokémon — yes**, same sentence. On our minimap that means enemies:
  allies are drawn unconditionally already (you are not discovering where
  your own party is), so the reveal is the red dots and only those.
- **Traps — no.** Those are **Goggle Specs** in the source game, a separate
  item. Folding trap sight into this pair would spend a design slot the
  catalog pass still needs and make the strongest held item in the game
  strictly stronger for no reason.
- **Stairs — no, and this one is ours rather than PMD's.** The hidden
  staircase (doc 30 §1.3) only enters `minimapStairs` once the player has
  actually seen it. A held item that hands it over turns that rule into
  something no player can ever observe. The ordinary staircase is found by
  walking, which is the floor's whole shape of play.

**Shape of the implementation.** One exported rule,
`minimapRevealsFor(heldItemId)` in `item-registry.ts`, returning the marker
families this holder sees through unexplored ground
(`MinimapReveal = 'items' | 'foes'`). The minimap asks it once per render and
threads the answer into a single visibility predicate,
`shows(kind, x, y)`, which every marker family goes through. There is no
`if (hasXray)` anywhere in the drawing code, and no second drawing pass.

A revealed marker is drawn **identically** to a walked-to one. That is
deliberate: a new color for "revealed" would encode a state in color alone
(1.4.1), and the honest signal is that the map simply shows more. The state
itself — the Specs are on — is stated in **text** beside the map
(`story.dungeon.specs.xray-active`, `role="status"`), because a canvas has no
accessible content and "more dots than before" is not something a player can
perceive as a change.

Walls are NOT routed through the predicate. The drawn shape of the floor is
the map itself; revealing that is a Luminous Orb's job.

`BALANCE.xrayRevealRadiusTiles` bounds the reveal (chebyshev, from the
leader). It ships `null` — the whole floor, as PMD does it — and exists so
the strongest possible answer can be walked back without new code.

**Multiplayer**: client-local by construction. It reads one snapshot field
and changes only what this client paints; nothing is rolled, sent or shared,
so there is nothing for a peer to disagree with.

## §3.8 Farsight Specs — and the removal of free zoom

`farsight_specs`, `Specs_Yellow.None`, 12,000 / 1,200, `shopWeight: 0.35`,
`stallWeight: 0.05`, `maxPerStock: 1`, held.

**Priced as a long-term goal** (owner playtest 2026-11-29: 1,500 for one,
and three on the counter at once, was bad for the economy). The median clear
pays 493 Poké in Act 1 and 2,505 in Act 2, so the pair is 12 to 16 clears at
the end of Act 1 and about 5 in Act 2. It sells back at 10%. The green
counter shows it on about 1% of restocks (was 2.9%), a dungeon stall on 0.12%
(was 2.3%), and no stock lists more than one pair. The reasoning and the
measurements sit in the comment beside the row in `item-registry.ts`.
**Original to this game — there is no PMD item behind it.**

Until 2026-09-20 every player could zoom the dungeon camera freely with the
mouse wheel or a two-finger pinch, between 1x and 10x. Pulling out to 1x
turns a corridor crawl into a top-down map and removes the tension the
dungeon is built on, so the owner asked for the ability to become an item.

**What a player without the Specs loses.** The wheel and the pinch stop
changing anything; the dungeon camera is pinned at `BALANCE.dungeonZoom.base`
(5x, the zoom every run already started at) for the whole run. Nothing else
changes — the minimap, the HUD and the town/district/club cameras are
untouched, and this is the dungeon only.

**Both items are shop-only.** Neither is in `FLOOR_LOOT_POOL`, because that
array is indexed by a seeded draw: adding a row silently re-rolls every
existing floor seed in the game. Whether the Specs should also drop is the
catalog pass's call, made deliberately rather than as a side effect.

### The switch

`BALANCE.dungeonZoomRequiresSpecs` (ships `true`). It is read in exactly one
place — `canZoomDungeon(heldItemId)` in `item-registry.ts` — and every zoom
route in the dungeon asks that one predicate. Flipping it to `false` restores
the pre-2026-09-20 behavior exactly: everyone zooms, and the Specs grant
something already free rather than something broken.

### Every route the gate covers

| Route | Where | Behavior when locked |
|---|---|---|
| Mouse wheel | `dungeon.scene.ts` `input.on('wheel')` | refused, banner |
| Two-finger pinch (touch) | the scene's per-frame `update` listener | refused, banner |
| Item leaves the leader mid-floor | same `update` listener | camera pinned back to `base` |

There is no keyboard or gamepad zoom in the dungeon to gate — the hub's
`+`/`-` keys, the districts' fixed zoom and the club's hold-to-zoom are
town/overworld surfaces and are deliberately untouched.

The third row is not a nicety: the Specs can leave the leader's hand mid-run
(given to an ally, swapped in the ground menu, carried off by a leader
switch), and a view that stayed pulled out after the item went is the gate
leaking.

### Saying no out loud

A refused zoom prints `story.dungeon.specs.zoom-locked` through the HUD's
floor banner (`role="status"`, i18n-keyed in en/es/ja) and names the item
that would have worked. An input silently dropped is indistinguishable from
a bug, and this one takes away something players had — see doc 29 §3.2 on
why a dead control has to say why. Throttled by
`BALANCE.dungeonZoomRefusalCooldownMs`, because a wheel arrives in bursts and
a pinch fires every frame.

## §3.9 The catalog pass (2026-09-20)

The owner's ask was "all the items" from Serebii's Explorers of Sky list, as
dungeon drops, rewards and quest payouts. This pass added **42 rows** and
**five new effect families**; what it deliberately did NOT add is the second
half of this section, because an item that exists and does nothing is worse
than one that is absent — the player can hold it.

### Floor loot is in scope, and the re-roll was accepted

`FLOOR_LOOT_POOL` is `Object.values(ITEM_REGISTRY).filter(floorLoot)`
flat-mapped by weight, and `dungeon-state.ts` indexes it with a SEEDED draw:

```ts
FLOOR_LOOT_POOL[Math.floor(gameplayRng() * FLOOR_LOOT_POOL.length)]
```

So adding a row changes the array's length *and* its index mapping, and
**every existing floor seed in the game draws different items**. The owner
made that call knowingly: the new consumables carry `floorLoot`, because a
catalog you can only buy is a shop and not a dungeon. The two Specs stay
off it (§3.7–§3.8) — that decision was theirs to make, and they stay shop-only
so the reasoning in those sections still reads true.

No committed fixture indexes the pool, so nothing had to be re-recorded here:
`combat-replay.golden.json` is a scripted Tackle duel that never touches an
item, and `dungeon-generation.golden.spec.ts` asserts self-consistency rather
than pinned literals. The fixture that *does* move is
`daily-board.golden.json`, and it moves one step later — see below.

### What was added

| Family | Rows | The new mechanic |
|---|---|---|
| Berries | Leppa Berry | — (`restore-pp`, thrown to a teammate across a room) |
| Seeds | Totter, Violent, Vile, Quick, Life, Golden | `stat-stage`, `travel-speed` |
| Orbs | Slumber, All-Protect | room effects `sleep-foes`, `team-protect` |
| Held | Persim Band, Twist Band, Pierce Band | `held.thrownPierce` |
| Throwables | Geo Pebble, Golden Thorn | — (the two ENDS of the ammo ladder) |
| TMs | 28 more, 38 in total | — (generated from `TM_LIST`; the disc color is now the damage class) |

`stat-stage` uses `CombatResolver.applyStatStageDeltas`, so an item moves a
stage exactly the way a move does — same 0–20 clamp, same log lines, same
arrows. Speed is deliberately not reachable that way: PMD speed is a travel
LEVEL, not a stage, which is why the Quick Seed is its own effect kind.

`stat-stage` aimed at an ENEMY is refused on a multiplayer puppet, with a
line in the log, for the same reason `warp` is: enemy stats are
host-authoritative, so a puppet-side drop would be reconciled away while the
host's AI kept hitting at full strength.

### What was left out, and why

- **Goggle Specs** (traps on the minimap). The minimap has no trap marker
  family at all — no store field, no emitter, no draw — so this is a
  minimap feature wearing an item's name, not an item.
- **Blinker Seed, Silence/Blinder Orbs.** No blind or move-seal status
  exists (doc 07's set is closed), so there is nothing to apply.
  (Corrected 2026-12-03: the Blinker Seed and its cure, the Eyedrop Seed,
  shipped with doc 30 §1.1's `blinker` status. The two orbs are still out.)
- **Pure Seed, Rollcall Orb.** Both warp *to a named place* (the stairs, the
  leader); `context.warpEntity` only warps to a random walkable tile.
- **Trapbust / Trawl / Mug / Scanner Orbs.** The handler's `dungeonState`
  hook can read one tile's item and write one tile's item; none of these can
  be honored with that.
- **Weather orbs.** `TurnEngineContext` exposes `getWeather()` and no setter.
- **Huge Apple, Golden Apple.** Max belly is 100 and the Big Apple already
  restores 100, so both would be an existing item at a higher price.
  (Corrected 2026-12-03: max belly is 100 only by default now. The leader's
  Survivalist raises it ×1.1, a well-rested night adds
  `BALANCE.home.restedMaxBellyBonus` and a café meal up to
  `BALANCE.cafeMeal.maxBellyBonus.max`, all set at floor entry by
  `TurnEngine`.) The
  permanent max-belly raise that would make the Golden Apple distinct fights
  with `setMaxBelly`, which the Survivalist IQ skill recomputes on every
  leader swap.
- **Treasure boxes** (Deluxe/Gorgeous). They need a bag category of their
  own, and the wiki's catalog assertion requires every non-furniture item
  to sit in exactly one of its five tables — so a `box` category is a wiki
  change, not an item change. Explorers' boxes are also an appraisal-station
  feature, and there is no Xatu here. (Corrected 2026-12-03: deposit boxes
  shipped with doc 30 G9, the `box` category, and Xatu in the square opens
  them.)
- **Cacnea Spike, Corsola Twig, Gold Fang, Stick.** Pure re-tiers of the
  three throwables that already exist. Breadth of effects beat breadth of
  rocks; the two ENDS of the ladder were added instead. (Corrected
  2026-12-03: the Stick, Corsola Twig and Cacnea Spike were added later, as
  shop-only throwables. The Gold Fang is still out.)
- **Heal Ribbon, Stamina Band, No-Stick Cap, Mobile Scarf, Detect Band.**
  Each needs a hook in a file this pass does not own (the turn engine's
  regen tick, the belly tick, the sticky-trap handler, per-entity
  walkability, the damage calculator's evasion term).
- **Type-resist berries** (Occa, Passho, …). Same reason: the damage
  calculator is where a resist berry lives.
- **Wands.** Not in Explorers of Sky at all — they are a Rescue Team DX and
  PMDO feature, and the owner's list is the Sky one.

### The one fixture that moves, and when

`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` mirrors this registry into
the shared contracts package, and `libs/pmd-shared/pmd-contracts/src/board-rewards.ts` builds
`BOARD_REWARD_POOLS` from it — sorted by id and then indexed by a seeded
draw. Every consumable added here therefore enters a board reward pool the
moment that file is regenerated, which shifts `daily-board.golden.json`.
`validate:market-items` goes red until the regeneration, and the golden must
be re-recorded (`pnpm run test:goldens:update`) in the same change that
regenerates the mirror — not before, or the two disagree.

## §3.10 The Explorers of Sky TMs, and where a TM comes from (2026-12-10)

Discord (jabece5578's thread: Heat Wave, Return, Work Up and Rest asked for;
"no Rain Dance TM"), owner-approved 2026-12-10, epic #84. Three parts.

**The list.** `TM_LIST` went from 38 rows to 100: every Explorers of Sky TM
and HM the catalog pass (§3.9) lacked, on the same price ladder (1,200 a
status disc, 1,500 an attack, 2,500 a 100+ power finisher; replaced by Sky's
own prices on 2026-12-12, "Sky's prices" below), plus Heat Wave
and Work Up, which were asked for by name though Sky never sold them (Heat
Wave's TM was retired on 2026-12-12: "Heat Wave is retired", below). Left
out, each for the engine's own reason (`WITHHELD_MOVE_REASONS`): Skill Swap,
Snatch, Recycle, Stealth Rock and Sleep Talk. Cut and Vacuum-Cut are out
because the dex carries neither (re-checked 2026-12-12, in the next
subsection). Every row still passes
`item-registry-effects.spec.ts` (the engine performs it, the id is the slug,
the disc is the type's). "Ogerpon can't learn Agility" in the same thread is
the mainline learnset, not a missing TM: the TM exists, and Ogerpon's
learnset does not list the move.

**Where a disc comes from.** A TM's TIER is 1 for the status discs, 2 for
the attacks, 3 for the finishers. It was read off the counter price
(`BALANCE.tmSupply.tierPrice`) until 2026-12-12, and is stated per disc in
`TM_LIST` since (`tmTier`, "Sky's prices" below).

- *The purple Kecleon's counter*, as before: every TM is in its daily roll.
  With 129 discs on sale (Heat Wave's is retired) on a 4–6 row shelf, any one
  disc is there about one day in twenty-six.
- *Dungeons, by depth* (`shared/config/shops/tm-stall.config.ts`). On an
  expedition at DL 10 or deeper, a quarter of the floor's Kecleon stalls are
  TM stalls (`stallShare`, after the evolution stall's own roll): the purple
  brother, 2–4 discs, priced from the tier's `stallBasePrice` with the depth
  markup. Tier 1 opens at DL 10, tier 2 at 20, tier 3 at 40
  (`minDungeonLevel`). Discs are still never floor loot: one lying on a
  starter floor is a move thirty levels early.
- *Board rewards.* A TM is vault-eligible, so every new row joins a reward
  pool the moment `market-items.generated.ts` is regenerated (§3.9, "The one
  fixture that moves"). That file is in the pinned `pmd-shared` repository,
  so it moves with the pointer bump, and `daily-board.golden.json` is
  re-recorded after it.
- *Electivire's counter* (doc 30 §1.5): any TM's move, without the disc,
  for crafted materials.

### The later games' tables (2026-12-12)

The owner pasted the Explorers of Sky wiki's TM/HM table and the Super
Mystery Dungeon and Rescue Team DX TM tables after the 100-row list shipped
(#6397), and asked for the shop to match them: faithfulness is the bar, and
newer-game TMs are wanted too. `TM_LIST` was compared with all three and went
from 100 rows to 130. Prices stayed on the ladder above in that pass; the
prices were a separate owner decision, settled the same day ("Sky's prices"
below). Every new row is under 100 base power, so each is tier 1
(the four status discs: Aurora Veil, Confide, Hone Claws, Quash) or tier 2
(the rest).

**1. Explorers of Sky TMs and HMs the shop lacked.**

| Move | In the shop? | Why |
|---|---|---|
| Dive | Added | The engine performs it; the 2026-12-10 pass missed it. |
| Recycle | No | Still withheld: EoS repairs Used TMs, an item this game does not have. |
| Skill Swap | No | Still withheld: a body's ability is not on the co-op wire. |
| Sleep Talk | No | Still withheld: a sleeping Pokémon gets no turn here. |
| Stealth Rock | No | Still withheld: a floor's traps come from its seed, and a laid one has no co-op wire field. |
| Snatch | No | A Wonder Orb in Sky, not a TM; withheld anyway (move stealing is not built). |
| Cut | No | `@pkmn/dex` carries it, but flagged `Unobtainable` for generation 9, and `pmdExists` (`pmd-generations.ts`) keeps only `Past` among the nonstandard flags, so the game's dex does not have it. |
| Vacuum-Cut | No | A Mystery Dungeon move: `@pkmn/dex` has no row for it at all. |
| Wide Slash | No | A Mystery Dungeon move, likewise absent from `@pkmn/dex`. |

Each withheld move was re-checked against `WITHHELD_MOVE_REASONS` and
`isMoveImplemented` on 2026-12-12: none has gained support since 2026-12-10.
Cut, Vacuum-Cut and Wide Slash would each need move data of their own (a dex
row and an engine rule) before a disc could teach them.

**2. Sky's Wonder Orbs that the later games sell as TMs.** Sky replaced the
Hail, Sunny Day, Rain Dance, Sandstorm, Double Team and Rock Tomb TMs with
Wonder Orbs. Super Mystery Dungeon and Rescue Team DX sell all six as TMs
again, so the shop keeps them as TMs: that is faithful to the later games.

**3. Rows that appear in no Mystery Dungeon table:** Agility, Air Slash, Bug
Buzz and Heat Wave. Heat Wave was asked for by name in the Discord thread and
owner-approved on 2026-12-10; the other three predate it (the catalog pass,
§3.9). Heat Wave is retired (below). Agility, Air Slash and Bug Buzz stay on
sale for now, and are an open item. Work Up and Dazzling Gleam are in the
Rescue Team DX and Super Mystery Dungeon tables, so they are faithful.

**4. Super Mystery Dungeon and Rescue Team DX TMs the shop lacked (30).**
Twenty-nine are added. Nature Power is the one left out: it stays withheld,
because EoS picks the called move from each dungeon's own table, which this
game does not carry.

- *In both games* (20): Acrobatics, Bulldoze, Confide, Dragon Tail, Echoed
  Voice, Flame Charge, Frost Breath, Infestation, Low Sweep, Psyshock, Quash,
  Round, Scald, Sky Drop, Sludge Wave, Smack Down, Snarl, Venoshock, Volt
  Switch, Wild Charge.
- *Super Mystery Dungeon only* (5): Hone Claws, Incinerate, Power-Up Punch,
  Retaliate, Struggle Bug.
- *Rescue Team DX only* (4): Aurora Veil, Brutal Swing, Leech Life, Smart
  Strike. (Work Up, the fifth DX-only TM, was already in the shop.)

Power-Up Punch and Sky Drop are `Past` moves in the generation-9 dex, which
the game keeps. Dragon Tail and Smart Strike wear the damage-class disc until
the Dragon and Steel type discs land, like the Dragon and Steel rows before
them. Every row passes `item-registry-effects.spec.ts`.

**What follows from a new row**, with no further work: the purple Kecleon's
daily roll, the dungeon TM stalls (by tier), Electivire's counter, the wiki's
"Throwing items and TMs" table, and the board reward pools once
`market-items.generated.ts` is regenerated in `pmd-shared` (done in the same
change, with `daily-board.golden.json` re-recorded). A TM's name is the
English move name (move names stay English, owner), so a row adds no i18n key.

**Where the originals put a TM, for reference.** Sky sells them at the
Treasure Town Kecleon Wares (some only after Chapter 13 or after graduating),
in dungeon Kecleon shops, and has them in Monster Houses, as job rewards, at
hidden stairs and at Spinda's Café. Super Mystery Dungeon sells them at Kecleon
shops (a few for Gold Bars). Rescue Team DX has them in dungeons, Monster
Houses, Kecleon shops, the Pokémon Square wares and treasure boxes.

### Heat Wave is retired (owner, 2026-12-12)

Heat Wave is not a real Mystery Dungeon TM, so its disc is sold and found
nowhere now. Its definition is not deleted, because saved bags may hold the
disc: it is RETIRED. A retired item (`ItemDef.retired`, the first one; no
retirement existed before) keeps its row in `ITEM_REGISTRY`
(`RETIRED_TM_LIST` for a TM), so a saved bag that holds it still loads, the
player can still teach the move with it, and the purple Kecleon still buys
it back at its sell price (650 Poké since "Sky's prices" below; 450 before).
It is out of:

- *the purple Kecleon's daily roll* (`shopWeight: 0`);
- *the dungeon TM stalls and Electivire's counter* (`allTms` skips a
  retired row, and `tmTutorCost` prices nothing for one);
- *every other dungeon stall and floor loot* (`stallWeight: 0`, never
  `floorLoot`; TMs were never either);
- *the Vault and board reward pools*: `generate-market-items.ts` derives
  `vaultEligible: false` for a retired row (doc 24 §4.1's table), so the
  server never mints one, and `BOARD_REWARD_POOLS` leaves it out. The row
  stays in the table, so a copy a player holds keeps its reference prices;
- *the wiki's item tables* (`itemTable` skips a retired row).

`src/app/shared/config/retired-items.spec.ts` holds the registry, shop,
stall, loot and market parts; `tm-tutor.spec.ts` and `wiki.content.spec.ts`
hold Electivire's list and the wiki. The admin gift catalog and the rescue
gift list in `pmd-shared` list every registry id, so an admin can still
gift the disc and a player can still pass one on as a rescue thank-you;
neither hands out a new one by itself.

### Sky's prices (owner, 2026-12-12)

The shop's TM prices were the ladder of our own the catalog pass invented
(1,200 / 1,500 / 2,500, selling for 350 to 750), while every other counter
item already followed Explorers of Sky (a Reviver Seed is 500). The owner
chose Sky's own Kecleon prices, per move, over keeping the ladder or scaling
Sky's order down to our income:

- **Buy.** TM01 to TM50 at Sky's table: 6,000 (Focus Punch, Roar, Toxic,
  Bullet Seed, Taunt, Protect, Frustration, Psychic, Torment, Facade), 6,500,
  7,000 (Giga Drain, Solar Beam, Steel Wing), 7,500 (Water Pulse, Shock
  Wave, Sludge Bomb, Aerial Ace), 8,000 (Dragon Claw, Calm Mind, Bulk Up,
  Ice Beam, Iron Tail, Thunderbolt, Flamethrower) and 9,000 (Blizzard,
  Hyper Beam, Thunder, Fire Blast). Every TM from TM51 up is 6,500, and the
  HMs are 7,500. Sky's shop table prices no disc for its weather TMs (Hail,
  Sunny Day, Rain Dance, Sandstorm), Double Team or Rock Tomb, and the later
  games' discs and Agility, Air Slash and Bug Buzz are not in it at all;
  each of those 41 rows (Heat Wave's retired one included) takes the 6,500
  Sky gives every TM past TM50.
- **Sell.** A tenth of buy (`BALANCE.tmSupply.sellShare`, owner): 600 to
  900. Other items sell back at about 30%.
- **Tier.** Stated per disc, never read off the price (owner): Sky's prices
  do not follow power (Earthquake 6,500 against Dragon Claw 8,000). Every
  disc kept the tier the ladder gave it, so the TM stalls' pools and
  Electivire's prices did not move: 39 status discs at tier 1 (with Dig and
  Rock Slide, two launch attacks priced under the ladder), 76 attacks at
  tier 2 and 14 finishers at tier 3.
- **Stalls.** Still priced by tier from `stallBasePrice` with the depth
  markup, far below the counter: run money is only what the run found. Tier
  1's base went from 600 to 650. At 600 it cost 780 at DL 10, under the
  800 a Calm Mind or Bulk Up now sells for in town, so a stall's disc
  would have been a profit there. `tm-stall.config.spec.ts` holds every
  tier's stall price above its discs' sell price at the tier's first dungeon
  level.

What a disc costs in play, from the money curve (Poké piles at
`moneyPileChance` over the floor's item density, plus `clearMoneyPerDL` per
clear) at the ~2.5 minutes a floor the `dungeonMoneyWarnThreshold` comment
assumes. Mission pay and sales are left out:

| Where | DL | Poké an hour | A disc, Sky (6,000 to 9,000) | A disc, old ladder |
|---|---|---|---|---|
| Dungeons 8 to 10 (tier 1 stalls open) | 10 to 12 | ~1,500 to 1,700 | 3.5 to 6 hours | 45 min to 1.5 h |
| Magma Cavern (tier 2) | 20 | ~3,000 | 2 to 3 h | ~30 min |
| Dungeon 40 (tier 3) | 40 | ~7,300 | 50 to 75 min | 10 to 20 min |
| Dungeon 61 | 60 | ~10,700 | 35 to 50 min | |
| The last dungeons | 100 | ~18,500 | 20 to 30 min | |

First clears alone pay about 10,000 by dungeon 10, 40,000 by dungeon 20 and
174,000 by dungeon 40, so the counter is something an early player saves
for, as Sky's was; the stalls and Electivire stay the early routes. The Post
Vault's bounds follow the reference price (doc 24 §5): Kecleon Imports asks
1.5 times buy (9,000 to 13,500) and pays half the sell price.

**Board rewards.** A notice's item band comes from its reference price
(`market-items.generated.ts`: rare under 2,000, unique from 2,000), and the
generator's rule was left as it is (owner). Every TM is now unique, so only
a 5★ notice, which takes a unique item on a quarter of its draws, can pay
one; before, 115 of the 129 discs were rare and turned up from 3★. Both
daily-board goldens were re-recorded. The Open item below follows it.

### Open items

- #6499 **Agility, Air Slash and Bug Buzz are in no Mystery Dungeon TM
  table.** They predate the faithfulness pass (the catalog pass, §3.9) and
  stay on sale until the owner rules on them. Retiring one is
  `RETIRED_TM_LIST` plus a regenerated market table and daily-board golden,
  as Heat Wave's was.
- #6508 **TMs left the board's rare band** (filed 2026-12-12 with the Sky prices
  change; the ticket's number goes here once the board has it). At 6,000 to
  9,000 every disc is unique, so a TM is a 5★ notice's reward only (doc 05
  §2, `BOARD_REWARD_TUNING.itemBands`), where 3★ and 4★ notices used to pay
  one too. The owner kept the band rule; whether TMs should keep a place on
  the 3★ and 4★ rows (a category rule in `board-rewards.ts`, or a band
  override in `generate-market-items.ts`) is the ticket's question. Either
  fix remaps the board, so it moves both daily-board goldens.

## §4 Effect execution

Refactor `item-use-handler.ts` from a switch into an executor keyed by the
`ItemEffect` union (`heal-hp`, `heal-belly`, `restore-pp`, `cure-status`,
`apply-status`, `damage`, `warp`, `stat-stage`, `revive`, `escape`,
`room-effect`, `teach-move`, `permanent-stat`). Each executor is a pure-ish
function over turn-store state + EventBus emissions → unit-testable per
effect (doc 11).

## §4.1 Restoring PP

#6373 part 1, approved by the owner on 2026-12-12 (options A and B). The goal is fewer
presses to get PP back. PP is not cheaper: potency, PP values and drop rates are
unchanged, and the engine's `useItem { itemKey, targetId?, targetMove? }` is the same
action it always was.

**The rule: nothing spends an item without a press.** Each path below only lists items
and places the cursor. An item is used when the player confirms a row (Enter, Space, A
or a click), and every way back out (Escape, Backspace, B, the backdrop) spends nothing.

There are three paths, and all three end in the same action:

1. **The bag.** Items, then the item, then Use. A party with more than one member is asked
   "Use the ‹item› on…", and a single-move item (Leppa Berry, Elixir) then asks "Restore
   which move?". The quick slots open this same list.
2. **The Moves page.** A dry move (0 PP, neither sealed nor locked by a status) is no
   longer disabled. Choosing it opens "Restore ‹move›'s PP" on top of the Moves page, and
   Back returns to it. Its accessible name adds "no PP, choose to restore". A sealed or
   locked move stays refused, because PP would not make it usable.
3. **The HUD.** `DungeonGroundMenuComponent.offerMoveRestore(move, { returnFocus })`
   opens the same page for one of the leader's moves. It has the quick slots' guards
   (no dialog open, move wheel closed, the player's turn), and Back closes to the floor
   and hands focus back (WCAG 2.4.3).

**The restore page** (`features/dungeon/lib/pp-restore/`). It has one row per PP item in
the bag with the clean count: "x3, +10 PP" for a single-move item, "x1, every move" for a
Max Elixir. Single-move items come first, ordered by ascending `sellPrice` and then by
registry order, so a Leppa Berry comes before an Elixir. Items that restore every move
come last. The cursor opens on the first single-move item that can be spent, so Max
Elixir is the default only when it is the only offer. A stack that is only sticky is
listed and refused with the bag's own line ("stuck to your bag"), and that costs no turn.
With no PP item in the bag for the move, no page opens. The player hears "No item in your
bag restores PP." and the same line goes to the log. A move that is already full gets "PP
already full" in the same way.

**Cursor defaults (option B).** These change where the cursor starts, never what is
spent:

- "Restore which move?" opens on the emptiest move: the first slot that is not full, with
  the lowest currentPp / maxPp. The earliest slot wins a tie.
- For a PP item, "Use the ‹item› on…" opens on the member whose emptiest move is the
  emptiest. The leader wins a tie.
- Every other item keeps the leader on row 0.

The fact column uses ASCII `x` and a comma rather than `×` and `·`. Pokemon-MD has
neither glyph, and the ground menu's rows have one fixed height (see the menu's styles).

## §5 Asset audit (prereq)

Item textures load from CDN `item/{texture}.png` but no manifest exists in
the repo. Before locking the registry:
`scripts/audit-item-assets.ts` — HEAD-checks every `texture` in the registry
against the CDN, reports missing; also probe for a CDN-side manifest/index
to discover what else is available ("we have a lot of usable assets" —
enumerate them once, pick textures from reality). Same script style as the
dungeon registry validator (doc 02 §7); both run in `pnpm validate:content`.

Present is not the same as right. The berry and seed shelf was audited on
2026-12-04 (phearow's list). Five berries the dump draws no sprite for wear
another berry's, five seeds share a sprite with another seed, and five wear
a herb leaf. The list and the art order for all fifteen are
`docs/art/orders/2026-12-04-berry-seed-icons.md`.
`src/app/shared/config/berry-seed-icons.spec.ts` pins the verdict on every
berry and seed row, so a new row, or an art change, has to be audited too.

## Definition of done (M7)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Registry with ~60 items, all textures CDN-verified — exceeded: `item-registry.ts` holds ~110 defs today, including the `key` and `box` categories doc 30 G9 added
- [x] Bag cap by rank + full-bag flow
- [x] Throwing (arc + pierce) with tween animation
- [x] Orbs with room/floor scope + particle mapping
- [x] Reviver Seed intercept; held-item hooks (calc, status immunity, recruit)
- [x] TM teach flow
- [x] Effect executors unit-tested; e2e: pick up → throw seed → enemy status
