# 08 — Hub World (Pokémon Square)

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

When this doc was written the hub scene was a stub that auto-warped to the
dungeon after 2s, on the Tiled map "pokemon-square-final.json". (Corrected
2026-10-12: that is history. The hub is the town's home base today —
`HubWorldScene extends DistrictScene`, `features/town/scenes/hub-world/hub-world.scene.ts:206`,
configured by `HUB_DESCRIPTOR`, `hub-world/square-stations.ts:458`, whose
map is the in-repo `public/maps/square.json`, `square-stations.ts:461`; the
painting stays on the CDN.) This doc turns it into the game's home base. All hub
UI is **Angular overlay** (Aria patterns, WCAG 2.2 AA — repo requirement),
not Phaser-drawn text; Phaser handles the town, NPCs, and walk-up triggers.

## Layout

**Where each station stands is written down once, in doc 32 §3's table** —
which stations the square keeps, which went north to the Guild Grounds, which
went south to the Landing, which went west to the plot, and why each. This doc
describes what a station DOES; doc 32 describes where it is. Do not restate a
coordinate here.

Three facts that follow from it and are worth having in one place:

- The square is one outdoor map among four, and all four run on
  `features/town/scenes/district/district.scene.ts` — the square included since doc 32
  §6 H4. A new station is a row in a map's station table plus an
  `openStation` case; it is not scene plumbing.
- The square's table is `hub-world/square-stations.ts` (eleven stations, three
  roads, the descriptor). It is free of Phaser on purpose: `hub-station-reach`
  walks every row against the shipped collision fixture, and
  `hub-ambient-props` measures the scenery against the same points.
- No two stations in town stand closer than **64 px**, and the walk-up radius
  is one knob for every map (`BALANCE.walkUpPromptRadiusPx`). That rule is
  what doc 32 §1's clutter measurement produced, and the reach specs enforce
  it per map.

## Stations (walk up + interact key → overlay)

### 1. Dungeon gate / world map
- Lists unlocked dungeons (registry order) with: display name, DL /
  recommended level, rank band badge, boss silhouette (revealed after first
  clear), active mission markers.
- Select → party confirmation panel (current party, bag summary) → enter.
- This replaces today's auto-warp and the debug map selector as the way
  players reach dungeons.

### 2. Bulletin board
- Tabs: **Daily missions** (today's seeded board, doc 05 §2), **Rescue jobs**
  (open player rescues, doc 05 §4), **Accepted** (up to 8, abandon option).
- Turn-in happens here: completed missions show "Claim" → reward + RP
  ceremony (rank-up check, doc 04).

### 3. Kecleon Shop (rotating)
- Daily stock: 6–10 items rolled from `item-registry.ts` `shopWeight`,
  seeded by `hash(dateUTC + 'shop')` — same rotation for everyone, matching
  the daily board; stock quality/size scales with team rank tier.
- Buy/sell at registry prices. Money is the existing `Player.money`.
- **How many** (owner 2026-12-31): Buy, Sell and Buy back have a number, from
  1 to what can really be traded: the stock, the purse and the bag's room;
  the loose copies; the copies listed. Holding the minus or plus moves it.
  Holding the button never trades twice, and two or more ask first. A trade
  of many is one trade: all of it or none. A starred item sells one at a time.
- (In-dungeon Kecleon shops — PIGO already generates the tiles — reuse the
  same overlay with floor-local stock and the classic "pay before you leave
  the carpet" rule; thief mode = every enemy aggros, is a post-launch gag.)

### 4. Kangaskhan Storage
- **Item storage** (cap by rank, doc 04; the two limits are doc 57).
  Deposit/withdraw items.
- **Store or refill** (owner 2026-12-29), one button on the bag tab, opens the
  one panel for moving many items at once (`StoreRefillDialogComponent`). It
  says what a press will do before it is made, stays open after one, and holds:
  - **Deposit whole bag**, with the switch **Keep starred items in the bag**.
    On until turned off, and remembered in the save's synced settings
    (`keepFavoritesInBag`, written only as off). A starred item stays whole.
    The home chest's panel ("Store home items") has these two and no refills.
  - **Refill quick slots** and **Refill starred items**, below. Refilling never
    looks at the switch: it only says what storing leaves behind.
- **Refill quick slots** (owner 2026-12-27) and **Refill starred items** (owner
  2026-12-29), Kangaskhan's only. For each quick slot in order (doc 69 [I]), or
  each starred item in the order they were starred, it brings the bag up to one
  stack of that item from storage:
  what a run sets out with (doc 104 §7), one copy of an item that does not
  stack. Loose copies in the bag count and stuck ones do not. Waiting copies
  are taken after the free ones. The bag's free slots limit it, in that same
  order. One line says what came and what fell short, or why nothing did.
  The plan is `planBagRefill`, the save `SaveService.refillQuickSlots` and
  `refillFavorites`.
- _Corrected 2026-10-12:_ this section used to give Kangaskhan the **Pokémon
  roster** as well. The roster moved to the Register at Chansey's desk on
  2026-07-21 (`storage-dialog.component.ts:205`), and doc 59 §3.7 makes the
  Register the Pokémon storage box.
- In-game menu UI: list + detail panes, keyboard navigable.

### 5. Team management
- Choose leader + up to 2 party members from roster (doc 03 §4); assign held
  items; view badge/rank card. Editing allowed only here.
- Where every other way into this dialog goes, and what Tab → Team shows
  instead: [doc 59 §3.1](59-menus-and-entry-points.md).

### 6. Quiz tent
- NPC that re-runs the personality quiz (scene exists) any number of times.
  Retaking adds the result to the roster as a new starter and makes it the
  leader (2026-12-27); the old leader takes the slot it came from, and it
  never wipes progress. Chansey changes the leader back.
  First-run behavior + persistence rules live in doc 09 §5.

## Scene flow changes

- After Preloader → MainMenu: **quiz only if profile lacks `quizCompletedAt`**
  (doc 09), else straight to HubWorld.
- Dungeon exit/clear/fail always returns to HubWorld (with results summary
  overlay first).
- Hub gets ambient NPCs (a few wandering species using existing sprite +
  animation systems) for life; interactions optional flavor lines.

## Definition of done (M4)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Auto-warp removed; interact triggers on mapped station tiles
- [x] Dungeon gate with unlock list + party confirm + enter
- [x] Storage + team management overlays (roster CRUD, held items)
- [x] Kecleon shop with seeded daily rotation + buy/sell
- [x] Bulletin board overlay (missions land in M6; board shell + dailies read in M4)
- [x] Quiz tent + conditional quiz-on-first-run flow
- [x] All overlays keyboard-navigable + screen-reader labeled (repo a11y bar)

## Open items

- none (nothing left undone: every station and Definition of done box
  shipped by 2026-09-21; where each station stands is doc 32 §3's, and the
  in-dungeon Kecleon shop's thief mode is built in `kecleon-shop.ts`)
