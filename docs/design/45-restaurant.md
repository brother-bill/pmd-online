# 45 — The Restaurant: a multiplayer cooking game

_Provenance: **written by an automated job as a proposal**, not by the owner — automated
job #1158, 2026-09-23, from the owner's brief the same day ("an in-depth,
detailed cooking game inside pmd-online … a restaurant building in the hub
with a great exterior … Pokémon customers walk in, sit at tables and order …
you cook it … everything must stay in sync in multiplayer"). **Design only:
nothing under `src/`, `libs/` or api-time changes until the owner approves it
and the tickets in §11 are filed.** Doc 18 is what happens when an automated job's
proposal is read as a work order. The three calls that are the owner's are
marked **Decision for the owner**, with options and a recommendation; the
recommendation is not an approval. Everything else is decided here and says
why, so it can be argued with._

_**Addendum (§12–§17)**, automated job #1163, 2026-09-23: the owner's follow-up —
solo as a mode, ten-day runs with checkpoints and planning, difficulty that
changes in kind, per-run upgrades and a layout editor, the radio, hands-on
cooking, rewards, and hats on every Pokémon — with tickets R10–R16 and
amendments to R3–R5 and R7–R9. Where it changes §1–§11, those sections carry
a one-line pointer and are otherwise as written._

> **Status 2026-09-28 (docs audit): built.** The "Design only" line above is
> this doc's provenance as a proposal and no longer describes the code. The
> tickets were built from the same day: R1 `10a7562c` (2026-09-23, the pure
> machine in `features/restaurant/lib/kitchen/`), R2 `a0a002f3` (2026-09-23, the scene in
> `features/restaurant/scenes/`, the hub station, facade and `TOWN_FEATURES`
> gate), a 3D café view in `features/cafe-3d/` (`1a93b9bc`, 2026-09-25,
> **removed 2026-10-07 — the café is 2D only, see §18**), and commit
> subjects run through R24. R18 below carries its own "shipped". Read
> §1–§18 as the design that was built, with the code as the authority where
> they differ.

> **Zosma's café is on (2026-12-27).** In Zosma, one player at a time runs
> this café for everyone in the room: visitors order from the counter, and
> their orders walk in as guests in the crew's one-day service, over the crew's
> own P2P room. The design, what was tested and what differs is
> [doc 75](75-zosma-cafe.md), §9 first. Runs, the Weekly Shift, Spinda's shift
> and a party's own services are as they were, and take no visitors.

_Status (2026-09-28): the owner's decisions D1–D5 have no recorded ruling in
this doc. The build follows the recommendations for D1 (Spinda's Café —
`keeper: 'Spinda'` in `shared/config/town/town-features.ts`) and D3 (the gate:
Charter + Tiny Woods cleared, the same file's `restaurant` row)._

Links: [doc 10](10-multiplayer.md) (Trystero rooms, host = lowest peer id,
authority buckets §2.1) · [doc 39](39-intent-reliability.md) (per-sender seq,
the host's "seen through N" watermark, one outbox timer — designed, not built;
_2026-09-28: built — floor channel 2026-09-25, dojo lobby and table channel
2026-09-28, per doc 39's own status line_)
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

**The run (addendum).** The café is its own game now: **Solo** is a lobby
button, and a **run is up to ten days** — each day a service, each day
harder in a *different* way (picky eaters, a power cut, a food critic, two
courses, a lunch rush, rain puddles and a mop, a short-stocked crate,
off-menu requests, then all of it on day 10). Between days the lights stay
on for **planning**: read the ledger, see tomorrow's twist, spend the till on
upgrades (a second stove, a dishwasher, a serving hatch, a call bell…),
move stations and tables with the home editor's controls, add a dish, pick
a song on the **radio**. The run saves after every day, so a solo player
can stop and come back, and a party can resume from whoever cooked it
(the host's copy wins). Chopping is an up-down motion, pots are taken off
in a generous "done" window, every station shows the button to press, and
every chef wears a **chef's toque** while customers turn up in top hats,
monocles and party hats. Pay reaches the wallet as each day closes (§16.4) —
more for getting further, something even on a loss — plus daily quests,
decorations for your home and reward hats (§12–§16).

**Where it comes from.** Overcooked's shared-kitchen chaos and its
chop/cook/plate/wash loops; PlateUp's table service and a restaurant that
persists between runs; Penguin Diner's seat → order → serve → tip rhythm.
What we leave out, and why, is in §1.6.

**How it stays in sync.** The whole service is one pure, seeded,
integer-math state machine that steps at 20 ticks a second (§3). The host
orders everyone's button presses into tick-stamped frames; every client runs
the same machine on the same frames, so all of them hold the whole state —
which is why customers cost **zero** bandwidth and why a host can drop out
mid-service without anyone noticing more than a hitch. Your own chef moves
the instant you press (prediction); everything you pick up or put down
lands one round trip later. It is the first real-time synced room this game
has, so it builds doc 39's seq / watermark / outbox for its own channel
first — the floor and the Play Yard are not touched.

**What it costs.** Nine code tickets and one operator batch (§11), plus
seven more for the run (R10–R16, §17 — R10 can start beside R2). R1 (the
machine) has no dependencies; R4 and R5 run in parallel after R2. **v1 needs
no new art**: the room is drawn from primitives and furniture that already
has sprites, like the Stadium was (§4.5); the painted facade and nine
kitchen sprites are the operator's batch (OP, drawn since: §19).

**Five decisions only you can make** (full text in §10 and §16.8):

| # | Question | Recommendation |
|---|---|---|
| **D1** | Name and keeper | **Spinda's Café** — EoS's own café, and its theme (`explorers_of_sky/1-27-spinda-s-cafe`, 178 s) is already on the CDN |
| **D2** | How much a service pays, and how a party shares it | Everyone is paid the team's takings **÷ chefs × a party bonus** (×1.0 solo … ×1.45 at four), roughly 250–600 Poké a service; full pay for the first **five** services a (local) day, half after. Ingredients are free |
| **D3** | When it opens | The Charter + **Tiny Woods cleared** (slow path: Bronze rank); the unlock scene is a short solo tutorial shift |
| **D4** | Are upgrades kept forever or per run? | **Per run**, bought from the run's till (spending it never cuts pay), so every run's day 1 starts clean; **cosmetics persist** and are what Poké buys |
| **D5** | How a run pays | **Pay each day as it closes** (owner, 2026-12-24; it was banked and paid at the end), its whole share, and finishing day 10 brings the run to ×1.2 of all of them; a friend who drops keeps what they were paid; D2's daily cap becomes a Poké budget so a long run mints no faster |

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

Solo is the same room with one seat taken and no one to veto. _(Since the
addendum it is its own **Solo** button — §12.)_

### §1.3 The service

A service is **4:00** (tunable per layout, 3:00–5:00).

1. **Customers arrive on a curve** — slow for the first minute (one group
   every ~40 s), building to a rush in minute three (one every ~12 s), with
   **last orders** at 0:30 left: no new arrivals, finish what is open. The
   curve scales with the number of chefs (§2.6). Groups are one or two
   Pokémon in v1. _(Amended by the owner playtest of 2026-11-15: that curve
   left day 1 a dead first minute and a rush at the end. It is now nearly
   flat — 3 → 3.5 → 3.5 → 2.75 groups a minute, easing off before last
   orders — and every gap is held to `arrivalMinGapSeconds`…
   `arrivalMaxGapSeconds`, 5–45 s. A rush day's burst keeps its own
   spacing; the critic takes an ordinary group's slot.)_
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
seated leave content (no penalty). _(Amended by the owner playtest of
2026-11-15: at 0:00 the doors close but the day does not. The phase stays
`lastOrders`, the HUD shows 0:00, and the announcer says "Doors closed!
Serve the last tables." Service runs on until the room is empty: eating
groups finish and pay, waiting groups are served or storm off as ever, and
the lost-day rule still applies. At most `closingMaxSeconds` (90 s) past
the end, because relaxed patience never lets anyone leave: then every
group not yet eating storms off. The tutorial shift follows the same
rule.)_ The **results** dialog shows: dishes
served per dish, customers lost, best combo, tips, the team score, **stars**
(1–3 against the layout's thresholds, scaled for the chef count and the
assists — §7.2), and each chef's pay. **Continue** puts everyone back in the
lobby with the same picks; **Leave** walks you out of the door. _(In a
run, Continue goes to planning and Leave saves a checkpoint — §13.)_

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
  unlocks advance. _(Amended by the addendum: appliances are **per run**,
  bought from the till — §15.1, D4.)_
- **Daily special** — one dish a day, picked from the UTC day key with
  `utcDayKey` + `hashString` from `pmd-contracts`, so it is identical for
  everyone and computed offline (no server). Serving it pays ×1.5 and it is
  on the facade's A-frame.
- **Records** — best score and stars per layout, on the Spinda dialog.
  No leaderboard in v1 (it would need the server). _(Proposed 2026-12-22:
  a fixed Weekly Shift with a friends board, #6476 — §20.)_

### §1.6 What we take, and what we don't

| From | Take | Leave, and why |
|---|---|---|
| **Overcooked** | Shared kitchen; chop/cook/plate/wash loops; burning; fixed one-screen camera; tips and combo; 1–3 stars | **Throwing** items (a contested physics action with no clean host arbitration — later maybe); **moving kitchens** and level gimmicks (later, as palette hazards §2.7); the 2-chef swap in solo (we scale the curve instead) |
| **PlateUp** | Table service by chefs; a restaurant that persists between runs; appliances/automation as upgrades; host's restaurant | The roguelite day-by-day run and its card drafts — a four-minute service is our unit, not a week of in-game days; decor affecting customers (the café's decor is its blueprint). _Superseded: the owner asked for the ten-day run (§13); card drafts are still left out — the shop is a list (§15.1)_ |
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
/** shared/config/cafe/recipes.config.ts (R1) */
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
minimum work time, which the lobby uses to gray out a dish the chosen layout
cannot cook and the star thresholds use to estimate a perfect service.

### §2.5 The launch catalog (11 dishes, every ingredient already in `item-registry.ts`)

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
_(Spills and the mop, the rush and the critic are now day modifiers of the
run — §14.)_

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
`fishing-machine.ts`; rhythm, `rhythm-machine.ts`) (_2026-09-28: the 2D
`fishing-machine.ts` was retired in `cc4b24a1`, 2026-09-25, "make pond
3d-only"; its successor is `features/fishing/lib/fishing-machine-3d.ts`,
still time-stepped and fed `nowMs` rather than reading a clock_). Doc 26 rule 4 forbids a
clock in a `MinigameDef`'s state, so the restaurant is **not** a
`MinigameDef` — it is a new pure machine that satisfies the same rule a
different way: **time is a tick counter inside the state, and the only thing
that turns wall time into ticks is the host's runner, outside it.**

### §3.1 The pure machine — `features/restaurant/lib/kitchen/`

```ts
// features/restaurant/lib/kitchen/kitchen-machine.ts (R1) — Phaser-free, no Date, no Math.random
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

- **Integer math only.** Positions are in 1/16-pixel units (a cell = 256);
  a chef moves 70 units a tick straight and 49 diagonally (≈ 5.5 cells/s; R19 — 51/36 before) from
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
`features/restaurant/lib/kitchen/kitchen-parse.ts`, the restaurant's `parse.ts` — untrusted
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

Which cell counts as faced is the client's call alone (`input/kitchen-target.ts`,
#4264 items 4 and 5): of the stations in reach whose cell is not behind the
chef's cell, the one nearest the chef's **body**, facing only breaking a tie,
except that a diagonal facing whose corner cell is a station takes that
corner (the Diner's sink). The move filter holds a diagonal that drops to
one of its own cardinals for `diagonalReleaseGraceMs`, so letting go of
both keys a frame apart keeps the diagonal facing.

### §3.4 Reliability: doc 39, built for this channel first

Doc 39 is an agreed design with no implementation ticket; §2.10 there already
names the two pure modules it wants shared. This design **builds those two
modules and uses them on `ck*` only** — the floor and the Play Yard keep
their current behavior until doc 39 gets its own ticket, which can then
reuse them as they are.

- `features/multiplayer/lib/intent-seen.ts` — watermark math: `record(seen,
  ahead, from, seq)`, `isDuplicate`, `prune`. The host applies an intent
  only if `seq === seen[from] + 1` (buffering up to 16 ahead), so a resend
  is always safe.
- `features/multiplayer/lib/intent-outbox.ts` — `allocate`, `retireThrough`,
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
  keyframe snapshot as defense in depth.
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
- **Late joiners** (§1.2) get `ckSnap` and spectate. _(Wired 2026-09-24:
  walking into the café in a party sends a run-less `ckHello` — "is anybody
  cooking?" — and any chef's session answers with its run; a spectator at
  the table when it starts spectates the start's run. The HUD says
  "Watching — you join the kitchen when the doors next open", and a chef
  parked past the grace reads the same banner. *Open the doors* then carries
  the chefs still here plus the spectators waiting, lowest peer id first, to
  four — `nextRoster` — so a chef who left is not seated for the next day.)_
- **Solo and offline**: this client is host, with a loopback transport — the
  same code path, as the Play Yard does when offline.

### §3.7 Bandwidth

**Measured** (R6b, 2026-09-24): `scripts/mp-restaurant.mjs`, two headless
clients over a real Trystero room on one machine, a two-day Diner run (day 1,
planning with a layout commit and a radio turn, day 2) with the crew bot
cooking on both; the tap counts every byte that left an `RTCDataChannel`,
Trystero's 36-byte chunk header and its room frame included. 578 s of run:

| Traffic | Per message (on the wire) | Rate | Per link |
|---|---|---|---|
| `ckFrame` (0–2 inputs, `w` when an ack moved, `h` every 20th) | **184 B** | 17/s (see below) | **3.1 KB/s** |
| keyframe `ckSnap` (2 chefs, the Diner, mid-service) | **7.5 KB** | 1/10 s | **0.8 KB/s** |
| `ckIntent` from one chef (the bot: ~11/s, busier than a player) | **182 B** | 10.9/s | **2.0 KB/s up** |
| `ckHello` | 133 B | once | — |
| **customers** | **0 B** — simulated from the seed on every client | | |

So the host sends each guest **≈ 3.9 KB/s** and a chef sends **≈ 2 KB/s** —
the estimate's 1.2–3.2 KB/s for frames was light by the headers (a frame's
JSON is ~120 B; the rest is Trystero's), and its 5–8 KB keyframe was right.
Host upload at four chefs and four spectators is therefore ≈ 7 × 3.9 ≈
**27 KB/s**, as estimated.

The intent round trip (a guest's `ckIntent` leaving its channel → the
`ckFrame` carrying it arriving back) was **p50 208 ms, p95 299 ms** — and
that is the renderer, not the link: under software GL (a GPU-less box) the
café's room costs the GPU process ~100 ms a paint, both pages painted at
4–5 fps, and the host stamped intents only as often as it painted. That is
also why frames ran at 17/s: `KitchenRunner` catches up at most 4 ticks a
frame (§3.2), so a 4 fps host slowed the service rather than skipping it.
`RestaurantSessionService` now also steps the session on a 10 ms timer, so a
slow painter no longer sets the room's clock; the café's paint cost itself
(11 fps in the lobby on the same box, against 52 fps on the square) is a
rendering ticket, not a sync one. Hashes agreed at every frame both clients
sampled, and neither counted a desync.

**Why later runs measured the guest at 3.9–4.9 KB/s** (2026-09-24). The
chef-upload row above was the crew bot's traffic, not a player's, and the
bot scaled with the round trip. `KitchenBot` steers from the APPLIED state.
On a guest, its own `mv` shows there only a round trip after the press, so
until the ack the bot saw the old heading every tick and pressed the same
`mv` again, each time under a fresh seq. The outbox then resent every
unacked seq on its own 150 ms timer. At the p50 round trips this box
produces under software GL (300–400 ms, 6–8 ticks), a guest's crew pressed
2,931 intents in one day against the host crew's 299. That was **25 msgs/s,
4.44 KB/s** in service, more resends than first sends, and 7 `ia` in the
whole day. The host reads only `d` off an `mv`, so none of the repeats
carried anything. `KitchenAutopilot` now skips an `mv` whose heading an
unacked one already carries (`pendingMove`), which is what a held key does.
Re-measured on the same box, the guest sent **0.75–1.14 KB/s (4.3–6.5
msgs/s)** in service. About half of that is resends, because a 300 ms round
trip is past the 150 ms interval (§3.4); on a 40–170 ms link it would not
be.

The same lag is why the probe's crews lose days at 4 fps. The bot stops a
guest's chef off a position 6–8 ticks old. At 51 units a tick, that
overshoots its ±25-unit centering window by up to ~400 units, so the chef
swings back and forth, rarely arrives, and the host's copy of the crew
waits on jobs it assigned to the guest. In the fake room (no renderer),
with the same seeds and the tier-0 Relaxed card: at a ~40 ms round trip the
crew wins every day tried; at ~300 ms it loses all three without the fix
above and two of three with it. Steering a guest's chef from its PREDICTED
position (§3.5) is the fix, and a bot ticket: it has to stay one crew on
every client. Until then the probe takes the lost-day path (§8.3).

### §3.8 The lobby rides the table protocol

The lobby is seats, spectators, ready flags, a host and a start — which is
`seq-table.ts` exactly (`TableIntent` :70: `sit`, `stand`, `spectate`,
`ready`, `start`, `leave`; `BALANCE.yardLeaveGraceMs`, `hostChanged`, the 8-move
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
  (`BALANCE.partyPresenceIntervalMs`) is far too slow
  to draw a teammate chopping. At `ended` the walker is restored where the
  machine left the chef.

The scene exposes **two empty layer slots** (`stations/index.ts`,
`customers/index.ts`) that R4 and R5 fill, so neither has to edit the scene.

### §4.2 A blueprint = layout template × palette

```jsonc
// features/restaurant/config/restaurant/blueprints/diner.json (R1 — data the machine needs)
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
  "service": { "seconds": 240, "stars": [300, 700, 1200], "starDishes": [6, 12, 18] }
}
```

- **Crates follow the menu** by default: the layout marks crate cells, and
  the machine assigns the service's ingredients to them in a fixed order —
  a layout does not have to be authored per menu.
- **Palette** = a `{ tileset, variant }` pair from any cleared dungeon,
  applied to walls and floor AUTOTILED since R21 — `restaurant-map.ts`
  `roomTiles` resolves each cell's 8-neighbor mask through the dungeon
  renderer's own `DungeonTileSelector` (DTEF), and furniture is the home
  catalog's object sheets (`config/restaurant/cafe-furniture.ts`)
  (`tileset_<variant>_<section>_<index>` frames, fetched like
  `plot.scene.ts:2797 loadSwatchAtlases`). An atlas that has not loaded
  draws as flat color — both paths are correct, one prettier, as that file
  says.
- `blueprint.spec.ts` (R1): every station reachable from every chef spawn
  (flood fill over `floor`), every seat reachable on the customer path, the
  path never crosses chef floor except at the door, and every launch dish
  cookable.

**Launch layouts** (four since R21 — the Open Kitchen is the default room):

| Layout | Shape | What it teaches | Unlock |
|---|---|---|---|
| **Open Kitchen** (R21, the default) | one room: the kitchen along the back wall, a short 8-cell pass, an open dining floor, the door in the street wall | the loop, in a room that reads as a room | tier 0 |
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

### §4.5 The DOM HUD — `features/restaurant/ui/`

Mounted in `base-ui-overlay.component.html` beside `app-fishing-overlay`
and `app-rhythm-overlay` (:23-27), in **design space** (author 1920×1080
px, `--ui-font-scale` on font sizes only, `--hud-*` tokens):

- **Order rail** (top-left): one ticket per open order — dish icon and name,
  table number, the components as small icons with a tick as each is done,
  and patience as **a bar + seconds + a face** (§6.3).
- **Clock** (top-center): `m:ss`, "Last orders!" at 0:30.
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

### §5.4 Operator art (never blocking; drawn since, §19)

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

_Landed (#873, 2026-09-28):_ the painted facade (facade-v1, owner-approved
2026-09-27) is drawn by `restaurant-facade.ts`, which keeps its shapes as the
fallback when the texture fails to load; a cosmetic sign recolors only the
lettering over the painting. The nine SFX, and the doneness tick added on
2026-11-06, are one-shots from the CDN's existing `sound/battle/` rip (owner's
call: no upload, revisited later), one row each in
`features/restaurant/config/kitchen-sfx.config.ts`, cued by
`fx/kitchen-sound-cues.ts`. What replaces them is next.

#### The kitchen's own sounds (#6477)

The owner's answers, 2026-12-22:

- **Which:** seven sounds are replaced. The happy customer, the cross
  customer and the doneness tick keep the rip's sound for good.
- **Style:** a real kitchen, recorded close and dry. No game blips, no music,
  no voices.
- **Length:** short.
- **Gate:** the owner hears every new sound beside the old one **before
  anything ships**.

| Sound | When it plays | Key today | Owned candidates | New or kept | Target length |
|---|---|---|---|---|---|
| `chop` | One knife stroke; held chopping repeats it every 250 ms | `DUN_Cut` (0.37 s) | `DUN_Slash` (0.14 s), `DUN_Karate_Chop` (0.27 s) | New: `EVT_Kitchen_Chop` | 0.25 s at most |
| `sizzle` | A pan starts frying, or a steak goes straight on a stove | `DUN_Ember` (0.29 s) | `DUN_Heat_Wave` (1.03 s), `_UNK_DUN_Spray_Soft` (0.40 s) | New: `EVT_Kitchen_Sizzle` | 1.5 s |
| `boilBubble` | A pot starts boiling | `DUN_Bubble` (0.94 s) | `DUN_BubbleBeam` (0.88 s), `DUN_Bubble_2` (0.29 s) | New: `EVT_Kitchen_Boil` | 1.5 s |
| `pour` | A pot or pan emptied onto a plate; a bottle off the juice press | `DUN_Water_Sport` (0.62 s) | `DUN_Water_Gun` (0.43 s), `_UNK_DUN_Water_Drop` (0.36 s) | New: `EVT_Kitchen_Pour` | 1.2 s |
| `plateClink` | A plate off or onto the rack, or dirty ones cleared off a table | `EVT_CH02_Item_Place` (0.14 s) | `_UNK_DUN_Clank` (0.88 s), `EVT_CH05_Waterfall_Gem_Click` (0.09 s) | New: `EVT_Kitchen_Plate_Clink` | 0.4 s at most |
| `wash` | A plate washed at the sink | `_UNK_DUN_Splash` (0.87 s) | `DUN_Surf` (1.09 s), `EVT_CH05_Hot_Spring_Splash` (1.47 s) | New: `EVT_Kitchen_Wash` | 0.8 s |
| `orderBell` | An order taken, or the call bell rung | `EVT_Assembly_Bell` (1.53 s) | `DUN_Heal_Bell` (1.60 s), `EVT_Minigame_Correct` (0.67 s) | New: `EVT_Kitchen_Order_Bell` | 1.2 s |
| `customerHappy` | A dish served to its customer | `_UNK_DUN_Twinkle` (0.52 s) | none | Kept | as it is |
| `customerCross` | A customer gone cross, or storming off | `EVT_Emote_Complain_2` (0.52 s) | none | Kept | as it is |
| `doneness` | A steak crossing into its next doneness band | `DUN_Metronome` (0.74 s) | none | Kept | as it is |

The candidates were picked **by name, unheard**, on 2026-12-23, from the 759
files the rip lists in `Content/Sound/Battle` of `audinowho/DumpAsset` at
`7e04e2ae` (the commit `public/asset-attribution/audio.json` pins). Their
lengths are measured. The CDN carries all of them as Ogg; the ones the game
does not use yet need their MP3 (`pnpm run encode:mp3 -- --from-cdn`) before
one could ship. `EVT_Story_Bell` is never a candidate: it is the story's one
bell.

How a sound gets in:

1. `pnpm run generate:story-sound` makes the seven from their briefs
   (`kitchen-sfx.config.ts`; the run's table is
   `scripts/audio/story-sound-briefs.ts`). ElevenLabs makes nothing under
   0.5 s, so the chop and the plate clink are cut to their maximum with a
   short fade-out.
2. `pnpm run generate:story-sound -- --audition <file>` writes one HTML page
   that plays, for each sound, today's, the candidates and the new take at
   the game's volume, and can repeat the chop at the café's 250 ms.
3. The owner picks. Only then is the pick uploaded and its row flipped to
   `shipped: true`. Until a row ships it plays its stand-in, and its own key
   is never requested.

---

## §6 Controls and accessibility (WCAG 2.2 AA)

### §6.1 Mappings

| Action | Keyboard | Pad (`LibGamepadButton` / gamepad-poll) | Touch deck |
|---|---|---|---|
| Move | arrows / WASD (the walker's bindings) | left stick / d-pad | the virtual stick (`virtual-pad.ts`) |
| Interact (take, put, combine, take order, serve, bus) | **E** (the game's interact; custom bindings honored) | **A** | **A** |
| Work (chop, wash) — hold _(chop is an up-down alternation since the addendum, §16.2)_ | **Space** | **X** | **B** |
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

- **Color is never the only signal** (1.4.1): patience is bar length +
  seconds + a face (content / impatient / cross); stove state is an icon
  (flame / ✓ / ! / smoke) + sound; tickets are told apart by dish icon and
  name, not color.
- **Reduced motion** (`prefers-reduced-motion` and the in-game setting): no
  screen shake, no bubble pop, steam and smoke static, the countdown
  skippable, the facade's chimney a still wisp.
- Text sizes follow `--ui-magnification`; the room zoom is independent of
  it, so a larger UI never shrinks the kitchen.

### §6.4 Assists, as settings (2.2.1 Timing Adjustable)

Real-time events are exempt from 2.2.1, and we honor it anyway:

| Assist | Values | Where |
|---|---|---|
| **Customer patience** | ×1, ×1.5, ×2, **relaxed** (never leave) | `BALANCE.restaurant.assist.patience` |
| **Kitchen speed** | ×1, ×0.85, ×0.7 (the tick rate the runner targets; the machine is unchanged) | `…assist.speed` |
| **Burn grace** | ×1, ×2, off | `…assist.burn` |
| **Work** | hold, or toggle (press once to start, again to stop); chopping adds *alternate* as the default (§16.2) | per player, local |

In a party, patience/speed/burn are **lobby settings** the host proposes and
everyone sees on the lobby card (they are in `start`, because they change
the shared simulation); *hold vs toggle* is local to each player and changes
only how that player's `wk` intents are sent. **Assists never reduce pay** —
the fishing precedent (patient fishing keeps the same odds,
`fishing-machine.ts:35`; _2026-09-28: that file was retired in `cc4b24a1`,
2026-09-25 — the same rule now lives at `fishing-machine-3d.ts:21` and its
config doc at `:26-29`, "the odds are rolled at the bite either way, so
nothing about the catch changes"_; _2026-11-20: fishing has no settings
left, its bite has no timer and every reel is the gentle one, doc 27's
top note_). They do lift the star thresholds (relaxed: stars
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
- **Items** — a 3★ service grants one ingredient-flavored item via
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

_(A run's day pays as it closes — §16.4, D5.)_

```
dishPay  = basePay × (1 + tipFraction × patienceLeft) × combo × (special ? 1.5 : 1)
takings  = Σ dishPay                             (tipFraction 0.5, combo ×1.0–1.5)
each chef receives  round(takings ÷ chefs × partyBonus[chefs])   ← D2
stars    = thresholds from the blueprint, × (0.7 + 0.3 × chefs / 4) for team size
```

A competent solo Diner service is ~12–15 dishes → ~550 Poké of takings; a
good four-chef service ~35 dishes → ~1 500, i.e. ~540 each at ×1.45.
_(Those were R1's estimates. The arrival curve brings ~14 groups to a
four-chef service. Under relaxed patience, the bot crews measured in #708
served 5–11 dishes solo, 7–14 with two chefs and 8–19 with four on the
default menus. The star ladders were re-fitted to those numbers; §13.1
has the decision.)_ That
sits beside a Tiny Woods run, not above a dungeon, which is the intent: the
café is a place to spend time with friends, not the best farm in town. D2
has the alternatives.

### §7.3 The save

_(Extended with the run, rewards and cosmetics fields, still `v: 1` — §16.6.)_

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
The one server-shaped wish, a weekly leaderboard, was left out of v1
(§1.5). §20 built it since, as the Weekly Shift and its friends board (#6476);
it gates nothing either, so this section still holds.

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

A day the bots lose (§3.7: the guest's chef over a slow round trip) is a
path, not a failure. The lost run closes as a player sees it, and
`__pmdTestApi.restaurantPlantRun` gives the host's save the run the same
crew wins on the same card in the pure machine (`botWonCheckpoint`, a fresh
seed, nothing eased). The party then continues it through the lobby's
Continue tab into day 2's planning. `--lose-day-1` forces the path.

### §8.4 e2e (R9) — one spec

`e2e/tests/restaurant.spec.ts`, taking `{ game }` from `../helpers/fixtures`
and `game.skipWithoutAssets()`, no `test.setTimeout`, no `waitForTimeout`:
warp in with `openDistrictStation('restaurant')`, the lobby dialog opens,
start solo, **one real E press** at a crate (the seam: Phaser's window
listener → intent), then `restaurantIntent` to finish one Apple Slices and
serve it, `restaurantState()` to wait for `ended`, results → Leave, and
assert the player is back on the Guild Grounds at `restaurant-door` facing
down (the `stadium-exit.spec.ts` precedent). Everything else is a unit spec.
_(As built: the served shift is Spinda's one-minute tutorial, which a fresh
save must work first; then **Solo** from the lobby, the day card dismissed
by a real key, a real Escape into the pause, and its *Leave* — a Solo day is
four minutes of wall clock, so it is left, never served.)_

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
- It does not add a server surface in v1. The leaderboard came later, as §20
  (the Weekly Shift and its friends board, #6476). Cross-device café sharing
  (visiting someone's café when they are offline) would be a later proposal.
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
  `explorers_of_sky/1-13-job-clear`). _(It becomes the lobby and planning
  theme; each day of a run has its own track — §16.1.)_ Shuckle keeps the painted juice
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
  each, §1.5). _(Under D4 (a) the sink moves to café cosmetics, and the
  daily cap becomes a Poké budget — §16.4.)_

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
_(The addendum's R10–R16, their place in this order, and amendments to R3,
R4, R5, R7, R8 and R9 are in §17.)_

| Id | Title | Pri | Size | Depends on | Touches |
|---|---|---|---|---|---|
| **R1** | Kitchen contracts, protocol and the pure machine | P1 | L | — | `src/app/features/restaurant/lib/kitchen/**`, `src/app/features/multiplayer/lib/intent-seen*.ts`, `src/app/features/multiplayer/lib/intent-outbox*.ts`, `src/app/shared/config/cafe/recipes.config*.ts`, `src/app/features/restaurant/config/restaurant/**`, `src/app/shared/config/balance.config.ts` (the `restaurant:` block only) |
| **R2** | Restaurant scene, blueprint rendering, hub station + facade | P1 | M | R1 | `src/app/features/restaurant/scenes/*.ts` (top-level files only; every subdirectory belongs to a later ticket), `src/app/features/town/scenes/district/restaurant-facade*.ts`, `src/app/features/town/scenes/district/guild-grounds-stations.ts`, `src/app/features/town/scenes/district/guild-grounds.scene.ts`, `public/maps/north.json`, `src/testing/fixtures/north-obstacles.json`, `src/testing/station-reach.ts`, `src/app/shared/enums/scenes.ts`, `src/app/shared/config/scene-registry.ts`, `src/app/shared/config/town/town-features*.ts`, `src/app/shared/config/sprite-animation-sets.ts`, `src/app/shell/test-api/test-api.service.ts` |
| **R3** | Lobby: seats, blueprint pick, dish pick, veto, ready-up | P1 | M | R1, R2 | `src/app/features/multiplayer/lib/seq-table*.ts`, `src/app/features/restaurant/ui/restaurant-lobby/**`, `src/app/features/restaurant/services/restaurant-lobby*.ts` |
| **R4** | Stations and carrying (client view + input) | P1 | M | R1, R2 | `src/app/features/restaurant/scenes/stations/**`, `src/app/features/restaurant/scenes/input/**` |
| **R5** | Customers, seating, orders and bubbles (client view) | P1 | M | R1, R2 | `src/app/features/restaurant/scenes/customers/**` |
| **R6** | Multiplayer sync: `ck*` channels, host, frames, prediction | P1 | L | R1, R2 | `src/app/features/multiplayer/services/party-session.service*.ts`, `src/app/features/restaurant/services/restaurant-session*.ts`, `src/app/features/restaurant/services/kitchen-transport*.ts`, `src/testing/restaurant-sync*.ts` |
| **R7** | HUD, results, payout, records, the gate's tutorial shift | P1 | M | R3, R4, R5 | `src/app/features/restaurant/ui/hud/**`, `src/app/features/restaurant/ui/results/**`, `src/app/shell/phaser-game/base-ui/base-ui-overlay.component.html`, `src/app/features/restaurant/services/restaurant-records*.ts`, `src/app/features/restaurant/lib/economy/restaurant-records*.ts`, `src/app/core/services/database/database.service.ts` (the `PmdTownRecords` field only), `src/app/features/restaurant/scenes/tutorial/**` |
| **R8** | Audio, juice and the accessibility pass | P2 | M | R4, R5, R7 | `src/app/shared/config/music-registry.ts`, `src/app/features/restaurant/scenes/fx/**`, `src/app/features/restaurant/ui/announcer/**`, `src/app/features/restaurant/ui/assists/**` (+ one mount line in R7's HUD template — sequential, R7 is merged first) |
| **R9** | Two-client probe, e2e, the kitchen measure | P2 | S | R6, R7 | `scripts/mp-restaurant.mjs`, `scripts/measure-kitchen.ts`, `package.json` (the two script rows), `e2e/tests/restaurant.spec.ts` |
| **OP** | Operator art: facade + kitchen sprites + SFX | P3 | M (operator) | — (code half: R2) | operator machine; then `src/app/shared/config/furniture-registry.ts`, `docs/design/42-art-backlog.md` |

### R1 — Kitchen contracts, protocol and the pure machine

Build `features/restaurant/lib/kitchen/`: `kitchen-machine.ts` (`KitchenState`,
`initKitchen`, `stepKitchen`, `kitchenHash`) exactly as §3.1 — integer
positions, the RNG in the state, fixed tick, no `Date`/`Math.random`/trig;
customers, schedule, orders, patience, combo and score (§2.6, §7.2) are in
the machine. `kitchen-runner.ts` (§3.2, clock injected, 4-tick catch-up cap).
`kitchen-protocol.ts` (the `ck*` payloads and `KitchenIntent`, §3.3) and
`kitchen-parse.ts`. `recipes.config.ts` with the eleven dishes (§2.5),
`features/restaurant/config/restaurant/blueprints/*.json` with the three layouts (§4.2),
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
grayed out, the assists (§6.4), quick-start, ready, veto, spectate, and the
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
assists UI in the lobby (§6.4), a color-blind audit of every state (§6.3),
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
The code half is a small change per batch: `furniture-registry.ts` rows,
the `animated-objects`/manifest steps of doc 42 §9, and swapping
`restaurant-facade.ts`'s shapes for the painting. Never blocks R1–R9.

---

# Addendum — the run (§12–§17)

_Provenance: **written by an automated job as a proposal** — automated job #1163,
2026-09-23, from the owner's follow-up after reading §1–§11 and R1's machine
(pmd-online #322). The owner's intent, verbatim: "Is the cooking game playable
solo? It needs to be, and should have checkpoints/day cycles so that one can
plan the next cooking day. If they survive 10 days in a row, each day
increases in difficulty in some unique way (don't just reduce time / add more
customers). There should be restaurant upgrades, the ability to re-organize
tables. Any player can bus, serve, or cook. This game needs to be fleshed out
and UI looking good, to the extent where this can be its own game. Music
needs to be nice (maybe a different song every day, or a radio object that
you can toggle to change the tune). All of this should be in sync in
multiplayer. For cooking, it can be as simple as interacting with a
stove/grill/chopping board and then re-interacting after some time based on
cooking length; chopping should be some kind of up-and-down motion. The UI
should make it intuitive for players to understand what to do. Based on the
end results, or when losing, players get paid Poké for their efforts — maybe
even special quests or item rewards/decorations." — and, on the wardrobe:
"Since we also have the locations for all Pokémon's heads and their
animations / body dots that we use for wardrobes, we should dress Pokémon up
in cooking hats. And customers can have top hats or monocles and other fun
cosmetics."_

_Same rules as the body of this doc: **design only**, nothing under `src/`
changes until the tickets in §17 are filed. Two new calls are the owner's
(**D4**, **D5**, §16.8); everything else is decided here and says why. Code
references were read on `main` @ `bf20ebd` (R1 merged). Where this addendum
changes an earlier section, that section carries a one-line pointer here and
is otherwise unchanged._

**What R1 already gives this addendum**, so nothing below re-litigates it:
the whole service is `initKitchen(setup)` + `stepKitchen(state, inputs)` over
integer state with the RNG inside it (`kitchen-machine.ts`); `kitchenHash`
hashes the canonical form and **skips `undefined` fields**
(`minigame-def.ts:158 moveKey`), so a field R10 adds as optional and leaves
absent in a one-day setup does not move R1's golden; the host already injects
unsequenced `KitchenHostInput`s into frames (`park`, `resume`, `release`,
`hostChanged`, `handoff` — `kitchen-protocol.ts`), which is the channel every
planning action below rides; the grid is **derived**, cached per
(blueprint, appliances, menu) in `kitchen-grid.ts`, and `blueprint.spec.ts`
already proves reachability, seating and cookability — the checks the layout
editor needs at runtime.

---

## §12 Solo is a mode, not a missing party

**The lobby has a `Solo` button.** It is not "sit at the table and hope
nobody else does": pressing it starts a run with you as the only chef — no
ready-up, no veto, straight to the 3-2-1 (skippable). The runner is host with
the loopback transport (§3.6), so solo runs the **same machine, the same
frames, the same checkpoint** as a party, online or offline. `Cook together`
is the other button and is §1.2 unchanged.

**Pause exists in solo only.** Esc / Start / ☰ stop the runner (no frames
are produced, so the state does not move — pause is a runner flag, never a
machine field). The pause menu (§16.5) offers *Resume*, *Settings*, *Restart
the day* and *Save & leave*. A party member watching a solo run sees a
"Paused" chip; they are spectators and cannot sit mid-run.

**Where §1–§11 assumed a party, and how solo reads:**

| Assumed | Where | Solo |
|---|---|---|
| Blueprint/menu **veto** | §1.2, §3.8 | none — picks are immediate |
| **Spectators** and the late-joiner queue | §1.2, §3.6 | anyone in the room may watch; nobody sits until the next run (a solo checkpoint can be *continued* as a party run, §13.4) |
| **Party bonus** | D2, §7.2 | ×1.0 (`partyBonus[0]`) — unchanged |
| **Arrival curve** and **star thresholds** scaled for team size | §2.6, §7.2 | 0.7× arrivals, 0.775× thresholds — unchanged; the day modifiers of §14 scale the same way |
| **Hidden-host handoff** | §3.2 | solo pauses instead — unchanged |
| **Parking and the 15 s grace** | §3.6 | n/a |
| **Split Kitchen's passes** as hand-offs | §4.2 | one chef walks round — `blueprint.spec.ts` already proves every station reachable from every spawn |
| "**Busy — N chefs**" on the sign | §1.1 | "Busy — 1 chef" |

**Nobody has a role.** The machine has no roles and R10 adds none: any chef
takes orders, cooks, plates, serves, buses and washes, solo or in a party.
The only thing a party changes is how many bodies there are.

---

## §13 The run: ten days, planning, checkpoints

### §13.1 The loop

PlateUp's loop, with this doc's four-minute service as the day:

```
title card ─▶ lobby ─▶ [ day N intro card ─▶ service (§1.3) ─▶ day results ─▶ planning ] ×10 ─▶ run summary
                                                      │ lost ▼                  │ save & leave
                                                   run summary            checkpoint (§13.4)
```

- A **run** is up to **10 consecutive days** at one café layout. Day 1 is
  §1.3's service as written; days 2–10 each add a mechanic (§14).
- A **day is lost** when its service ends with **0★** *or* when **too many
  customers were lost**: `lostToFail = 3 + chefs` (4 solo, 7 at four chefs),
  counting customers who stormed off or were turned away at the queue (the
  machine's existing `score.lost`). The HUD shows the count against the limit
  from the first loss ("2 / 4 lost"). **The limit ends the day on the tick it
  is reached** (R19, in the reducer, so every client closes on the same tick):
  the service does not play on to the clock once nothing can save it. 0★ can
  only be known at the close, so that half still waits for the clock. Why both: 0★ alone lets a team shed
  half its customers and scrape a star on tips; a lost-count alone ignores a
  team that never lost anyone and never served anyone either. Under the
  relaxed-patience assist nobody leaves, so only 0★ (measured in dishes,
  §6.4) can lose a day.
- **The star ladders fit a steady day** (#708, decided 2026-09-24, option
  (a)). R17 measured two-chef Diner days that lost nobody and still scored
  0★ (161 and 292 takings, three and six dishes), so the lost-day rule
  ended runs that nobody had failed. The ladders were written against
  §7.2's "~35 dishes", and R1 had already noted that the arrival curve
  brings only ~14 groups. The ladders were re-fitted to the curve, and the
  lost-day rule stays as it is. It was **not** switched on only from day 2
  (option (b)).

  | Layout | `stars` (takings, 4 chefs) | `starDishes` (relaxed) |
  |---|---|---|
  | Open Kitchen, Diner | 400/800/1300 → **300/700/1200** | 8/14/20 → **6/12/18** |
  | Split Kitchen | 450/900/1400 → **340/790/1290** | 9/15/21 → **7/13/19** |
  | Terrace | 500/1000/1500 → **375/875/1385** | 10/16/22 → **8/14/20** |

  The Diner's per-rung ratio (×0.75, ×0.875, ×12⁄13 on takings, rounded
  to 5; ×0.75, ×6⁄7, ×0.9 on dishes, rounded) is applied to every layout.
  Re-measured after R19's faster chefs with the crew bot through two real
  sessions in the fake room (`restaurant-balance.spec.ts`). On the OLD ladders a relaxed
  two-chef day already made 1★ at 20 and 60 ms one-way. The Diner, though,
  cleared it with no dishes to spare (7 served at 60 ms, and 1★ needs 7).
  A steady day with nobody lost still scored 0★ solo in 8 of 32 seeds
  (Split 5/8) and with two chefs at patience 2 on the Split Kitchen. The
  smaller change was not enough. On the new ladders, none of the 320
  measured days (solo, two and four chefs; relaxed, patience 2 and
  standard; 20 and 60 ms) scores 0★ without losing a customer. At four
  chefs 3★ stays rare (1 of 64 days), which is intended.
- A lost day **ends the run at that day**; surviving day 10 **completes** it.
  Either way its days are paid already (§16.4), and completing adds the bonus;
  the run summary (§16.5) says what the whole run paid.
- **Retire.** In planning the host can *Close the café*: the run ends as if
  the next day had been lost, its days already paid. It exists for a
  party that has to go, not as an escape hatch — losing a day never pays
  less than retiring before it (§16.4), so there is nothing to game.

### §13.2 The day's shape

| Beat | Length | What happens |
|---|---|---|
| **Day intro card** | before the 3-2-1; any input dismisses it (reduced motion: no slide) | "Day 4 — The Critic", one line of rule, the modifier's icon, and — if the team bought nothing that answers it — a tip naming the upgrade that does (§14's last column). The rule stays on the HUD badge all day, so nothing is lost by skipping it |
| **Service** | 4:00 (day 10: 4:30) | §1.3, plus the day's modifiers; a **HUD badge** with the modifier's icon sits by the clock all day and opens its rule on focus/hover/tap |
| **Day results** | until *Continue* | §1.4's dialog, now with the day in a **ledger** (takings, served, lost / limit, stars, the modifier) and the line "Day 5 tomorrow: Big Appetites" |
| **Planning** | no timer | §13.3 |

### §13.3 Planning — the same room, lights on

After the results, the room is the café between shifts: every chef walks
the floor (the machine keeps stepping — movement, the radio and emotes work;
stations are inert and empty), and the **planning screen** (§16.5) opens as a
docked panel the host drives. Tabs, in `app-pmd-tab-strip`:

1. **Ledger** — the run so far, a row per day; the till (§15.1).
2. **Tomorrow** — the next day's card (§14) *before* it happens. This is
   what makes planning planning: the team knows day 7 brings spills while
   there is still time to buy the mop.
3. **Upgrades** — the shop (§15.1), paid from the till.
4. **Layout** — re-organize stations and tables (§15.2).
5. **Menu** — add **one** dish per planning phase (up to 5), or swap one
   out. A run starts with the blueprint's quick-start three; a bigger menu is
   more pay per dish tier and more to juggle, and the team chooses when.
6. **Radio** — the day's track and the override (§16.1).

**The host advances** (*Open the doors*). Everyone else walks, watches the
panel mirror what the host does (it is state, §16.6), and may press *Ready*
so the host can see the room is set — a courtesy, never a gate: planning has
no timer and no vote. Every planning change is a host input (§16.6), so
there is exactly one author and nothing to arbitrate.

**Seats between days.** Planning is the only time the roster may change: a
spectator can sit and a chef can stand (the table protocol, §3.8), and
*Open the doors* carries the new roster. Arrivals and modifiers rescale to
it at the next day's first tick.

### §13.4 Checkpoints

A **checkpoint** is written at the start of every planning phase and again
when the doors open (so a finished layout survives a crash in the countdown).
Its shape is §16.6's `RestaurantCheckpoint`: the run id, the day to play
next, the till, upgrades, layout, menu, radio, the ledger so far, the assists
and the machine's **RNG state** at that moment.

- **Solo.** *Save & leave* in planning, or simply walking out, and the café's
  title card offers *Continue — Day 6* next time. Leaving **mid-service**
  keeps the last checkpoint: on resume the day **restarts from its planning
  checkpoint** — the same RNG, so the same customers in the same order.
  Restarting cannot reroll a bad day, which is what keeps "quit and retry"
  from being a strategy.
- **Party: who holds it.** Every chef seated for a day writes the checkpoint
  to **their own save** (keyed by run id; each player keeps their **3** most
  recent runs). So anyone who cooked can bring the run back.
- **Party: resuming.** In the lobby each seated chef's newest checkpoints are
  listed on the *Continue* tab with the day and who cooked it. The **table
  host's own copy is the default**; the host may instead pick a checkpoint a
  seated member holds ("Continue Marill's run — Day 6"). The chosen
  checkpoint travels inside `start` (§3.8), and every seated chef's copy of
  that run id is **overwritten** at the next save.
- **Two members, different checkpoints of the same run** (one of them
  missed days 4–5): **the host's wins** — or the proposer's, if the host
  holds none — no merge, no newest-wins, no prompt. The member who missed
  days simply sees their stale copy replaced. Different run ids are unrelated
  runs; they stay on their holders' saves.
- **Solo ↔ party.** A checkpoint does not know how many chefs made it. A solo
  run may be continued by a party and a party's run by one of its members
  alone; the next day scales to whoever sits.
- **Validation.** A checkpoint is re-validated on load (known `v`, known
  upgrade and dish ids, `validateLayout` §15.2, day within 1–10); one that
  fails is dropped with a toast rather than half-loaded. It is
  client-authored like every town record — a modified client could forge a
  rich day 9 — and the Poké it can mint is bounded by D5's daily budget and
  can never reach the Vault, the same accepted risk as §7.1.

---

## §14 Ten days, each harder in kind

> **Status 2026-11-06 (owner report: "way too difficult, especially on day
> one").** The table below is the design; `days.config.ts` is the
> authority and now carries an early-days ramp. Day 1 orders only the
> menu's two simplest tier-0 dishes (`orders`), for 3:30 at arrivals ×0.65,
> with customers 1.75× as patient (`patienceMult`) and a lower takings
> ladder (`payScale`). The grace comes off over days 2–4. Arrivals climb
> 0.65 → 0.7 → 0.8 → 0.95 → 1.03 … 1.27. Day 6's rush is 8 groups in 60 s
> at ×2 queue patience, not 12 in 40 s at ×1.5: the solo crew bot survived
> the original in 1–9 of the 26–36 runs per layout that reached it. Each
> mechanic gets a coach mark the first time it happens in a run
> (`features/restaurant/scenes/modifiers/day-coach.ts`).

> **Status 2026-11-06, later the same day (owner design: "a steak is easy.
> you put it on the pan, and wait a set amount of time, then its done").**
> Days 1–4 cook TIMED dishes of their own (`DayDef.dishes`, whatever the
> menu says). A timed dish is one kitchen-only ingredient straight from its
> crate into a pan, with three doneness bands by time on the heat and a
> burn past the last: steak (rare / medium / well done at 6 / 12 / 18 s,
> burnt at 26 s) and hotcakes (fluffy / golden / crispy at 4 / 8 / 12 s,
> burnt at 18 s), all in `BALANCE.restaurant.doneness`. A customer's ticket
> asks for one band (one draw from the state's RNG as the order is taken).
> A plate served a band off pays half and holds the combo; two off pays
> nothing and breaks it; the customer eats it either way. Day 1 is steak
> only, day 2 adds hotcakes, days 3 and 4 add the menu's one and two
> simplest dishes beside them, and the café's own menu (chopping, stews,
> juice) starts on day 5. On a day whose stove dishes are all timed, every
> stove carries a pan. Patience rose to 40 / 30 / 90 s (queue, order,
> food). Spinda's tutorial shift is the steak too. The pan's food turns
> color by band, the stove ring marks the three bands, the prompt and the
> ticket name the band, and a tick sounds at each crossing. A new simple
> dish is one more row of the same shape (`recipes.config.ts`).

**Rules for the table.** Each day adds **one** mechanic (day 10 adds all of
them lightly), announced by the day card and the HUD badge. Customer count
and length rise **mildly** alongside (`arrivalScale` 1.00 → 1.27, 4:00 except
day 10) and never on their own. Every modifier is **data**, a row in
`features/restaurant/config/restaurant/days.config.ts` naming a modifier kind and its
numbers, so a later day can be re-mixed without touching the machine; the
machine implements each **kind** once (R10). Every modifier is scaled for
chef count the way the arrival curve is (§2.6), so a solo day 6 is a smaller
rush, not an impossible one. Star thresholds scale with `arrivalScale` so a
busier day does not also move the goalposts.

| Day | Name | The new rule | Why this one, here | Answered by (§15.1) |
|---|---|---|---|---|
| 1 | **Opening Day** | none — §1.3 exactly. On a player's **first** run, stations light up in the order a dish uses them (§16.3) | the ladder needs a floor; the first run doubles as the tutorial every later day assumes | — |
| 2 | **Picky Eaters** | ~30% of groups **change their order once**, while waiting for food: the bubble pops again with the new dish, the old ticket strikes through, patience tops up by a third. An already-plated old dish is not wasted — it serves any other table that ordered it | teaches reading the rail instead of cooking from memory; costs nothing but attention | — (menu choice: fewer, faster dishes) |
| 3 | **Power Cut** | the stoves go **out twice for 20 s** (seeded times, a 5 s flicker warning). Pots and pans **freeze** — no cooking, no burning — and resume | first day where the plan has to route around a station; boards and the press become the lifeline | a **second stove** does not help (both go out); a **juice-press dish** on the menu does |
| 4 | **The Critic** | one **Chatot critic** (beret and monocle, §16.7) arrives mid-service — Chatot is a town regular, and on day 4 it is always one of the six species (§2.6). One order, **pay ×5**, and **fixed** patience: upgrades do not lengthen it (the patience *assist* still does — 2.2.1 is not negotiable). Losing the critic counts as **two** lost customers | a single high-stakes order that the whole team has to see coming — priority, not volume | **plate warmer** (a longer done window, so the critic's pot cannot burn while you serve) |
| 5 | **Big Appetites** | ~half of groups order **two courses**: they eat the first, wave again, order the second. Each course is a plate — twice the washing | stresses the plate loop the doc built on purpose (§1.3 step 5) | **plate rack+**, **Chansey's dishwasher**, **bigger sink** |
| 6 | **Lunch Rush** | at 1:30 a **rush window**: 12 groups (× the chef scale — 8 solo) in 40 s, then a quiet minute. Queue patience ×1.5 during the rush | a burst, not a ramp — the queue and seating fill at once; the quiet after rewards a team that pre-cooked | **extra table**, **call bell** (pull customers forward *before* the rush), **second board** |
| 7 | **Rainy Day** | customers track in **puddles** (seeded near the door and aisles, one every ~25 s). A chef on a puddle moves at **half speed**. Puddles dry after 40 s, or a chef with the **mop** cleans one in 1 s of work | the floor itself becomes a resource; routes matter | **mop** (without it, wait for puddles to dry) |
| 8 | **Short Supply** | one ingredient on the menu (seeded) has **limited stock**: its crate shows a count (10 × the chef scale), Pelipper **restocks** half of it at 2:00. An order for a dish that is sold out re-orders from what is left the next time a chef visits the table — no penalty | planning in its purest form: the Tomorrow card names the ingredient, so the menu can be changed before it bites | menu choice; **second board** to turn stock into dishes faster |
| 9 | **Off the Menu** | ~20% of groups ask for a dish **not** on today's menu but in the café's unlocked set and cookable on the layout; **pay ×2**. The crates follow menu + requests for the day (§4.2's crate rule already assigns from a list). Ignoring one is free: after 15 s they order from the menu | tests what the team has learned, not how fast it is | the order rail's recipe steps (§16.3) are the answer |
| 10 | **Grand Opening** | all of them, lightly: one picky change, one 10 s power cut, the critic, a small rush (6 groups), puddles every 50 s, a mild shortage, one off-menu request. 4:30 | a finale that asks for everything the run taught, rather than a bigger number | everything |

**Why not the brief's examples verbatim.** Two were changed: *Short Supply*
rations a crate and restocks it instead of "the juice press substitutes",
because substitution needs a second recipe per dish and teaches nothing the
team can plan for, while a named, counted, restocked crate turns the
**Tomorrow** tab into a real decision; and *Off the Menu* borrows crates by
the existing crate rule rather than adding a pantry station.

**Data shape** (R10):

```ts
// features/restaurant/config/restaurant/days.config.ts
export interface DayDef {
    day: number;                    // 1–10
    titleKey: string;               // 'story.restaurant.day.4.title'
    ruleKey: string;                // one line for the card and the badge
    icon: string;                   // the badge glyph (an item texture or a UI icon)
    arrivalScale: number;           // mild: 1.00 → 1.27
    serviceSeconds?: number;        // day 10: 270
    answers?: readonly string[];    // upgrade ids the intro card may suggest
    mods: readonly DayModifier[];
}

export type DayModifier =
    | { kind: 'picky'; share: number; patienceRefill: number }
    | { kind: 'outage'; station: 'stove'; count: number; seconds: number; warnSeconds: number }
    | { kind: 'critic'; count: number; payMult: number; patienceSeconds: number; lostWeight: number }
    | { kind: 'courses'; share: number }
    | { kind: 'rush'; atSeconds: number; groups: number; windowSeconds: number; queuePatienceMult: number }
    | { kind: 'spills'; everySeconds: number; speedTenths: number; drySeconds: number; mopSeconds: number }
    | { kind: 'shortage'; stock: number; restockAtSeconds: number; restockShare: number }
    | { kind: 'offMenu'; share: number; payMult: number; declineSeconds: number };
```

**How each kind lands in the machine** (R10; all integer, all seeded from the
state's RNG, all generated at the day's first tick like the schedule):
`picky`, `courses`, `critic` and `offMenu` are **fields on `Arrival`**
(`change?`, `courses?`, `critic?`, `request?`); `rush` inserts arrivals into
the schedule; `outage` is a list of tick windows that `advanceStations`
checks before touching a stove; `spills` adds `puddles: number[]` (cells) to
the state and a half-speed row to the movement table (so own-chef prediction
stays exact — puddles are state, replayed like walls); `shortage` gives crate
cells a `count` (R1 leaves it 0 on crates). **Remix**: a completed run
unlocks *Remix* runs in the lobby, where days 2–9 are shuffled by the run
seed — the table is data, so this is a permutation, not new code.

---

## §15 Upgrades and layout

### §15.1 Upgrades — bought from the till, kept for the run (D4)

**The till** is the run's own money: each day's takings go into it, the
upgrades shop spends it, and **spending it never reduces anyone's pay** —
pay is computed from takings (§16.4), not from what is left in the till.
PlateUp's split, and the reason upgrades are a strategy rather than a tax.

Recommended (**D4**): **appliances are per-run** and bought from the till;
**cosmetics and decorations persist** (§16.4) and are what Poké buys. This
amends §1.5 ("appliances … kept forever") and R7's "appliances bought from
Spinda". Why: a ten-day ladder needs every run's day 1 to start clean — a
veteran with three permanent stoves would find the power cut, the rush and
the critic trivial, and a party would play whichever host had farmed longest.

| Id | Upgrade | Effect | Till | Notes |
|---|---|---|---|---|
| `second_stove` | Second stove | the layout's `stoveSlot` becomes a stove with a pan | 400 | R1's slot mechanism, now per run |
| `second_board` | Second board | `boardSlot` → board | 300 | R1 |
| `kecleon_knife` | Kecleon's knife | chopping takes ×0.7 the strokes (§16.2) | 350 | R1's `chopMult`, now strokes |
| `big_sink` | Bigger sink | wash time per plate ×0.7 | 250 | new |
| `chansey_dishwasher` | Chansey's dishwasher | washes one plate every 6 s on her own, beside any chef | 600 | R1's `chansey_sink`, renamed for what it is |
| `plate_rack_plus` | Plate rack+ | +2 clean plates | 150 | R1 |
| `serving_hatch` | Serving hatch | a new placeable counter on the dining edge; a finished plate put on it goes to the **oldest open order for that dish** after 3 s (a Wingull carries it) | 450 | the hatch must touch dining floor (§15.2) |
| `call_bell` | Call bell | a placeable station: ring it and the next scheduled group walks in **now** (20 s cooldown) | 200 | replaces R1's `pass_bell` (+10% patience), which no day needs and which blurs the patience assist |
| `plate_warmer` | Plate warmer | the done window of every pot and pan ×1.5 (§16.2) | 300 | |
| `mop` | Mop and bucket | a placeable station; take the mop, work a puddle for `mopSeconds` | 150 | half price in planning before day 7 (the Tomorrow card says so) |
| `extra_table` | Extra table | one more two-seat table to place | 250 | up to 2 |
| `extra_counter` | Extra counter | one more counter to place | 100 | up to 3 |

- **Unlocks.** Which rows appear in the shop grows with café level (§1.5),
  so a new café's shop is short and a level-5 café's is the full list.
- **One of each** (except the two capped rows). No selling back in v1.
- **Numbers** go to `BALANCE.restaurant.upgrades` (R10 replaces R1's
  `appliances` block with it). A competent solo day fills the till with
  ~550, so a run buys roughly one upgrade a day — a choice every evening.

### §15.2 Re-organizing the room

**Interaction model: the home editor's.** `home-editor.component.ts` (doc 22
§5.4/§5.5): the **cursor lives in the scene** over the real room, the
**palette is docked DOM** in screen space, every operation has a keyboard, a
pad and a touch route ending in one `dispatch(action)`, and nothing is
drag-only (WCAG 2.1.1 / 2.5.7). Pick up a piece (A / E / tap), move the
cursor, put it down (A), rotate (R / Y), cancel (B / Esc). New pieces bought
in the shop wait in the palette until placed. R11 reuses the component's
patterns (cursor-list, legend line, live-region echo, `REPEATING_ACTIONS`)
rather than the component, because home placement is footprint furniture
(`shared/lib/home-layout/placement.ts`) and this is a one-glyph-per-cell kitchen.

**What moves and what does not.**

- **Movable:** every station (crate, stove *with* its pot or pan, board,
  counter, press, rack, sink, bin, radio, and the placeable upgrades), and
  **tables with their seats** as one piece (rotation 0/1: seats beside or
  above-and-below).
- **Fixed:** the outer walls, the door, **customer path cells and the
  queue**, the Split Kitchen's passes, chef spawns.
- **Inside walls (R21)** are their own cell kind, `partition` (legend `=`;
  the Split Kitchen's dividing wall): they move like any piece, *Cancel* on
  a held one puts it in the palette (that is how a wall comes down) and
  *take* puts it back up. `validateLayout` allows fewer, never more, and
  the floor and reach rules gate where one may stand. Customers only ever walk the
  authored `,` cells (§4.2), so fixing the path is what keeps every route
  valid by construction.
- A station picked up leaves **floor**; a piece can be put on floor or
  swapped with another piece of the same side (kitchen / dining).

**The machine validates** (R10: `validateLayout(blueprint, layout, menu,
upgrades)` in `features/restaurant/lib/kitchen/kitchen-layout.ts`, lifted from the checks
`blueprint.spec.ts` already makes, so the spec and the editor can never
disagree):

1. Chef floor stays **connected**, and every chef spawn is on it.
2. Every station is **within reach** (the machine's own Chebyshev ≤ 1) of
   chef floor reachable from spawn 0.
3. Every **seat touches the customer path** and is routable from the door;
   no piece covers a path or queue cell.
4. The kitchen can still **cook**: a sink with a rack beside it, a start
   rack, a bin, enough crates for the menu's ingredients, a stove if any
   menu dish boils or fries, a press if any presses; the serving hatch
   touches dining floor.
5. The room does not grow (`BLUEPRINT_MAX_W/H`, §4.4).

A move that breaks a rule is **allowed mid-edit** (swapping a sink and its
rack passes through an invalid state) and highlighted with the reason
("The sink needs a rack beside it"); **Done** is disabled until the whole
layout validates, and says why.

**How the layout travels.** A layout is `{ rows: string[]; vessels:
Record<string, 'pot'|'pan'> }` in the blueprint's own legend — at most
14 × 24 characters, ~400 bytes. In a party the **host authors it** during
planning and its **Done** emits **one host input**, `{ h: { kind: 'layout',
rows, vessels } }`, in the next frame: every client validates and applies the
same layout on the same tick. The others see the host's edit only when it
commits (a banner, "Spinda's rearranging — the host is editing", stands in
for a live cursor in v1). The layout is part of the **checkpoint** and, on
resume, of the `start` payload. The grid cache key becomes (blueprint,
**layout hash**, appliances, menu).

---

## §16 Service feel, music, rewards, UI, sync, cosmetics

### §16.1 Music and the radio

**A different song every day, by default.** `music-registry.ts` gains a
`RESTAURANT_DAY_TRACKS` list of ten; day N plays row N. The lobby and
planning play `explorers_of_sky/1-27-spinda-s-cafe` (D1's theme — the café's
"home" music between shifts), and the day results keep §D1's sting,
`explorers_of_sky/1-13-job-clear`, **unchanged** — for a day that was not
lost. A lost day (R19) plays EoS's "Jingle ~ Dungeon K.O." instead
(`fanfare/explorers_of_sky/2-10-jingle-dungeon-k-o`, served from the CDN's
`sound/fanfare/<game>/` set), once, over the ducked radio, and the lobby
theme fades back in after its three seconds.

**Candidates, every one present in `public/asset-attribution/audio.json`**
(the CDN sound manifest's attribution mirror); R12 listens to each and may
reorder or swap, keeping ten distinct and **not** reusing the hub's own
beds (`HUB_BGM` Treasure Town, `PLOT_BGM` BRT Rescue Team Base, `NORTH_BGM`,
`SOUTH_BGM`):

| Day | Track | Why |
|---|---|---|
| 1 | `explorers_of_sky/1-28-ludicolo-dance` | EoS's own café-adjacent dance tune; bright opener |
| 2 | `explorers_of_sky/1-25-kecleon-s-shop` | the town's shop music |
| 3 | `blue_rescue_team/1-14-pokemon-square` | the square, BRT's recording |
| 4 | `rescue_team_dx/1-16-kecleon-shop` | a different arrangement for the critic's day |
| 5 | `explorers_of_sky/1-80-shaymin-village` | calm, for a plate-heavy day |
| 6 | `rescue_team_dx/1-13-pokemon-square` | upbeat for the rush |
| 7 | `blue_rescue_team/1-15-friend-area-field` | the rainy day |
| 8 | `blue_rescue_team/1-35-kecleon-shop` | BRT's shop |
| 9 | `rescue_team_dx/1-20-friend-area-field` | |
| 10 | `explorers_of_sky/1-11-wigglytuff-s-guild-remix` | the finale |

Earnable **records** (§16.4) extend the radio beyond the ten:
`explorers_of_sky/1-4-on-the-beach-at-dusk`,
`explorers_of_sky/1-45-at-the-end-of-the-day`,
`blue_rescue_team/1-24-makuhita-dojo`, and the Stadium's
`custom/stadium-rave` (`CLUB_BGM`) as the joke prize.

**The radio is a station.** A new cell kind `radio` (legend `M`), one per
blueprint on the dining side, movable like any station. **Interacting with
it is an ordinary `ia`** — reliable, ordered, deduplicated — and the machine
advances `state.radio`, an index into the run's playlist where **0 means
"today's track"** and 1…n are the playlist in order (the ten day tracks plus
the host's earned records, fixed into the run at `start`). So the track is
**synced state**: everyone hears the same one from the tick it changes, a
late joiner's snapshot carries it, and a new host continues it. **Volume
stays local** (the existing music setting). The dial works in planning
too, and the planning panel's Radio tab can also pick a track directly —
one host input, `radio { at }`, since the host's chef may be nowhere near
the set. It is
not an upgrade: music was part of the owner's ask, so the radio is in every
café from day 1; what grows is its playlist.

The brief asked for "a `radio` intent"; `ia` on the radio's cell *is* that
intent, with reliability and reach already solved, so no new wire kind is
added. A 1 s cooldown in the machine stops two chefs spinning the dial in
the same second.

**The head chef picks the song (owner 2026-11-26).** The radio is a song
list now, not a dial any chef spins: a press on the set (its walk-up between
services, `ia` on its cell during one), the planning panel's Radio tab and
the chef's table's *Song list* button open `SongListDialogComponent`, and
only the head chef's pick lands; anyone else is told "Only the head chef can
change the song". The head chef is the existing host, never a second
election: the kitchen session's host while a service runs (§3.6's migration
when they leave), and between services `electHost` over the party standing
in the café, so there is exactly one whenever anyone is there.
`scenes/radio/cafe-song.ts` holds the rules and `cafe-song-director.ts` the
frame-to-frame state.

- **In a run** the pick is the dial: the head chef's `radio { at }` host
  input, which every build applies in any phase. A run that opens on "the
  day's own song" after a pick between services is tuned to that pick by its
  host, once.
- **Between services, and in a service with no dial** (one-day, tutorial,
  the Zosma café's) it rides party presence: `PeerPresence.cs`, the song a
  client hears as a pick, and the café plays the head chef's. Every client
  echoes what it hears, so a new head chef carries the song on. An older
  build drops the key (presence is parsed by its own keys) and plays the
  café's own theme; a newer build's track it does not ship falls back the
  same way (`isRadioTrack`).
- A new client never sends the old `ia` turn; an older client's turn is
  still reduced the same on every client.

**The shelf** (`RESTAURANT_RADIO_TRACKS`) was reworked the same day around
the series' best-known tracks (main themes, famous dungeon, boss and
legendary themes, the endings), calm first. The shelf before it stays a
track the radio may play (`RESTAURANT_RETIRED_RADIO_TRACKS`), because a
saved run's checkpoint carries its old playlist.

Adding the radio cell to the three blueprints **changes station indices**,
so R10 re-pins `kitchen-golden.spec.ts` in the same commit and says why,
which is the golden's own documented rule for a deliberate rules change.

### §16.2 Hands-on cooking

**Stove, pot, pan — interact, wait, re-interact.** The machine already does
the first two: put the vessel on a stove and add ingredients (interact), it
cooks on its own, and a chef interacting with empty hands **lifts it off**,
which stops the clock (R1's `useSurface`). What changes is that the **done
window** becomes an explicit, generous, named thing:

- `potDoneWindowSeconds: 10`, `panDoneWindowSeconds: 7` (R1: burnt at done
  + 8 s and + 5 s); the warning at **60%** of the window. `plate_warmer` ×1.5,
  the burn assist ×2 / off as before.
- The stove's ring (§16.3) shows three arcs: **cooking** (fills), **done**
  (a green arc the size of the window, with ✓ and the glyph for *take off*),
  **warning** (the last 40%, amber, "!" and the hiss). Burnt is smoke.
- Re-interacting in the window lifts it off; bringing a plate to it plates
  it (both R1). A lifted pot keeps its done state indefinitely.
- Food cooked straight on a bare stove (#4264) lifts off the same way. Empty
  hands in a band take it as the cooked dish, the same `mix` a plate pressed
  on the stove takes, keeping its band. It is plated on a counter or pass
  (with the plate in hand or on the counter) or at the plate rack, which
  puts it on a fresh plate (#6134; the owner reversed #4264's "comes off only
  onto a plate"). Raw or still cooking, it refuses empty hands. Burnt, it
  lifts as it is, for the bin.

This re-tunes two numbers, so R13 re-pins the golden, stating so.

**Chopping — up, down, up, down.** The owner asked for an up-and-down motion.

- **Engage.** At a board holding a raw ingredient, press **Work**
  (Space / X / B-on-touch). The chef grips the knife (the machine's existing
  `wk on: 1`, which already pins a chef to one board); movement input is
  repurposed while engaged. Interact, left/right, or finishing the chop
  disengages.
- **Stroke.** Each **alternation** is one stroke: ↑ then ↓ (W/S, arrows,
  d-pad, stick past half-tilt). A repeat of the same direction does nothing
  — the knife has to come back up. **Pressing Work again** also strokes (it
  alternates by itself), so a one-handed player and a switch user are never
  locked out. On **touch**, a vertical swipe on the board strokes *and* each
  tap of the Work button strokes — a tap alternative is required, because a
  swipe is a path-based gesture (WCAG 2.5.1).
- **Count, not time.** A dish takes a number of strokes, shown as notches on
  the board's ring: `apple_red` **6**, gummis **4**, `big_apple` **10**
  (R1's seconds ÷ `strokeSeconds` 0.25; the Kecleon knife ×0.7, rounded up).
- **Rhythm bonus, never a penalty.** A stroke whose gap from the last is
  within ±2 ticks of the previous gap is *in the groove* and counts **1.25**
  strokes (in integer quarters). Off-rhythm strokes count 1, never less.
  Strokes are **rate-capped**: one applies per `minStrokeTicks` (5 ticks,
  four a second — the hold rate); faster ones queue (at most 2) and apply on
  later ticks. So mashing is not faster than a steady chop, the best case is
  a steady four a second in the groove (1.25× the hold rate), and a network
  burst of strokes is smoothed rather than dropped. An unhurried three a
  second is a little slower than holding — which is what the hold assist is
  for.
- **Hold to chop** remains, as an **assist** (§6.4's *Work* row gains
  *alternate (default) / hold / toggle*): `wk on: 1` without strokes chops at
  R1's rate, exactly as the golden's bot does today. Assists never reduce pay
  and the alternation's best case is only 1.25× the hold rate, so neither
  choice is a trap.

**On the wire (R13):** a stroke is a new **reliable** intent kind, `st { c,
d: 1|5, g }` — `d` the direction in the existing `KitchenDir` numbering (1
up, 5 down) and `g` the gap in ticks since the sender's previous stroke by
its own clock. It is its own kind rather than a field on `wk` because `wk` is
**superseded** (only the newest matters) and strokes are **counted** (every
one matters); one kind with two reliabilities would make the outbox read
payloads. The groove is judged on `g`, not on the host's arrival ticks, so
jitter on a remote chef's link cannot cost them the bonus; the rate cap is
enforced on apply ticks, so a forged `g` can win at most the 1.25× a real
rhythm wins — the same accepted, owner-authoritative risk as pay (§7.1).

**Washing — hold.** Washing stays a **hold** (R1's `wk`), with the toggle
assist. Why not repeated presses: the sink is where a chef stands longest
(a stack of four is 8 s), mashing for 8 s is fatigue with no motion to
sell it, and chopping already owns the "active" input; a steady scrub
animation and a plate counter make the hold legible. The **bigger sink**
and **Chansey** are how washing gets faster.

### §16.3 "The UI should make it intuitive"

- **Every station shows its state and its next input as a glyph**, not a
  sentence: a crate shows its ingredient; a board with a raw ingredient shows
  **↑↓** and the notch count; a cooking stove shows its ring; a done stove
  shows **✓** and the player's own *interact* glyph (keyboard, pad or touch,
  from the same source as the home editor's legend line); a sink with dirty
  plates shows the *work* glyph and "hold"; a waving table shows **!** and
  *interact*. Glyphs appear for the **nearest** station in reach (the
  district's walk-up rule, `BALANCE.walkUpPromptRadiusPx`), so the screen is
  not a wall of prompts.
- **The order rail shows the recipe as steps**: crate → board → pot → plate,
  each an icon that ticks when a component exists anywhere in the kitchen
  for that ticket. A new player follows the icons; a veteran reads the dish.
- **Day 1 of a player's first run is guided**: the stations a dish needs
  light up **in order** for the first order of each dish, and each lights
  with its glyph pulsing (reduced motion: a steady outline). It never pauses
  the clock and is skippable from the day card. (The tutorial *shift*, §5.3,
  is still what opens the café.)
- **Modifiers are visible in the world**, not only on the badge: stoves
  flicker before a cut, puddles are on the floor, the sold-out crate shows
  0, the critic wears a beret, a picky customer's bubble pops again.

### §16.4 Rewards

**Pay (D5; the whole share, every day, since 2026-12-24).** Each day's D2
share, `chefPay(takings, chefs)`, R1's function, unchanged, is settled on each
chef's own save the moment the day ends (pay-once key `runId:day`, the §7.3
ledger), and all of it reaches the wallet then and there, win or lose
(owner, 2026-12-24: "full share every day"). **Completing day 10** adds a
bonus that brings the run to **×1.2** of all its shares
(`BALANCE.restaurant.run.completeMult`), what ten days came to before. Any
other end adds nothing. The multiplier under ×1 for a run that ended before
day 5 (0.8 on day 1) is gone with it, so a short run pays up to a quarter
more than it did.

A chef who **leaves a party mid-run**, or never comes back to a run, has been
paid for every day they closed and is owed nothing more. `runPay` remembers
what the ten newest open runs earned (`runPayKept`), however long they are
left, so finishing one later still pays its whole bonus. Nothing depends on
anyone else's client.

**What was wrong** (Discord #bugs 2026-12-18, and again 2026-12-24 after
#3097). The Poké goes to the carried wallet (`money`), never Persian's bank,
and a collapse in a dungeon takes it like any carried Poké. Before this
change:

| Way out | Before | Now |
|---|---|---|
| Lose a day, or complete day 10 | paid | paid |
| *Close the café* in planning, solo, as host or as a guest | paid | paid as each day closed |
| Leave by the door or Escape, in planning or on the results | late: at the run's end, on another run's first closed day, or a week on | paid |
| Leave or reload during a service | the open day is not earned; the days before it late, as above | those days paid |
| Reload on the results or in planning | late, as above; on day 1's results there is no checkpoint, so the run could not even be continued to its end | paid |
| Start a new run | late: when the new run's first day closed, said only on that day's results | paid already |
| Continue a run, then close it | paid, unless its bank had gone out meanwhile: then 0, and its Continue row stayed for good | paid already, and the row goes |
| One-day service, Weekly Shift | paid | paid |
| Daily budget used up | half pay, by the rule | half pay, by the rule |
| The ledger written, the credit then failing or the tab closed | **lost** | paid on the next café payment or walk in |
| A party guest whose tab is hidden while the host closes the day and goes on | **lost** | paid (`RestaurantScene.payEveryClosedDay`) |
| The save cannot be written at all when the day closes | **lost**, and the results said "This day was already paid." | paid on the next walk in or closed day, and the results say so |

**The ledger and the wallet** are two documents in two collections
(`pmdTownRecords`, `pmdProfile`), and RxDB commits one document at a time, so
they cannot be one mutation. The settle writes the payment into the record's
`owed` list in the SAME mutation as the pay-once key. `deliverOwed` then
credits it with a receipt flag in one profile commit, takes the row off the
ledger, and drops the receipt, in that order, so a tab closed anywhere in
between neither loses it nor pays it twice.

**A save that cannot be written.** Nothing can go on the ledger, so the closed
day itself is kept in `localStorage` (`unrecorded-days.ts`), marked with whose
save it belongs to, and settled on the next walk in, under the same pay-once
key. The results give the amount it is worth on the record last read, and say
nothing of its stars' item or level until they are recorded.

**Old banks.** A save from before may hold `bank` rows. Each pays in full,
×1.0, once, on the next walk into the café, whatever its age. Those days
count toward their run, so completing it still adds the bonus on them.
`runPay` and `owed` are fields of the opaque `restaurant` record, so there is
no save schema bump, and a build from before this one ignores both.

**The daily soft cap becomes a Poké budget.** D2's "full pay for five
services, half after" counted services, and a run is ten of them. It becomes
**full pay until the local day's café Poké reaches ~3 000** (five typical
services, the same budget), half above — so a run of any length mints at the
doc's rate and not faster. `BALANCE.restaurant.run.fullPayPokePerDay`.

**Quests.** Three **daily** quests, chosen from the UTC day key with
`utcDayKey` + `hashString` (§1.5's daily-special mechanism — identical for
every player, computed offline), so a party shares its goals. Progress is
counted by each client from its replicated state (the machine gains a few
tallies on `ScoreState`: served by type, strokes, plates bussed, courses),
exactly as pay is. Claimed at Spinda's board.

| Quest (pool, first ten) | Pays |
|---|---|
| Serve 5 Grass-type customers (any type, by day key; types from the species data `pmd-gummi.ts` already reads) | a gummi of that type |
| A day with no burnt dish | `sitrus_berry` ×2 |
| Survive 3 days in one run | 150 Poké |
| Serve the critic | a record (§16.1) |
| A 3★ day | `big_apple` |
| Chop 40 ingredients | `apple_red` ×3 |
| Serve 8 drinks | `dream_juice` |
| Reach a ×1.5 combo | 100 Poké |
| Bus 20 plates | `berry_basket_red` (furniture) |
| Serve 5 two-course groups | `stump_chair_indoors` (furniture) |

Quest Poké counts against the daily budget; items go through
`ItemGrantService.grant` with ids `restaurant:quest:<dayKey>:<questId>`
(idempotent by construction, §7.1).

**Milestones and decorations** (once per player, forever): all are rows that
already exist in `furniture-registry.ts` — `placeholder` rows are a
first-class state there (doc 22 §8) and upgrade themselves when OP's art
lands — or accessories from §16.7.

| Milestone | Reward | Row today |
|---|---|---|
| First run started | the **chef's toque** in the wardrobe (§16.7) | new accessory (free) |
| First 3★ day | `flowerpot_pink` | real sprite |
| Survive day 5 | `teaset` + **bow tie** | placeholder + new accessory |
| Serve the critic | **critic's beret** | new accessory |
| 3★ on three days of one run | `lantern_paper` + **party hat** | placeholder + new accessory |
| Complete day 10 | **golden toque** + `trophy_shelf` | new accessory + placeholder |
| Complete a Remix run | `bell` + **top hat** | placeholder + new accessory |
| 10 runs completed | `stump_table_indoors` ×2 (for your own café corner at home) | real sprite |

Furniture goes to the player's **home** (it is an item — "one item, one
piece"); the café itself shows earned milestones on the **records board**
(§16.5) rather than taking furniture, which keeps the machine's layout
free of decor it would have to validate.

**Café cosmetics** — the Poké sink D4 moves here, bought from Spinda with
Poké and persistent: **awning stripes** (cream-red, the default; mint;
navy — 1 500 each), **tablecloths** (check, plain, berry print — 800 each),
and the **sign style** (painted / chalk — 1 200). All three are palette
choices on primitives the facade (§5.2) and the room already draw, so they
need no art and no placement.

**Minting check.** Dish pay, tips and combo are unchanged; a run pays ×1
of its shares, ×1.2 when it finishes day 10; quest Poké is ≤ 250 a day and
inside the budget; items and decorations are not Poké. So the addendum mints
no faster than §7.2 + D2, but for that bonus.

### §16.5 "Its own game" — the surfaces

| Surface | What it shows | Built on |
|---|---|---|
| **Café title card** | the Spinda's Café logotype (crisp DOM text over the room), *New run* / *Continue — Day N* / *Cook together* / *Recipes* / *Records* / *Settings*; entered by walking in | `app-pmd-dialog-frame`, `pmd-cursor-list`, the Stadium marquee's type treatment (`club-marquee.ts`) for the logo lettering |
| **Lobby** | §1.2 + a *Continue* tab (§13.4) and the Solo button | R3's `app-pmd-tab-strip` dialog |
| **Day intro card** | "Day N — name", the rule, icon, the upgrade tip | design-space overlay card, HUD tokens (`--hud-panel-*`, `--pmd-gold`), `prefers-reduced-motion` static |
| **HUD badge** | the day's modifier icon by the clock; focus/hover/tap opens the day's name and rule; lost count vs limit on the ribbon at the clock's other side. One row, inside `HUD_BANDS.top`: until 2026-12-24 both hung under it, over the counters | R7's HUD |
| **Recipes** (2026-12-24) | a card per dish: its picture, pay and numbered steps, each a station's picture with its ingredients, and a timed dish's seconds by this kitchen's assist. Today's menu first from the pause, the saved run's first from the title card, then the café's other dishes, then the ones a higher level opens | `app-pmd-dialog-frame`; `recipeSections` over `RECIPES`, the wiki's dish table's own source (`restaurant-recipes.model.ts`) |
| **Planning screen** | Ledger / Tomorrow / Upgrades / Layout / Menu / Radio | `app-pmd-tab-strip` (`owner: 'dialog'`), the home editor's cursor + docked palette pattern (§15.2) |
| **Day results** | §1.4 + the ledger row and "tomorrow" line | R7's results dialog |
| **Run summary** | days survived as a strip of ten day tiles (★ per day, the lost day marked), total takings, best combo, the bonus for finishing day 10, **your pay**, quests completed, milestones unlocked with their items | `app-pmd-dialog-frame`, `DialogService` |
| **Records board** | a walk-up station in the café: best run (days, takings), best day per layout, milestones as a trophy grid, runs completed | `app-pmd-dialog-frame`, `pmd-cursor-list` |
| **Pause** (solo) | Resume / Recipes / Settings / Restart the day / Save & leave | `DialogService.confirm()` for the two destructive ones |

Every one is keyboard, pad and touch (§6), claims input with
`DialogService.claimInput`, and uses the dialog chrome — none hand-draws a
panel.

### §16.6 Sync, and what the checkpoint is

**Everything is machine state or one host input. Nothing is a side
channel.**

| Fact | Where it lives | How it changes | Wire cost |
|---|---|---|---|
| day, run status, till, ledger | `KitchenState.run` (new, optional) | the machine settles a day at its close | 0 — derived |
| the day's modifiers | derived from `run.day` + `days.config.ts` (+ the run seed on a Remix) | — | 0 |
| puddles, outages, stock, courses, the critic | state / `Arrival` fields, from the state's RNG | the machine | 0 |
| layout | `KitchenState.layout` (new, optional) | host input `layout` (§15.2) | ~400 B once |
| upgrades bought | `KitchenState.appliances` (R1's field, now per run) | host input `buy { u }` | tens of bytes |
| menu | `KitchenState.menu` | host input `menu { add?, drop? }` | tens of bytes |
| radio track | `KitchenState.radio` (new, optional) | `ia` on the radio cell; in planning also host input `radio { at }` | an `ia` |
| planning → doors open → next day | `phase` | host inputs `open { roster }`, `next`, `retire` | tens of bytes |
| quest progress | each client, from `ScoreState` tallies | derived | 0 |
| customer cosmetics | derived from state (§16.7) | — | 0 |
| chef hats in lobby/planning | presence `accessories` (exists) | wardrobe | exists |
| chef's toque in service | a rule of the view | — | 0 |

- **Phases.** `KitchenPhase` gains `'planning'` (walk, radio, emotes; no
  customers, stations inert) and `'over'` (the run ended; terminal). A
  one-day setup — the tutorial shift, and every setup R1's specs build —
  has no `run`, goes `ended` exactly as today, and hashes identically,
  because the new fields are absent and `moveKey` skips `undefined`.
- **The host inputs** (`buy`, `layout`, `menu`, `radio`, `open`, `next`,
  `retire`, and a presentational `paused`) join `KitchenHostInput` beside `park` and
  `hostChanged`. They are host-only by construction — only the host frames
  — and every client validates them in the reducer (an invalid layout or an
  unaffordable buy is a no-op on every client alike). This is "host-authored
  during planning and broadcast as one frame", with nothing new on the wire
  but the input kinds; `kitchen-protocol-surface.spec.ts` pins them.
- **Frames keep flowing through planning** at 20 Hz, so walking in planning
  predicts and reconciles exactly as in service (§3.5), and a host leaving
  mid-planning migrates exactly as mid-service.

**The checkpoint** is a pure projection of the state at the start of
planning (`checkpointOf(state)`, R10) and is what resume feeds back into
`initKitchen({ …, resume })`, landing in `'planning'` with the same RNG:

```ts
/** features/restaurant/lib/kitchen/kitchen-run.ts (R10) */
export interface RestaurantCheckpoint {
    v: 1;
    runId: string;                 // 'rn' + base36(seed) — the `run` every ck* payload carries
    day: number;                   // the day to play next, 1–10
    savedAt: number;               // epoch ms, ordering only (never enters the machine)
    remix: boolean;
    blueprintId: string;
    palette: { tileset: string; variant: string };
    layout: { rows: string[]; vessels: Record<string, 'pot' | 'pan'> };
    menu: string[];
    upgrades: string[];
    till: number;
    radio: { playlist: string[]; at: number };
    assists: KitchenAssists;
    rng: number;                   // the machine's RNG state at planning start
    ledger: DayResult[];           // one per day played: takings, served, lost, stars, the modifier ids
    cooks: { peer: string; name: string; species: string }[]; // who cooked the last day — for the Continue tab
}
```

**RxDB.** It extends §7.3's `PmdRestaurantRecord`, which lives under
`PmdTownRecords.restaurant` — `townRecords` is `z.unknown()` in the save
contract precisely so a facility can grow without an api-time deploy, so
there is **no `SAVE_SCHEMA_VERSION` bump**. And because R7 (which ships the
record) has **not started**, these fields are part of **`v: 1` from the
first day** — no `migrateRestaurantRecord` step at all:

```ts
export interface PmdRestaurantRecord {
    v: 1;
    xp: number;
    dishes: string[];
    blueprints: string[];
    best: Record<string, { score: number; stars: number }>;   // per layout: best DAY
    bestRun?: { days: number; takings: number; at: string };
    paidServices: string[];               // pay-once keys, now `runId:day` (last 50)
    dayKey?: string;
    pokeToday?: number;                   // D5's budget — replaces `servicesToday`
    tutorialDone?: boolean;
    // the run (§13.4)
    runs?: RestaurantCheckpoint[];        // newest first, at most 3
    bank?: { runId: string; days: { day: number; share: number }[]; since: string }[]; // old saves only (§16.4)
    runPay?: { runId: string; earned: number }[];
    owed?: { id: string; amount: number }[];
    runsCompleted?: number;
    // rewards (§16.4)
    quests?: { dayKey: string; progress: Record<string, number>; claimed: string[] };
    milestones?: string[];
    records?: string[];                   // earned radio tracks
    cosmetics?: { owned: string[]; awning?: string; cloth?: string; sign?: string };
}
```

§7.3's `appliances: string[]` is **dropped** (D4); if the owner picks D4 (b)
it stays.

### §16.7 Hats and cosmetics on every Pokémon

**What exists.** `accessories.config.ts` ships three code-authored pieces
(`straw-hat`, `ribbon-hat`, `gold-pendant`) as `AccessoryDefinition`s
(`accessory-pose.ts:28`: `slot: 'hat' | 'neck'`, an `anchor` of
head/body/hands, a `placement`, per-direction and per-frame rules, a `pivot`,
`pixels`), baked once per game into the `pmd-accessories-v1` texture
(`pokemon-accessory-rig.ts`). `PokemonAccessoryRig` follows a body's
**rendered** frame every `postupdate`, reading the per-species anchor dots
from the SpriteCollab `Offsets` data the sprite manager already loads with
each animation (`getFrameOffsetData`), and **hides** the piece when an
anchor is missing rather than leaving it floating. `PMDAnimationDriver.
setAccessories(ids)` is the one call; the hub, districts, dungeon, plot and
club all use it.

**Chefs.** Every chef wears a **chef's toque during service**, automatically:
the kitchen view calls `setAccessories([toque, ...ownNonHat])` at the
countdown — the toque **takes the hat slot** (`selectAccessories` keeps one
per slot) and the chef's own neck/face pieces stay. In the **lobby and
planning** the chef shows whatever they wear in the wardrobe, and at
`ended` the view restores it. A player who owns the **golden toque** wears
it instead during service. The toque is **free** — and also in the
wardrobe, because a Pokémon in a chef's hat around town is the best advert
the café can have.

**Customers are stage actors, and stage actors already have the rig.** R5's
customers are `CutsceneStage` actors (§4.3) and `StageActor` holds a
`PMDAnimationDriver` (`cutscene-stage.ts:43`), so `actor.driver.
setAccessories(ids)` works on them unchanged: the rig follows their facing
and every animation frame the machine drives them through. Two things to
get right, both in R16's `cosmetics/` layer: `CUSTOMER_ANIMATIONS`
(`Idle`, `Walk`, `Eat`) must be loaded with their `Offsets` (they are, with
each animation), and the y-sorted room passes
`BALANCE.accessoryDepthOffsetSorted` through `setAccessoryDepthOffset`, as
the districts do. `Eat` bobs the head; the rig follows the dots, and a
sheet without `Eat` falls back to `Idle` (§4.3), whose dots it then reads.

**Who wears what — derived, not rolled.** A customer's look is a pure
function of the machine state: `customerLooks(arrival, member, day)` hashes
the arrival's tick, species and member index (`hashString`) and picks at
most **one hat and one face-or-neck piece** from the day's pool, with a
~35% chance each. It is **not** drawn from the state's RNG, on purpose: a
draw would shift the stream every customer after it depends on, moving the
schedule and the golden for a purely cosmetic change. Derived from state,
it is identical on every client, costs nothing on the wire, and a snapshot
carries it for free. The critic (§14, day 4) always wears the beret and the
monocle.

**The first set — code-authored pixels, like the three that exist:**

| Id | Slot | Anchor | Size | Pivot | Palette | Rules | Look |
|---|---|---|---|---|---|---|---|
| `chef-toque` | hat | head | 11×9 | 5.5, 8 | `0 8 3` | `behind` on up-facings; ±6° roll on sides | the tall pleated white toque; a `3` crease run |
| `golden-toque` | hat | head | 11×9 | 5.5, 8 | `0 2 B 3` | as `chef-toque` | the same shape in gold — the day-10 prize |
| `top-hat` | hat | head | 11×9 | 5.5, 8 | `0 9 A 4` | `behind` up; no roll | black silk with a red band |
| `party-hat` | hat | head | 7×9 | 3.5, 8 | `0 5 7 2 3` | no roll | striped cone with a pompom |
| `critic-beret` | hat | head | 11×5 | 5.5, 4 | `0 4 5` | ±10° roll | a flat red beret with a stalk |
| `daisy-pin` | hat | head | 5×5 | 2.5, 4 | `0 8 2 D` | offset (3, 0) right / (−3, 0) left; `hidden` up | one daisy tucked over an ear |
| `monocle` | **face** | head | 5×6 | 2, 2 | `0 2 7` | offset (2, 1); **`hidden` on left/up-left/up/up-right** (it is on the right eye) | a gold ring with a chain |
| `sunglasses` | **face** | head | 11×3 | 5.5, 1 | `0 9 6` | offset (0, 1); `hidden` on up-facings | round shades |
| `bow-tie` | neck | body | 9×4 | 4.5, 0 | `0 4 5` | as `gold-pendant` | a red bow tie |

The toque, to show the budget is real (three palette characters, one
highlight run, as doc 42 §10.2's authoring notes ask):

```ts
pixels: [
    '..0000000..',
    '.088888880.',
    '08883888880',
    '08838883880',
    '.088888880.',
    '..0888880..',
    '..0833380..',
    '..0888880..',
    '..0000000..',
],
```

`face` pieces ride the **head** dot with a small offset, which is
**approximate by design**: the dot is a head center, not an eye, so a
monocle sits "about right" on a Bidoof and a Chatot and a little high on a
tall-headed species. R16 checks the six town regulars (§2.6's
`townRegulars`) and the launch dungeons' spawn species in a probe and tunes
the offset once, globally; a per-species eye table is out of scope.

**Customer pools.** Every day: `top-hat`, `party-hat`, `daisy-pin`,
`monocle`, `sunglasses`, `bow-tie`. The critic: `critic-beret` + `monocle`.
Chefs never draw from it.

**What the wardrobe is missing, and the call this doc makes.**

1. **A `face` slot.** `AccessoryDefinition['slot']` becomes `'hat' | 'face'
   | 'neck'`; `selectAccessories` already keeps one per slot, and
   `parseAccessoryIds`'s wire cap is derived from the catalog, so the wire
   and presence widen themselves (doc 42 §10.2 step 4).
2. **Ownership — settled here** (doc 42 §10.3 left it open). A definition
   gains `unlock?: 'free' | 'earned'`, default `'free'`: the three existing
   pieces and the chef's toque stay free, and everything the café gives as a
   **reward** is `'earned'`. Doc 42's recommendation not to take a worn item
   away is kept: nothing that is free today becomes earned.
3. **An owned set.** Earned ids live in a new `PmdTownRecords.wardrobe`
   key — `{ v: 1, owned: string[] }` — game-wide rather than inside the
   restaurant record, because the next facility to give a hat should not
   have to read the café's save. Same `z.unknown()` argument: no schema
   bump.
4. **The wardrobe filter.** `wardrobe-dialog` lists earned pieces the player
   does not own as a locked silhouette with the milestone that earns it
   ("Complete day 10 at Spinda's Café"), and `AppearanceService` refuses to
   equip an unowned earned id. **Peers are never filtered**: a friend's
   golden toque arrives by presence and is drawn, whatever you own.
5. **Nine `story.wardrobe.<id>` keys** in en/es/ja and
   `accessory-pose.spec.ts`'s length assertion (+9 — 3 → 12 today, or
   13 → 22 if doc 42's ten land first), exactly as doc 42 §10.2 describes
   for its own batch.

### §16.8 Decisions for the owner (addendum)

**D4 — Are upgrades per run, or kept forever?**

- **(a) Per run, from the till; cosmetics persist and are the Poké sink —
  recommended.** Every run's day 1 starts clean, so the ten-day ladder means
  the same thing on a player's first run and their fiftieth, and a party
  plays the run, not the host's savings. Poké buys café cosmetics (§16.4),
  and café level still grows the shop's list. Amends §1.5 and R7.
- (b) Kept forever, as §1.5 had it — the café visibly grows between runs,
  but a veteran's day 3 is trivial and the difficulty ladder flattens for
  exactly the players who have seen it.
- (c) (a) plus a later Poké-bought "franchise card" that lets one appliance
  start installed on day 1 — PlateUp's answer; an addition on top of (a),
  not instead of it.

**D5 — How a run pays.** _(Since 2026-12-24 each day pays its whole share as
it closes, and completing day 10 adds a bonus: §16.4. The options below are
the ones first weighed.)_

- **(a) Bank each day, pay at the end with a survival multiplier —
  recommended** (§16.4). The ending matters (×0.8 … ×1.2), losing still pays,
  a dropped friend loses nothing, and D2's daily cap becomes a Poké budget
  so a long run mints at the doc's rate.
- (b) Pay every day at its end, as R7 was written, plus a flat completion
  bonus — simplest; the run's ending barely matters.
- (c) Pay only at the end, all or nothing — the most tension, and an hour
  lost to a dropped connection.

### §16.9 Testing, added to §8

- **`kitchen-run.golden.spec.ts`** (R10): a scripted **three-day** solo run
  with planning inputs (a buy, a layout move, a menu add, a radio turn) —
  final hash, ledger and till pinned. The R1 golden keeps pinning a one-day
  service.
- **Checkpoint round trip** (R10): run to day 3's planning, `checkpointOf`,
  JSON round trip, `initKitchen({ resume })`, step both 2 000 ticks →
  identical hashes. This is "restart the day cannot reroll it".
- **Each modifier at exact ticks** (R10): the outage freezes a pot on tick N
  and releases it at N + 400; a puddle halves speed on its cell and not the
  next; the rush inserts its groups inside the window; a sold-out order
  re-orders; the critic's patience ignores `plate_warmer`/upgrades but not
  the assist.
- **`validateLayout`** (R10): every launch blueprint validates as authored
  (the same cases `blueprint.spec.ts` checks), plus a table of breaking
  moves, each with its reason.
- **Strokes** (R13): same-direction repeats ignored; the rate cap queues and
  never drops inside the buffer; the groove is judged on `g`, so two frame
  orderings of the same strokes give the same progress; hold still chops at
  R1's rate.
- **Sync** (R6's `restaurant-sync.spec.ts`, extended by R10): a two-day run
  under 20% loss with a host departure **during planning**; a radio turn and
  a layout commit land on the same tick for all three clients.
- **Looks** (R16): `customerLooks` is a pure function (two calls, one
  answer), never touches `state.rng`, and the golden does not move when the
  pools change.
- **e2e** stays one spec (§8.4); it presses **Solo** instead of sitting.
  Layout facts for the planning screen go into `ui-scale-probe.spec.ts`'s
  existing probes, not a new file.

---

## §17 Ticket breakdown — the addendum (to file if approved)

Same conventions as §11: paths under `apps/pmd-online/`, `touches` globs
narrow and non-overlapping, sequential edits to a shared file named, each
ticket adding only its own i18n subtree.

**Where things stand:** R1 is **merged** (#322). R2 is **in progress** and is
not amended — every new scene layer below is a subdirectory mounted by **one
line** in R2's layer-slot list, added by the later ticket after R2 merges
(the R8 precedent). R3–R9 are filed and **not started**, so their briefs are
amended in place below.

**Order:** R1 → R2 → (R3 ∥ R4 ∥ R5 ∥ R6 ∥ **R10**) → (R7 ∥ **R13** ∥
**R12**) → (**R11** ∥ **R14** ∥ **R16**) → **R15** → R8 → R9. R10 needs only
R1, so it can start today, beside R2.

| Id | Title | Pri | Size | Depends on | Touches |
|---|---|---|---|---|---|
| **R10** | The run in the machine: days, modifiers, planning phase, checkpoint, layout validation, radio state, upgrades | P1 | L | R1 | `src/app/features/restaurant/lib/kitchen/**` (all of it, incl. the new host inputs in `kitchen-protocol.ts` / `kitchen-parse.ts`; once R10 merges, the five files R13 names pass to R13), `src/app/features/restaurant/config/restaurant/**` (incl. new `days.config*.ts`, the radio cell in the three blueprints), `src/app/shared/config/balance.config.ts` (the `restaurant:` block only) |
| **R11** | Planning phase: ledger, tomorrow card, upgrades shop, layout editor, menu | P1 | L | R10, R3, R7 | `src/app/features/restaurant/scenes/planning/**`, `src/app/features/restaurant/ui/planning/**`, `src/app/features/restaurant/services/restaurant-planning*.ts` |
| **R12** | Radio and the day's music | P2 | S | R10, R2 | `src/app/features/restaurant/scenes/radio/**`, `src/app/shared/config/music-registry.ts` (every restaurant row, **incl. the results sting — moved from R8**) |
| **R13** | Hands-on cooking: strokes, the done window, wash, station prompts | P1 | M | R10 (sequential on its files), R4 | after R10 merges: `src/app/features/restaurant/lib/kitchen/kitchen-work*.ts` (new — the stroke/work step the machine calls), `src/app/features/restaurant/lib/kitchen/kitchen-protocol.ts`, `src/app/features/restaurant/lib/kitchen/kitchen-parse*.ts`, `src/app/features/restaurant/lib/kitchen/kitchen-protocol-surface.spec.ts`, `src/app/features/restaurant/lib/kitchen/kitchen-golden.spec.ts` (the re-pin); and `src/app/features/restaurant/scenes/input/work/**`, `src/app/features/restaurant/scenes/stations/prompts/**` (subdirectories R4 leaves empty) |
| **R14** | Quests, milestones, rewards, café cosmetics, the run summary | P2 | M | R7, R10 | `src/app/features/restaurant/lib/economy/restaurant-quests*.ts`, `src/app/features/restaurant/lib/economy/restaurant-rewards*.ts`, `src/app/features/restaurant/config/restaurant-quests.config*.ts`, `src/app/features/restaurant/ui/summary/**`, `src/app/features/restaurant/ui/spinda-shop/**` |
| **R15** | "Its own game": title card, day card + HUD badge, records board, pause, the world's modifier visuals | P2 | M | R11, R14, R7 | `src/app/features/restaurant/ui/title/**`, `…/restaurant/day-card/**`, `…/restaurant/records/**`, `…/restaurant/pause/**`, `src/app/features/restaurant/scenes/modifiers/**` (+ one mount line in R7's HUD template for the badge — sequential, R7 first) |
| **R16** | Hats and cosmetics: toque, customer looks, reward hats, the face slot and ownership | P2 | M | R5, R7, R10 | `src/app/shared/config/accessories.config*.ts`, `src/app/shared/lib/sprites/accessory-pose*.ts`, `src/app/features/restaurant/scenes/cosmetics/**`, `src/app/shared/components/dialog/wardrobe-dialog/**`, `src/app/core/services/appearance/appearance.service*.ts`, `src/app/core/services/wardrobe/**`, `src/app/core/services/database/database.service.ts` (the `wardrobe` `PmdTownRecords` field only — sequential, after R7's `restaurant` field) |

### R10 — The run in the machine

`KitchenSetup.run?` / `resume?`; `KitchenState.run`, `layout`, `radio`,
`puddles` as **optional** fields (absent in a one-day setup, so R1's golden
hash does not move for them); phases `'planning'` and `'over'`; the day
settle at `ended` (ledger row, till, the lost-day rule `3 + chefs` or 0★,
§13.1); the host inputs `buy`, `layout`, `menu`, `radio { at }`,
`open { roster }`, `next`, `retire`, `paused` (§16.6), validated in the reducer. `days.config.ts` with
the ten `DayDef`s (§14) and every modifier **kind** implemented once, scaled
by chefs; Remix as a seeded permutation of days 2–9. `kitchen-layout.ts`
with `validateLayout` (§15.2), which `blueprint.spec.ts` then calls instead
of its own checks; the grid cache keyed by layout hash. `kitchen-run.ts`
with `RestaurantCheckpoint`, `checkpointOf`, and resume. The `radio` cell
kind in all three blueprints, cycling `state.radio` on `ia` with a 1 s
cooldown — this moves station indices, so **re-pin
`kitchen-golden.spec.ts` in the same commit with the reason**. `BALANCE.
restaurant`: `upgrades` replacing `appliances` (§15.1, `call_bell` replacing
`pass_bell`), `run` (days, `lostToFailBase`/`PerChef`, `completeMult`,
`fullPayPokePerDay`, `checkpointsKept`), per-modifier numbers stay in
`days.config.ts`. `ScoreState` tallies for quests (served by type, strokes,
plates bussed, courses). Every spec in §16.9 marked R10. i18n:
`story.restaurant.day.*`, `story.restaurant.layout.error.*`,
`story.restaurant.upgrade.*`. Done when a spec plays a three-day run with a
buy, a layout move and a resume from checkpoint, and two reducers agree at
every hash point.

### R11 — Planning phase

The planning panel (§13.3) in screen space: `app-pmd-tab-strip` with Ledger /
Tomorrow / Upgrades / Layout / Menu / Radio, host-driven, mirrored read-only
for the others with a courtesy *Ready*. The layout editor (§15.2) with the
home editor's interaction model — scene cursor over the real room, docked
palette, one `dispatch(action)` for keyboard, pad and touch, invalid cells
highlighted with the `validateLayout` reason, Done disabled until valid —
committing one `layout` host input. The shop (café level gates the rows) and
the menu tab. `RestaurantPlanningService` turns panel actions into host
inputs. i18n: `story.restaurant.planning.*`. Done when a solo player can buy
a second board, move it and a table, add a dish, and open the doors to a day
that uses all three; and a two-client mock run shows the guest's room change
on the tick the host commits.

### R12 — Radio and the day's music

`RESTAURANT_DAY_TRACKS` (§16.1 — listen, reorder or swap, keep ten distinct,
none of the hub's beds), `RESTAURANT_LOBBY_BGM`, the results sting moved here
from R8, and the record tracks. `radio/`: the radio's sprite from primitives
(a box, a dial, two notes that bob — reduced motion: still), the playing
track's title in a small crisp label when a chef is near, and the BGM switch
on `state.radio` changes (crossfade 400 ms, the existing music volume).
i18n: `story.restaurant.radio.*` (track titles keyed like any UI string).
Done when two mock clients hear the same track after either turns the dial,
and a late joiner's snapshot starts on it.

### R13 — Hands-on cooking

The `st { c, d, g }` intent: protocol, parse, surface spec; `kitchen-work.ts`
with engagement, alternation, the rate cap and 2-deep queue, the groove in
quarters, hold-to-chop at R1's rate as the assist, strokes per dish (§16.2);
the explicit done windows (`potDoneWindowSeconds`, `panDoneWindowSeconds`,
warn at 60%) and `plate_warmer` — **re-pin the golden with the reason**.
Client: `input/work/` (↑↓ / W/S / d-pad / stick strokes while engaged, Work
presses alternate, touch swipe *and* tap, hold/toggle/alternate assist) and
`stations/prompts/` (every §16.3 glyph from the player's own bindings, the
stove's three arcs, the board's notches). i18n: `story.restaurant.prompt.*`.
Done when a spec proves each binding produces the right strokes, jitter
cannot change progress, and a solo player chops, cooks through the window
and washes by hand.

### R14 — Quests, rewards, cosmetics, the run summary

The daily quest pool and picker (UTC day key), progress from `ScoreState`
tallies, claim at Spinda's board with `ItemGrantService` ids; milestones and
their grants (§16.4's table — existing furniture ids only; accessories via
R16's owned set, or queued until R16 lands); the survival-multiplier payout
over R7's bank; the Poké budget; the café cosmetics shop (awning, cloth, sign)
from Spinda. The run summary dialog (§16.5). i18n:
`story.restaurant.quest.*`, `.summary.*`, `.reward.*`, `.cosmetic.*`. Done
when a lost day-3 run and a completed run each pay exactly once across a
reload, and a quest claims once per day key.

### R15 — "Its own game"

The title card, the day intro card, the HUD badge (one mount line in R7's
HUD), the records board station, solo pause (Resume / Settings / Restart the
day / Save & leave) and the wiring between them (§13.1's flow). `modifiers/`:
the world-side of §14 — stove flicker, puddles and the mop station, the
sold-out crate count, the Pelipper restock, the rush crowd at the door.
i18n: `story.restaurant.title.*`, `.daycard.*`, `.pause.*`, `.records.*`.
Done when a solo player can go title → ten days → summary without seeing a
debug surface, with every step keyboard, pad and touch.

### R16 — Hats and cosmetics

The nine pieces (§16.7) in `accessories.config.ts`, the `face` slot, the
`unlock` field; `accessory-pose.spec.ts`'s count +9. The `wardrobe` town-records
key and a `WardrobeOwnershipService`; the wardrobe dialog's locked
silhouettes; `AppearanceService` refusing unowned earned ids (peers never
filtered). `cosmetics/`: the chef's toque at countdown and the restore at
`ended`, `customerLooks` (pure, off the RNG) applied through each customer
actor's driver, the sorted depth offset, the face-offset probe over the town
regulars. i18n: `story.wardrobe.<id>` ×9. Done when every customer on a
two-client run wears the same looks on both screens, the critic always wears
the beret, and a day-10 completion puts the golden toque in the wardrobe.

### R18 — Name your café (owner ask, 2026-09-24; shipped)

A café is renamed from a **Sign** field: the planning panel's Tomorrow tab
(host edits, guests read) and, before day 1, the lobby's Blueprint tab
(solo, or the table's host). The rule is `features/restaurant/lib/kitchen/cafe-sign.ts`:
1–`signMaxChars` (24) characters once trimmed, no control or bidi
characters, nothing Team Talk's filter would hide; **empty is Spinda's own
name**, which is a translated string and so is never stored or synced.

- **Where it lives.** `PmdRestaurantRecord.cafeName` (the save's own café;
  the town-records schema holds `restaurant` as a plain object, so no bump)
  and `RunState.sign` (the run's). A run is dealt the HOST's name
  (`KitchenRunSetup.sign`, like the playlist) — a continued run takes whoever
  deals it on, so the sign is not the checkpoint's. An unnamed run adds no
  key and hashes exactly as before.
- **How it changes.** A `sign { name }` host input, validated in the reducer
  like every planning input, so every chef's sign changes on the same frame
  and a refused name is a no-op everywhere. The host's save keeps the new
  name.
- **Where it shows.** One signal, `RestaurantRecordsService.cafeName` — the
  run's sign while a run is on screen, else the save's: the title card's
  logotype, the day card, the HUD, the results, the run summary, the records
  board, and the Guild Grounds facade (squeezed to the board, never past it).
  The announcer says "The sign now reads …" to every chef.

### Amended briefs (not started, so amended in place)

- **Amends R3 (lobby).** Adds the **Solo** button (§12: one seat, no
  ready-up, no veto, pause allowed), the **Continue** tab listing seated
  chefs' checkpoints with the host's copy as default and the "host's wins"
  rule (§13.4), and `start`'s `{ run: { resume?: RestaurantCheckpoint,
  remix?: boolean } }`. Seat changes between days (§13.3) ride the same
  table.
- **Amends R4 (stations and input).** R4 draws stations and handles move and
  interact; it **leaves `input/work/` and `stations/prompts/` empty** for
  R13 and drops "hold vs toggle work" from its brief (R13 owns every work
  input). It draws the `radio` cell as a plain station until R12 lands.
- **Amends R5 (customers).** Renders orders **generically from state** so
  the modifiers need no customer-layer code: a bubble that re-opens with a
  changed dish (picky), a group that waves twice (courses), a "sold out"
  re-order, the critic's badge on the ticket. Calls `cosmetics/index.ts`'s
  `applyLooks(actor, group, member)` per member — an empty slot R16 fills.
- **Amends R7 (HUD, results, payout, records).** The results dialog is a
  **day** result (Continue → planning in a run; Leave checkpoints); the
  record ships as §16.6's `v: 1` with every run and reward field; pay is
  settled per day (`runId:day`; banked then, paid as the day closes since
  2026-12-24) with the Poké budget replacing the service count; the one-day payout for the tutorial and a solo day-1 loss.
  **Appliances bought from Spinda are removed** (D4 a — R11's shop sells
  per-run upgrades from the till, R14's Spinda shop sells cosmetics).
- **Amends R8 (audio, a11y).** **No longer touches `music-registry.ts`**
  (R12 owns every restaurant row, the sting included). Adds announcer lines
  for the day's rule and its events (a cut coming, the rush, the critic's
  arrival, a spill, sold out, restock) and the *alternate / hold / toggle*
  chop assist row to the assists UI; reduced motion covers the knife,
  puddles and the radio's notes.
- **Amends R9 (probe, e2e).** The two-client probe plays a **two-day** run:
  a planning phase with a layout commit and a radio turn between the days,
  reporting hashes through it. The e2e spec presses **Solo**.
- **R2 is in progress and is not amended.** R10–R16's scene layers
  (`planning/`, `radio/`, `modifiers/`, `cosmetics/`) are each mounted by one
  line in R2's layer-slot list, added by the ticket that owns the layer.

---

## §18 2D only (owner, 2026-10-06; built 2026-10-07)

> "Once what the 3D café taught us has been reused for home decorating …
> remove the café's 3D entirely — it is odd and clunky for a quick-time game
> — and balance Spinda's Café around the 2D version only." — owner,
> 2026-10-06

**The precondition held.** Ticket #1592 (`a3804228`, 2026-10-06) moved
everything the café's view shared with the lake into `shared/lib/three/`
(the orbit camera, orbit input, billboards, sprite sheets, asset textures,
`PhaserLoopPark`, `ThreeAutoQuality`, `disposeObject`, `grid-world`, the
capability gate and the quality setting), and the home's 3D view (doc 56 §4,
#1583) is built on those. Nothing under `features/home/view-3d/home/` or
`features/home/services/` imported `features/cafe-3d/` or a café-3D service.

**What was removed.** `features/cafe-3d/` (the view, scene, session adapter,
work input, cues, interpolation, bench and their specs, the chunk spec
included), `Cafe3dOverlayComponent` and `Cafe3dOverlayService`,
`CafeRendererPreferenceService` (the `pmd:cafe-renderer` key is no longer
read or written; a stale value in a browser is harmless), `cafe-3d.config.ts`,
`BALANCE.cafe3dEnabled`, the `restaurant-3d` station and its `north.json`
anchor, the `story.restaurant.cafe3d.*` keys in en/es/ja, the
`__pmdTestApi` hooks (`cafe3dOverlay`, `openHubStation('restaurant-3d')`),
the `cafe-3d` e2e spec and the mixed-renderer case in
`restaurant-sync.spec.ts`. Two pieces of shared plumbing existed only for
it and went with it: `FullViewPanels` (dialog-shaped components as panels
over a full-view surface — only the café provided it, so the Options and
issue-report dialogs' panel branches, the planning dock's and
`DialogService.hasOpenPanes` were dead), and `bindOrbitInput`'s
`wheelInPixels: false` (only the café zoomed by the raw wheel delta).
`FullViewHost` / `FullViewComponent` stay: the pond and the home wear them.

**The building keeps its painting.** The owner-approved facade (§5.4,
120×80) has two open doorways, so the café now reads as one double door:
`facadeLayout`'s second leaf is `secondDoor` (was `cafe3dDoor`), same
geometry and lighting, and the one `restaurant` station over Spinda's post
serves both leaves (the right leaf is 24 px from it, inside the 56 px
walk-up radius). Repainting a single door is an art call, not this
ticket's.

**The balance re-check.** Every number in `BALANCE.restaurant` was read
again against "2D is the only mode". **None changed**, for these reasons:

| Area | Numbers | Why they stay |
|---|---|---|
| Timing windows | `strokeSeconds` 0.25, `minStrokeTicks` 5, `strokeQueueMax` 2, `grooveToleranceTicks` 2 (±100 ms), `grooveQuarters` 5, `potDoneWindowSeconds` 10, `panDoneWindowSeconds` 7, `doneWarnFraction` 0.6, `cookAfterAddSeconds` 2 | All were set for the 2D café (R13's widening, the 2026-09-27 playtest). The 3D view drew from the same `interpolation()` one tick behind the machine, as the 2D does, and sent the same `st` / `wk` intents with the same sender-measured gap, so no window was ever widened or narrowed for it. |
| Movement and reach | `chefSpeedStraight` / `Diagonal` (derived from the district walker), `chefHalfBody` 64, `reachCells` 1 | Derived from the 2D walker by design; the 3D view never sent camera-relative moves. |
| Difficulty | `arrivalCurve`, `arrivalChef*`, `patience.*`, `eatSeconds`, `run.lostToFail*`, the ten days in `days.config.ts`, the assist tables | Tuned against the 2D tutorial shift, the solo goldens and the playtests; renderer-free. |
| Co-op sync | `tickHz` 20, `maxCatchUpTicks` 4, `hashEveryTicks` 20, `keyframeEveryTicks` 200, `journalFrames` 400, `seenAheadMax` 16, `outboxIntervalMs` 150 / `outboxMaxTries` 20, `leaveGraceMs` 15 000 | The protocol never carried a renderer: a 2D and a 3D chef exchanged the same frames and intents (doc 48 §Multiplayer). Removing the 3D client removes no message, field or hash input. |

Evidence: of the 24 commits in `git log -- src/app/features/cafe-3d
src/app/shared/components/overlays/cafe-3d` (2026-09-25 → 2026-10-06), none
changed a number in `BALANCE.restaurant` or a line of `features/restaurant/lib/kitchen/`
or `features/restaurant/config/restaurant/` (the one that touched café config,
`773a878d`, is the cross-cutting game-day clock change and only reworded
"UTC day" comments), so nothing there was ever bent for 3D; the kitchen goldens (`kitchen-golden`, `kitchen-run.golden`)
and `restaurant-sync.spec.ts` pass unchanged; and `pnpm run measure:kitchen`
on 2026-10-07 gave the same shape as §3.2/§3.7: p99 `stepKitchen` 61 µs
(0.12% of the 50 ms tick), host → each guest 2.72 KB/s, each chef → host
0.44 KB/s, hashes agreeing with 0 desyncs over 4 860 ticks at 60 ms one way.
(That wire run's crews served 0 dishes, which is §3.7's known bot-steering
lag, not a sync fault; its tick run served 11.)

**What would justify a change** is a 2D playtest saying a window is wrong,
not the 3D view's departure. The places to tune are the rows above, all in
`BALANCE.restaurant`; the wiki's "Spinda's Café" section reads them live.

## §19 The café art (owner-approved 2026-11-06; built 2026-11-07)

The owner approved the concept in `docs/design/cafe-art/` ("this art looks a
lot better"): a wood café in the hub's GBA Mystery Dungeon language, one
29-color palette, 16 px cells. This section is how the game draws it.

**One atlas on the CDN.** `pnpm run build:cafe-art` (`scripts/build-cafe-art.ts`,
pure in `scripts/assets/cafe-art.ts`) turns the 72 approved PNGs, and since v2 the ten
timed-food frames, into
`feature/cafe/v2/cafe-art.{png,json}` (every room piece, each frame extruded a
pixel), `feature/cafe/v2/facade.png` and `feature/cafe/v2/ui/*.png` (the HUD's
frames and icons), staged under `docs/design/cafe-art/cdn/` in the CDN's
layout. It also draws, in the palette, what the concept listed as missing:
the stove's two ember frames, three frames of pot steam, the mop and bucket
(and the bucket alone), a brass sconce, the runner's sixteen joins, the wood
floor's four quadrants, 9×9 ticket icons for the pan, press and table, and
ticket icons for the steak and the hotcakes (which had no `Dish_*` art).
Spinda's emblem gets her canon right-eye patch (the PMD portrait). A redraw
bumps `CAFE_ART_VERSION`, so every upload is a new key and never a purge.
`validate:content` runs the build's `--check`.

**The room** (`features/restaurant/scenes/room/room-art.ts`, pure, held by
`room-art.spec.ts`): oak boards (a 32 px repeat by cell parity) and cream
kitchen tiles (`KITCHEN_FLOOR`, a rect per layout, presentation like
`LOBBY_ANCHORS`), a brass threshold where open tile meets open board, the
runner on the `,` path joined by neighbor mask and running out of the door,
door posts, the back wall two cells tall (row 0 is its wainscot; the plaster
row with bunting, windows, sconces and the menu is drawn above the grid at
y = −1), and the furniture feet-on-its-cell and y-sorted with the Pokémon:
the counter run as joinery (left / middle / right / single) with the board,
rack, press and bell standing on it, the stove (ember flicker), sink, pass,
hatch, crates, bin and radio as blocks of their own, round tables and red
stools. A potted plant stands in a dead corner (the blueprint's `plants`,
a `plant` cell). Until the atlas is in, every piece is a flat rectangle in
its palette color and the stations keep their primitives.

**What is drawn is what collides** (owner playtest 2026-11-13: "the
hitboxes weren't matching the layout" on a shift). One grid,
`blueprintKinds` (plants included), is what the room is drawn from, what
the lobby walker's colliders are built from (`lobbyWalksOn`: the machine's
`isChefWay` plus the seats) and what the machine collides a chef with; on
shift the room is drawn from the machine's own grid from the first frame.
A service only runs in the room on screen: `startService` rebuilds the
room for a setup on another layout before it starts. Spinda's tutorial
shift ran the Diner's machine under the default Open Kitchen's art, so the
chef stopped at a counter row nobody could see and walked through the pass
that was drawn. It runs in the Open Kitchen now (`BALANCE.restaurant.tutorial`;
owner, 2026-11-14), the room the player walked into, so accepting it never
changes the room; the two layouts share the back wall's crates, stoves,
board and rack, so every coach step reads the same. The plants were the other
drift: drawn and solid in the lobby, but absent from the machine's grid, so
a chef on shift walked through them. `room-art.spec.ts` holds every layout,
lobby and shift, to one bar (`collisionClashes`: every drawn blocker
collides, every solid cell is drawn) and replays the old tutorial's room pair.

**The camera** (`room/cafe-camera.ts`): `roomZoom` fits the room between
`HUD_BANDS` (top 150, bottom 72, rail 192 canvas px), the plaster and front
wall rows allowed under the bars, so all four launch layouts stay ×4 on
1920×1080. Where that would draw an art pixel under 2 CSS px (any phone),
the camera goes **close**: it follows the local chef (the walker in the
lobby) at the smallest integer zoom that draws an art pixel ≥ 2.5 CSS px
(×15 on a 390-wide phone held upright, ×7 on its side), holding the chef in
what the compact bar leaves; the bar's **Glance** shows the whole room while
it is on. World text re-rasters at every zoom (`setWorldTextZoom`).

**The HUD** (`restaurant-hud.component.ts`, design space): the mockup's
wood-framed name panel with the emblem, clock with the day ribbon beside it, score
with coin / tip-jar / flame, the coffee-cup menu button (the solo pause,
as Esc and START are), cream tickets (dish picture and name, doneness word
and shaped icon, ingredient pictures ticked, the station chain with the next
one boxed and named, patience bar + seconds + face), the "Last orders!"
banner, chef chips (name, held item as picture, host / parked) bottom right
(the chat's composer has the bottom left). On a phone,
`restaurant-compact-hud.component.ts` (a canvas sibling, screen space) is
one bar over the top of the canvas: clock, day, a strip of order chips (dish
picture, doneness badge, patience ring, a face once impatient; tap for the
whole ticket), takings, Glance and the menu — never in the deck's corners,
targets ≥ 44 px. On a phone held on its side the HUD dock moves under it
(`--pmd-hud-top-reserve`).

**Behavior (decided)**

- The palette (a cleared dungeon) no longer paints the walls and floor; it
  still picks the customers (that dungeon's townsfolk). The lobby's picker
  says so: "Customers from" (was "Walls and floor"). Owner, 2026-11-07:
  keep the picker as that. Room decor will come from the seasonal and
  holiday themes later, never from the dungeon.
- The café's dialogs keep the shared `PmdDialogFrame` chrome (the repo's
  rule); the title card wears the new logo: the emblem and the café's name
  as live text in the wordmark treatment (cream, red rim, ink edge, wood drop).
- The facade's name plate hangs under Spinda's emblem across the awning;
  the special is chalked on a board hung beside the door (the painting has
  no chalkboard); shut, the painted lit panes are darkened. The street's
  strollers step out onto the doorstep's right end (one door now, Spinda in it).
- Table contents (dirty plates, the tab, idle guests' plates) are drawn per
  table row over the round tops (`customers/table-tops.ts`).

## §20 The Weekly Shift and its friends board (#6476)

> **Status 2026-12-22: a proposal, waiting for the owner's answers to Q1 to
> Q6 (§20.7).** Written by fleet job 11222 after the owner unfroze #6476 the
> same day. Design only: nothing under `src/`, `libs/` or api-time changes
> with this section. The code facts were read, and the bot numbers measured,
> on that day.

> **Update 2026-12-23: the shift is built in the game** (fleet job 11320, on
> the owner's answer to #6476), with no server call: it works offline and for
> guests. §20.9 says what was built and where it differs from the proposal
> below.

> **Update 2026-12-24: the friends board is built in the game** (fleet job
> 11642), on api-time's two routes. §20.10 says how.

### §20.1 What this adds over doc 87

Doc 87's boards (the Daily Descent and the Weekly Trial) rank **how deep a
team got in a dungeon**. The café has no board of any kind. Its records (the
best day per layout, the best run) sit in one save, and nobody else sees
them.

Those records could not be ranked as they are, because **ordinary takings are
not comparable**. What a day takes depends on things that differ between two
players before either has cooked anything:

- **Café level**, which decides the dishes and layouts on offer.
- **The upgrades** bought so far in the run, and the day of the run.
- **Crew size.** More chefs bring more customers.
- **Assists** (§6.4).
- **The daily special**, which pays ×1.5 only if today's dish is on the menu.
- **The seed**: how many customers come, and what they order.

The solo crew bot shows the size of it. Each row is a one-day service in the
Diner on its default menu, averaged over the same 16 seeds, with one thing
changed at a time:

| Setup | Mean takings | Range over the 16 seeds |
|---|---|---|
| Solo, no upgrades, no special | 628 | 493–723 |
| Every upgrade that needs no placing | 654 | 498–760 |
| Oran Stew is the special | 850 | 657–943 |
| Four chefs (the team's takings) | 962 | 540–1,258 |

The bot is not a person: it gains little from upgrades that a quick player
would use well. The spread is the point. The luck of the seed alone moves one
crew by almost half.

So the Weekly Shift fixes all of it. It asks one question that two friends can
compare: **how much can you take in this room, with this menu, from these
customers?**

### §20.2 The shift

**One solo, one-day service per game week**, the same for every player. The
week is `gameWeekKey` (`game-day.ts` in pmd-contracts), so it changes on
Monday at 02:00 New York time with the raid and the Weekly Trial.

It is a `KitchenSetup` with **no `run`**. The machine already plays that as
one service: no days, no till, no planning, no day modifiers and no lost-day
rule. The shift runs its clock (3:30 on every layout today), then ends. No
machine rule changes.

**A rotation table fixes the setup.** `CAFE_SHIFT_SCHEDULE` in pmd-contracts
has one authored row per week and cycles, like `SEEDED_WEEKLY_SCHEDULE`.
`cafeShiftForWeekKey(weekKey)` picks the row. It is pure, so the client and
api-time agree on it, and it works offline.

| A row fixes | Rule for authoring it |
|---|---|
| The seed | Authored, not hashed from the week. The author plays the bot over it and rejects a dull or broken draw before it ships |
| The layout | Any of the four. Rows rotate through them |
| The menu | 3 to 5 dishes the layout can cook. **No timed dishes** (steak, hotcakes): their doneness is drawn as each order is taken, so two players would get different tickets |
| The special | One dish of that menu. It replaces the daily special, which changes within the week |
| The customer species pool | Listed by name, so it does not depend on the dungeons a player has cleared. The machine mixes in the town regulars and draws the shift's six species with the seed |
| The installed upgrades | Only those that need no placing: Running Shoes, second stove, second board, Kecleon's knife, bigger sink, Chansey's dishwasher, plate rack+, plate warmer |
| The takings ceiling | See §20.4 |

**What is the same for everyone:** the arrival times, who comes, and what
each customer orders. All three are drawn before the first tick. **What still
depends on play:** which free table a group takes, because the machine draws
that as they sit down.

**The layout, dishes and upgrades are lent.** A player who has not unlocked
the Terrace or the Lum Soup still gets them for the shift, and keeps neither.
Otherwise a new café could not play the week's shift at all.

**It is closed to Zosma's guests.** Today any service with no `run` can seat
visitors ordering from Zosma (`takesGuests`, doc 75 §3.5). They score nothing,
but they take tables. The Weekly Shift has to refuse them by name.

**A shift touched by Dev tools records nothing** (the café autopilot, or a
customer spawned by hand).

**Pause and restart stay**, as in any solo service (§12). A shift that is
restarted, left or lost to a reload is an unfinished try. It counts for
nothing and costs nothing.

### §20.3 What the player sees

- **The way in** is a *Weekly Shift* row on the café's title card, after
  *Cook together*. It appears once Spinda's tutorial shift is worked.
- **The start card** names the week's layout, menu, special and upgrades,
  the time left in the week, and your best so far. It offers the patience,
  speed and burn assists. (A quick solo *New run* starts with none, so this
  card needs its own controls for them.) Its buttons are *Start* and
  *Friends board*.
- **The results** are the usual dialog, plus your best of the week and where
  it stands: on the board, waiting to be sent, or kept on this device only
  because you are not signed in. *Friends board* is here too.
- **The friends board** lists you and your friends by best takings, with rank,
  name, takings and dishes served. Equal takings share a rank. Your own row
  says "(you)" in words. It shows this week, with last week's final board one
  button away. It is a plain table and follows the seeded friends board
  (`SeededBoardDialogComponent`, doc 87 §5.2.1). A guest is told that a board
  needs an account.
- **The records board** (§16.5) gains one line: this week's best.
- All text is i18n-keyed in en, es and ja, and every control is ngx-ui's.

### §20.4 The save, the server, and what can be trusted

**The save** keeps the week in the café's own record (`PmdRestaurantRecord`,
§7.3): the week key, your best takings with its stars and dishes served,
whether the week has paid, and whether the best has been sent. `townRecords`
is opaque to the save schema, so there is no schema bump. A new week replaces
the old one.

**api-time** gets one table and two routes, both for signed-in players:

- **Send a best**: the week, the takings and the dishes served. The server
  keeps the higher takings, so sending the same result twice is harmless. It
  accepts only its own current week, by its own clock.
- **Read the board** for a week: the caller and the friends list api-time
  already keeps, ranked there.

**Offline play still counts.** The best is sent the next time the player is
signed in and online, if the week is still open. Doc 87 cannot allow that,
because it ranks the server's times. Nothing here is timed. A shift that
finishes after the week has changed still belongs to the week it started in,
so it is not sent.

**The trust limit.** The takings are **the client's word**, exactly as depth
is on the seeded boards (doc 87 §3). The server knows who sent a result and in
which week. It does not know that the shift was played. Two things keep that
acceptable: the board is seen only by friends, and rank pays nothing (§20.5).

One cheap bound is included. Each rotation row carries a **takings ceiling**:
every scheduled customer served, at full tips and the top combo. A spec in
pmd-online computes it from the real machine and holds the row to it. api-time
refuses anything higher. That stops absurd numbers, not a believable lie.

**Replay is possible later, and is not planned.** The kitchen machine is pure:
the same setup and the same inputs always give the same state (§3.1), with no
Phaser in it. A server could re-run a recorded shift far more easily than a
dungeon (doc 87 §5.4). It would mean recording and uploading every input, and
moving the machine where api-time can import it. A friends-only board that
pays nothing does not justify that.

**A balance change in mid-week** can make the same shift easier or harder than
it was on Monday. This is accepted. Everyone can play again on the new
numbers, and the board starts over the next Monday.

### §20.5 Pay

**The first finished shift of the week pays like an ordinary service**: your
takings, inside the daily full-pay budget (3,000 Poké, half above it, §16.4),
with its stars toward the café level, the 3★ item, and progress on the day's
quests and milestones. **Every later try that week pays nothing** and moves
only your best. **Rank never pays.**

- The paid try is the first one finished, good or bad. Paying for the best
  try instead would mean topping up pay on every improvement, which rewards
  replaying one shift over and over.
- The week's paid mark lives in the weekly record. The café's pay-once list
  is not enough by itself: it remembers the last 50 services only, so a busy
  week could push the shift off it and pay twice.
- The shift never writes the best day per layout (§1.5). Its lent upgrades
  would beat days the player had to pay for.

### §20.6 Assists

**All assists are allowed, on the same board, with no label.** They do change
what a shift can take. The solo bot, over the same 16 seeds:

| Patience assist | Mean takings | Of which tips | Customers lost |
|---|---|---|---|
| ×1 (standard) | 628 | 150 | 0.4 |
| ×1.5 | 672 (+7%) | 180 | 0.1 |
| ×2 | 687 (+9%) | 195 | 0.1 |
| Relaxed (nobody leaves) | 641 (+2%) | 148 | 0.1 |

- **Longer patience (×1.5, ×2) keeps tips fuller**, because a tip follows the
  share of patience left. It raises the bot's score the most.
- **Relaxed patience can also score higher, but not through tips.** Patience
  still drains at the standard rate. At zero the customer stays instead of
  leaving, so the dish is still paid and the combo survives, with almost no
  tip. (The brief for this section said relaxed keeps tips full. The machine
  does not do that.) A slower player, who would lose more customers than the
  bot does, gains more from it.
- **Slower kitchen speed and burn grace** should also help a person. The bot
  cannot show it: slower speed only gives a player more real time per tick,
  and turning burning off left its takings unchanged.

The recommendation accepts that edge. A label would show a player's friends an
accessibility setting, and leaving those shifts off the board would shut out
the people the assists are for. So **the assists are never sent to the
server**, and nothing on the board hints at them.

### §20.7 Questions for the owner

- **Q1. What is ranked?** **Recommended: the takings of the fixed Weekly
  Shift.** The alternative is each player's best ordinary day, which needs no
  new shift but compares unlike cafés (§20.1).
- **Q2. Who sees it?** **Recommended: friends only.** The alternative is a
  public board, which needs doc 87 §5.3's review hold on the top rows and its
  Report button, and somebody to read that queue.
- **Q3. How many tries?** **Recommended: unlimited, and the best counts.**
  The alternative is one a week, which the save alone could not enforce: the
  server would have to open each try, so an offline shift could not count.
- **Q4. What does it pay?** **Recommended: the week's first finished shift
  pays like an ordinary service, inside the daily Poké budget, and rank never
  pays.** The alternative is no pay at all.
- **Q5. Assists?** **Recommended: they count on the same board, unlabeled**,
  knowing they can score higher (§20.6). The alternatives are a label, which
  shows friends an accessibility setting, or leaving assisted shifts off the
  board.
- **Q6. Solo or party?** **Recommended: solo only.** The alternative is party
  boards, one per crew size (two, three and four chefs), because bigger crews
  take more.

### §20.8 Tickets

Four tickets carry this. None is dispatched before the answers above are
recorded. The last column says which answers would change a ticket if they
differ from the recommendation.

| Ticket | What it builds | After | Changes with |
|---|---|---|---|
| cafe-weekly-contracts | `CAFE_SHIFT_SCHEDULE` and `cafeShiftForWeekKey`, the send and board shapes, the refusal codes | — | Q1, Q2, Q3, Q5, Q6 |
| cafe-weekly-shift | The shift in the game: title card row, start card, no guests, results, the week in the save, pay, and the specs that hold every row to its layout, its menu rules and its ceiling | cafe-weekly-contracts | Q1, Q3, Q4, Q5, Q6 |
| cafe-weekly-api | The table (an operator generates its migration) and the two routes | cafe-weekly-contracts | Q1, Q2, Q3, Q5, Q6 |
| cafe-weekly-board | Sending the best, and the friends board dialog | cafe-weekly-shift, cafe-weekly-api | Q1, Q2, Q3, Q5, Q6 |

### §20.9 As built: the shift, with your own best kept

- **The rotation** is `WEEKLY_SHIFTS` in the game's own
  `features/restaurant/config/weekly-shift.config.ts`, not in pmd-contracts,
  since nothing outside the game reads it yet. `weeklyShiftFor(weekKey)`
  picks the row by the Weekly Trial's index. **The seed is `hashString` of
  the week key**, not authored. There is no takings ceiling: that was the
  server's check. Append rows only.
- **The mode** is `WeeklyShiftMode` in the café scene. It rides
  `RestaurantSceneData.pendingWeekly` through the rebuild into the week's
  layout and `restartFrom.mode` through *Restart*, and it always runs on the
  loopback. That also keeps Zosma's guests out, who join a party's kitchen
  only. The week's layout is lent, so after the results the room goes back
  to the one the player started from. *New run* and the chef's table both
  start from the room on screen, and would otherwise offer a locked layout.
- **The record** is `PmdRestaurantRecord.weekly`: the week, the best takings
  with that try's dishes served, and the paid mark. Stars are not kept.
  `settleWeekly` is the rule. A shift belongs to the week it was dealt in.
- **Pay** follows §20.5. The pay-once key is `weekly:<weekKey>`, and the
  paid mark holds after the ledger has forgotten the key.
- **Dev tools.** A spawned group, *End service* or the crew bot makes
  `RestaurantSessionService.devTouched` true until the next session. Such a
  shift records nothing: no best, no pay, and the paid try is not spent.
- **The start card** is `WeeklyShiftDialogComponent`, with the three assists.
  They are remembered on the device, never in the record.

### §20.10 As built: sending the best, and the friends board

The shapes and the two routes are `cafe-weekly.ts` and `pmdCafe` in
pmd-contracts. `CafeWeeklyService` is the client side; its requests are a
lazy chunk, `cafe-weekly-fetch.ts`.

- **What the save remembers.** `PmdRestaurantRecord.weekly` gains two
  optional fields: `account`, whose save the best was cooked on (absent for a
  guest's), and `board`, which is `sent` once api-time has answered for the
  best and `closed` once it has said `cafe.week-closed`. A best with no
  `board` is still to be sent, so one kept before this shipped goes up too. A
  new best clears it.
- **When it is sent.** After the shift is settled, when the café's title card
  opens, and when the board opens, while its week is the one being played.
  The results never wait on it. Only `cafe.week-closed` drops a best: every
  other failure, an api-time older than the route included, is no answer, and
  the best goes again the next time.
- **Whose best it is.** It is sent only by the account that owns the save on
  the device, and never when another account set it. When a save is carried
  over from one account to another, the new account's first try replaces the
  old best, whatever it took; the week's paid mark stays. A guest's best goes
  up under the account the guest's save moves into, and is that account's
  from then on.
- **The results** say where the best stands: on the board, not sent yet, kept
  on this device until the player signs in, or too late for its week. They
  stand under the pay, at the top of the redrawn results (§22.2).
- **The board** is `WeeklyBoardDialogComponent`, opened from the shift's
  results and from the records board. The start card has no button for it
  (§20.3 proposed one). It shows this week, with last week's final board one
  button away, in api-time's order and with its ranks. The player's own best
  of this week is read off the save, so a guest sees it too. It goes when the
  board's own row says the same.
- **The takings ceiling** per row (§20.4) was not built. The server holds a
  result to one bound for every row, `CAFE_WEEKLY_LIMITS`.

## §21 Berry juice at the Juice Bar (owner, 2026-12-23; built 2026-12-23)

The Juice Bar (a row on the café's card, #6030 and #6337) blends Gummis,
vitamins and seeds. It now also takes the five berries that cure one
condition: Pecha, Cheri, Chesto, Rawst and Aspear. A player had dozens of
them and no use for them.

- **Three berries give +1 IQ**, in any mix of the five, for any Pokémon.
  Fewer than three give nothing and take nothing.
- **At most 30 berries (+10 IQ) a game day**, so a saved-up pile takes days.
- The numbers are `BALANCE.berryJuice`; the rules are
  `features/restaurant/lib/berry-juice/berry-juice.ts`.

**The window.** Berry juice is one tile on the item shelf. Pressing it opens
a step where the player says how many of each pile go in. The mix starts
empty, so no press spends a berry the player did not put there. Berries stuck
in the bag, locked in storage or held by a Pokémon are never offered. The
game has no "keep" mark for items, so leaving a pile at 0 is how a player
keeps it.

**The day's count** is in the save (`settings.berryJuice`, `<game
day>|<berries>`), like the Gummis for spare duplicates (doc 28 §6). A reload
and another device read the same count. Each save slot has its own berries,
its own Pokémon and its own count, as with every daily limit kept in the save.

**Is 30 fair?** What one run gives a player who picks up every item, over the
104 dungeons (one seeded run each through the real floor generator, times
`floorItemTileOdds`):

| Dungeon level | Floors | Gummis found | IQ from them | Berries found | IQ from them |
|---|---|---|---|---|---|
| Up to 14 | 7 | 3 | 11 | 3 | 1 |
| 15 to 40 | 18 | 10 | 39 | 9 | 3 |
| 41 to 69 | 29 | 19 | 70 | 18 | 6 |
| 70 and up | 57 | 35 | 132 | 34 | 11 |

The IQ from Gummis is for a Pokémon of no particular type; feeding each one
to the best of a party of four gives about a fifth more. So the berries of a
run add under a tenth to its Gummis, and the limit only slows a saved-up pile.
For one middle dungeon a day the full 30 are a quarter of the Gummis' IQ. For
a beginner they come close to a day's Gummis, but 30 berries are about ten
beginner runs' worth. IQ 999 from berries alone takes 100 days and 3,000
berries.

## §22 A cleaner look for every café screen (owner, 2026-12-24; four screens built)

The owner: "improve the UI in spinda's cafe as a whole." Every screen was
photographed at 1920x1080, 844x390 and 390x844 with
`scripts/capture-cafe-screens.cjs`, which also measures text size, contrast
and touch targets. The standard is the two newest windows, Sudowoodo Wares
and the Crafting window (doc 53): pictures beside names, tinted sections, one
gold card, and one filled button that never leaves the screen.

### §22.1 What was wrong, worst first

1. **Planning, the layout editor on a phone.** The panel filled the screen,
   so the room being rearranged could not be seen or tapped. The editor could
   not be used by touch at all.
2. **The chef's table.** A new tab kept the old one's scroll, so Chefs could
   open blank after a scroll down the menu. Outline rows of the first build,
   37 px tall under a finger. No pictures. Solo looked like every other
   button, and on a phone it was below the fold.
3. **The day's results.** On a phone on its side they opened scrolled to the
   end, past the stars. Day 1 listed three dishes nobody could order at 0 and
   never the steaks served. Served and Lost were each said twice.
4. **Planning, the panel.** "Open the doors" looked the same as "Close the
   café", which ends the run, and stood beside it. The till was said three
   times. The same kept scroll as the chef's table.
5. **The title card.** Three of its eight choices show at 1920x1080; the rest
   are under a scroll. Eight equal rows, so cooking and reading look alike.
6. **The phone's service bar.** The day was cream on light red, 3.38:1. The
   eye (Glance) was white on cream, 1.1:1. Table numbers are 10.5 px.
7. **The service HUD.** The same red on the day's ribbon and on "Last
   orders!". The order slips are the smallest thing on the screen.
8. **The day card on a phone.** Its icon is cut off by the top edge, and the
   title is a row of its own under it.
9. **The run summary.** On a phone on its side it opens past the day tiles,
   as the results did. Days not reached are 3.3:1.
10. **The juice bar on an upright phone.** The pane that says what an item
    does is a screen away from the shelf.
11. **The records board.** Readable, but all text: no pictures, and its title
    is out of line with the café's name.

### §22.2 Built: planning, the chef's table, the day's results

Pictures, before beside after: `docs/design/previews/cafe-screens/`.

- **Shared** by the three: `ui/cafe-panel.scss` (sections, the gold card, the
  rows), `CafeDishArtComponent` (the ticket's own dish picture) and
  `openTabAtTop`. Every row is an ngx-ui card button.
- **One filled button** a screen: Solo, Start or Ready; Open the doors; Plan
  day N. On a phone the footer stays on the screen's bottom edge
  (`pinFooter`, a new opt-in of `PmdDialogFrameComponent`).
- **The layout editor on a phone** is a strip over the room: along the bottom
  held upright, at the right edge on its side. The close camera follows the
  editor's cursor, and the strip carries Pick up, Rotate and Put back for a
  finger. Taking a piece off the palette folds the open panel back to it.
- **Planning**: "Close the café" is last and apart. The till is said once.
  Tomorrow has the day's icon. Dishes and songs are two to a row.
- **The chef's table**: layouts beside assists, dishes as pictures three to a
  row, and what stops Solo said over it. Its own Close is gone: the X, B and
  Escape close it, as on every window.
- **The results** open on the stars and the pay. The dishes are the day's
  (`dayDishes`), so day 1 says Steak.
- **The red text** on every café screen is the palette's `#a83830` under
  cream, 5.59:1. `cafe-contrast.spec.ts` holds it, and the eye is ink.

Pay, timing and rules did not change, and no line a player reads was reworded.
The owner approved the three on 2026-12-24 ("these all look good").

### §22.3 The title card (approved 2026-12-24, built)

Pictures: `docs/design/previews/cafe-title/`. Continue is filled and large
with New run beside it, then the other six are tiles with a picture each,
three to a row (two on an upright phone). All eight are in view with no
scroll at 1920x1080, 844x390, 390x844 and 360x640, in Spanish and under a long
café name too. The pictures are the game's own, and no line was reworded.

### §22.4 The service screen and the phone's bar (waits for the owner)

Pictures: `docs/design/previews/cafe-service/`, taken with
`scripts/capture-cafe-screens.cjs --busy`. Built, and its merge waits for the
owner's yes.

A busy kitchen showed a worse fault than small text. On a computer the rail
held two order slips and a third order could not be seen at all. On an
upright phone the bar had room for one, and the arrows to the rest were white
on cream.

- **A computer**: every open order is on the rail. The oldest keep their
  whole slip; past what fits, each later one is a line with its table, dish,
  seconds and patience bar (`railPlan`, over the rail and slips as measured).
  The critic's slip is whole first. Seven orders fit at the normal text size,
  and a "+N" over the column counts any more. The table's number is cream on ink.
- **A phone held upright**: the orders have a row of their own under the
  clock, seven to a row, and the camera keeps the chef under both rows. The
  bar is 104 px tall instead of 56.
- **Both ways up**: table numbers are 14 px or more, the day's box says the
  customers lost in words, and the arrows are ink.

**The slips move, resize and fold** (owner, 2026-12-25: "can we make it so
that the UI panel that blocks the HUD in the top left, can be
movable/resizable like the chat log").

- The column on a computer and the open slip on a phone are panels on the
  chat's own geometry, placement and drag (`shared/lib/floating-panel/`,
  which the chat uses too): two handles, each for a pointer, the arrow keys
  and the pad. `OrdersPanel` is the café's side of it.
- Place, size and fold are kept per device, and apart for a computer, a
  phone upright and a phone on its side (`panel-prefs.ts`). Settings resets
  them beside the chat's own reset. They stay in the room, below the bar and
  clear of the touch buttons and the notices.
- An open slip starts low, over the dining floor (`cafeSlipPlace`): upright
  along the foot of the room, on its side between the stick and the chef. It
  used to open over the crates and the stoves.
- A tap on the slip's head folds it to one line: the table, the dish and the
  seconds. The computer's column folds to a line an order.
- At the largest text size a computer's top bar leaves out the café's name,
  so the money, tips and combo stay on the screen.
  On a phone on its side the open slip is then half the room's height, so it
  can cover part of the counters until it is folded or moved.

**The stick's notches** (owner, same day: "why doesnt the joypad have the
notches in the UI? is that only for certain spots?"). They mean eight
directions. A chef on a shift moves in eight, as a dungeon floor does, so the
café's shift draws them too (`TouchDeckService.setEightDirections`). The
square, the camps and the café between shifts walk freely, at any angle, and
their stick stays plain.

### §22.5 Proposed next, in this order

- **The day card and the run summary**: the phone header and the pinned
  footer the results have.
- **The juice bar**: on an upright phone, the pane right under the shelf.
- **The records board**: stars, dish and trophy pictures on the same cards.

## Open items

Checked against the code on 2026-12-12. The tickets are built (commit
subjects run through R24, the status note), 2D only (§18), and OP's art is
the café atlas (§19). These are what the doc proposed and the build did not
take up: the weekly board (built since, §20), an idea ticket, and two
ideas dropped.

- none (waits for the owner to see its pictures, §22.4) **The service
  screen's redraw**: built, its merge held for the owner.
- none (the owner picks from §22's pictures before a ticket is filed) **The
  café screens not redrawn yet** (§22.5): the day card, the run summary, the
  juice bar and the records board.
- #6476 done: **a weekly café leaderboard.** Left out of v1 (§1.5, §9),
  unfrozen by the owner on 2026-12-22 and built as the Weekly Shift (§20.9)
  and, in the game, its friends board (§20.10).
- none (D4's option (c), never chosen: the build took (a), appliances per
  run with persistent cosmetics, §15.1) **A Poké-bought "franchise card"**
  that starts one appliance installed on day 1.
- none (§9's later proposal, never written: a café is a live party room
  with no server copy) **Visiting someone's café while they are offline.**
- #6477 **OP's kitchen sounds.** Seven of the ten get a sound of their own
  and three keep the rip's (owner, 2026-12-22; §5.4). The rows, the briefs
  and the audition page are built. The seven takes are not made yet, so each
  still plays its stand-in. Left: make them, the owner's audition, the
  upload, and the flip of each row.
