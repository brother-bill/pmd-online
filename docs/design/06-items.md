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
| Berries | Oran, Sitrus, Pecha (cure poison and bad poison), Cheri (cure paralysis), Chesto (cure sleep and yawning), Rawst (cure burn), Aspear (cure freeze), Lum (cure everything): each also guards its eater against what it cures for `BALANCE.berryGuardTurns` turns or until the next floor (doc 07 §6) |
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
   travel the line. A lobbed rock (`throwable.arc`: Geo Pebble, Gravelerock,
   Gone Pebble) goes over walls and teammates with no Gap Prober, which is
   for straight throws (2026-12-24). Thrown seeds apply their *eat* effect to the target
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
   full bag, a KO or a catcher who left leaves it on the floor for anyone, and
   so does the daily limit on goods from other players (doc 54 §5.1). An item
   the trade table refuses (doc 54 §2) is nobody's catch: it lands on the
   thrower's own floor and no teammate sees it.
   Ammunition and on-hit berries/seeds keep their hit semantics: rocks
   bounce off teammates, supportive berries go off on them via
   `itemHitPeer`, and enemies never catch.
   **Inside a wall (2026-12-26).** Whatever a body standing in the rock lets
   go of (it faints, throws, is hit by Knock Off, or places it) comes down on
   the nearest free floor tile the leader can walk to, never in the wall, where
   only a Ghost could take it (`turn-system/wall-drop.ts`,
   `TurnEngine.wallDropTile`). With no free tile on the whole floor it stays on
   the nearest tile that has room, the wall included. No draw, and one client
   picks the tile: the ordered drop carries it to the party.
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
  strictly stronger for no reason. (Corrected 2026-12-20: the Goggle Specs
  are in the game now, §3.14, with a `traps` reveal family of their own.)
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

### Frisk, the same rule from an ability (owner, 2026-12-29)

A player's idea: while a team member with Frisk stands on the floor, its
player's minimap shows the items lying there, and nothing else. The ability
carries the reveal as data (`revealsOnMap`, `['items']`), the turn engine puts
it on the body's snapshot (`mapReveals`), and the minimap reads it in the same
`shows()` as the Specs (`MapSight.abilityReveals`). The two compared:

| | X-Ray Specs | Frisk |
|---|---|---|
| Where it comes from | the leader's held item | the ability of the leader or any partner on its feet |
| Items on the floor | shown | shown |
| Pokémon, buried items | shown | not shown |
| Stairs, traps, rooms, halls | not shown | not shown |
| An item in a Monster House nobody has set off, or in a room cut off from the stairs | shown | not shown until walked to, or the house is set off |
| Kecleon's wares | shown | shown |
| Turned off by | Klutz, Blinker | Gastro Acid, Neutralizing Gas, an ability swap, Blinker |
| With Y-Ray Specs on the leader | cannot be held together | the Y-Ray Specs win: no items |
| Text under the map | `specs.xray-active` | `specs.frisk-active`, left out while the X-Ray Specs are on |

The Monster House row is why the engine marks such an item
(`MinimapItem.surprise`). A closed-off room is one outside the flood a warp
lands by (`stairsGroundRegion`), read off the live floor. Nothing is rolled or
sent: a teammate's Frisk shows its own player's map.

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
leaking. A floor change is not that: while the next floor is built there is
no leader to ask, so the last one's answer stands and a Specs holder's zoom
carries across the stairs (2026-12-24, a player's report that it reset).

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

**Prices and the Pierce Band, 2026-12-23** (#7681, owner; the numbers are in
[held-item-value.md](../audit/held-item-value.md)). The four +10 bands (Power
Band, Special Band, Defense Scarf, Zinc Band) cost 1,900, up from 800, and
still sell for 250. The Pierce Band's holder also throws harder: +1% damage
for each level above 20 (`held.thrownDamagePerLevel`, from
`BALANCE.pierceBandThrowDamagePerLevel` and `pierceBandThrowFromLevel`),
multiplied with Power Pitcher in `thrownItemDamage`. It covers
`throwable.damage` on the holder's own throws, not a lookalike's hurt (the
Oren Berry's flat 10). A foe that holds one gets nothing from it, because no
foe throws (§3.13).

### What was left out, and why

- **Goggle Specs** (traps on the minimap). The minimap has no trap marker
  family at all — no store field, no emitter, no draw — so this is a
  minimap feature wearing an item's name, not an item. (Corrected
  2026-12-15: still true, and the Gaggle Specs, Explorers of Sky's
  lookalike of them, are in the registry without them. With no Goggle
  Specs to borrow from, the Gaggle Specs wear the light-blue Specs icon,
  and their Info text is our own sentence for what Goggle Specs do,
  §3.12. Corrected again 2026-12-20: the Goggle Specs shipped, §3.14, with
  the `traps` marker family this bullet said was missing.)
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
  walkability, the damage calculator's evasion term). (Corrected
  2026-12-15: the Stamina Band shipped on 2026-12-06. The No-Stick Cap is
  still out, and its lookalike, the No-Slip Cap, is in without it: the CDN
  has no cap sprite, so it wears the gray crown, the only headwear there,
  and its Info text is our own sentence for what a No-Stick Cap does,
  §3.12. The Heal Ribbon and the Mobile Scarf are still out, by the owner's
  call of 2026-12-19, §3.14.)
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
Wave's TM was retired on 2026-12-12, "Heat Wave is retired" below, and is a
Scarlet and Violet TM since, §3.11). Left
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
  With 265 discs on sale since §3.11's Scarlet and Violet rows (129 before)
  on a 4–6 row shelf, any one disc is there about one day in fifty.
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

**Reopened 2026-12-19** (parent #6397). Every TM the thread asked for
already ships (`tm-tutor.spec.ts` pins Return, Work Up, Rest, Rain Dance,
Agility, Heat Wave and Thunder Punch), and Ogerpon without Agility is still
its learnset, not a missing disc. What was missing was being told so:
Electivire's station read "Move Tutor", and his TM page grayed every row for
a new player, who holds none of the crafted materials, without saying why.
The station now names TMs ("Electivire: Tutor, TMs"), and while the page
has a move the bag and storage cannot pay for, its hint lists each missing
material with its station, tools and inputs and whether its recipe comes
from a scroll, following Nails to the Iron Ingot they are made from, and
says that stations and tools are on the Workshop shelf at Sudowoodo Wares
(`tmShortfall` in `features/town/lib/tm-tutor.ts`, read off
`CRAFT_RECIPES`). The tutor's prices are unchanged.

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
§3.9). Heat Wave was retired (below). All four are Scarlet and Violet TMs, so
§3.11's rule sells them: Agility, Air Slash and Bug Buzz stay on sale (#6499),
and Heat Wave's disc is back. Work Up and Dazzling Gleam are in the Rescue
Team DX and Super Mystery Dungeon tables, so they are faithful.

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

**Reversed the same day.** The owner approved §3.11's rule, which sells every
Scarlet and Violet TM the Mystery Dungeon tables lack, and Heat Wave is one:
its row moved from `RETIRED_TM_LIST` back to the end of `TM_LIST` (in
`SCARLET_VIOLET_TM_LIST`), under the same `tm_heat_wave` id, so a saved bag's
disc is the item on sale. `RETIRED_TM_LIST` is empty, and the retirement
rules below stand for the next item retired; `retired-items.spec.ts` keeps
its sweeps for that one. As written on 2026-12-12:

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
  each of those 41 rows (Heat Wave's, retired then, included) takes the
  6,500 Sky gives every TM past TM50, as do §3.11's Scarlet and Violet rows.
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
daily-board goldens were re-recorded. The owner left the band as it is
(#6508, Open items below).

### Open items

- #6499 done: **Agility, Air Slash and Bug Buzz stay on sale** (owner,
  2026-12-12). They are in no Mystery Dungeon TM table, but all three are
  Scarlet and Violet TMs, so §3.11's rule keeps them, where they were in
  `TM_LIST`; `scripts/tm-rule.spec.ts` holds them to the rule.
- #6508 done: **the band stays as it is** (owner, 2026-12-12). At 6,000 to
  9,000 every disc is unique, so a TM is a 5★ notice's reward only (doc 05
  §2, `BOARD_REWARD_TUNING.itemBands`), where 3★ and 4★ notices used to pay
  one too. No category rule in `board-rewards.ts` and no band override in
  `generate-market-items.ts`; §3.11's discs are unique the same way.

## §3.11 TMs for later-generation moves (owner-approved, 2026-12-12)

Owner, 2026-12-12: "we might need newer TMs too since we support newer gen
pokemon too". The three Mystery Dungeon tables §3.10 matched stop at their
own era's moves: Explorers of Sky's are Generation 4's, and Super Mystery
Dungeon and Rescue Team DX add about thirty from Generations 5 to 7. The game
has every species through Generation 9. It was written as a proposal after
§3.10's list parity and Sky's prices had both landed, so the prices and tiers
below are the ones those settled. **The owner approved it on 2026-12-12:** the
rule, list size A (all 120), 6,500 a disc, and Heat Wave back as a Scarlet and
Violet TM rather than the rule's one exception. Build item 1 is built
(`SCARLET_VIOLET_TM_LIST` in `item-registry.ts`, held to the rule by
`scripts/tm-rule.spec.ts`), so 265 discs are on sale: §3.10's 129, the 120,
the six whose checks cleared on 2026-12-13 (build item 2), Heat Wave,
Stored Power and Ice Spinner (#6320's checks, on sale since 2026-12-14),
Supercell Slam (#6485's crash damage, on sale since 2026-12-19), and the six
#7114 cleared on 2026-12-19 (Throat Chop, Psychic Fangs, Grassy Glide,
Expanding Force, Burning Jealousy and Alluring Voice, on sale since
2026-12-21).

### What is missing

**Method.** The scan read every species in the game's dex
(`pmdGenerations.get(9)`, national dex 1 to 1,025 with their formes) and its
learnset. A move counted when some species learns it from a machine (`M`) or
a tutor (`T`) in any generation the data carries, and it is neither in
`TM_LIST` or `RETIRED_TM_LIST` nor one of the Mystery Dungeon TMs §3.10 left
out (Cut, Nature Power, Recycle, Skill Swap, Sleep Talk, Snatch, Stealth
Rock). "Species" below counts national dex numbers that learn the move that
way (900 of the 1,025 are in a dungeon's spawn table). The engine check is `isMoveImplemented` and
`WITHHELD_MOVE_REASONS`, and each move that passed was also run through doc
83's classifier (`classify` in `scripts/audit-move-mechanics.ts`) as if a
disc reached it. The scan was a one-off script; the build's spec derives the
same list from the rule (Build, below), so this doc and `TM_LIST` cannot
drift apart.

**217 moves**, by the generation that introduced them:

| Move from | Missing | Engine cannot perform | Not a Scarlet/Violet TM | SV TM, held for a mechanics check | Proposed | Proposed, by species that learn it: 200+ / 100–199 / 40–99 / under 40 |
|---|---|---|---|---|---|---|
| Generation 1 | 35 | 0 | 17 | 0 | 18 | 7 / 6 / 5 / 0 |
| Generation 2 | 28 | 2 | 12 | 0 | 14 | 6 / 7 / 1 / 0 |
| Generation 3 | 37 | 3 | 10 | 0 | 24 | 6 / 7 / 7 / 4 |
| Generation 4 | 34 | 1 | 13 | 0 | 20 | 2 / 10 / 8 / 0 |
| Generation 5 | 23 | 3 | 7 | 4 | 9 | 0 / 3 / 6 / 0 |
| Generation 6 | 14 | 0 | 5 | 0 | 9 | 0 / 2 / 6 / 1 |
| Generation 7 | 13 | 1 | 3 | 2 | 7 | 1 / 2 / 3 / 1 |
| Generation 8 | 20 | 0 | 3 | 5 | 12 | 0 / 4 / 7 / 1 |
| Generation 9 | 13 | 1 | 0 | 5 | 7 | 1 / 1 / 5 / 0 |
| **Total** | **217** | **11** | **70** | **16** | **120** | **23 / 42 / 48 / 7** |

**The engine cannot perform 11**, each for the reason
`WITHHELD_MOVE_REASONS` gives, and `isMoveImplemented` refuses no other
candidate:

- Spikes and Toxic Spikes (a floor's traps come from its seed, and a laid one
  has no co-op wire field);
- Baton Pass, Ally Switch and After You (no chained swap, swap-places action
  or battle turn order);
- Trick and Role Play (held items and abilities are not on the co-op wire);
- Magic Coat (move reflection is not built);
- Telekinesis (no state carries its lift, evasion drop and Ground immunity);
- Speed Swap (speed is a timed travel level per body);
- Dragon Cheer (the engine has no critical stages).

Baton Pass, Trick, Spikes, Toxic Spikes and Dragon Cheer are Scarlet and
Violet TMs, so each would join the list by the rule below on the day the
engine can perform it.

**70 are not Scarlet and Violet TMs.** 40 have no machine source in the data
(tutor moves: Mimic, Counter, Seismic Toss, Signal Beam, Covet, Laser Focus,
Aqua Tail, Last Resort and others), and 30 were TMs in an older generation
that Scarlet and Violet dropped (Headbutt, Mega Kick, Superpower, Assurance,
Wonder Room and others). Nine are one or two species' own moves (Volt
Tackle, Extreme Speed, Thunder Shock, Secret Sword, Relic Song, Dragon
Ascent, Thousand Arrows, Thousand Waves, Core Enforcer). Snore, the most
widely learned of them (878 species), would be a dud here even though
`isMoveImplemented` passes it: it works only while its user sleeps, and a
sleeping Pokémon gets no turn here (Sleep Talk's reason).

**16 Scarlet and Violet TMs are held for a mechanics check.** Doc 83's
classifier finds a gap or an unchecked effect in each, so each would play as
plain damage today:

- Throat Chop: doc 83 listed the difference (no Throat Chop status), owned by
  the status category ticket. Cleared 2026-12-19 by #7114 (below): it now
  lays the status, and its disc is on sale since 2026-12-21.
- Expanding Force, Ice Spinner, Psychic Fangs and Stored Power: on doc 83's
  list of 31 moves to check against Bulbapedia. **Checked 2026-12-13**
  (#6320): Stored Power (+20 power a raised stage) and Ice Spinner (it ends
  the terrain) were given their rules and now read `same`. Their discs went
  on sale on 2026-12-14, with pmd-contracts' Trade Post tables regenerated
  for them in pmd-shared (a new disc changes those tables). Expanding Force
  was held because it did not spread on Psychic Terrain (the range
  category). It does since #7114 (2026-12-19, doc 83 §3.13), so it reads
  `same`. Psychic Fangs was held because it did not break screens; it does
  since #7114 (2026-12-19, Brick Break's rule) and reads `same`. Both discs
  are on sale since 2026-12-21, with the Trade Post tables regenerated.
- Alluring Voice, Burning Jealousy, Fire Pledge, Grass Pledge, Water Pledge,
  Flip Turn, Grassy Glide, Poltergeist, Supercell Slam, Temper Flare and Tera
  Blast: unchecked when this section was written, and in no doc-83 row,
  because no kit or disc reached them. **Checked 2026-12-13** (build item 2
  below), each in `MD_REFERENCE` with the page it read:
  - **Six read `same`.** Fire, Grass and Water Pledge (Super Mystery
    Dungeon combines two Pledges only in an Alliance, and Rescue Team DX
    only with an adjacent teammate who knows the partner Pledge; this game
    has neither, so a lone Pledge is damage, as in the mainline). Tera Blast
    (no Terastal). Flip Turn, which took Volt Switch's dungeon shape and
    joined `TEAMMATE_SWAP_MOVE_IDS` (`move-rules/teammate-swap.ts`). Temper
    Flare, which took Stomping Tantrum's `last-move-failed` rule (×2 after
    the user's last move failed, the mainline's rule for both).
  - **Five differ, and stay held until their owner's fix lands.** Alluring
    Voice and Burning Jealousy (no confusion or burn on a target whose
    stats rose that turn; status category, #5461; cleared 2026-12-19 by
    #7114 and on sale since 2026-12-21, below). Grassy Glide (no dash on
    Grassy Terrain, which §4.2 of doc 83 makes of +1 priority; cleared by
    #7114 on 2026-12-19 and on sale since 2026-12-21, below). Supercell Slam (no crash damage on a miss, #6485;
    cleared 2026-12-14 and on sale since 2026-12-19, below). Poltergeist (it hit a
    target that holds no item, where the mainline fails; cleared 2027-01-01,
    its disc not on sale yet, below).

The rule needs no second owner decision for these: a held move joins the
list once its doc-83 row reads `same`.

### The rule

A move gets a disc when all three hold:

1. **Scarlet and Violet teach it by TM**: some species has a `9M` source in
   the dex, which covers the base game's TMs and both DLCs'. Each Mystery
   Dungeon game drew its TMs from the mainline list of its own era
   (Explorers of Sky's are Diamond and Pearl's, less the six it made Wonder
   Orbs and plus a few moves of its own such as Vacuum-Cut), so the newest
   mainline list is the faithful source for the moves no Mystery Dungeon
   game reached.
2. **No Mystery Dungeon table already decides it** (§3.10): a move the three
   tables have is sold as their TM, and a move one of them has but this game
   left out stays out for §3.10's reason.
3. **The engine performs it as its rule says**: `isMoveImplemented`, nothing
   in `WITHHELD_MOVE_REASONS`, and its doc-83 row reads `same`.

There is no floor on how many species can learn a move. Scarlet and Violet's
list has no one-species moves, and its narrowest rows are the three starter
finishers (Frenzy Plant, Blast Burn, Hydro Cannon), 10 species each.

**What the rule says about rows already on sale.** Agility (238 species),
Air Slash (110) and Bug Buzz (49), the three rows #6499 asks about, are all
Scarlet and Violet TMs, so the rule keeps them on sale. Heat Wave (112) is
one as well, so the rule brings back the disc retired earlier the same day
(§3.10, "Heat Wave is retired"): the row moved from `RETIRED_TM_LIST` back to
`TM_LIST`, under the same id, so saved bags are unaffected. Keeping Heat Wave
as the rule's one stated exception was the alternative, and the owner did not
take it.

### The 120, by generation, tier and species count

Tier follows §3.10's rule, stated per row: 1 for a status move, 2 for an
attack under 100 base power (variable and fixed-damage moves included, as
Gyro Ball and Grass Knot are today), 3 for 100 or more. That gives 28 at
tier 1, 74 at tier 2 and 18 at tier 3. Each name is followed by the number of
species that can learn it.

- *Generation 1* (18). Tier 1: Confuse Ray (139), Amnesia (137), Metronome
  (136), Haze (93). Tier 2: Take Down (602), Body Slam (572), Swift (503),
  Low Kick (214), Mega Punch (207), Thunder Punch (204), Ice Punch (188),
  Fire Punch (167), Fire Spin (94), Psybeam (94), Night Shade (87), Super
  Fang (83). Tier 3: Double-Edge (570), Hydro Pump (177).
- *Generation 2* (14). Tier 1: Scary Face (342), Curse (244), Charm (216),
  Encore (185), Spite (179), Pain Split (141). Tier 2: Mud-Slap (456), Icy
  Wind (303), Crunch (219), Reversal (180), Whirlpool (170), Metal Claw (78).
  Tier 3: Outrage (154), Future Sight (106).
- *Generation 3* (24). Tier 1: Helping Hand (562), Iron Defense (242),
  Imprison (149), Fake Tears (132), Dragon Dance (68), Charge (61), Metal
  Sound (57), Feather Dance (50). Tier 2: Uproar (317), Endeavor (309), Knock
  Off (305), Mud Shot (240), Hyper Voice (196), Weather Ball (149), Magical
  Leaf (133), Rock Blast (116), Air Cutter (113), Muddy Water (99), Sand Tomb
  (88), Icicle Spear (54), Poison Tail (28). Tier 3: Frenzy Plant (10), Blast
  Burn (10), Hydro Cannon (10).
- *Generation 4* (20). Tier 1: Nasty Plot (155), Tailwind (141), Gravity
  (118). Tier 2: Zen Headbutt (314), Iron Head (219), Earth Power (198), Seed
  Bomb (193), Fire Fang (109), Bug Bite (102), Ice Fang (99), Thunder Fang
  (99), Power Gem (73), Vacuum Wave (56), Aura Sphere (45). Tier 3: Close
  Combat (128), Gunk Shot (123), Leaf Storm (102), Flare Blitz (83), Draco
  Meteor (74), Brave Bird (59).
- *Generation 5* (9). Tier 2: Foul Play (151), Heavy Slam (125), Hex (122),
  Electroweb (91), Electro Ball (76), Acid Spray (75), Drill Run (46), Heat
  Crash (40). Tier 3: Hurricane (73).
- *Generation 6* (9). Tier 1: Grassy Terrain (113), Electric Terrain (77),
  Eerie Impulse (64), Misty Terrain (62). Tier 2: Play Rough (160), Draining
  Kiss (89), Disarming Voice (74), Phantom Force (50), Petal Blizzard (28).
- *Generation 7* (7). Tier 1: Psychic Terrain (71). Tier 2: Stomping Tantrum
  (257), Liquidation (148), High Horsepower (109), Lunge (74), Pollen Puff
  (36). Tier 3: Solar Blade (46).
- *Generation 8* (12). Tier 1: Coaching (69). Tier 2: Body Press (157), Lash
  Out (133), Skitter Smack (126), Dual Wingbeat (111), Scale Shot (81),
  Scorching Sands (81), Breaking Swipe (78), Triple Axel (44). Tier 3: Meteor
  Beam (88), Steel Beam (79), Misty Explosion (25).
- *Generation 9* (7). Tier 1: Snowscape (90). Tier 2: Trailblaze (290),
  Chilling Water (198), Pounce (84), Psychic Noise (68), Upper Hand (59),
  Hard Press (44).

Tier is power, not risk, as before: Endeavor and Night Shade carry doc 83's
`KO fixed` flag at tier 2, and no row is moved for it.

### Price and where they are sold

- **Buy 6,500, sell 650.** "Sky's prices" (§3.10) already settles it: a disc
  Sky's shop does not price takes the 6,500 Sky gives every TM from TM51 up,
  and sell is `BALANCE.tmSupply.sellShare` of buy. No new scale.
- **The same four places as every TM, and no new one.** The purple
  Kecleon's daily roll (`shopWeight: 1`), the dungeon TM stalls by tier (DL
  10, 20 and 40, `minDungeonLevel`), Electivire's counter (priced by tier),
  and the board's reward pools once `market-items.generated.ts` is
  regenerated in `pmd-shared`. At 6,500 every new disc is in the unique band,
  so only a 5★ notice pays one, the same as every disc today (#6508).
- **Disc art.** The type discs. The twelve Dragon and Steel rows (Outrage,
  Dragon Dance, Draco Meteor, Scale Shot, Breaking Swipe; Metal Claw, Iron
  Defense, Metal Sound, Iron Head, Heavy Slam, Steel Beam, Hard Press) wear
  the damage-class disc until those type discs land, like today's Dragon and
  Steel rows.
- **What a longer list costs.** Every disc on the counter is equally likely,
  so each extra row makes any one disc rarer. On the 4 to 6 row shelf, a
  given disc shows up about one day in 26 with 129 discs and about one day
  in 50 with 249. The stall pools grow the same way: tier 1 from 39 discs to
  67, tier 2 from 76 to 150, tier 3 from 14 to 32. Electivire's counter, the
  route for a player who wants one particular move, is not diluted: it lists
  every TM move the species can learn. The recommendation leaves the
  counter's shelf size as it is.

### List size: three options

"Can be taught" counts the discs a species could take (`canLearnMove`, every
source the dex lists), as a median over the species of each group.

| Option | Discs added | TMs on sale | Median a Gen 1–4 / Gen 5–9 species can be taught | Gen 8 / Gen 9 | One disc on the counter |
|---|---|---|---|---|---|
| Today | 0 | 129 | 42 / 31 | 22 / 20 | about 1 day in 26 |
| **A. The whole rule (recommended)** | 120 | 249 | 61 / 47 | 38 / 36 | about 1 day in 50 |
| B. The rule, moves from Generation 5 on only | 44 | 173 | 46 / 35 | 26 / 25 | about 1 day in 35 |
| C. The rule, the 60 the most Gen 5–9 species learn | 60 | 189 | 56 / 42 | 34 / 33 | about 1 day in 38 |

**A is recommended.** It is a rule, while B and C are cut-offs we would be
choosing. B misses the owner's point: a Generation 8 or 9 species lacks
mostly OLD moves that Scarlet and Violet teach (Thunder Punch, Zen Headbutt,
Body Slam, Crunch), so B leaves those species near today's numbers. A brings
the Generation 5 to 9 median above where Generations 1 to 4 stand today.
Its cost is the dilution above, which Electivire's counter takes the edge
off. At most 142 rows ever come from the rule: the 120, the 16 held moves
as their checks clear, Heat Wave, and the five withheld Scarlet and Violet
TMs if the engine ever performs them.

### Build

Filed as tickets on the owner's approval; item 1's id replaced the first
Open item below.

1. **The rows, in one change.** The 120 rows in `TM_LIST` under a Scarlet and
   Violet comment, with tiers by the rule and a 6,500 price; Heat Wave moved
   back from `RETIRED_TM_LIST` if that is approved. A spec derives the rule's
   list from the dex (`9M`, no Mystery Dungeon table, `isMoveImplemented`,
   and doc 83's verdict through the audit's `classify`) and holds `TM_LIST`
   to it, so a held move whose check clears fails the spec until its row is
   added. The TM specs (`item-registry-effects.spec.ts`,
   `tm-stall.config.spec.ts`, `tm-tutor.spec.ts`, `wiki.content.spec.ts`)
   run over the new rows; none pins today's count. `market-items.generated.ts` is
   regenerated in `pmd-shared` (its `--check` is part of
   `validate:content`, so the rows cannot land without it), with the gift
   and rescue-gift catalogs, and both daily-board goldens are re-recorded.
   Doc 83 is regenerated (`pnpm run audit:move-mechanics`), since every new
   disc is a move a TM now reaches. A TM's name is the English move name, so
   no i18n key is added.

   *As built (2026-12-13).* 127 rows are `SCARLET_VIOLET_TM_LIST`, spread
   at the end of `TM_LIST`: the 120, the six build item 2's checks cleared
   first (Fire, Grass and Water Pledge, Flip Turn, Temper Flare and Tera
   Blast, all tier 2), and Heat Wave. `RETIRED_TM_LIST` is empty. The spec
   is `scripts/tm-rule.spec.ts`, on node's runner because doc 83's audit is
   a script (`test:tm-rule`, part of `pnpm run test`). It reads doc 83's
   verdict through `checkIfReached`, which runs `classify` with every move
   treated as a priority row, since a disc alone does not put a move in that
   subset. It also pins the tier and the 6,500 price per row against the
   dex, and the ten held moves' verdicts. The app's daily-board golden moved
   two rewards (Bug Buzz to Close Combat, Thunder Wave to Tera Blast), and
   pmd-shared's 2026-01-04 golden re-recorded unchanged, since no draw that
   day lands on a disc. Doc 83 now lists 756 moves (738 before), each new
   disc's move reached by `TM`. `i18n/english-literals.json` counts the new
   move names as known English. The rows took `ITEM_REGISTRY` and
   `SHOP_PRICING` from 989 keys to 1,115, past the 1,020 at which V8 stops
   keeping an object's properties fast, so each `Object.values` walk of
   either costs about ten times what it did (still well under a
   millisecond). The three derivations a draw repeats (a deposit box's
   pool, `allTms` and `dailyShopCandidates`) are built once now.
   Stored Power and Ice Spinner joined on 2026-12-14, once #6320's checks
   cleared them, with `market-items.generated.ts` regenerated in pmd-shared
   and the pointer bumped: 129 Scarlet and Violet rows, 258 discs.
   Supercell Slam joined on 2026-12-19, once crash damage on a miss (#6485)
   cleared it, the same way: 130 Scarlet and Violet rows, 259 discs.
   Throat Chop, Psychic Fangs, Grassy Glide, Expanding Force, Burning
   Jealousy and Alluring Voice joined on 2026-12-21, once #7114's fixes
   cleared them, with the market items, gift catalog and rescue-gift
   tables regenerated in pmd-shared and the pointer bumped: 136 Scarlet and
   Violet rows, 265 discs.
2. **The eleven unchecked moves' checks.** Each goes into
   `audit-move-mechanics.reference.ts` with the page it read, Flip Turn into
   the teammate-swap rule, and each move whose row then reads `same` goes
   into `TM_LIST` by ticket 1's spec. **Checks done 2026-12-13** (the list
   above): six read `same` and five differ. The six join `TM_LIST` with
   ticket 1's rows, since that ticket's spec derives the list from the
   audit's verdicts and the checks landed first.
   `scripts/audit-move-mechanics.spec.ts` pins the eleven verdicts as
   `classify` gives them once a disc reaches each move.

### Open items

- #6513 done: **Build item 1** (owner, 2026-12-12: rule A, all 120,
  6,500 each, and Heat Wave back as a Scarlet and Violet TM), with the six
  moves build item 2's checks cleared. It answers
  #6499, Agility, Air Slash and Bug Buzz stay on sale, and #6508, the board's
  band is left as it is, so every disc here is unique and a 5★ notice's
  reward only.
- #7114 done: Psychic Fangs' check reads `same` since its screen break was
  built (2026-12-19), and it is sold since 2026-12-21: its Scarlet and
  Violet row, the pmd-shared regeneration and the pointer bump landed
  together, and the name came out of `AWAITING_CONTRACTS`.
- #6320 done: Stored Power and Ice Spinner read `same` since #6320 and are
  sold since 2026-12-14: their Scarlet and Violet rows, `pnpm run
  generate:market-items` into pmd-shared and the pointer bump landed
  together, and both names came out of `AWAITING_CONTRACTS`.
- #7114 done: Throat Chop reads `same` since it lays the Throat Chop status
  (2026-12-19, doc 83 §3.11), and it is sold since 2026-12-21: its Scarlet
  and Violet row, the pmd-shared regeneration and the pointer bump landed
  together, and the name came out of `AWAITING_CONTRACTS`.
- #7114 done: Expanding Force and Grassy Glide read `same` since the
  floor's reach was built (2026-12-19, doc 83 §3.13: Expanding Force reaches
  every foe in the room on Psychic Terrain, Grassy Glide dashes on Grassy
  Terrain), and they are sold since 2026-12-21: their Scarlet and Violet
  rows, the pmd-shared regeneration and the pointer bump landed together,
  and the names came out of `AWAITING_CONTRACTS`.
- #7114 done: Alluring Voice and Burning Jealousy read `same` since their
  status lands on a target whose stats rose this turn (2026-12-19, doc 83
  §3.11), and they are sold since 2026-12-21: their Scarlet and Violet rows,
  the pmd-shared regeneration and the pointer bump landed together, and the
  names came out of `AWAITING_CONTRACTS`.
- #6485 done: Supercell Slam's check reads `same` since crash damage on a
  miss was built (2026-12-14), and it is sold since 2026-12-19: its Scarlet
  and Violet row, `pnpm run generate:market-items` into pmd-shared and the
  pointer bump landed together, and the name came out of
  `AWAITING_CONTRACTS`.
- none (new on 2027-01-01, no ticket yet: Poltergeist reads `same` since it
  fails on a target with empty hands, doc 83 §3.18, so the rule admits its
  disc. It waits in `AWAITING_CONTRACTS`: its Scarlet and Violet row, `pnpm run
  generate:market-items` into pmd-shared and the pointer bump land together.)
- #6499 done: the rule keeps Agility, Air Slash and Bug Buzz on sale, as
  Scarlet and Violet TMs.
- #6508 done: the band stays as it is, and every new disc is in its unique
  band, as every older one is.

## §3.12 Lookalike items (2026-12-15, #6643)

Explorers of Sky has a family of joke items: each has the icon of a real
item and a name a letter or two away from it, and does something else. The
owner wants them, and wants them faithful. This section is the block that
lays down their data and the words every later block uses; it gives none of
them an effect or a source.

### The rows

Thirteen lookalikes and the Plain Seed, all in `item-registry.ts`. Sell
prices are the ticket's (Explorers of Sky's). A buy price is Sky's where
Sky sells the item and 0 where it never does; `item-registry.spec.ts`
exempts exactly those rows from its buy > sell rule, since nothing sells
them and a counter only ever buys one back.

| Lookalike | Looks like | Category | What it really does | Buy | Sell |
|---|---|---|---|---|---|
| Dough Seed | Doom Seed | seed | more Poké on the next floor, never in Aegis Cave | 0 | 20 |
| Dropeye Seed | Eyedrop Seed | seed | Dropeye: the leader sees only the hallway box, even in a room | 0 | 6 |
| Gaggle Specs | Goggle Specs | held | foes target the holder first | 0 | 350 |
| Gone Pebble | Geo Pebble | throwable | used: the user sobs, then Endures; thrown: 10 damage, lobbed | 0 | 2 |
| Gravelyrock | Gravelerock | food | anyone: +11 belly, max belly +5 when full; Sudowoodo and Bonsly also +10 IQ | 50 | 5 |
| Mix Elixir | Max Elixir | drink | all PP, for a Linoone only | 250 | 25 |
| No-Slip Cap | No-Stick Cap | held | bag items turn sticky over time | 0 | 550 |
| Oren Berry | Oran Berry | berry | the eater takes 10 damage | 50 | 5 |
| Reviser Seed | Reviver Seed | seed | revives an Item Master knower, who faints laughing; leaves a Plain Seed | 0 | 80 |
| Slip Seed | Sleep Seed | seed | Slip: the holder walks on water until the floor ends | 0 | 35 |
| Via Seed | Vile Seed | seed | "See-ya!", and the eater warps | 0 | 50 |
| Wander Gummi | Wonder Gummi | food | Blinker | 0 | 60 |
| Y-Ray Specs | X-Ray Specs | held | leader: items and foes hidden on the minimap; any other holder: Blinker | 0 | 900 |

The counterparts are Explorers of Sky's own pairs. The ticket's texture
examples read the Via Seed as a Warp Seed's and the Dough Seed as a Joy
Seed's; Sky pairs them with the Vile Seed and the Doom Seed (the Mystery
Dungeon Wiki's item pages and Bulbapedia's lookalike list agree), and both
wear those seeds' icons. The Gone Pebble is a projectile in Sky and is used
from the bag too, so `isThrowOnlyItem` is false for a lookalike. The
Gravelyrock is food in Sky, not a rock. A seed or berry lookalike is thrown
the way its counterpart is (`applyEffectOnHit`); the Reviser Seed, like the
Reviver Seed, is not.

The Plain Seed (`plain_seed`) is a real Sky item with no effect: eaten, it
fills the belly by `BALANCE.eatenItemBelly`. Sky's prices for it are 6 and
1. It is never sold or found, and only the Reviser Seed leaves one behind.
It is not a lookalike, so it sits in the wiki's seed table, and it has an
art order row of its own (`docs/art/orders/2026-12-04-berry-seed-icons.md`
row 16) because it shares the Stun Seed's brown seed until then.

The Dropeye Seed and the Slip Seed came with their statuses (see "Dropeye
and Slip" below). Both are eaten (+5 belly, as every seed) or thrown at
whoever they hit, through the ordinary `apply-status` kind.

### The disguise

Sky has no identify mechanic, so neither does this game:

- The pun name is always shown, with the counterpart's icon: each row's
  `texture` is its counterpart's (`berry-seed-icons.spec.ts` audits the
  seeds and the berry as `disguise`).
- Nine of them draw a subtly different copy of that icon, as Sky draws its
  lookalikes (2026-12-19): the Oren Berry, Reviser, Via, Dough and Slip
  Seeds, Gone Pebble, Gravelyrock, Mix Elixir and Wander Gummi. painnodanna,
  a player, drew them (`docs/art/lookalikes/README.md`). Each is the row's
  `lookalike.icon`, first in `itemIconChain` and on the floor
  (`floorItemArt`), with the counterpart's `texture` behind it, so a file
  that does not load shows the plain disguise. The Dropeye Seed, the Gaggle
  and Y-Ray Specs, the No-Slip Cap and the Plain Seed have no drawing yet and
  wear their sprite alone.
- `describeItem` shows the counterpart's Info text with its last full stop
  turned into "...?". The No-Slip Cap has no counterpart row, so
  `lookalike.disguise` holds that sentence in our own words (no Sky text is
  copied). The Gaggle Specs did too until the Goggle Specs arrived (§3.14).
- The dungeon bag wears the counterpart's face (`bagFace` in
  `item-target.ts`), whatever the lookalike's own effect kind: the same
  action list (`bagItemActions`), the same "who?", the counterpart's rows
  with their refusals, and the cursor where the counterpart puts it. The
  Dropeye Seed asks "who?" as the Eyedrop Seed does, and the Wander Gummi
  as the Wonder Gummi does; what lands on the pick is the lookalike's own
  effect. `lookalike-bag-face.spec.ts` sweeps every row with a
  `lookalike.of`. Two exceptions, both Sky's: the Gravelyrock and the Gone
  Pebble imitate ammunition, which has no Use, so they keep their own Use
  and follow their effect (the Gravelyrock picks an eater, the Gone Pebble
  acts on its user, `LOOKALIKE_TARGETED`). And the Reviser Seed is never
  offered to a fallen teammate, a list the Reviver Seed opens.
- The truth (`lookalike.truth`) is the wiki's alone: one "Lookalike items"
  table (`LOOKALIKE_TABLE`), on the items page of both the in-game wiki and
  the static site. No category table lists a lookalike, since there its row
  would say what the disguise says.

### The vocabulary

Every later block reads these and edits neither `item-registry.ts` nor the
language packs for lookalike text:

- `ItemDef.lookalike` (`of` or `looksLike` + `disguise`, and `truth`), with
  `isLookalike`, `isLookalikeFamily` (a lookalike or the Plain Seed),
  `lookalikeCounterpart` and `lookalikeLooksLike`.
- The `lookalike` effect kind, one variant per novel effect: `hurt-eater`,
  `species-pp`, `species-iq`, `sob-endure`, `see-ya-warp`, `reviser`,
  `dough`. A kind of its own so that no reader keyed on an existing kind
  picks one up (`pp-restore.ts`, the juice bar, `reviveFromHeldSeed`,
  `itemRevivesTeammate`, `isSupportiveEffect`, `hostResolvesItem`). The
  Wander Gummi keeps `apply-status: blinker`, which already does what it
  does. `executeEffect`'s `lookalike` case runs `lookalike-effects.ts`
  (below), the Dough Seed's included.
  `townUseKind` gives the kind no use in town.
- `HeldBonuses`: `foesTargetFirst` (Gaggle), `bagTurnsSticky` (No-Slip),
  `hidesOnMap` and `blindsNonLeader` (Y-Ray), with `minimapHidesFor()`
  beside `minimapRevealsFor()`.
- The log lines, `dungeon.log.lookalike.*` in en, es and ja, named in
  `shared/config/lookalike-log.config.ts` (`LOOKALIKE_LOG`), and the Y-Ray
  minimap notice `story.dungeon.status.y-ray-map` beside the Blinker's.
  The Gone Pebble's Endure says the status's own `enduring.applied`.

### Gaggle Specs (2026-12-15)

(Corrected 2026-12-20: the Goggle Specs are in the game now, §3.14, so the
Gaggle Specs imitate that row, `lookalike.of: 'goggle_specs'`, and wear its
icon and Info text like every other lookalike.)

Sky's item text says the holder stands out and is easier for enemies to
hit; it says nothing about Decoy, Invisible or Klutz. `EnemyAI.findTarget`
reads `foesTargetFirst` through `heldBonuses()`:

- The nearest holder in sight is the target, over a nearer body and over
  an ally's Efficiency Expert / Exp. Go-Getter priority.
- A decoy (a Substitute body, Follow Me) still wins over a holder.
- An Invisible holder is walked past like any Invisible body.
- Klutz turns it off, as it does every passive held item.
- On the floor host a party peer's mirror counts from the first presence
  tick: presence carries the held item's id (`hi`, 2026-12-19), and each
  `CombatSheet` re-states it.

### Reviser Seed, No-Slip Cap and Y-Ray Specs (2026-12-15)

Each reads the item through `heldBonuses()` / `workingHeldItem()`
(`held-item-gate.ts`), so Klutz turns all three off.
`lookalike-held.spec.ts` covers them, and the minimap's spec covers the
Y-Ray map.

- **Reviser Seed.** Held by an ally with Item Master when it faints
  (`TurnEngine.reviseFromHeldSeed`, beside `reviveFromHeldSeed`): the
  revive line, then the laugh, and the ally stays fainted. The seed in its
  hand becomes a Plain Seed, held and not stuck, and is persisted through
  `ITEM_GIVEN` (a dojo bout writes nothing home). A stuck seed does
  nothing, as a stuck Reviver Seed does. Its effect is the `lookalike`
  kind, so `reviveFromHeldSeed`, the leader's `tryReviverIntercept` and
  the bag's ally prompt never spend one. After the laugh the bag's
  Reviver Seed is not offered for that faint, because the ally stays down.
  Without Item Master, nothing happens.
- **No-Slip Cap.** While the leader or a local ally on its feet holds one,
  each personal turn (`processPersonalWorldPhase`) rolls
  `BALANCE.noSlipCapStickyChancePerTurn` on the seeded stream. A hit glues
  one clean bag pile down through `makeRandomItemSticky` and says
  `dungeon.log.lookalike.sticky`. The chance is 0.10, the owner's own number
  (below). Nothing is drawn while no cap is held, so a floor without one
  keeps its stream. The bag is the player's own, so in a party only the
  holder's player rolls, as with Collector's box.
  - **The rate: 0.10 a turn (owner, 2026-12-23).** One item about every 10
    turns on average. It is the owner's own number, on purpose between ours
    until then (0.02, an assumed value, one item every 50 turns) and
    Explorers of Sky's (about 0.27), so do not "correct" it to either.
  - **Explorers of Sky's rate, for reference.** Sky does not roll a flat
    chance. The holder counts its turns since the last item stuck, and the
    chance climbs with the count: 6% on the first turn, 50% by the fourth,
    certain on the seventh, then the count starts over. That is one item
    every 3.7 turns on average, the same as a flat 0.27. What a hit does is
    what ours does: one random clean item in the bag, and Klutz turns it
    off. Source: `TickNoSlipCap` in
    [pret/pmd-sky](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_02311010.c)
    and the chance table it reads (`ov10_022C4BE4`).
- **Y-Ray Specs.** On the leader, `markerShows` (the minimap's one
  visibility rule) refuses every family in `minimapHidesFor`, which is
  items and foes, on explored ground too, and the cursor's spoken line
  follows it. The `y-ray-map` notice takes the Specs' place under the map,
  and the Blinker's notice still wins over it. On anyone else (an ally, a
  foe, but not a party peer, who leads a team of its own) `isBlinded` is
  true while it holds them (`yRaySpecsBlind`). The AI walks it straight
  and swings when it is stopped, the Blinker AI half. It is derived from
  the hand rather than applied as a status, so taking the Specs off ends
  it, an Eyedrop Seed cannot, and no status icon shows.

### Dropeye and Slip (2026-12-15)

Two statuses of their own, `dropeye` and `slip` in `StatusType`, each
checked against Explorers of Sky: the Mystery Dungeon Wiki's item pages
for what the seeds do, and pmdsky-debug's symbol notes for how
(`IsPositionActuallyInSight`, `IsFloorWithoutDarkness`, `UpdateCamera`,
`GetMobilityTypeCheckSlip`, `DROPEYE_TURN_RANGE`, `SLIP_TURN_RANGE`).
`lookalike-statuses.spec.ts` covers both.

- **Dropeye.** Sky treats a Dropeye viewer as standing in a hallway
  wherever it is, and calls no floor free of darkness while it lasts. So
  `visibleTiles` takes a `dropeye` flag beside Blinker's: the lit-room rule
  is off, an undarkened or Luminous-lit floor darkens, and the box is the
  floor's own (`darknessSightTiles`), or `BALANCE.dropeyeSightTiles` (Sky's
  2) on a floor with no darkness. Blinker's smaller box wins if both flags
  are ever on, which the one slot below keeps a status pair from doing. It
  is the leader's, as Blinker's sight half is (`TurnEngine.visibleArea`),
  and the scene mounts its mask for either (`cutsSight`). Sky blacks the
  minimap out for Blinker alone, so Dropeye keeps the map, and the minimap
  needed no change. 40-49 turns (`BALANCE.dropeyeTurns`). Sky keeps
  Blinker, Dropeye and Eyedrops in one slot, so the Eyedrop Seed clears
  Dropeye too.
- **Slip.** Sky makes the holder a water walker, which crosses no lava.
  `statusTraversal` (status-engine.ts) is the one read of where a body may
  walk now: the cached species traversal with Exposed's walls taken off and
  Slip's water put on, never written back. The engine's `isWalkableFor`
  (allies, foes, every AI path) and the scene's check on the leader's step
  both read it. Sky's 127 turns are its "infinite", so Slip is untimed and
  lasts the floor. It is `beneficial`: a Wonder Tile, the team cures, the
  Heal Seed and Lum Berry, and the AI's "already statused" read all leave it.
- **One slot each** (2026-12-19). Sky's `statuses` struct (pmdsky-debug)
  keeps a family in one field: `blinded_class_status` holds Blinker,
  Cross-Eyed, Eyedrops or Dropeye, and `invisible_class_status` holds
  Invisible, Transformed, Mobile or Slip. A new one written there replaces
  the one already there. `STATUS_SLOTS` (status-engine.ts) is the modeled
  part of that, Blinker with Dropeye and Invisible with Slip, and
  `supersededBy` takes the old one off when the new one lands, as Nightmare
  takes a sleep off. The same state again is still refused, a member that
  is refused leaves the old one alone, and the new one rolls its own length.
  The replaced state goes quietly (the new one's line is the news), and the
  HUD and the Status panel show only the one left. A Slip walker on water
  that turns Invisible loses its Slip, so it can leave the water only onto
  ground. `lookalike-statuses.spec.ts` covers each direction.
- **Cures leave boons** (owner, 2026-12-19). A cure removes only bad
  statuses. A Heal Seed or a Lum Berry (the two items whose list is
  `'all'`) takes off every affliction and keeps the eater's own boons:
  Slip, Invisible, Protect, the screens, Safeguard and every other
  `beneficial` row (`isAffliction` in status-engine.ts, the read the team
  cures share). A walker standing on water when it eats one keeps its way
  off. Eaten with only boons on, the seed is spent and nothing happens.
  Thrown, it leaves the target's boons too. `lookalike-statuses.spec.ts`
  and `item-effects-claims.spec.ts` cover it.

### Where they come from (2026-12-16)

The last block (generator v19; docs/audit/loot-pool-sources.md §9 has
the mapping and every number):

- **Floors.** Each lookalike lies on the floors of its Explorers of Sky
  dungeons' namesakes (`shared/config/lookalike-loot.ts`, from Bulbapedia's
  location lists and #6021's ROM lists), at Sky's own share of a floor's
  item tiles where #6021 measured it and an assumed 0.15% elsewhere
  (`BALANCE.floorLoot.lookalikes`). `rollFloorItem` draws them in a step of
  their own after the treasure step, only on a floor a row covers, so no
  pool changed and no lookalike is `floorLoot`. Monster Houses follow the
  floor draw.
- **The Y-Ray Specs** lie on no floor: Sky sells them only at Zero Isle
  South's Kecleon shop. They are on dungeon Kecleon stalls from DL 70
  (`BALANCE.stallMinDungeonLevel`, `stallWeight` 0.25, one at a time) at
  Sky's 9,000 with the depth markup, and so on Ursaring's shelf, which is
  the stall's roll. Never at the town counter.
- **Nowhere else.** Every lookalike and the Plain Seed still carries
  `shopWeight: 0` and no `floorLoot`. `generate-market-items.ts` omits them
  from the market table (and `isVaultEligible` refuses them), so
  `TRADE_RULES` and `BOARD_REWARD_POOLS` are byte-identical.
  `features/wiki/lookalike-sources.spec.ts` reads every source the game
  draws an item from: both Kecleon counters' daily rolls, the dungeon stall
  and TM stall, Ursaring's shelf, Swalot's returns, the Wares, the juice
  bar, the café's dishes and meals, the craft outputs, the buried loot
  table, the deposit boxes, the market and board tables, every floor pool,
  the treasure sub-pool and the lookalike rows.
- The wiki's "Lookalike items" table has a "Where found" column, read off
  `itemSources` (`floorDungeons`, `stallFromLevel`).

### The bag-use effects (2026-12-15)

`features/dungeon/lib/turn-system/lookalike-effects.ts`, from
`executeEffect`'s `lookalike` case. Each is Explorers of Sky's, read off
the Mystery Dungeon Wiki's item pages. The +5 a berry, seed or drink gives
as it is eaten from the bag stays `fillBellyFromEating`'s
(`fillsBellyWhenEaten`), so no throw fills a belly.

| Item | Eaten or used | Thrown |
|---|---|---|
| Oren Berry | the eater takes 10 (`lookalike.hurt`); +5 | the target takes 10; a knock-out is the thrower's, and on a party floor the host counts it as the hit's damage |
| Via Seed | "See-ya!", then the Warp Seed's warp; +5 | the target says it and warps (not a host-owned foe on a puppet's board) |
| Mix Elixir | a Linoone (a regional forme too): all PP; anyone else: `nothing-for`; +5 either way | not thrown |
| Gravelyrock | +11 belly for anyone (Sky's Fullness +11, the row's `belly`), max belly +5 eaten full (the apples' rule); a Sudowoodo or Bonsly also gets +10 IQ, anyone else `nothing-for` | not thrown |
| Gone Pebble | the three sobbing lines, then Endure; no belly | 10 damage, lobbed |
| Wander Gummi | Blinker; no belly (Fullness 0), no IQ | not thrown |
| Reviser Seed | eaten: +5, nothing else | not thrown |
| Plain Seed | +5 (`heal-belly`) | caught |

- **Faints.** An eater its own Oren Berry knocks out goes down in the
  turn's `settleFaints`, as recoil does, and a Cheek Pouch does not heal
  it back. A thrown one runs the defeat pipeline with the thrower as
  killer.
- **IQ.** The Gravelyrock emits `ITEM_IQ_GAIN` for its species only, and
  `SaveService.gummiGainFor` asks the same gate (`speciesIqGain` in
  `pmd-gummi.ts`, over `species-gate.ts`). `feedGummi` refuses anything but
  a Gummi, so the home bag never feeds one. A seeded run writes nothing.
- **The Reviser Seed** never stands in for a Reviver Seed:
  `TurnEngine.nextReviverSeed` names its seeds by id.
- **The picker.** The Mix Elixir keeps its disguise (owner, 2026-12-15):
  every row is the Max Elixir's PP row, a Linoone's or not, as Explorers of
  Sky shows nothing that would tell them apart.
- **Where it resolves.** None is host-resolved (`hostResolvesItem`): the
  HP, PP, belly, warp and Endure of a bag use are the owner's, as the
  other non-host items' are.

### Open items

- #6643 done: the bag-use effects (the Oren Berry, Via Seed, Mix Elixir,
  Gravelyrock, Gone Pebble and Reviser Seed eaten from the bag), below.
- #6643 done: the Dough Seed's effect (`layDoughSeedPiles`).
- #6643 done: the Gravelyrock's row and `truth` say what the game does
  (Sky's Fullness +11 for any eater, the IQ its species' alone); the effect
  reads the row's `belly`, and `lookalike-effects.spec.ts` holds the words
  to the row's numbers.
- #6643 done: the held lookalikes' readers (Gaggle targeting, No-Slip
  stickiness, the Y-Ray Specs on the minimap and on a non-leader holder),
  and the Reviser Seed held by an Item Master ally.
- #6643 done: the No-Slip Cap's rate, `BALANCE.noSlipCapStickyChancePerTurn`
  0.02 → 0.10, the owner's own number (2026-12-23), with Explorers of Sky's
  rate found and recorded above.
- #6643 done: a party peer's held item on presence, so the floor host's
  mirror draws attacks with Gaggle Specs before that peer's first strike.
  Presence `hi` carries the item's id ('' for none; an id this build does
  not know reads as none), `applyPeerPresenceToMirror` gives it to the
  mirror, and each `CombatSheet` still re-states it. A sealed Dojo seat's
  presence may name only its declared item or none (`sealPresence`).
- #6643 done: the lookalike-statuses block, the Dropeye Seed and the Slip
  Seed with their statuses.
- #6643 done: a Heal Seed or a Lum Berry leaves Slip and the eater's other
  boons (owner, 2026-12-19: cures remove only bad statuses), "Cures leave
  boons" above.
- #6643 done: the bag gave two disguises away (the Dropeye Seed and the
  Wander Gummi did not ask "who?"). Every lookalike wears its counterpart's
  bag face now (`bagFace`, `lookalike-bag-face.spec.ts`).
- #6643 With a teammate down, Use on a Reviver Seed opens the fallen-teammate
  list and Use on a Reviser Seed eats it at once, so a co-op player can tell
  them apart. A body list for the Reviser would route a peer revive the
  seed cannot perform.
- #6643 Town's item use still tells the Gummis apart: the Wonder Gummi can
  be fed to a Pokémon in town (`townUseKind`), the Wander Gummi cannot.
- #6643 done: Sky's one-slot rules: Dropeye replaces Blinker (and back),
  and Invisible replaces Slip (and back), under "Dropeye and Slip" above
  (`STATUS_SLOTS`).
- #6643 done: where the lookalikes are found (their EoS dungeons' floors,
  the Y-Ray Specs on deep stalls), generator v19, above.
- #6643 The Plain Seed's own icon, art order row 16.

## §3.13 Wild Pokémon pick up floor items; the throw sound (owner, 2026-12-19)

Epic #85, from a player's Discord list. Two regulars objected to allies or
foes filling the bag with litter. The owner chose option 1 of four: enemies
pick up floor items as in Explorers of Sky, with a log line, the pickup
sound and a drop on KO. Foes get no IQ skills for now, and a throw gets a
sound. Allies did not pick up either, until §3.13.1 gave them a rule of their
own that a player can switch off.

**The rule** (`turn-system/wild-pickup.ts`). EoS's own routine is
`TryNonLeaderItemPickUp` (pret/pmd-sky `src/overlay_29_0230F810.c`): a body
that is not the leader and ends a step on a floor item takes it. A wild puts
it in its one held slot, leaves it when that slot is full, and never takes a
mission's item or a ware still in the shop. Here:

- A wild with empty hands that ends a step on a floor item holds it
  (`TurnEngine.wildPickUp`), on the floor's authority only: solo, or the
  floor host in a party. It runs from the queued step drain the traps
  spring in, after the walk, and draws nothing from the seeded stream.
- Never a boss, a shopkeeper, a decoy or a teammate. Never a stack (a hand
  holds one item and no count), a Poké pile, a shop ware, a mission's item,
  or a category a Pokémon does not carry: a Key, a box, an Egg, furniture,
  materials and tools stay where they are (`WILD_PICKUP_CATEGORIES`).
- The held item works for its holder as it does for anyone (a Power Band's
  Attack, `applyHeldStatBonuses`), and it drops where the holder faints
  (`dropCarriedItem`, which already returned a Magician's or Pickpocket's
  loot). A wild never uses what it holds.
- The log line (`dungeon.log.item.wild-picked-up`) and the pickup sound come
  only when the leader can see the tile (`canTarget`, the Z-targeting rule).
  Out of sight it is a silent change, as a wild's walk over a trap is. Either
  way the tile goes out as a party claim (`FLOOR_ITEMS_CONSUMED`, cause
  `pickup` or `unseen-pickup`), so it leaves every teammate's floor.

**The throw sound** (`shared/config/throw-sfx.config.ts`). The thrower
already whirled before a launch (§3 item 6, `item-throw-animation.ts`), but
a throw made no sound until a hit. Now the item leaving the hand plays
PMD's own `DUN_Throw_Arc` for an arcing flight or `DUN_Throw_Spike` for a
straight one (`itemThrowArcs`, the same rule the tween draws by), on every
screen that draws the flight (`animateItemThrow`'s `onLaunch`). Both MP3s
were encoded from the rip's Ogg into `cdn-upload/` and wait on the owner's
upload (`PENDING_UPLOAD`); until then a throw stays silent.

### Open items

- none (owner's call, 2026-12-19): foes using what they hold (eating a
  healing item when hurt, throwing a held throwable) and IQ skills for wild
  Pokémon were left out of option 1.
- none (accepted limit, shared with the Pokémon trap; an ally's Pickup names
  its holder on the claim since 2026-12-25, so a refusal empties that hand):
  in a party the floor host claims a wild's tile through the ordinary
  claim. If the ledger refuses it (a teammate's claim on the same tile still
  in flight, which needs that teammate to have stood there and left within
  the round), `onClaimRejected` treats it as the host's own lost race and
  takes one of that item out of the host's bag. A foe's held item is not on
  the wire either, so after a host hands over, the new host's foes hold
  nothing.

## §3.13.1 Partners pick up floor items (owner, 2026-12-26)

From a player's idea. **Item Gatherer** is an IQ skill of this game's own
(`OWN_IQ_SKILL_ROWS`, `pmd-iq.ts`): every Pokémon of every IQ group knows it
from IQ 0, and it is on until the player switches it off for that Pokémon with
the switch every IQ skill has (`iqSkillsOff`). There is no other setting. The
name and its line are the first proposal and wait for the owner's word.

**The rule** (`TileInteractionHandler.allyTakesFloorItem`). An ally that ends
a step on a floor item puts it in the team bag, or a Poké pile in the run's
money, with the leader's own event (`ITEM_PICKED_UP`), sound and party claim,
and a log line that names the ally. The swap with the leader is such a step.
It never leaves its path for an item: no planner reads the skill. It draws
nothing from the seeded stream. As under the leader, an item taken off a trap's
tile leaves the trap unsprung.

**What it leaves**, without a word:

- anything the bag has no room for (no swap prompt: that is the leader's);
- Kecleon's goods, on a hostile carpet too, and a ware still owed for;
- a job's item, and any copy of what an open find or delivery job asks for;
- what the leader put down, swapped out, dropped to a Trip Trap or threw on
  this floor (`TileState.hasItem.putDown`; in a party, whatever came out of
  any player's bag);
- every item of the tutorial floor, whose lessons start on the leader's pickup;
- what the party's rules refuse the leader (doc 100 §4.8).

**In a party** only the owner's own client walks an ally, so only it picks up
for it, and two allies on one tile are settled by the floor host's claim like
two leaders. A follower's ally farther from its leader than the host grants a
claim (`FloorHost.reachesItem`), and the ally of a downed leader, whose claims
the host drops, leave the item.

**Seeded runs** (doc 87 §4.3). A Daily Descent or a Weekly Trial plays without
it until generator 23 (`ALLY_PICKUP_GENERATOR`, `lib/ally-pickup.ts`), which
every player starts on the same game day: 23 came with doc 109, and plays from
2026-12-31. The skill itself moves no floor, so
it is no reason for a bump. Every other run has it at once.

Nothing new is saved. A run parked before the skill existed resumes with it on.
The IQ lists (the team's IQ skills panel and the Status sheet) are never empty
now, so they say how to learn more under a Pokémon that knows only this one
(`knowsOnlyFirstIqSkills`).

## §3.14 Goggle Specs, Scope Lens and Weather Band (2026-12-20)

Discord (phearow's "Regarding Held Items and TMs", 2026-12-12, epic #85):
Heal Ribbon, Mobile Scarf, Patsy Band or Scope Lens, Weather Band and
Goggle Specs asked for, Goggle Specs first. The owner's answer (2026-12-19):
the Goggle Specs first, then the Scope Lens and the Weather Band. The Mobile
Scarf is held: a Ghost already walks through walls here, and the_pelipper's
point is that the scarf would make that stronger still. The Heal Ribbon
waits on the Mobile Scarf's call.

All three are counter-only held rows: `shopWeight: 1`, `maxPerStock: 1`,
and `stallWeight: 0`, so no dungeon stall offers them. A stall's stock is
drawn from the floor seed, so a new stall row would move every seeded
floor's stall and need a generator version. Each reads through
`heldBonuses()` / `workingHeldItem()`, so Klutz turns it off.

| Item | Icon | Buy / sell | What it does |
|---|---|---|---|
| Goggle Specs | `Specs_LightBlue` | 1,800 / 550 | the leader's minimap shows every trap, found or not, explored or not |
| Scope Lens | `Scarf_Yellow` | 1,500 / 450 | `BALANCE.scopeLensCritBonus` (+0.15) on the holder's crit chance |
| Weather Band | `Belt_White` | 1,200 / 350 | sandstorm, hail and snow do not chip the holder |

The CDN has no lens and every band color is taken, so the Scope Lens wears
the yellow scarf and the Weather Band the white belt, two icons no other
row wears. The Gaggle Specs now wear the Goggle Specs' icon (§3.12).

**Goggle Specs.** A fourth `MinimapReveal` family, `traps`. The engine
hands the store every hazard nobody has found
(`DungeonTurnStore.minimapHiddenTraps`, beside `minimapTraps`), as it hands
it every buried item, and the minimap's one rule, `markerShows`, draws an
unfound trap only while the leader's reveals include `traps`. Walking past
does not show one (`walkedTo` false, as for a buried item). A found trap
shows on walked-to ground as before, and with the Specs on unexplored ground
too. A trap the Specs show is the same orange cross as a found one, and the
notice under the map says the Specs are on (`story.dungeon.specs.goggle-active`).
The reveal is the map's alone: the floor still hides the trap, stepping on
it still springs it, and partners still route only around revealed traps.
That is the line the Gaggle Specs' disguise has shown as the Goggle Specs'
Info text since 2026-12-15. The Specs reveal no Pokémon: nothing in this
game hides a Pokémon from the player (Invisible only keeps foes from
picking the body out), so there is nothing for that half to show.

**Scope Lens.** `held.critBonus`, added in `CombatResolver`'s crit roll
beside the IQ and ability bonuses. It raises the threshold of the one crit
draw and draws nothing more, so a floor's stream keeps its shape. The +0.15
is ours, the same as Sharp Shooter and Super Luck: Sky's figure is not in
this repo's data.

**Weather Band.** `held.weatherProof`, read by the turn engine's
`chipImmune` beside the type and ability immunities. The band covers the
weather's chip and nothing else: the floor's weather still moves the
holder's move power, accuracy, Weather Ball and its weather abilities, so
the Info text says "sandstorm, hail and snow do not hurt it" rather than
"ignores the weather". Explorers of Sky gives each Pokémon an apparent
weather; this game has one weather per floor, read in about fifteen places,
which the band does not change.

`scope-lens-weather-band.spec.ts` and `goggle-specs-minimap.spec.ts` cover
all three.

### Open items

- none (owner, 2026-12-19): the Mobile Scarf is held, and the Heal Ribbon
  is decided after it.
- none (a pmd-shared job): `market-items.generated.ts` and the catalogs
  regenerated from this registry in `libs/pmd-shared`, then the pin bumped
  here. Until then `validate:market-items` reports the three rows.

## §4 Effect execution

Refactor `item-use-handler.ts` from a switch into an executor keyed by the
`ItemEffect` union (`heal-hp`, `heal-belly`, `restore-pp`, `cure-status`,
`apply-status`, `damage`, `warp`, `stat-stage`, `revive`, `escape`,
`room-effect`, `teach-move`, `permanent-stat`). Each executor is a pure-ish
function over turn-store state + EventBus emissions → unit-testable per
effect (doc 11).

## §4.0 The limit on permanent boosts (owner, 2026-12-29)

Vitamins and the Life Seed used to add up without end. Now a stat has a most,
the same for every species, so a weak Pokémon can catch up with a strong one:

- Attack and Sp. Atk come to 450 at most, Defense and Sp. Def to 550
  (`BALANCE.boostLimits`). What a Pokémon can take is that less its species'
  own stat at level 100, whatever its level is now, so a vitamin that was
  accepted never stops counting. Speed has no vitamin and takes none.
- Max HP stops at 999 from everything together. A Life Seed is taken while any
  of its HP would still count.
- The limit is measured on the species itself. A Mega or another battle form
  comes on top; a regional form is its own species.

`shared/lib/permanent-boosts/boost-limits.ts` is the one place that answers it.
It holds where a body is BUILT (`applyPermanentBoosts`, so our own team, the
sealed fighter and the Status panel) and where a teammate's numbers arrive
(`boost-ceiling.ts`, presence and combat sheets), so a larger number in any
save or on the wire does not count. At the limit a vitamin or a Life Seed is
refused before it is spent, in a dungeon, in town and at the juice bar.

**An older game in the party.** It still counts its own extra vitamins on its
own screen and sends the finished numbers. A game with the limit holds them to
it, so every new game sees the same body. Who resolves a hit decides which
counts: with a new floor host the limit holds for everyone, with an old one the
older game's numbers still do. Each side reads the other's messages as before,
so nobody is dropped.

**The extra ones come back.** `SaveService.returnExtraBoosts` runs on every
visit to the square and as a Pokémon joins (a gift, a trip home from
Minecraft): what is over the limit goes to storage as the items it came from,
or to its locked bin when storage is full, and the boost comes down. The items
carry a mark of which boost they are for, so a tab closed half way finishes
without giving twice. An evolution into a species that takes less does the same
in the write that changes the species. One message lists what came back.
`pnpm sim:boosts` plays a fully boosted team against the same team with none.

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
   (no dialog open, move wheel closed, the player's turn or a round held up past
   `BALANCE.roundHoldMenuMs`), and Back closes to the floor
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
