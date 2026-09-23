# 45 — The Restaurant: a multiplayer cooking game

_Provenance: **written by a fleet job as a proposal**, not by the owner — fleet
job #1158, 2026-09-23, from the owner's brief the same day ("an in-depth,
detailed cooking game inside pmd-online … a restaurant building in the hub
with a great exterior … Pokémon customers walk in, sit at tables and order …
you cook it … everything must stay in sync in multiplayer"). **Design only:
nothing under `src/`, `libs/` or api-time changes until the owner approves it
and the tickets in §11 are filed.** Doc 18 is what happens when a fleet
proposal is read as a work order. The three calls that are the owner's are
marked **Decision for the owner**, with options and a recommendation; the
recommendation is not an approval. Everything else is decided here and says
why, so it can be argued with._

Links: [doc 10](10-multiplayer.md) (Trystero rooms, host = lowest peer id,
authority buckets §2.1) · [doc 39](39-intent-reliability.md) (per-sender seq,
the host's "seen through N" watermark, one outbox timer — designed, not built)
· [doc 26](26-minigames.md) (the Play Yard's table protocol, `MinigameDef`,
rule 4 "no clock in the state"; §10 the Stadium room) ·
[doc 22](22-home-building.md) / [doc 31](31-decoration-objects.md) (interiors,
furniture, swatches from dungeon atlases) · [doc 32](32-town-districts.md)
(the districts, station markers) · [doc 19](19-town-features.md) (the
`TOWN_FEATURES` gate) · [doc 42](42-art-backlog.md) (the art prompts reused
in §5.4).

All code references were read on `main` @ `16a824b` (2026-09-23).

---

## Owner summary (one page)

**What you get.** A café on the Guild Grounds with a lit facade. Walk in, and
the front room is a lobby: sit at the chef's table with whoever from your
party wants to cook (up to four chefs; anyone else watches). The host picks
a **blueprint** — one of three kitchen layouts, painted in the walls and
floor of any dungeon they have cleared — and a **menu** of 3–5 dishes; any
chef can veto once. Then a four-minute **service**: Pokémon walk in, seat
themselves, and wave; you walk over and a **speech bubble** shows what they
want. You fetch berries and apples from crates, chop them, boil them in a pot
or fry them in a pan before they burn, press juice, plate it, carry it to the
table, bus the dirty plate back and wash it at the sink so there is a clean
one for the next order. Tips for speed, a combo for not losing anyone,
one to three stars at the end, Poké for everyone. Between services the café
levels up: new dishes, new layouts, and appliances that stay (a second stove,
a sharper knife, a Chansey who washes up).

**Where it comes from.** Overcooked's shared-kitchen chaos and its
chop/cook/plate/wash loops; PlateUp's table service and a restaurant that
persists between runs; Penguin Diner's seat → order → serve → tip rhythm.
What we leave out, and why, is in §1.6.

**How it stays in sync.** The whole service is one pure, seeded,
integer-maths state machine that steps at 20 ticks a second (§3). The host
orders everyone's button presses into tick-stamped frames; every client runs
the same machine on the same frames, so all of them hold the whole state —
which is why customers cost **zero** bandwidth and why a host can drop out
mid-service without anyone noticing more than a hitch. Your own chef moves
the instant you press (prediction); everything you pick up or put down
lands one round trip later. It is the first real-time synced room this game
has, so it builds doc 39's seq / watermark / outbox for its own channel
first — the floor and the Play Yard are not touched.

**What it costs.** Nine code tickets and one operator batch (§11). R1 (the
machine) has no dependencies; R4 and R5 run in parallel after R2. **v1 needs
no new art**: the room is drawn from primitives and furniture that already
has sprites, like the Stadium was (§4.5); the painted facade and nine
kitchen sprites are the operator follow-up.

**Three decisions only you can make** (full text in §10):

| # | Question | Recommendation |
|---|---|---|
| **D1** | Name and keeper | **Spinda's Café** — EoS's own café, and its theme (`explorers_of_sky/1-27-spinda-s-cafe`, 178 s) is already on the CDN |
| **D2** | How much a service pays, and how a party shares it | Everyone is paid the team's takings **÷ chefs × a party bonus** (×1.0 solo … ×1.45 at four), roughly 250–600 Poké a service; full pay for the first **five** services a (local) day, half after. Ingredients are free |
| **D3** | When it opens | The Charter + **Tiny Woods cleared** (slow path: Bronze rank); the unlock scene is a short solo tutorial shift |

---

## §1 The experience

### §1.1 The building

The café stands in the **north-east corner of the Guild Grounds**, beside
Shuckle's painted juice counter (the `juice` marker, 584,152) — §5 has the
placement argument. From the town road you see a two-storey front drawn the
way the Stadium's marquee is (`club-marquee.ts`): a striped awning in Spinda's
cream and red, a hanging sign in crisp world text, warm lit windows, a
chimney that puffs while a service is running inside, an A-frame board
showing **today's special** (§7.4), and two `stump_table`s with berry
baskets on the lawn where ambient customers sit. When your party is mid-
service in there, the sign reads **"Busy — N chefs"** (read from presence),
so friends in the square can see where everyone went.

Walk up, `[E] Spinda's Café`, and you are inside.

### §1.2 The lobby

The front room is the dining room with the lights half up. At the back is
the **chef's table** — the Play Yard's table pattern (doc 26 §3): sit, stand,
spectate, ready. Anyone in your party who walks in sees everyone else as
ghosts (presence `restaurant`) and can sit.

- **Seats.** Up to **four chefs** — four is Overcooked's number, and the
  launch layouts are sized for it. A party session holds up to eight
  (`MAX_PEERS = 7` + self, `party-session.service.ts:306`); the rest
  **spectate**: they watch the service live and are seated first for the
  next one.
- **Late joiners.** Someone who walks in mid-service spectates (they get a
  snapshot and watch in real time) and is queued for the next service. There
  is no mid-service drop-in: the chef roster is fixed at the first tick,
  which keeps the machine's input space closed (§3.6).
- **Blueprint pick.** The host (the table host, lowest peer id among the
  seated, `electTableHost`) picks a **layout** and a **palette**. Every
  other chef can **veto** a pick once per lobby; a veto with at least half
  the seated chefs behind it rejects the pick and the host picks again. Why
  host-picks-with-veto and not a vote: a vote with four people is a minute
  of menus before every four-minute service; a veto costs nothing unless
  someone minds.
- **Dish pick.** The host picks **3–5 dishes** for the service's menu from
  **the host's unlocked dishes** — it is, in the fiction, the host's café
  that everyone is cooking in (PlateUp's model). The same veto applies.
  A quick-start button fills the menu with the layout's default three.
- **Ready-up.** When every seated chef is ready, the host's **Start** sends
  the seed, blueprint, menu, chef roster and assist settings (§6.4) in one
  ordered event. A countdown (3-2-1, skippable by reduced motion) and the
  lights come up.

Solo is the same room with one seat taken and no one to veto.

### §1.3 The service

A service is **4:00** (tunable per layout, 3:00–5:00).

1. **Customers arrive on a curve** — slow for the first minute (one group
   every ~40 s), building to a rush in minute three (one every ~12 s), with
   **last orders** at 0:30 left: no new arrivals, finish what is open. The
   curve scales with the number of chefs (§2.6). Groups are one or two
   Pokémon in v1.
2. **They seat themselves** at a free table (Penguin Diner's walk-in, not its
   drag-to-seat — dragging a customer is a contested action in multiplayer
   for no gameplay gain). A full room means a queue at the door, and a
   queue has patience too.
3. **Seated, they wave** (a `!` bubble). A chef walks up and interacts:
   **the order bubble opens** over the table — dish icon and name — and a
   ticket joins the HUD rail. Taking the order is a deliberate beat, because
   it is the moment the owner described and because it gives a quiet chef
   something to do.
4. **You cook** (§2): crates → board → stove/juicer → plate → table.
5. **Serve** by carrying the finished dish to that table and interacting.
   The customer eats (~10 s), leaves Poké and a **tip** on the table
   (bigger the more patience was left), and leaves a **dirty plate**.
   Someone has to **bus** it (pick up the plate) before the table frees, and
   **wash** it at the sink before it is a clean plate again. Run out of
   clean plates and the whole kitchen stalls — that is the washing loop's
   entire point.
6. **Patience** is a visible meter per ticket and over each table, in three
   stages (content → impatient → cross, with the Pokémon's face and an
   emote). Run out and the customer storms off: no pay, and the **combo**
   breaks.
7. **Combo.** Every served order without a lost customer in between adds
   to a multiplier (×1.0 → ×1.5 in steps of 0.1), shown by the score.
   Overcooked's tip combo, and the thing that makes a good team feel good.
8. **Burning.** A pot or pan left on the heat after it is done starts a
   warning (flashing icon, a hiss, a live-region line), then burns: the
   contents turn to char and the pot must be emptied in the bin. Fire
   spreading is a later mechanic (§2.7).

### §1.4 The end

At 0:00 the doors close; food still on the stove is lost, customers still
seated leave content (no penalty). The **results** dialog shows: dishes
served per dish, customers lost, best combo, tips, the team score, **stars**
(1–3 against the layout's thresholds, scaled for the chef count and the
assists — §7.2), and each chef's pay. **Continue** puts everyone back in the
lobby with the same picks; **Leave** walks you out of the door.

### §1.5 Progression and variety

- **Café level** from stars earned (every service counts, including as a
  guest). Levels unlock dishes (§2.5's tier column) and layouts.
- **Palettes** are the swatch rule (`swatch-registry.ts` header: "you can
  only decorate with a place you remember"): any dungeon you have cleared.
  Zero art cost — every dungeon atlas carries a full `wall` and `floor` set.
- **Appliances** — PlateUp's persistent upgrades, bought with Poké from
  Spinda between services and kept forever: a second stove, a second board,
  the Kecleon knife (chop 30% faster), a bigger plate rack (+2 plates),
  Chansey at the sink (washes one plate every 6 s on her own), a bell at
  the pass (customers wait 10% longer). In a party, **the host's appliances
  are the ones installed** (their café), and every chef's own level and
  unlocks advance.
- **Daily special** — one dish a day, picked from the UTC day key with
  `utcDayKey` + `hashString` from `pmd-contracts`, so it is identical for
  everyone and computed offline (no server). Serving it pays ×1.5 and it is
  on the facade's A-frame.
- **Records** — best score and stars per layout, on the Spinda dialog.
  No leaderboard in v1 (it would need the server; see §8.4's future note).

### §1.6 What we take, and what we don't

| From | Take | Leave, and why |
|---|---|---|
| **Overcooked** | Shared kitchen; chop/cook/plate/wash loops; burning; fixed one-screen camera; tips and combo; 1–3 stars | **Throwing** items (a contested physics action with no clean host arbitration — later maybe); **moving kitchens** and level gimmicks (later, as palette hazards §2.7); the 2-chef swap in solo (we scale the curve instead) |
| **PlateUp** | Table service by chefs; a restaurant that persists between runs; appliances/automation as upgrades; host's restaurant | The roguelite day-by-day run and its card drafts — a four-minute service is our unit, not a week of in-game days; decor affecting customers (the café's decor is its blueprint) |
| **Penguin Diner** | Arrive → sit → order → eat → pay → bus → tip; patience hearts | Dragging customers to seats (contested in multiplayer, and a mouse idiom that does not map to a pad) |

---

## §2 Kitchen mechanics as data

Every number below is a default for `BALANCE.restaurant` (§2.8); every
table is data a ticket can extend without touching the machine's code.

### §2.1 The grid

A blueprint is a grid of **16 px cells** (the home interior's `CELL_PX`).
Every cell is one of: `floor` (walkable), `wall`, `counter` (a surface that
holds one thing), a **station** (a counter with a verb), `table` (customers
eat here; chefs serve across it), `seat`, `door`, or `path` (customer-only
floor). Chefs walk on `floor`; customers walk the blueprint's authored
**customer path** (§4.2), never pathfinding.

### §2.2 Stations

| Station | Holds | Verb (interact = E / A) | Work (hold = Space / X) | Timer | Notes |
|---|---|---|---|---|---|
| **Crate** `crate:<itemId>` | infinite source | take one raw ingredient (hands must be empty) | — | — | keyed to an `item-registry.ts` id; art = the item's own texture on a `berry_basket_*` / `storage_box` |
| **Counter** | 1 thing | put down / pick up / combine onto a plate | — | — | the default surface |
| **Chopping board** | 1 ingredient | put down / pick up | **chop** | 1.5 s (gummi 1.0 s, big apple 2.5 s) of work | progress persists if you walk away; two chefs cannot work one board |
| **Stove** | a **pot** or a **pan** | put a pot/pan on/off; add ingredients to what's on it | — | pot: **boil** 12 s (+2 s per ingredient past the first); pan: **fry** 6 s | starts on its own once something is in it; warning at done + 4 s, **burnt** at done + 8 s (pan: + 3 / + 5) |
| **Juice press** | up to 3 ingredients | add; take the drink | — | **press** 5 s | never burns; the output is a finished **bottle** (no plate, no washing) |
| **Plate rack** | a stack of clean plates | take one | — | — | layouts start with 4 (+2 with the appliance) |
| **Sink** | a stack of dirty plates | drop dirty plates in | **wash** | 2 s per plate | a washed plate appears on the adjacent **drying rack** (= a plate rack) |
| **Bin** | — | empty what you hold (a pot/pan/plate keeps itself, its contents go) | — | — | |
| **Pass** (layout B only) | 1 thing | a counter set into the kitchen wall — the only way food crosses it | — | — | Overcooked's serving hatch |
| **Table** | the seated order | take the order; serve a dish; bus dirty plates | — | eat 10 s | table number shown on the ticket |

Later stations, as their own tickets (§2.7): oven (bake), mixer, fridge
(a multi-ingredient crate with a picker), extinguisher.

### §2.3 Carrying

- A chef carries **one thing**: an ingredient, a plate (with whatever is on
  it), a pot or pan (with its contents), or a bottle.
- **Dirty plates stack**: bussing a table picks up all its plates, and a
  chef carrying dirty plates can pick up more, to **4**. Nothing else stacks.
- **Combining** is what interact does when both hands and target hold
  something: an ingredient onto a plate on a counter, a plate onto a pot
  (serves the pot's contents onto the plate — Overcooked's gesture, both
  directions), an ingredient into a pot/pan/press. A combination that no
  dish on **this service's menu** could contain is refused (a bonk, no state
  change) — the machine checks the prefix against the menu's recipes, so a
  wrong move costs nothing but time.
- **What a thing is.** A kitchen item is a token in the machine, not a bag
  item: `{ id, kind: 'ing'|'plate'|'pot'|'pan'|'bottle', itemId?, state:
  'raw'|'chopped'|'cooked'|'fried'|'burnt', contents?: KitchenItem[],
  progress }`. `itemId` names an `item-registry.ts` row **for its art and
  identity only** — the run never reads or writes anyone's bag (§7.1).

### §2.4 Recipes as step graphs — `recipes.config.ts`

A dish is the multiset of **components** that must be on its plate (or in its
bottle). A component is an ingredient and the processes it went through, in
order; a pot or pan is one component made of its contents.

```ts
/** shared/config/recipes.config.ts (R1) */
export type Process = 'chop' | 'boil' | 'fry' | 'press';

export interface IngredientStep {
    item: ItemId;                 // must exist in item-registry.ts
    via: readonly Process[];      // [] = raw, ['chop'], ['chop','fry'] …
}

export interface CookedStep {
    vessel: 'pot' | 'pan' | 'press';
    of: readonly IngredientStep[]; // the vessel's contents (a multiset)
}

export interface DishDef {
    id: string;                    // 'oran_stew'
    nameKey: string;               // 'story.restaurant.dish.oran_stew'
    served: 'plate' | 'bottle';
    components: readonly (IngredientStep | CookedStep)[];
    basePay: number;               // Poké, before tips/combo (§7.2)
    tier: 0 | 1 | 2 | 3;           // café level that unlocks it (§1.5)
    icon?: string;                 // item texture for the ticket; default: first component's
}
```

The machine derives each dish's **step graph** from this (crate → board →
vessel → plate) once at service start — which stations it needs, and the
minimum work time, which the lobby uses to grey out a dish the chosen layout
cannot cook and the star thresholds use to estimate a perfect service.

### §2.5 The launch catalogue (11 dishes, every ingredient already in `item-registry.ts`)

| Dish | Components | Stations | Pay | Tier |
|---|---|---|---|---|
| **Apple Slices** | `apple_red` chop | board | 20 | 0 |
| **Oran Stew** | pot boil [`oran_berry`, `oran_berry`, `apple_red` chop] | board, stove | 45 | 0 |
| **Sitrus Sizzle** | pan fry [`sitrus_berry` chop] | board, stove | 35 | 0 |
| **Dream Juice** | press [`pecha_berry`, `oran_berry`, `nectar`] → bottle | press | 30 | 0 |
| **Gummi Salad** | `grass_gummi` chop + `water_gummi` chop | board | 35 | 1 |
| **Cheri Chili** | pot boil [`cheri_berry`, `cheri_berry`, `big_apple` chop] | board, stove | 55 | 1 |
| **Blaze Fritter** | pan fry [`big_apple` chop, `fire_gummi` chop] | board, stove | 55 | 1 |
| **Aspear Sorbet** | `aspear_berry` chop + `ice_gummi` chop | board | 40 | 1 |
| **Leppa Smoothie** | press [`leppa_berry`, `leppa_berry`, `apple_red`] → bottle | press | 40 | 2 |
| **Lum Cure-All Soup** | pot boil [`lum_berry`, `chesto_berry`, `rawst_berry`] | stove | 60 | 2 |
| **Wonder Parfait** | `pecha_berry` chop + `rainbow_gummi` chop + `wonder_gummi` | board | 80 | 3 |

Dream Juice is the Stadium bar's drink (doc 26 §10.4b) and its bottle is that
item's own `Bottle_Purple` texture; the Leppa Smoothie reuses
`Medicine_Green` (the Elixir's). Dish names are keyed
(`story.restaurant.dish.<id>`, en/es/ja). A dish's ticket icon is its most
distinctive ingredient's texture on a plate — no new art (§4.5).
`recipes.config.spec.ts` asserts every `item` id exists and every dish is
cookable on at least one launch layout.

### §2.6 Customers as data

- **Arrival schedule.** Generated **once at service start from the seed**:
  a list of `{ tick, size, species[], order }`. Deterministic, inspectable,
  and it makes the curve a table (`arrivalCurve` in balance: groups per
  minute at t = 0, 60, 120, 180 s) scaled by `0.55 + 0.15 × chefs` (1 chef =
  0.7×, 4 chefs = 1.15×).
- **Orders** are drawn from the service's menu, weighted toward the daily
  special.
- **Species** come from the palette dungeon's own spawn table
  (`dungeon-spawn-tables.generated.ts`) plus a small pool of town regulars,
  **capped at six species a service** so the sprite load is bounded
  (§4.3).
- **Patience** (seconds, before assists): queue 30, waiting to order 20,
  waiting for food 60 (+15 per dish tier), eating 10. Three visible stages
  at 100–50%, 50–20%, < 20%.

### §2.7 How "many other mechanics" grow

Each is a later ticket that adds a station kind, an item kind or a customer
kind to the machine's tables and a spec; none changes the protocol.

- **Fire** — a pan left burnt for 5 s catches; fire spreads to an adjacent
  station every 4 s; the **extinguisher** is a carryable that puts out one
  cell per 1 s of work.
- **Spills** — a dropped bottle leaves a puddle that slows chefs; a **mop**.
- **Conveyor** counters (layout-authored; move an item one cell per second).
- **Rush hours** and **special customers**: Snorlax (orders three dishes,
  patience ×3), Kecleon (pays ×2, patience ×0.5), a Chatot critic (stars
  count double), Munchlax (eats whatever is left on the pass).
- **Palette hazards** from the dungeon's `themeTags`: `ice` → slippery floor
  (momentum), `fire` → stoves cook 20% faster *and* burn faster, `electric`
  → a stove cuts out for 5 s now and then (seeded).
- **Oven / baking**, a **fridge** picker, 3–4-Pokémon groups, takeaway
  orders at the door.

### §2.8 Tuning

All of it — timers, patience, curve, pay, combo, star thresholds, assist
scales, the tick rate and the net knobs in §3 — lives in one
`BALANCE.restaurant` block in `balance.config.ts`, created whole by R1 so
the later tickets read it rather than race to add to it. Times are declared
in **seconds** there and converted to ticks once by the machine; state never
holds a second.

---

## §3 The sync model

This is the heart of the design, and the first time the game syncs anything
in real time. Everything existing is either turn-based and ordered (the floor,
the Play Yard's tables) or real-time and single-player (fishing,
`fishing-machine.ts`; rhythm, `rhythm-machine.ts`). Doc 26 rule 4 forbids a
clock in a `MinigameDef`'s state, so the restaurant is **not** a
`MinigameDef` — it is a new pure machine that satisfies the same rule a
different way: **time is a tick counter inside the state, and the only thing
that turns wall time into ticks is the host's runner, outside it.**

### §3.1 The pure machine — `shared/lib/kitchen/`

```ts
// shared/lib/kitchen/kitchen-machine.ts (R1) — Phaser-free, no Date, no Math.random
export interface KitchenState {
    tick: number;                   // the only clock
    rng: number;                    // mulberry32 state — IN the state (§3.1.1)
    phase: 'countdown' | 'service' | 'lastOrders' | 'ended';
    blueprintId: string;
    menu: readonly string[];
    chefs: ChefState[];             // fixed roster, index = chef id on the wire
    cells: CellState[];             // stations/counters/tables: what each holds, progress
    items: Record<number, KitchenItem>;
    customers: CustomerState[];
    schedule: Arrival[];            // generated at start from the seed (§2.6)
    orders: Order[];
    score: ScoreState;              // takings, tips, combo, served/lost tallies
    seen: Record<number, number>;   // chef → last intent seq applied (§3.4)
    nextId: number;
}

export function initKitchen(setup: KitchenSetup): KitchenState;
export function stepKitchen(state: KitchenState, inputs: readonly TickInput[]): KitchenState;
export function kitchenHash(state: KitchenState): number;
```

- **Integer maths only.** Positions are in 1/16-pixel units (a cell = 256);
  a chef moves 51 units a tick straight and 36 diagonally (≈ 4 cells/s) from
  a lookup table. JavaScript's `+ − × ÷` on doubles are deterministic across
  engines, but `Math.sin`/`cos`/`pow` are implementation-defined, and two
  browsers disagreeing in the 15th digit is a desync. So no floats cross a
  tick boundary, and no trig is called at all.
- **Collision** is against the blueprint's cell grid, axis-separated.
  **Chefs do not collide with each other or with customers** in v1: it
  makes own-movement prediction exact (§3.5) and removes the worst
  Overcooked-online failure, two chefs jittering in a doorway at different
  latencies. A body-block is a later, measured decision.
- **`stepKitchen` applies the tick's inputs in the order given**, then
  advances every timer by one tick, then customers, then the score. Two
  chefs pressing on the same counter item in the same tick: the first input
  in the frame wins, the second is a no-op (a bonk on that chef's screen).
  That ordered, deterministic verdict **is** the `claimItem` arbitration
  (`floor-sync.service.ts:1258`) — the host's arrival order decides, and
  because the verdict is a pure function of the frame, every client reaches
  it without a reply message.
- **Pure and replayable**: `(initKitchen(setup), frames[]) → state` is the
  whole game. That is what the golden spec pins (§8.1).

#### §3.1.1 The RNG lives in the state

`rng.ts`'s `gameplayRng` is **process-global** and reset per test
(`worker-state.setup.ts`); `withSeededRng` borrows it for a synchronous
call. Neither survives a snapshot or a host migration mid-service. So the
machine carries its own 32-bit mulberry32 state in `KitchenState.rng` and
calls `chance/randInt/pick` with an explicit `rng` argument bound to it
(they already take one, `rng.ts:76-86`, each still one draw). A snapshot
carries the stream; a new host continues it exactly. The global stream is
never touched, so a parked dungeon run's sequence is unaffected (the reason
`withSeededRng` exists).

### §3.2 Time: the host's runner

`kitchen-runner.ts` (R1, pure, clock passed in) turns `performance.now()`
into ticks with an accumulator: **20 Hz** (50 ms), at most **4 catch-up
ticks per frame** — past that it drops time rather than spiral (a stalled
host slows the service for everyone rather than fast-forwarding through it).
Solo runs the same runner with a loopback transport. Clients never run ahead
of the host except for their own chef's movement (§3.5).

**A hidden host tab stalls the room**: Chromium throttles a background tab's
timers to about once a second — the reason `scripts/mp-two-clients.mjs`
needs the no-throttling flags. So a host whose `document.visibilityState`
turns `hidden` **hands off**: it emits `{ kind: 'handoff', to }` in its next
frame (to the next-lowest visible chef, known from presence) and stops. Solo
pauses instead. A chef who is not the host can hide their tab freely; they
catch up from the journal when they return.

**Tick budget.** Four chefs, twelve customers, ~60 cells: one
`stepKitchen` is a few hundred integer ops — well under 0.1 ms, against 50 ms
available. It is **measured, not asserted** (`pnpm run measure:kitchen`,
R9), because the house rule is that no spec asserts wall-clock.

### §3.3 The wire — `ck*` channels on `PartySessionService`

Eight new actions on the party room, beside the `tbl*` family
(`party-session.service.ts:554-590`), all inside Trystero's 12-byte id cap
(the comment at :554-558), pinned by a `kitchen-protocol-surface.spec.ts`
in the style of `protocol-surface.spec.ts`:

| Action | Dir | Payload |
|---|---|---|
| `ckIntent` | chef → host | `{ run, from, seq, i: KitchenIntent }` |
| `ckFrame` | host → all | `{ run, s: frameSeq, t: tick, in: TickInput[], w?: seen, h?: hash }` |
| `ckHello` | any → all | "I am in the restaurant, here is my run/seq" (join/rejoin) |
| `ckBye` | any → all | leaving the room |
| `ckSnapReq` | any → host | request a snapshot |
| `ckSnap` | host → one | `{ run, state, frameSeq }` (targeted, like `snap`) |
| `ckHistReq` | any → host | `{ run, from: frameSeq }` |
| `ckHist` | host → one | up to 400 frames |

`run` is the service id (seed-derived) so a stale frame from the last
service can never land in this one. Every payload is parsed in
`shared/lib/kitchen/kitchen-parse.ts`, the restaurant's `parse.ts` — untrusted
input, validated field by field, a bad payload dropped. `protocol.ts` and
`parse.ts` are **not** touched, which keeps the floor's protocol-surface
guard green and the floor out of this design's blast radius.

**Intents** (`KitchenIntent`), compact on purpose:

| Kind | Meaning | Reliability |
|---|---|---|
| `mv` `{ d: 0–8, x, y }` | movement direction (0 = stop) + where I think I am | **superseded** — only the newest matters; `x,y` feed reconciliation |
| `ia` `{ c: cellIndex }` | interact with cell `c` (take/put/combine/order/serve/bus) | **reliable**, deduped |
| `wk` `{ on: 0|1, c }` | start/stop working at a board or sink | superseded per chef |
| `rd` / `veto` / `start` … | lobby — these ride the table protocol, not `ck*` (§3.8) | — |

`ia` carries the **cell the player was facing when they pressed**, not a
direction: the host applies it if that cell is within reach (Chebyshev ≤ 1)
of the chef's **authoritative** position at apply time, so a press made a
cell ahead of the host's view of you still hits what you aimed at. Out of
reach = a silent refusal (and a whiff on your screen).

### §3.4 Reliability: doc 39, built for this channel first

Doc 39 is an agreed design with no implementation ticket; §2.10 there already
names the two pure modules it wants shared. This design **builds those two
modules and uses them on `ck*` only** — the floor and the Play Yard keep
their current behaviour until doc 39 gets its own ticket, which can then
reuse them as they are.

- `shared/lib/multiplayer/intent-seen.ts` — watermark maths: `record(seen,
  ahead, from, seq)`, `isDuplicate`, `prune`. The host applies an intent
  only if `seq === seen[from] + 1` (buffering up to 16 ahead), so a resend
  is always safe.
- `shared/lib/multiplayer/intent-outbox.ts` — `allocate`, `retireThrough`,
  `dueAt(now)`, `supersede(kind)`, `giveUpAt(now)`; clock passed in.
- **The ack is state.** `KitchenState.seen` advances in the reducer when an
  input is applied, and every frame carries the changed watermarks (`w`), so
  the ack rides the reliable ordered channel, migrates with the state and is
  covered by the hash — exactly doc 39 §2.3's argument.
- **One outbox timer** in `RestaurantSessionService`. The interval is the
  one place this departs from doc 39: **150 ms, give up after 20 tries
  (3 s)** instead of 2 000 ms × 10. A chop press two seconds late is a
  different game, and a real-time channel can afford it: the payloads are
  tens of bytes. Give-up requests a snapshot and shows doc 39 §2.12's sync
  chip; it never blocks input.
- **Never replay presentation on a retry** (doc 39 Q4): resends go to the
  transport, not through the scene.

### §3.5 Frames, prediction and reconciliation

- **Host.** Each tick the host takes the intents that arrived since the last
  tick (its own included, in arrival order), stamps them onto the tick it is
  about to close, steps the machine, and broadcasts one `ckFrame`. Frames
  go out **every tick, even empty** — an empty frame is how a client knows
  time passed. Every **20 ticks (1 s)** the frame carries `h =
  kitchenHash(state)`; every **200 ticks (10 s)** the host also broadcasts a
  keyframe snapshot as defence in depth.
- **Every client** applies frames strictly in `s` order (gap → `ckHistReq`
  to the host; journal too old → `ckSnapReq`), running the same
  `stepKitchen`. So every client **holds the whole authoritative state**,
  one half-RTT behind the host. A hash mismatch requests a snapshot, logs
  through `mplog`, and increments `restaurantState().desyncs` — the
  two-client probe (§8.3) fails on any non-zero value.
- **Own chef: predicted.** The local chef's sprite is drawn from a
  *predicted* position: the authoritative position at the last applied tick,
  plus a replay of this client's own unacknowledged `mv` inputs over the
  ticks since. Because chefs collide only with static walls, the replay is
  exact unless the host applied an input late; then the difference is
  smoothed over 100 ms if under a cell and snapped beyond. The feel: moving
  is instant, always.
- **Everything else: authoritative, interpolated.** Other chefs, customers,
  timers and held items render from the last two applied ticks, one tick of
  interpolation behind. **Interactions are not predicted** — what you pick
  up appears in your hands one round trip later (≈ 40–170 ms on a typical
  WebRTC link), with an immediate reach animation and sound on the press so
  the button never feels dead. Predicting pickups would mean rolling back a
  contested grab on the loser's screen, which is the flicker Overcooked
  players complain about; the RTT is the cheaper cost.

### §3.6 Hosts, departures, joins, solo

- **Election** is `electTableHost` over the seated chefs' peer ids (lowest
  wins), the same rule as doc 10's floor and doc 26's tables; spectators
  never host unless no chef is left.
- **Migration is cheap because the state is replicated.** When the host
  leaves (party `peerLeft`, or `ckBye`, or a handoff), the next-lowest chef
  continues from its own state at the last applied tick and emits
  `hostChanged` in its first frame. Intents the old host received but never
  framed are lost with it; the watermark in state therefore still says
  "not seen", and their senders' outboxes resend them to the new host —
  doc 39 §2.6, unchanged. Every client keeps the last 400 frames (20 s), so
  the new host can serve history pages.
- **A chef who drops** is **parked** at once: the host injects `mv 0` for
  them. If they are back within `ckLeaveGraceMs` (**15 s**) they resume. After
  the grace, whatever they held is put on the nearest free counter (a plate
  is never lost into a missing player's hands) and the chef stays parked
  for the rest of the service; the team plays on. A **reload** is a new peer
  id: it rejoins as a spectator (snapshot) and is seated next service.
- **Late joiners** (§1.2) get `ckSnap` and spectate.
- **Solo and offline**: this client is host, with a loopback transport — the
  same code path, as the Play Yard does when offline.

### §3.7 Bandwidth

Frames are JSON over WebRTC data channels; estimate ~50 B of SCTP/DTLS
overhead per message.

| Traffic | Per message | Rate | Per link |
|---|---|---|---|
| `ckFrame`, typical (0–2 inputs) | 40–110 B | 20/s | ≈ 1.2–3.2 KB/s incl. overhead |
| hash field | +10 B | 1/s | — |
| keyframe snapshot (4 chefs, 12 customers, ~60 cells) | 5–8 KB | 1/10 s | ≈ 0.6 KB/s |
| `ckIntent` from one chef (mv changes + interacts + work) | 60–90 B | 6–12/s | ≈ 0.7–1.7 KB/s up |
| **customers** | **0 B** — simulated from the seed on every client | | |

**Host upload** at four chefs and four spectators (seven receivers):
≈ 7 × 3.8 KB/s ≈ **27 KB/s**; at four chefs only, ≈ 11 KB/s. A chef's
upload is under 2 KB/s. For comparison, streaming state instead (16 moving
bodies × 20 Hz × ~24 B) would be ≈ 8 KB/s per link before overhead, grow with
every customer, and still need a reliable channel for events — replicating
the simulation is both smaller and simpler.

### §3.8 The lobby rides the table protocol

The lobby is seats, spectators, ready flags, a host and a start — which is
`seq-table.ts` exactly (`TableIntent` :70: `sit`, `stand`, `spectate`,
`ready`, `start`, `leave`; `TABLE_LEAVE_GRACE_MS`, `hostChanged`, the 8-move
hash). So the lobby is a table with `gameId: 'restaurant'` on the existing
`tbl*` channels, and R3 adds **two generic intents** to `seq-table.ts`:
`propose { config }` (host only → event `configured`) and `veto` (any seated
→ `vetoed`, the host's config cleared when vetoes ≥ ⌈seated / 2⌉). They are
generic so the dojo lobby and future tables can use them. `start` carries
`{ seed, blueprintId, palette, menu, roster, assists }`, and the table host
becomes the kitchen host at tick 0. The table's missing back-stop (doc 39
§2.10) matters less here — a lost `ready` is visible and re-pressed — and is
left to doc 39's ticket.

### §3.9 Authority buckets (doc 10 §2.1)

| Fact | Bucket | Owner |
|---|---|---|
| Everything in `KitchenState` | contested | the host's frame order; every client reduces it |
| Own chef's predicted position | cosmetic | the local client, reconciled |
| Presence (`location: 'restaurant'`, x/y in the lobby) | owner | each peer, 3 s cadence — **not** used during service |
| Pay, stars, unlocks, appliances, records | owner | each client from its own replicated final state (§7) |

---

## §4 The room and blueprint rendering

### §4.1 The scene

`Scenes.Restaurant = 'RestaurantScene'` (`shared/enums/scenes.ts`), with a
`SCENE_REGISTRY` row (`world: true`, `presence: 'restaurant'`,
`hubMenu: true`, `locationKey: 'story.party.location.restaurant'`) and
`'restaurant'` added to `PresenceLocation` (`scene-registry.ts:84`).
Lazy-imported from the station switch like the Club
(`guild-grounds.scene.ts:405`: `transitionTo(Scenes.Restaurant, …, { from })`),
so nobody who never cooks pays for the bundle.

It is a `PlotScene`-lineage room (`home-room.scene.ts` → `PlotScene` →
`DistrictScene`): `room-map.ts`'s idea — generate a Tiled map and a
`DistrictDescriptor` from data at runtime — applied to a blueprint instead
of a saved home room. That buys the district plumbing for free: colliders,
fixed-zoom camera, crisp world text, the nearest-within-radius `[E]` prompt,
the exit zone, presence and ghosts, `InteractEdge`, `BaseScene.onBus`.

**Two modes, one scene:**

- **Lobby / idle** — the ordinary `HubWorldPlayer` walker with Arcade
  physics and presence ghosts (`peer-ghosts.ts`), exactly as in the Club.
  The chef's table and Spinda are walk-up stations.
- **Service** — the walker's physics and presence-driven ghosts are
  **suspended**; every chef (own included) and every customer is drawn by a
  `KitchenView` from the machine's state (§3.5). Presence at a 3 s cadence
  (`PRESENCE_INTERVAL_MS`, `party-session.service.ts:307`) is far too slow
  to draw a teammate chopping. At `ended` the walker is restored where the
  machine left the chef.

The scene exposes **two empty layer slots** (`stations/index.ts`,
`customers/index.ts`) that R4 and R5 fill, so neither has to edit the scene.

### §4.2 A blueprint = layout template × palette

```jsonc
// shared/config/restaurant/blueprints/diner.json (R1 — data the machine needs)
{
  "id": "diner", "nameKey": "story.restaurant.blueprint.diner",
  "size": [24, 14],
  "rows": [                     // one char per cell; legend below
    "########################",
    "#CCSSB.PPR#...T.T..T.T.#",
    …
  ],
  "legend": { "#": "wall", ".": "floor", "C": "crate", "S": "stove", "B": "board",
              "P": "counter", "R": "rack", "K": "sink", "X": "bin", "J": "press",
              "H": "pass", "T": "table", "s": "seat", "D": "door", ",": "path" },
  "crates": { "3,1": "oran_berry", "4,1": "apple_red" },  // or "menu": filled from the menu
  "customerPath": [[23, 12], [20, 12], …],               // door → queue → aisle, cells
  "queue": [[22, 12], [21, 12], [20, 12]],
  "chefSpawns": [[4, 4], [6, 4], [8, 4], [10, 4]],
  "service": { "seconds": 240, "stars": [400, 800, 1300] }
}
```

- **Crates follow the menu** by default: the layout marks crate cells, and
  the machine assigns the service's ingredients to them in a fixed order —
  a layout does not have to be authored per menu.
- **Palette** = a `{ tileset, variant }` pair from any cleared dungeon,
  applied to walls and floor through `interior-set.ts`
  (`tileset_<variant>_<section>_<index>` frames, fetched like
  `plot.scene.ts:2797 loadSwatchAtlases`). An atlas that has not loaded
  draws as flat colour — both paths are correct, one prettier, as that file
  says.
- `blueprint.spec.ts` (R1): every station reachable from every chef spawn
  (flood fill over `floor`), every seat reachable on the customer path, the
  path never crosses chef floor except at the door, and every launch dish
  cookable.

**Three launch layouts:**

| Layout | Shape | What it teaches | Unlock |
|---|---|---|---|
| **Diner** | open plan, one long counter between kitchen and 6 two-seat tables | the loop; everyone can reach everything | tier 0 |
| **Split Kitchen** | a wall down the middle with two **passes**; crates and sink on one side, stoves and plates on the other | hand-offs (Overcooked's split-kitchen levels) | café level 3 |
| **Terrace** | kitchen in the middle, tables on both sides, the sink far away | the washing loop and running | café level 5 |

### §4.3 How bodies are drawn

- **Chefs** — each chef is their own leader species, a `PokemonSpriteManager`
  per chef with the named `HUB_PLAYER_ANIMATIONS` set (never FULL); the
  held item is its item texture above the head, the dirty-plate stack as a
  count.
- **Customers** are **stage actors, driven by state**: `CutsceneStage.spawn`
  and `faceToward` give the sprite plumbing, but positions come from the
  machine each tick — `walkTo`/`walkPath` are **not** used, because they
  tween on their own clock and would drift from the sim. A named role set
  `CUSTOMER_ANIMATIONS = ['Idle', 'Walk', 'Eat']` goes into
  `sprite-animation-sets.ts`, with `Eat` → `Idle` added to
  `ANIMATION_FALLBACKS` for sheets without one. Six species a service at
  most (§2.6), preloaded during the countdown.
- **Depth** is y-sorted with the home interior's bands (`propDepth`,
  `residentDepth`), so a chef walks behind a stove and in front of a table.

### §4.4 Camera and screens

A fixed camera framing the whole blueprint (Overcooked). A 24×14-cell room is
384×224 px: **×4** on 1920×1080 (1536×896), with integer zoom preferred and
the largest integer that fits chosen. On a landscape phone that is ×2;
portrait fits the width at a fractional zoom with nearest filtering and a
one-time "turn your phone for a bigger kitchen" hint — playable, not
blocked. A layout wider than 24 cells is not allowed in v1 for exactly this
reason.

### §4.5 The DOM HUD — `shared/components/overlays/restaurant/`

Mounted in `base-ui-overlay.component.html` beside `app-fishing-overlay`
and `app-rhythm-overlay` (:23-27), in **design space** (author 1920×1080
px, `--ui-font-scale` on font sizes only, `--hud-*` tokens):

- **Order rail** (top-left): one ticket per open order — dish icon and name,
  table number, the components as small icons with a tick as each is done,
  and patience as **a bar + seconds + a face** (§6.3).
- **Clock** (top-centre): `m:ss`, "Last orders!" at 0:30.
- **Score** (top-right): takings, tips, the combo multiplier.
- **Chefs** (bottom): one chip per chef — name, what they hold, and a
  connection state (`parked`, `host`, the doc 39 sync chip).
- **Lobby** and **results** are `app-pmd-dialog-frame` dialogs; the lobby
  has an `app-pmd-tab-strip` (`owner: 'dialog'`) with *Blueprint* /
  *Menu* / *Chefs* tabs.

**v1 needs no new art**, like the Stadium (`club.scene.ts:240-255`): walls
and floor from the palette atlas; counters, stoves, board, sink and pass
from primitives with a highlight edge; **real sprites where they exist**
— `pot` (Pot.Flip) as the pot, `campfire`'s animated flame in the stove's
burner, `berry_basket_red/blue` and `storage_box` as crates,
`stump_table_indoors` as customer tables, `trunk_small` as stools,
`block_blank` as counter tops, `logs_small` by the stove. The nine sprites
that would make it look finished are the operator batch (§5.4).

---

## §5 The building in the hub

### §5.1 Where

**Recommended: the Guild Grounds, north-east corner, next to Shuckle's
juice counter.** Reasons, in order:

1. **The fiction is already painted there.** `north.json`'s `juice` marker
   (584,152) is the painting's own juice bar with its own keeper
   (`Juice_Owner`, a Shuckle — `rhythm.config.ts:206`), surrounded by
   painted jars. A café door beside it reads as "the food end of town"
   without a word of dialogue.
2. **It is off the traffic lane** — the lesson of the Stadium's first spot
   (`guild-grounds-stations.ts:283-316`): the original door stood in the
   corridor everyone walks, and the owner moved it. The north-east corner is
   behind the guildhall from every door (`district-lane-reach.spec.ts:41`
   says so of the juice bar), so a lit facade there is a destination, not an
   obstacle.
3. **The Grounds are where the other games are** — the Play Yard, the
   casino, the Stadium. A party that came up for one sees the others.

Rejected: `NPC_Food` (160,616) is 56 px north of the south arrival
(`spawn-south` 160,672) — the exact corridor mistake. The **square** is
full (doc 32 §3, 12 stations). The **Landing** (`south.json`) has room but
is a beach whose open ground is the approach to the pond and the ferry; a
beach shack is a fine *later* second location, not the main café.

**The exact spot** — a new `restaurant` marker (and `restaurant-door`, the
return spawn, facing down) in `north.json`'s Stations layer, near
(≈750,160) — is R2's to pick **with the Stadium's harness**: eight of eight
approach octants from both arrivals, a clear `MapReach.lane`, distance to
the nearest station and townsfolk (the corner has `NPC_Hesitant`,
`NPC_Broke`, `NPC_Nonbeliever` nearby), then `pnpm run emit:map-obstacles
north` and `src/testing/station-reach.ts`. The door spawn sits outside the
56 px walk-up radius, for the reason `NORTH_DESCRIPTOR`'s `stadium-door`
comment gives (:379-392).

### §5.2 The v1 facade

`restaurant-facade.ts`, the `ClubMarquee` idiom (`club-marquee.ts`):
Phaser shapes and crisp world text, no image. A ~96×72 px front: a
cream-and-red striped awning (Spinda's spiral as a painted circle on the
sign), two lit windows, a door with a warm spill of light onto the path,
a chimney emitting a soft smoke puff every few seconds **while any party
member's presence is `restaurant`** (reduced motion: a static wisp), the
A-frame with the daily special's dish name, and the two outdoor
`stump_table`s with `berry_basket` props — real sprites. Station keeper:
**Spinda** (0327), standing at the door with `HUB_STATION_ANIMATIONS`, and
`swappable` like Bellossom so a walk-up never walks through them.

### §5.3 The gate

A `TOWN_FEATURES` row (`town-features.ts:79`): `id: 'restaurant'`,
`station: 'restaurant'`, `keeper: 'Spinda'`, `beat: 'square.restaurant'`,
`keyBase: 'story.square.restaurant'` with its full
`.name/.hint/.open/.notice/.closed/.soon` family in en/es/ja (enforced by
`validate:story-keys`). The gate itself is **D3**. The feature's single
writer of its beat is the unlock scene: the **tutorial shift** (R7) — Spinda
asks for help with a two-dish, one-minute solo service on the Diner, which
teaches crate → board → plate → serve → bus → wash.

### §5.4 Operator art (follow-up, never blocking)

Reuse doc 42's ready prompts: **`stove`** (§6 Batch 4, :452/:490 — the
animated 48×48 hotplate), **`table`** (:120/:132), **`chair_wood`**
(:121/:143), **`teaset`** (:255/:314), **`bench`** (:559/:571), **`crate`**
(:560/:581), **`barrel`** (:561/:591), **`bell`** (:568/:663, the pass bell
appliance). Each lands in `furniture-registry.ts` and doubles as home
furniture, which is why they are worth doing first.

New prompts to write into doc 42 in its §2 format: **sink** (2×1),
**drying rack**, **chopping board** (with a knife), **pan**, **juice press**
(Shuckle-shell styled), **counter** tiles (left/mid/right), **plate** (clean,
dirty, stack), **serving pass**, **bin**. And the **painted facade**
(`feature/district/restaurant-facade.png`, the doc 32:211 operator pipeline),
which replaces `restaurant-facade.ts`'s shapes when it lands. SFX: chop,
sizzle, boil bubble, pour, plate clink, wash, the order bell, a
customer-happy/-cross chirp.

---

## §6 Controls and accessibility (WCAG 2.2 AA)

### §6.1 Mappings

| Action | Keyboard | Pad (`LibGamepadButton` / gamepad-poll) | Touch deck |
|---|---|---|---|
| Move | arrows / WASD (the walker's bindings) | left stick / d-pad | the virtual stick (`virtual-pad.ts`) |
| Interact (take, put, combine, take order, serve, bus) | **E** (the game's interact; custom bindings honoured) | **A** | **A** |
| Work (chop, wash) — hold | **Space** | **X** | **B** |
| Emote | the existing emote wheel | the existing binding | the existing button |
| Menu / pause | Esc | Start | ☰ |

- Interact goes through **`InteractEdge`** so the press that entered the
  room, or closed the results, cannot also grab the first crate.
- Space and the arrows are captured by Phaser process-wide; the
  `scope-phaser-keyboard.ts` scoping already lets a focused lobby control
  keep them — the lobby and results dialogs claim input with
  `DialogService.claimInput` (`dialog.service.ts:404`) like fishing's and
  rhythm's overlays.
- Gameplay input polls pads directly (the `rhythm-input.ts` pattern); the
  touch deck writes `virtual-pad.ts`, so there is one input path.
- **Pause** exists in solo only (the host is you). In a party, Esc opens the
  menu over a running kitchen and says so.
- **Dash** and **throw** are not in v1 (§1.6).

### §6.2 Screen readers

The HUD has one **polite live region**; the machine's events are mirrored
into it as short keyed lines (`story.restaurant.a11y.*`): *"Table 3 orders
Oran Stew."* · *"Oran Stew on stove 1 is ready."* · *"Stove 1 is burning."*
(the only assertive one) · *"Table 3 is getting impatient."* · *"One minute
left."* / *"Thirty seconds, last orders."* The bubble's text over a table is
the same string. Announcements are rate-limited (at most one per second,
burn warnings jump the queue), and a setting turns off the patience lines.
The order rail is a list with an accessible name per ticket.

### §6.3 Seeing it

- **Colour is never the only signal** (1.4.1): patience is bar length +
  seconds + a face (content / impatient / cross); stove state is an icon
  (flame / ✓ / ! / smoke) + sound; tickets are told apart by dish icon and
  name, not colour.
- **Reduced motion** (`prefers-reduced-motion` and the in-game setting): no
  screen shake, no bubble pop, steam and smoke static, the countdown
  skippable, the facade's chimney a still wisp.
- Text sizes follow `--ui-magnification`; the room zoom is independent of
  it, so a larger UI never shrinks the kitchen.

### §6.4 Assists, as settings (2.2.1 Timing Adjustable)

Real-time events are exempt from 2.2.1, and we honour it anyway:

| Assist | Values | Where |
|---|---|---|
| **Customer patience** | ×1, ×1.5, ×2, **relaxed** (never leave) | `BALANCE.restaurant.assist.patience` |
| **Kitchen speed** | ×1, ×0.85, ×0.7 (the tick rate the runner targets; the machine is unchanged) | `…assist.speed` |
| **Burn grace** | ×1, ×2, off | `…assist.burn` |
| **Work** | hold, or toggle (press once to start, again to stop) | per player, local |

In a party, patience/speed/burn are **lobby settings** the host proposes and
everyone sees on the lobby card (they are in `start`, because they change
the shared simulation); *hold vs toggle* is local to each player and changes
only how that player's `wk` intents are sent. **Assists never reduce pay** —
the fishing precedent (patient fishing keeps the same odds,
`fishing-machine.ts:35`). They do lift the star thresholds (relaxed: stars
from dishes served, not score), so a three-star record means the same thing
under any setting.

---

## §7 Economy and rewards

### §7.1 What moves, and what does not

- **Ingredients are free** (crates are infinite). The run never reads or
  writes anyone's bag: inventories are client-authoritative (doc 10 §5), and
  a shared simulation that spent one player's berries would need refunds for
  every disconnect. A "stock the pantry from your bag for a bonus" mechanic
  is a possible later sink, not v1.
- **Poké** — each client, on reaching `ended` in its own replicated state,
  computes its own chef's pay and calls `SaveService.earnMoney` (:2098) once,
  keyed by the service id so a reload cannot pay twice. Owner-authoritative
  like fishing: a modified client can pay itself more, and nothing it earns
  can reach the Post Vault (only server-minted goods can, doc 24/28), so
  that is the same accepted risk as every other minigame.
- **Items** — a 3★ service grants one ingredient-flavoured item via
  `ItemGrantService.grant({ id: 'restaurant:<serviceId>:stars', itemId,
  qty: 1, source: 'restaurant' })` (:114), from a small pool (`big_apple`,
  `sitrus_berry`, `dream_juice`, a gummi). The id is the idempotence key
  (same event → one delivery, `item-grant.service.ts:33-39`), and `source`
  is a `story.grant.from.*` suffix, so R7 adds
  `story.grant.from.restaurant`. Anything with nowhere to go is owed, as
  always.
- **Cooked dishes as bag items** (a real Oran Stew that heals belly) would
  need item rows and art — a later ticket via doc 43's manifest.

### §7.2 Pay

```
dishPay  = basePay × (1 + tipFraction × patienceLeft) × combo × (special ? 1.5 : 1)
takings  = Σ dishPay                             (tipFraction 0.5, combo ×1.0–1.5)
each chef receives  round(takings ÷ chefs × partyBonus[chefs])   ← D2
stars    = thresholds from the blueprint, × (0.7 + 0.3 × chefs / 4) for team size
```

A competent solo Diner service is ~12–15 dishes → ~550 Poké of takings; a
good four-chef service ~35 dishes → ~1 500, i.e. ~540 each at ×1.45. That
sits beside a Tiny Woods run, not above a dungeon, which is the intent: the
café is a place to spend time with friends, not the best farm in town. D2
has the alternatives.

### §7.3 The save

A new `restaurant?: PmdRestaurantRecord` field on `PmdTownRecords`
(`database.service.ts:391`), written only through
`SaveService.mutateTownRecords` via a `RestaurantRecordsService` facade (the
`TownRecordsService` pattern):

```ts
export interface PmdRestaurantRecord {
    v: 1;                                   // this record's own version
    xp: number;                             // stars earned, all time → café level
    dishes: string[];                       // unlocked dish ids (tier-derived + prizes)
    blueprints: string[];                   // unlocked layout ids
    appliances: string[];                   // bought upgrades
    best: Record<string, { score: number; stars: number }>; // per layout
    paidServices: string[];                 // last 50 service ids — the pay-once ledger
    dayKey?: string; servicesToday?: number; // D2's daily soft cap (LOCAL day key)
    tutorialDone?: boolean;
}
```

`townRecords` is `z.unknown()` in the save contract
(`pmd-contracts/src/save-schema.ts:233`) precisely so a facility can add a
key without an api-time redeploy — so **no `SAVE_SCHEMA_VERSION` bump**. `v`
and a pure `migrateRestaurantRecord` cover the record's own future shape.
Offline by construction, like every town record.

### §7.4 Not the unlock ledger

The restaurant does not report to the unlock ledger, and neither do the
other minigames: nothing here gates story or dungeon progression, every
unlock is local and cosmetic-or-convenience (dishes, layouts, appliances),
and doc 21 §6's offline rule is satisfied with no server question anywhere.
The one server-shaped wish — a weekly leaderboard — is deferred (§1.5).

---

## §8 Testing plan

### §8.1 The machine (R1) — pure, colocated specs

- `kitchen-machine.spec.ts` — **two reducers, identical state**: two
  `initKitchen` from the same setup, the same 2 000-tick input script,
  `kitchenHash` equal at every 20th tick (the `table-sim.spec.ts` idea).
- **Snapshot-resume**: run 1 000 ticks, `structuredClone` the state, continue
  both the original and the clone for 1 000 more → identical. This is the
  host-migration guarantee, and it fails if anything (the RNG) lives outside
  the state.
- **Timers at exact ticks**: a pot done at tick N, warning at N + 80, burnt at
  N + 160 (defaults); a pan, a board, the sink, a customer's patience stages.
- **Order lifecycle**: arrive → queue → seat → wave → order taken → served →
  eat → pay + tip → dirty plate → bus → free; and the patience-out branch
  breaking the combo.
- **Contested grab**: two `ia` on one counter item in one tick — first wins,
  second is a no-op, on both reducers.
- **Reach**: an `ia` at a cell two away is refused.
- **Menu-prefix refusal**: a combination no menu dish contains is refused.
- `kitchen-golden.spec.ts` — a scripted four-chef Diner service; the final
  hash and score are pinned, like `combat-replay.golden.spec.ts`. Any
  machine refactor must keep it identical.
- `recipes.config.spec.ts`, `blueprint.spec.ts` (§2.5, §4.2),
  `kitchen-parse.spec.ts` (every malformed payload dropped),
  `intent-seen.spec.ts`, `intent-outbox.spec.ts`,
  `kitchen-protocol-surface.spec.ts` (action ids ≤ 12 bytes, the pinned
  kinds).

### §8.2 Sync (R6) — Trystero mock

`restaurant-sync.spec.ts` over `src/testing/trystero.mock.ts`, three clients
in one fake room, a scripted service:

- 20% of `ckIntent` and 10% of `ckFrame` dropped, reordered by a seeded
  shuffle → every client's final hash equal to a lossless run's; every
  `ia` applied exactly once.
- Host leaves at tick 1 200 → the next-lowest continues, `hostChanged`
  framed, no applied intent lost, unframed ones resent.
- A late joiner at tick 2 000 gets a snapshot and matches from then on.
- A dropped chef is parked, resumes inside the grace, and after it their held
  plate lands on a counter.
- The hidden-host handoff.

### §8.3 The two-client probe (R9)

`scripts/mp-restaurant.mjs`, built on `mp-two-clients.mjs` (WebRTC ~6 s to
connect; never `bringToFront`; the no-throttling flags): two headless
clients join one party, walk in, sit, one proposes, both ready, and then a
scripted bot on each drives `restaurantIntent` through a full Diner service.
It prints, per second: both hashes, `desyncs`, intent round-trip p50/p95, and
bytes sent per channel — and exits non-zero on any desync or a missing
payout. Timings are printed, never asserted.

### §8.4 e2e (R9) — one spec

`e2e/tests/restaurant.spec.ts`, taking `{ game }` from `../helpers/fixtures`
and `game.skipWithoutAssets()`, no `test.setTimeout`, no `waitForTimeout`:
warp in with `openDistrictStation('restaurant')`, the lobby dialog opens,
start solo, **one real E press** at a crate (the seam: Phaser's window
listener → intent), then `restaurantIntent` to finish one Apple Slices and
serve it, `restaurantState()` to wait for `ended`, results → Leave, and
assert the player is back on the Guild Grounds at `restaurant-door` facing
down (the `stadium-exit.spec.ts` precedent). Everything else is a unit spec.

### §8.5 `__pmdTestApi` hooks (R2)

- `restaurantState()` → `{ phase, tick, hash, desyncs, isHost, chefs, orders,
  score, served, lost }` — a copy, never the live state.
- `restaurantIntent(intent)` → submits as if pressed (through the outbox in
  a party, the loopback solo).

Both behind `environment.debugHooks`, like every hook.

---

## §9 What this doc does not do

- No code. Nothing under `src/`, `libs/` or api-time changes.
- It does not implement doc 39 for the floor or the tables; it builds doc
  39's two pure modules for `ck*` and leaves the adoption to doc 39's own
  ticket (§3.4).
- It does not add a server surface. A leaderboard, or cross-device café
  sharing (visiting someone's café when they are offline), would be a later
  proposal.
- It does not design dishes as bag items (§7.1) or the §2.7 mechanics beyond
  naming them.

---

## §10 Decisions for the owner

### D1 — Name, theme and keeper

- **(a) Spinda's Café — recommended.** EoS's own café (Spinda runs it in
  Treasure Town), already named in `docs/implementation/base-growth.md:11`
  and in doc 14's festival track list (:198); the track
  `explorers_of_sky/1-27-spinda-s-cafe` (178 s) is in the CDN's sound
  manifest, so the room's BGM costs nothing (results:
  `explorers_of_sky/1-13-job-clear`). Shuckle keeps the painted juice
  counter next door, as in EoS.
- (b) A new name and keeper — e.g. *Chansey's Kitchen* or *Munchlax's*
  (the yard's keeper, the hungriest Pokémon) — fresh, but spends a
  character on a second role.
- (c) Kecleon's Canteen — ties it to the shop brothers; muddles "the
  Kecleon counter" in the square.

### D2 — Pay, and how a party shares it

- **(a) Split with a party bonus — recommended.** Each chef gets
  `takings ÷ chefs × partyBonus` (1.0 / 1.2 / 1.35 / 1.45 for 1–4 chefs):
  cooking together pays each person a little more than cooking alone
  (≈ 250–600 Poké a service), and four friends do not mint four times the
  money. Full pay for the first **five** paid services per LOCAL day, half
  after — the yard-ticket precedent (`yardTicketCapPerDay`), so it paces
  rather than walls.
- (b) Everyone gets the full team takings — the friendliest, and a party of
  four mints ≈ 4× solo; the café becomes the best farm in town.
- (c) Even split, no bonus — fair on paper, and makes playing with friends
  pay *less* per dish than a skilled solo run.
- Either way: ingredients free; appliances are the Poké sink (1 000 – 8 000
  each, §1.5).

### D3 — When it opens

- **(a) Charter + Tiny Woods cleared, slow path Bronze rank — recommended.**
  Early enough that a new party can cook together on their first evening;
  the Charter keeps it inside doc 19's "the town remembers" fiction. The
  unlock scene is the tutorial shift.
- (b) Open from the start (after the guild induction) — maximal reach,
  but it lands on a brand-new player next to everything else at once.
- (c) Later, beside the Play Yard (Charter + Mt. Thunder, Silver slow path) —
  consistent with the other games, but most of a party waits hours to
  cook.

---

## §11 Ticket breakdown (to file if approved)

Sizes: S ≤ a day of agent work, M a few, L more. All paths are under
`apps/pmd-online/`. `touches` globs are narrow and non-overlapping; where
two tickets must edit one shared file, the table says which one owns it.
i18n: every ticket adds only its own subtree of `public/i18n/{en,es,ja}.json`
(named in its brief) and never reformats the file.

**Order:** R1 → R2 → (R3 ∥ R4 ∥ R5 ∥ R6) → R7 → R8 → R9. OP runs any time.

| Id | Title | Pri | Size | Depends on | Touches |
|---|---|---|---|---|---|
| **R1** | Kitchen contracts, protocol and the pure machine | P1 | L | — | `src/app/shared/lib/kitchen/**`, `src/app/shared/lib/multiplayer/intent-seen*.ts`, `src/app/shared/lib/multiplayer/intent-outbox*.ts`, `src/app/shared/config/recipes.config*.ts`, `src/app/shared/config/restaurant/**`, `src/app/shared/config/balance.config.ts` (the `restaurant:` block only) |
| **R2** | Restaurant scene, blueprint rendering, hub station + facade | P1 | M | R1 | `src/app/core/scenes/restaurant/*.ts` (top-level files only; every subdirectory belongs to a later ticket), `src/app/core/scenes/district/restaurant-facade*.ts`, `src/app/core/scenes/district/guild-grounds-stations.ts`, `src/app/core/scenes/district/guild-grounds.scene.ts`, `public/maps/north.json`, `src/testing/fixtures/north-obstacles.json`, `src/testing/station-reach.ts`, `src/app/shared/enums/scenes.ts`, `src/app/shared/config/scene-registry.ts`, `src/app/shared/config/town-features*.ts`, `src/app/shared/config/sprite-animation-sets.ts`, `src/app/core/services/test-api/test-api.service.ts` |
| **R3** | Lobby: seats, blueprint pick, dish pick, veto, ready-up | P1 | M | R1, R2 | `src/app/shared/lib/multiplayer/seq-table*.ts`, `src/app/shared/components/restaurant-lobby/**`, `src/app/core/services/restaurant/restaurant-lobby*.ts` |
| **R4** | Stations and carrying (client view + input) | P1 | M | R1, R2 | `src/app/core/scenes/restaurant/stations/**`, `src/app/core/scenes/restaurant/input/**` |
| **R5** | Customers, seating, orders and bubbles (client view) | P1 | M | R1, R2 | `src/app/core/scenes/restaurant/customers/**` |
| **R6** | Multiplayer sync: `ck*` channels, host, frames, prediction | P1 | L | R1, R2 | `src/app/core/services/party/party-session.service*.ts`, `src/app/core/services/restaurant/restaurant-session*.ts`, `src/app/core/services/restaurant/kitchen-transport*.ts`, `src/testing/restaurant-sync*.ts` |
| **R7** | HUD, results, payout, records, the gate's tutorial shift | P1 | M | R3, R4, R5 | `src/app/shared/components/overlays/restaurant/hud/**`, `src/app/shared/components/overlays/restaurant/results/**`, `src/app/core/components/phaser-game/base-ui/base-ui-overlay.component.html`, `src/app/core/services/restaurant/restaurant-records*.ts`, `src/app/shared/lib/economy/restaurant-records*.ts`, `src/app/core/services/database/database.service.ts` (the `PmdTownRecords` field only), `src/app/core/scenes/restaurant/tutorial/**` |
| **R8** | Audio, juice and the accessibility pass | P2 | M | R4, R5, R7 | `src/app/shared/config/music-registry.ts`, `src/app/core/scenes/restaurant/fx/**`, `src/app/shared/components/overlays/restaurant/announcer/**`, `src/app/shared/components/overlays/restaurant/assists/**` (+ one mount line in R7's HUD template — sequential, R7 is merged first) |
| **R9** | Two-client probe, e2e, the kitchen measure | P2 | S | R6, R7 | `scripts/mp-restaurant.mjs`, `scripts/measure-kitchen.ts`, `package.json` (the two script rows), `e2e/tests/restaurant.spec.ts` |
| **OP** | Operator art: facade + kitchen sprites + SFX | P3 | M (operator) | — (code half: R2) | operator machine; then `src/app/shared/config/furniture-registry.ts`, `docs/design/42-art-backlog.md` |

### R1 — Kitchen contracts, protocol and the pure machine

Build `shared/lib/kitchen/`: `kitchen-machine.ts` (`KitchenState`,
`initKitchen`, `stepKitchen`, `kitchenHash`) exactly as §3.1 — integer
positions, the RNG in the state, fixed tick, no `Date`/`Math.random`/trig;
customers, schedule, orders, patience, combo and score (§2.6, §7.2) are in
the machine. `kitchen-runner.ts` (§3.2, clock injected, 4-tick catch-up cap).
`kitchen-protocol.ts` (the `ck*` payloads and `KitchenIntent`, §3.3) and
`kitchen-parse.ts`. `recipes.config.ts` with the eleven dishes (§2.5),
`shared/config/restaurant/blueprints/*.json` with the three layouts (§4.2),
and the whole `BALANCE.restaurant` block (§2.8). The two pure doc-39 modules
`intent-seen.ts` and `intent-outbox.ts` (§3.4). Every spec in §8.1, including
the golden. i18n: `story.restaurant.dish.*`, `story.restaurant.blueprint.*`.
Done when the machine can play a whole scripted service in a spec and two
reducers agree at every hash point.

### R2 — Restaurant scene, blueprint rendering, hub station + facade

`Scenes.Restaurant` (§4.1) on the `PlotScene`/`DistrictScene` lineage, with a
blueprint → Tiled map + descriptor generator and the palette through
`interior-set.ts`; lobby mode with the walker and ghosts, service mode with a
`KitchenView` drawing chefs from state (own chef from the runner, solo only
here) and the two empty layer slots R4/R5 fill. `presence: 'restaurant'`.
The `restaurant` + `restaurant-door` markers placed with the Stadium's
harness, `emit:map-obstacles north`, `station-reach.ts`; the station row
(Spinda, swappable) and the lazy `transitionTo` case; the
`restaurant-facade.ts` shapes (§5.2); the `TOWN_FEATURES` row with the gate
D3 settles and its i18n family (`story.square.restaurant.*`,
`story.party.location.restaurant`), `.soon` shown until R7 lands. The
`CUSTOMER_ANIMATIONS` set. `__pmdTestApi.restaurantState/restaurantIntent`
(§8.5). Done when a solo player can walk in, see the Diner in a Tiny Woods
palette, walk its floor during a (headless-machine) service, and walk out
to `restaurant-door` facing down.

### R3 — Lobby: seats, blueprint pick, dish pick, veto, ready-up

Add the generic `propose`/`veto` intents and `configured`/`vetoed` events
to `seq-table.ts` (§3.8) with `table-sim.spec.ts`-style specs, including the
hash. `RestaurantLobbyService` over `TableSessionService` with `gameId:
'restaurant'`. The lobby dialog (`app-pmd-dialog-frame` + `app-pmd-tab-strip`
*Blueprint* / *Menu* / *Chefs*): layouts the host has unlocked, palettes from
cleared dungeons, dishes from the host's unlocked set with uncookable ones
greyed out, the assists (§6.4), quick-start, ready, veto, spectate, and the
start payload of §3.8. Keyboard, pad and touch per §6; `claimInput`.
i18n: `story.restaurant.lobby.*`. Done when two mock-room clients can sit,
propose, veto, re-propose, ready and receive the same start payload.

### R4 — Stations and carrying (client view + input)

Fill `stations/`: draw every §2.2 station from primitives plus the real
sprites of §4.5, with what it holds, a progress ring, the burn warning and
the burnt state; held items over each chef, the dirty-plate count. Fill
`input/`: keyboard/pad/touch → `mv`/`ia`/`wk` (§3.3) with the facing cell,
`InteractEdge`, hold vs toggle work, the immediate reach animation on a press
that the machine may still refuse. No sync code: it runs against the solo
loopback. i18n: `story.restaurant.station.*`. Done when a solo player can
cook and plate every launch dish by hand, and a spec proves every §6.1
binding produces the right intent.

### R5 — Customers, seating, orders and bubbles (client view)

Fill `customers/`: customers as state-driven stage actors (§4.3 — spawn and
facing from `CutsceneStage`, positions from the machine, never `walkTo`),
the ≤ 6-species preload during the countdown with `CUSTOMER_ANIMATIONS`,
the `!` wave, the order bubble via `createSpeechBubble` with the dish icon
and keyed name, patience faces and emotes, eating, coins and dirty plates on
the table, storming off. Bubble strings are the same keys the live region
will read (R8). i18n: `story.restaurant.customer.*`. Done when a solo
service runs start to finish with customers arriving on the curve, ordering
on interaction and leaving on time.

### R6 — Multiplayer sync

The eight `ck*` actions on `PartySessionService` (§3.3), parsed by R1's
`kitchen-parse.ts`. `RestaurantSessionService`: host tick loop and frame
broadcast, the hash every 20 ticks and keyframe every 200, the journal and
history pages, snapshots, the outbox (150 ms / 20 tries) and watermark,
own-chef prediction and reconciliation, interpolation of the rest (§3.5),
election, migration, the hidden-tab handoff, parking and the 15 s grace,
late-join spectating (§3.6). Replaces R2's solo-only runner hook with a
transport interface whose loopback is solo. Every spec in §8.2. Done when
three mock clients survive 20% loss and a host departure with equal hashes.

### R7 — HUD, results, payout, records, the gate's tutorial shift

The overlay (§4.5) mounted in `base-ui-overlay`: order rail, clock, score,
chef chips with the doc 39 sync chip. The results dialog (§1.4) with
Continue/Leave. `PmdRestaurantRecord` (§7.3) with `migrateRestaurantRecord`
and `RestaurantRecordsService`; pay-once by service id, `earnMoney`, the 3★
`ItemGrantService` grant, the D2 split and daily soft cap; café level,
unlocks, appliances bought from Spinda, best per layout. The tutorial shift
that writes `square.restaurant` (§5.3). i18n: `story.restaurant.hud.*`,
`.results.*`, `.tutorial.*`, `.spinda.*`, and `story.grant.from.restaurant`.
Done when a solo service pays exactly once across a reload and the tutorial
unlocks the café.

### R8 — Audio, juice and the accessibility pass

`RESTAURANT_BGM = 'explorers_of_sky/1-27-spinda-s-cafe'` and the results
sting (§D1); SFX from the existing UI set until OP lands. `fx/`: steam,
sizzle sparkle, coin pops, combo flourish — each off under reduced motion.
The polite/assertive live-region announcer with rate limiting (§6.2), the
assists UI in the lobby (§6.4), a colour-blind audit of every state (§6.3),
the portrait-phone hint (§4.4). A layout fact for the room goes in
`ui-scale-probe.spec.ts`'s existing probes, not a new file. i18n:
`story.restaurant.a11y.*`. Done when a screen-reader user can hear every
order and burn, and every §6 row has a spec or a probe line.

### R9 — Two-client probe, e2e, the kitchen measure

`scripts/mp-restaurant.mjs` (§8.3), `scripts/measure-kitchen.ts` (steps a
four-chef, twelve-customer service and prints µs per tick), their
`package.json` rows, and the one e2e spec (§8.4) — worker fixture, no
timeouts, no sleeps. Run the probe to a clean exit and put its per-second
output (hashes, desyncs, RTT, bytes per channel) in the PR body as the
bandwidth numbers that replace §3.7's estimates.

### OP — Operator art

Generate and upload the eight reused doc-42 rows (§5.4) and the nine new
kitchen pieces (prompts written into doc 42 first, its §2 format), the
painted facade to `feature/district/restaurant-facade.png`, and the SFX.
The code half is a small follow-up per batch: `furniture-registry.ts` rows,
the `animated-objects`/manifest steps of doc 42 §9, and swapping
`restaurant-facade.ts`'s shapes for the painting. Never blocks R1–R9.
