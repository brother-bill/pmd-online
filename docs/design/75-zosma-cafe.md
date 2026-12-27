# 75 — Zosma's café: one public café per world

<!-- doc-followups-baseline: 1 -->

_Provenance: automated job 6076, 2026-11-14. This is the first child of #4189. The
#4189 planner could not read pmd-online, which is a submodule outside that
sandbox, so this doc does the reading the plan could not. **Docs only: no
code changed.** The café design in §2 is the #4189 plan's. It is written down
here as decided, with its options compared. Where the code changes that
picture, the doc gives options and a recommendation, and §5 lists those
places. The plan's owner question 1 (payment) stays open on #4189: §2.6
records the plan's recommendation, which is not a ruling. Read at pmd-online
`da3523b6` and the superproject `b3a96d08` (pmd-world,
`libs/pmd-shared/pmd-contracts`). Line numbers will drift._

> **Status 2026-12-27: built, and on.** The owner turned the café on
> (`BALANCE.worldCafe`) after two players had run it end to end on the
> repository's own relay. §9 says what that found, what changed, and where
> the build differs from the text below.

Links: [doc 45](45-restaurant.md) (the shipped café and its sync, §3, §12–§16)
· [doc 50](50-zosma-world-server.md) (Zosma, the relay, its allow-list; §6,
§10.1 and §14 amended for this doc) · [doc 55](55-host-authoritative-combat.md)
(what in a run is the floor host's, and what stays the owner's) ·
[doc 58](58-home-3d-walk-and-base-loop.md) §4.2 (Well rested, the one town
effect that carries into a run today) · [doc 39](39-intent-reliability.md)
(seq, watermark, outbox).

---

## §0 In one screen

- **Co-op cooking today is a party-only P2P shift.** Up to 4 chefs from one
  party cook for NPC customers who come from the seed. One host orders
  everyone's presses into 20 Hz frames, and every client runs the same pure
  machine on them. When the host leaves mid-shift the next chef takes over,
  and the spec proves it. No café is shared by strangers, nothing lets one
  player order from another, and the game has no food buff (§1).
- **One café per public world**, in the `restaurant` room. pmd-world holds its
  state in memory, sends a snapshot on entering the room and deltas on the
  tick, to that room only (§2.1).
- **The head chef is awarded by the relay.** It uses rotation with a tenure
  cap, on a visible join-order waitlist, with a crypto draw breaking ties
  inside a 5 s claim window (§2.2). Up to 3 cooks join the head chef (§2.3).
  The head chef sets the name, menu, theme and open/closed (§2.4). Visitors
  order (§2.5) and pay into a sink on serve. The crew earns a capped daily
  wage (§2.6).
- **Cooking stays the shipped sim, over P2P among the crew** (§3). The relay
  carries the café state, the order book and the crew's room code, and never
  the sim. The crew's room is a party whose code the relay mints and gives
  only to the crew (§3.2). The sim's host stays `electHost()`'s lowest seated
  peer id. The head chef is not an input to it, so a head-chef handover never
  moves the sim (§3.3). A visitor's order enters the sim as a new host input,
  a guest customer (§3.5).
- **A meal**: a max-belly bonus for the run, plus ONE meal buff slot. The
  buff is small, owner-local and capped. It lasts `BALANCE.cafeMeal.floors`
  (3) floors and ends on leaving the dungeon. All 13 catalog dishes can go on
  a menu (§4).
- **The code changes four things in the plan** (§5). A menu holds 3–5
  dishes, not up to 6. The sim host stays lowest-id, not longest-seated.
  Belly exists only inside a run, so "belly restored" becomes a max-belly
  bonus. The ticket has no `ca` claim, so the account-age gate needs
  api-time (§5, FLEET_TICKET at the end).
- **Four client tickets**, mapped file by file in §6, with corrections to
  their filed touches in §6.5.

---

## §1 What multiplayer cooking exists today

**The plain answer.** A party of up to four plays a **shift** of Spinda's
café together over the party's own WebRTC room. The customers are NPCs drawn
from the seed. The authority is **one host that sequences, with lockstep
replicas**: the host closes each 50 ms tick with the intents it received, and
every client, the host included, reduces those frames through the same pure,
integer-only machine. A host who leaves is replaced by the next-lowest seated
chef, who carries on from its own copy of the state. Zosma strangers can see
each other in the café's lobby but cannot cook together unless they are in
the same party. Nothing anywhere orders food from another player, and
nothing in the game is a food buff.

### §1.1 How a player starts a shift

- **The building.** `RestaurantScene` (`features/restaurant/scenes/restaurant.scene.ts`,
  a `DistrictScene`) is the café. Its door is the `restaurant` row of
  `TOWN_FEATURES` (`shared/config/town/town-features.ts:199`, Charter + Tiny Woods
  cleared). Until it is worked, Spinda's one-minute **tutorial shift** gates
  the kitchen (`features/restaurant/scenes/tutorial/tutorial-shift.ts`,
  `BALANCE.restaurant.tutorial`, the `open` layout and the steak).
- **The chef's table** is the lobby (doc 45 §3.8):
  `RestaurantLobbyDialogComponent`
  (`features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component.ts`)
  over `RestaurantLobbyService`
  (`features/restaurant/services/restaurant-lobby.service.ts`), which is a
  `TableSessionService` table with `gameId: 'restaurant'` and one table id
  per café, `RESTAURANT_TABLE_ID = 'restaurant:chef-table'`
  (`restaurant-lobby.ts:55`).
  - **Solo** never touches the table. It deals the local draft straight into
    a start payload on `LoopbackKitchenTransport` (`kitchen-transport.ts:112`),
    a room of one in which this client is the host.
  - **Cook together**: the table host **proposes** a card (layout,
    palette, a 3–5-dish menu, assists, and a run choice: fresh, remixed or a
    checkpoint continued). The other chefs ready on it or veto it, and the
    host starts. The start is `buildRestaurantStart` and is checked on every
    peer by `acceptRestaurantSetup` (`restaurant-lobby.ts:381`, `:414`), so a
    host cannot slip in a card nobody readied on. A card is valid only if
    `configProblem` passes (`:189`): the layout exists, the menu has
    `BALANCE.restaurantLobby.menuMin`–`menuMax` (3–5) dishes, every dish is
    cookable on the layout, and the crates fit.
  - A start is either **one service** (four minutes,
    `BALANCE.restaurant.serviceSeconds`) or a **run** of up to ten days, with
    planning between days and a checkpoint after each (doc 45 §13).

### §1.2 Crew size

`BALANCE.restaurant.maxChefs` = **4** (`balance.config.ts:4648`), which is
`RESTAURANT_TABLE_DEF.maxSeats` (`restaurant-lobby.ts:131`). Anyone else in the
party who walks in **spectates**. The party itself is capped at
`BALANCE.partyMaxPlayers` (8).

### §1.3 Transport

- **P2P only.** The kitchen speaks to `KitchenTransport`
  (`features/restaurant/services/kitchen-transport.ts`), and three wires implement
  it: the party room (`PartyKitchenTransport`, `:150`, over
  `PartySessionService.sendKitchen`, which declares the eight `ck*` actions in
  a loop at `party-session.service.ts:1515`), the loopback for solo, and the
  sync spec's lossy fake room (`src/testing/restaurant-sync.harness.ts`).
- The eight actions are `KITCHEN_ACTIONS` (`features/restaurant/lib/kitchen/kitchen-protocol.ts`):
  `ckIntent`, `ckFrame`, `ckHello`, `ckBye`, `ckSnapReq`, `ckSnap`, `ckHistReq`
  and `ckHist`. Every payload is parsed in `features/restaurant/lib/kitchen/kitchen-parse.ts`
  before a session sees it. The lobby rides the table protocol's `tbl*`.
- **Never on the world.** `WORLD_ACTIONS` (`libs/pmd-shared/pmd-contracts/src/world.ts:334`)
  lists no `ck*` or `tbl*` action, and `WorldRoom` drops them client-side
  before they leave the browser (doc 50 §6). `world-contract.spec.ts` reads
  the declared party actions, `KITCHEN_ACTIONS` included, off a recording
  `JOIN_ROOM` and checks them against the allow-list.

### §1.4 Who is authoritative

`KitchenSession` (`features/restaurant/services/restaurant-session.ts`) owns the
session. `RestaurantSessionService` is its Angular face: the animation-frame
loop, a 10 ms step timer and the tab's visibility.

- **A host sequences.** `KitchenRunner` turns `performance.now()` into 20 Hz
  ticks and catches up at most 4 a frame. The host stamps the intents that
  arrived since the last tick onto the tick it is closing, steps
  `stepKitchen`, and broadcasts one `ckFrame` every tick, empty or not. Every
  20 ticks the frame carries `kitchenHash`, and every 200 ticks the host
  sends a keyframe snapshot.
- **Every client replicates.** Each one applies frames strictly in sequence
  through the same `stepKitchen`. A gap costs a `ckHistReq`, and a hash
  mismatch or too short a journal costs a `ckSnapReq`. The machine
  (`features/restaurant/lib/kitchen/kitchen-machine.ts`) is integer math, with its RNG in
  the state, so customers cost nothing on the wire.
- **Reliability is doc 39's**: per-chef seq (`intent-seen.ts`), the ack is
  `KitchenState.seen`, and one 150 ms outbox timer (`intent-outbox.ts`).
- **Own chef predicted, nothing else.** Pickups land one round trip later.
- **Election.** At tick 0 the host is the table host (`hostId`), or else
  `electHost()` over the seated chefs' peer ids (`restaurant-session.ts:257`).
  `electHost` (`features/multiplayer/lib/host-election.ts`) is the lowest peer
  id, THE one election for every channel. So this is host-sequenced
  lockstep, not a server and not leaderless lockstep.

### §1.5 What happens when the host leaves mid-shift

- `depart()` (`restaurant-session.ts:618`) fires on Trystero's peer leave, a
  `ckBye`, or a handoff. If the host is gone, `reelectHost()` (`:1002`) elects
  the lowest non-departed seated chef that has not yielded. Spectators host
  only when no chef is left.
- The new host continues from **its own state at the last applied tick** and
  says `hostChanged` in its first frame. Intents the old host received but
  never framed are still unacked in the state, so their senders' outboxes
  resend them to the new host. A client that ran ahead of the new host (it
  got frames the new host never had) sees a frame at a seq it holds that
  differs, and resyncs from the new host's snapshot. If two hosts claim at
  once, the lower id wins (`:637`).
- **A hidden host tab hands off** in a frame of its own, to the next-lowest
  visible chef (`handoffTarget`, `:1012`), because Chromium throttles hidden
  timers to about 1 Hz. Solo pauses instead.
- **A dropped chef** is parked at once and resumes inside
  `BALANCE.restaurant.leaveGraceMs` (15 s). Past that, what they held goes on
  a counter (`release`) and the team plays on. A reload is a new peer id and
  rejoins as a spectator.
- **Proved** in `src/testing/restaurant-sync.spec.ts`: "the host leaves at
  tick 1200: the next-lowest continues, says so, and no applied intent is
  lost" (`:91`), "a hidden host tab hands off in a frame of its own" (`:122`),
  the late joiner (`:149`) and the parked chef (`:169`). All of them run under
  20% intent loss and 10% frame loss, and every client ends on the replay of
  the host's frames.
- `src/testing/restaurant-balance.spec.ts` is the other pin. It plays a
  steady two-chef day 1 with the crew bot on both clients at a fixed 20 or
  60 ms one-way latency, on every layout, with and without Running Shoes.
  The day must earn 1–2★ with nobody lost.

### §1.6 Belly and food today

- **Belly exists only inside a run.** It starts full. Max belly is
  `Math.round(100 × iqBellyCapMultiplier) + restedBellyBonus`
  (`turn-engine.ts:1269`). It drops 0.1 a turn, Explorers of Sky's rate
  (`BALANCE.bellyDrainPerTurnThousandths`, carried in thousandths so the
  store's belly stays whole; pmdsky-debug's `BELLY_LOST_PER_TURN`), and
  Energy Saver moves that one step down Explorers of Sky's drain table, to
  3/4 (`iqBellyDrainSteps`, `BALANCE.bellyDrainStepScales`, #6317). It was
  1 every 3 turns, or 4 with Energy Saver, until #5509. Food items are
  `heal-belly` effects in `item-registry.ts` (Apple 50, Big Apple 100, Dream
  Juice 50, Grimy Food 30). `balance.config.ts` has no belly or food section
  beyond the shop's belly price and Well rested.
- **Well rested is the only town effect that carries into a run**
  (`BALANCE.home`: `restedMaxBellyBonus` 20, `restedValidGameDays` 2). A
  night's sleep writes `townRecords.home.rested`.
  `DungeonRunService.takeRestedBellyBonus()` spends it when the first floor
  is built, and only for an expedition (not the pit, a raid, a dojo bout or a
  spar). It rides a parked run's `RunResume.restedBellyBonus`, and the scene
  hands it to the engine with `setRestedBellyBonus` (`dungeon.scene.ts:3056`).
  That is the path a meal will take (§4.3).
- **No food buff exists.** No meal, no timed buff, no "one buff slot".
  The IQ skills are the only modifiers of this shape: Energy Saver,
  Survivalist, Coin Watcher (×1.2 money, but read only on the boss floor's
  payout, `boss-floor.ts:871`), Exp. Elite (×1.1 own EXP, `turn-engine.ts:7080`)
  and Wise Healer.
- **What a run lets a player own** (doc 55): PP, belly and bag stay the
  owner's. Each client awards its own EXP ("teammates earn XP on their own
  client", `turn-engine.ts:7073`). Combat, HP and regen are the floor
  host's.

### §1.7 WorldRoom and the contract

- `WorldRoom` (`features/multiplayer/lib/world-room.ts`) is a Trystero
  `Room` look-alike over the relay socket, held by `PartySessionService`
  beside the party room. Phase 1 carries `presence` (state), `chat`, `emote`,
  the targeted `pInvite`/`pInviteRe` and the Stadium's room-scoped `rhythm`.
  It also has a `report` frame for free-text lines.
- `restaurant` is already a public room (`WORLD_PUBLIC_ROOMS`, `world.ts:113`).
  So strangers in the café see each other's ghosts in the lobby
  (`RestaurantScene.peersHere`, `restaurant.scene.ts:1116`; a running kitchen
  draws none) and chat there, but cannot cook together unless they share a
  party.
- `world-contract.spec.ts` (`features/multiplayer/lib/`) pins the contract
  against the client: the allow-list against every action the party service
  declares, the Stadium's `rhythm` under the party's name, the rooms as a
  subset of `PRESENCE_LOCATIONS`, payload limits, the chat kinds and the
  report frame. pmd-contracts has no test runner, so its specs live here.
- Relay facts this design leans on (`apps/pmd-world/src/`):
  - It simulates nothing and keeps nothing at rest.
  - A frame is at most `WORLD_MAX_FRAME_BYTES` = 4096 (`world.ts:94`).
  - An unknown client frame is a strike, and 20 strikes in a minute is
    `bye{abuse}` (`limits.ts`).
  - An old client drops a server frame with an unknown `t`
    (`parseWorldServerFrame`), which is harmless.
  - A closed socket leaves its room **at once** (`relay.ts:221`), with no
    grace. A reconnect is a new `hello` carrying the resume token.
  - Buckets and strikes belong to the account (`sub`), which outlives the
    socket, and one account holds one connection.
  - The ticket's claims are `sub`, `alias`, `aud`, `iat`, `exp` and `jti`
    (`world.ts:751`). **There is no `ca` (account created-at) claim.**
  - Bans come from `WORLD_BANNED_USER_IDS` and the re-read
    `WORLD_BANS_FILE` (`bans.ts`). Reports are logged as account id plus
    hash (`reports.ts`).

---

## §2 The café (decided)

The #4189 plan's design, decided. Numbers that only the relay acts on live
in the contract (`WORLD_CAFE`, §2.8). Numbers the client acts on live in
`BALANCE` (§4.4).

### §2.1 One café per world, held by the relay

- One café per public world, in the `restaurant` room. pmd-world holds it in
  memory, and a restart wipes it, as it wipes everything else there (doc 50
  §11).
- On a `room` change into `restaurant`, the relay sends that player the
  café's **snapshot** right after the room's `peers` join. After that,
  **deltas** go out on the 10 Hz tick, only when something changed and only
  to that room. A player outside the room gets nothing. Private frames (an
  offer, the crew code, the idle prompt) go to one connection only.
- **A vacant café** is "Spinda's Café" (the `story.restaurant.title.name`
  default, never a stored string) and **closed**.

### §2.2 Head chef: a fair award

| Option | For | Against |
|---|---|---|
| **A** join-order waitlist | Visible ("You're #3"); predictable | When many volunteer at once, the order is a latency race; rewards holding a place while away |
| **B** random draw in a short window | Latency-free and fair at the moment of vacancy | No visible order; the same player can lose every draw |
| **C** rotation with a tenure cap | Nobody holds the café forever while others wait | Needs an order to rotate through, so it is not a mechanism on its own |

**Recommended and decided: C on top of A, with B breaking ties.**

- **Vacant, nobody waiting.** The relay announces it and opens a **5 s claim
  window**. Everyone who volunteers inside it is shuffled by the relay with
  `crypto.randomInt` (Fisher–Yates), and that order becomes the waitlist.
  Anyone who volunteers later appends to the back. The list is visible.
- **Offers.** The front of the waitlist gets **15 s** to accept. A decline
  or a timeout removes them, and the next person gets the offer.
- **Release.**
  - At once, on leaving the café room: another room, away in a dungeon, or
    home (`room: null`).
  - After a **20 s grace on disconnect**. A resume reconnect by the same
    `sub` inside the grace keeps the role, and meanwhile the café shows
    "chef reconnecting".
  - **Idle**: no activity signal for **120 s** brings a **30 s** "still
    cooking?" prompt, then release. The client sends the activity signal on
    real input (key, pad, pointer, not timers), at most once every 10 s.
  - Leaving the room also drops a **waitlist** place. A waitlist place keeps
    the same 20 s grace on disconnect. If its turn comes during the grace,
    the offer passes to the next person, and the returning player keeps
    their place at the front for the next vacancy.
- **Tenure cap, only while someone waits.** After 15 min, a 2-minute "last
  orders" countdown, then the next offer. The countdown is canceled if the
  waitlist empties. With nobody waiting there is no cap. **Decided (this
  doc):** the outgoing head chef holds the role until the offer is accepted,
  so the café is never left without a chef by a handover. If every waiting
  player declines, the chef keeps it and the tenure clock restarts.
- **No back-to-back, keyed by account (`sub`).** A head chef who hands over
  gets no offer while anyone who was waiting at the handover still waits.
  With nobody else waiting, they may take it again at once.

**Griefing, and what answers it.**

| Attack | Answer |
|---|---|
| AFK squatting | You must be present in the room to hold the role or a waitlist place; idle release; the tenure cap is the backstop for a faked activity signal |
| Leave and rejoin to jump the queue | Rejoining puts you at the back, and the per-account no-back-to-back holds |
| Alt accounts | Each needs a signed-in ticket, and one account holds one connection; rotation bounds an alt to one turn like anyone else's. Optional account-age gate `WORLD_CAFE_MIN_ACCOUNT_AGE_H` from a ticket claim that **does not exist yet** (§5.4). No per-IP cap: households and schools share one IP |
| A rude café name | Word-filtered on the relay; "report café name" logs the head chef's account id and the name's hash (`reports.ts`' shape), the operator's path to `WORLD_BANS_FILE`; `WORLD_CAFE_NAMES=preset` forces every café to its theme's default name |
| A crew member marking orders falsely | Only the café's own crew can mark; a false `served` gives the visitor a meal at the visitor's own price and the crew a capped wage (§2.6), so it mints nothing beyond the cap |

### §2.3 Crew

- The head chef plus **up to 3 cooks** (`WORLD_CAFE.cooksMax` = 3, so a crew
  is at most `BALANCE.restaurant.maxChefs` = 4).
- A visitor asks to cook (at most 8 open asks). The head chef accepts or
  removes. A cook may leave on their own.
- The crew and the order book belong to the **café**, not the head chef. A
  new head chef inherits both, and the cooks keep cooking. A cook who becomes
  head chef frees their cook seat.
- **Decided (this doc): the outgoing head chef becomes a visitor**, and may
  ask for a cook seat like anyone. Their chef in a running service finishes
  that service (§3.4).
- A crew member must be eligible to cook at all, which the client checks:
  the café's Charter row is remembered (`FeatureGateService.isRemembered('restaurant')`)
  and Spinda's tutorial is done. An ineligible player sees no Volunteer or
  Ask button. The relay cannot check this, and needs to trust it no more than
  the rest of a client's save.

### §2.4 Settings, the head chef only

- **Name**: at most 24 characters, trimmed. The client uses `checkCafeName`
  (`features/restaurant/lib/kitchen/cafe-sign.ts`, the R18 rule, `signMaxChars` 24), and
  the relay applies the same rule again with the contract's `filterChatText`.
  It is reportable. `WORLD_CAFE_NAMES=preset` makes the relay ignore names
  and send `''`, which every client draws as the theme's default name.
- **Menu**: **3–5** dish ids (§4.1, §5.1), each matching the contract's
  café dish-id pattern.
- **Theme**: an id from a fixed list (§2.4.1).
- **Open / closed.**
- **Each player's preset lives in their own save** and is applied when they
  take the role, so nobody inherits a previous chef's name. Decided (this
  doc): the preset's NAME **is** the R18 sign name,
  `townRecords.restaurant.cafeName`. A player has one café name, and the
  existing Sign field edits it. Menu and theme are two new fields of the same
  opaque `restaurant` record (`restaurantRecordOf` reads it defensively, and
  `pmdTownRecordsSchema.restaurant` is `{ type: 'object' }`, so **no schema
  bump**). A preset whose menu fails `configProblem` (an unlocked dish since
  lost, say) falls back to the Open Kitchen's `defaultMenu`.

#### §2.4.1 Themes

The café's look already has data: `CAFE_COSMETICS`
(`features/restaurant/config/restaurant-quests.config.ts:148`), an awning, a tablecloth
and a sign slot. A theme is a named pair of those plus a default-name key.

| Theme id | Awning | Cloth | Default name |
|---|---|---|---|
| `spinda` (vacant café, always available) | `awning_cream_red` | `cloth_none` | Spinda's Café (`story.restaurant.title.name`) |
| `check` | `awning_cream_red` | `cloth_check` | `story.zosma.cafe.theme.check` |
| `mint` | `awning_mint` | `cloth_plain` | `story.zosma.cafe.theme.mint` |
| `navy` | `awning_navy` | `cloth_berry` | `story.zosma.cafe.theme.navy` |

- The ids go in the contract (`WORLD_CAFE_THEMES`). The pairs and keys stay
  client-side, in a new `features/restaurant/config/zosma-cafe.config.ts`. The English
  default names are content that client-cafe-ui writes.
- The head chef is offered a theme only when they own both of its pieces
  (`cosmetics.owned`), so the 800–1500 Poké awnings keep their value. The
  relay checks the id only.
- A theme shows **inside the café** (to the room that receives the state).
  The facade on the Guild Grounds is drawn in another room and keeps each
  viewer's own café look.

### §2.5 Orders

- Allowed only while the café is **open with a head chef present** (held,
  not reconnecting), only from a **visitor** (never crew), for a dish **on
  the menu**. At most **1** open order per visitor and **12** per café.
- States: `queued` → `cooking` → `ready` → `served`. A crew member (head chef
  or cook) marks them. With the sim (§3.5) the sim host's client marks
  `cooking` and `served` itself, and `ready` ("Order up!") is a crew button.
  Decided (this doc): the crew may also put a `cooking` order back to
  `queued`, which is how an unserved guest outlives the end of a service.
- **Canceled**:
  - by the visitor, before cooking;
  - when the visitor leaves the room, or is still away after a 20 s
    disconnect grace (decided here, the same grace as the role);
  - when the head chef removes the dish from the menu (queued orders only);
  - after **60 s with no head chef** ("kitchen closed"), counted from the
    moment the café has no chef, an open offer window included.
- An order is never marked `served` while its visitor is reconnecting. The
  dish waits.
- When the crew empties (everyone left the room), the relay itself puts
  `cooking` and `ready` orders back to `queued`. Nobody is cooking them.

### §2.6 Payment (recommended; owner question 1 on #4189)

- **Pay on serve**, so a cancel costs nothing. The visitor's client checks
  that its balance covers `BALANCE.cafeMeal.price` before it offers Order,
  and spends it with `SaveService.spendMoney` when its order turns `served`.
  If the balance can no longer cover it at that point, no meal is eaten.
- **The crew earns a wage** of `BALANCE.cafeMeal.wage` per dish served to
  someone else, up to `wageDailyCap` per game day (the
  `restaurantRecordForDay` day key). Each crew member's client credits
  itself on a `served` delta that lists it in that moment's crew.
- **Nothing moves between players**, so api-time has no work. Direct payment
  (visitor to chef) would need a Post Vault design and an api-time ticket.
- **Decided (this doc): a full crew's wages for one dish never exceed its
  price** (`wage × 4 ≤ price`: 20 × 4 = 80). With that rule, an alt that
  orders from its own crew can only lose Poké. The cap bounds honest
  inflation. It is not a security boundary, since the save is the client's.
- **Decided (this doc): a guest pays nothing into the shift's own takings**
  (§3.5, `mult: 0`), so the wage is the only thing a visitor's order mints.

### §2.7 Fallback

With no `worldUrl`, pmd-world down, `WORLD_CAFE=off`, or
`BALANCE.worldCafe` false, there is no Zosma café. The client draws the café
UI only after it has received a café snapshot, so a relay that sends none
(off, or an older relay) needs no other signal. The P2P party restaurant
works unchanged in every one of those cases, and also beside a live Zosma
café: a party can still cook its own shift there (§3.6).

### §2.8 The wire, for the contract ticket

A sketch, so the client tickets can be mapped. The contract ticket owns the
names.

- **Client frame** `{ t: 'cafe', op, … }`, a new frame type rather than a
  `WORLD_ACTIONS` msg, because the relay acts on it:
  - `vol` and `unvol` (volunteer, withdraw);
  - `accept` and `decline` (an offer); `act` (the activity signal; also the
    answer to the idle prompt);
  - `set { name?, menu?, theme?, open? }` and `step` (step down), head chef
    only;
  - `ask`, `crewOk { peer }`, `crewOut { peer }` and `crewLeave`;
  - `order { dish }`, `cancel`, `mark { o, s }`;
  - `report` (the café's name).
- **Server frame** `{ t: 'cafe', full }` on entering the room,
  `{ t: 'cafe', d }` with only the changed fields on a tick, and three
  private ones: `offer { until }`, `crew { code }` and `idle { until }`.
- **State**: `chef` (peer id or null) and its phase (`vacant`, `claim`,
  `offer`, `held`, `away`, `last`) with its deadline, `name`, `theme`,
  `menu`, `open`, `crew` (peer ids), `asks`, `wait` (peer ids, in order) and
  `orders` (`{ o, by, dish, s }`).
- **Bounds**:
  - Decided (this doc): the waitlist holds at most **20**, and a 21st
    volunteer is refused "the queue is full". The reason is the frame cap:
    peer ids are up to 32 characters, and a 200-player world's full list
    would not fit 4 KB.
  - A full snapshot is then about 2.3 KB: 4 crew, 8 asks and 20 waiting at
    about 35 B each, 12 orders at about 90 B, a 24-character name at up to
    96 B in UTF-8, plus 5 menu ids.
- **Constants** (`WORLD_CAFE`):
  - timing: `claimWindowMs` 5 000, `offerMs` 15 000, `graceMs` 20 000,
    `idleMs` 120 000, `idlePromptMs` 30 000, `actMinIntervalMs` 10 000,
    `tenureMs` 900 000, `lastOrdersMs` 120 000, `noChefCancelMs` 60 000;
  - sizes: `cooksMax` 3, `asksMax` 8, `waitMax` 20, `ordersMax` 12,
    `ordersPerVisitor` 1, `nameMaxChars` 24, `menuMin` 3, `menuMax` 5.
- **Deploy order**: the relay first. An older relay strikes the unknown
  frame, and an older client drops the unknown server frame, which is
  harmless.

---

## §3 How cooking runs

### §3.1 Where the sim runs

| Option | What | For | Against |
|---|---|---|---|
| **K1** no sim | The order book only: crew press Cooking / Ready / Served | Smallest; no P2P at all | It is not cooking; the café's whole game is unused |
| **K2** the shipped sim, P2P among the crew (**recommended**) | The relay carries café state, order book and crew room code; the kitchen runs over the crew's own WebRTC room as today | Every line of the sim, its sync and its tests is reused unchanged; the relay stays a relay; crew of 4 is the sim's own cap | The crew must form a P2P room (§3.2) |
| **K3** the sim through pmd-world | A room-scoped `ck` action, as the Stadium's `rhythm` is | No WebRTC between strangers | See below |

**Why K3 is not better, from the code:**

- A keyframe `ckSnap` measured **7.5 KB** (doc 45 §3.7), and a `ckHist`
  page is up to `journalFrames` (400) frames. The relay's frame cap is
  **4 KB**, so the sim's recovery path does not fit without a chunking
  protocol the relay lacks.
- The host frames 20 times a second to every chef (3.9 KB/s a link,
  measured). Through the relay, each crew's traffic becomes four sockets of
  sustained fan-out on a pod sized at 64–192 Mi for presence. `rhythm`'s
  budget (6/s, burst 20) is a third of what a kitchen host sends.
- The `restaurant` room holds visitors too, so frames would need a new
  crew-scoped fan-out: not to the room and not to one peer. The relay has no
  such scope.
- The measured intent round trip was already p50 208 ms on P2P (doc 45
  §3.7). An EU relay hop for players elsewhere adds to that, where P2P adds
  nothing.

So K2, and **no relay ticket is proposed for relaying the sim**.

### §3.2 The crew's P2P room

| Option | What | For | Against |
|---|---|---|---|
| **R1** the crew is a party (**recommended**) | The relay mints a share code (the `generateShareCode` alphabet and length) when the first crew member is seated, and sends it only to crew members, in the private `crew { code }` frame; the client joins it with `joinParty(code)`, the invite path (doc 50 §7a.2) | Zero new transport: `PartyKitchenTransport`, the chef's table, `tbl*`, `ck*`, host migration, Team Talk and the party tag all work as shipped | Cooking means leaving your own party (the accept says "You'll leave your party", as an invite does) |
| **R2** a second Trystero room beside the party | A crew room with only `ck*` and `tbl*` | Keeps the friend party intact | `TableSessionService` and `RestaurantSessionService` are bound to `PartySessionService` (one room); both need a port, plus a third room's lifecycle beside the party and the world |

**Recommended: R1 for v1**, and R2 as a follow-up if playtests show crews
miss their friend parties. Details:

- The relay forgets the code when the crew empties, and mints a fresh one
  for the next crew.
- **A removed cook still knows the code**, and a Trystero room is open to
  anyone with its code. So the chef's table seats only party peers whose
  presence `wid` (doc 50 §7a, the party presence's world id) is in the
  café's `crew`. A peer outside it can watch but never sit. That is a check
  in the table host's sit rule, kept honest the same way doc 50 §7.2's
  dedupe is.
- A crew party is a party. A cook who sets off into a dungeon with it
  releases their café seat by the release rule (away in a dungeon), and
  that is fine.

### §3.3 Who hosts the sim

The plan asks for "the longest-seated crew member, NOT the head chef, so a
head-chef handover never moves the sim".

| Option | What | For | Against |
|---|---|---|---|
| **H1** keep `electHost()` (**recommended**) | The kitchen host is the table host at tick 0, then the lowest seated peer id still here, exactly as shipped | Already meets the goal: the head chef is a world role and is not an input to the election, so a handover never moves the sim and the cooks keep cooking; `electHost` is the one election by rule (`host-election.ts`; split-brain audit F7), and the table host and kitchen host agree because both use it | Seniority across services is not kept |
| **H2** longest-seated | Elect the first present chef in crew seat order | Stable host across services | A second election rule inside one channel; the table's election, the session's `reelectHost`, `handoffTarget` and the two-hosts race (`from > this.selfId`, `restaurant-session.ts:637`) would all have to change together, or the table and the kitchen disagree at tick 0 |

**Recommended: H1.** Where the host moves:

- **Mid-service it moves only on departure**, because the roster is fixed
  for a service and migration is the path §1.5 proves.
- **At a service boundary** a lower-id cook seated since may become the
  next table host. That costs nothing: the next service starts at tick 0
  from its start payload.
- **One case moves the sim with the role**: a head chef who also happens to
  host, and who leaves the room. They leave the crew party, so the kitchen
  migrates exactly as when any host leaves. A head chef who hands over and
  stays keeps hosting until the service ends.

### §3.4 Does the sim tolerate its host leaving?

**Yes, as shipped** (§1.5, and the sync spec's host-leave and handoff cases
under loss). What Zosma adds, and what it needs:

1. **Crew changes apply at service boundaries.**
   - The relay's `crew` changes at once, and the sim's roster follows at the
     next service.
   - The chef's table seats the café's crew, and no `nextRoster` change is
     needed beyond the `wid` filter (§3.2).
   - A cook removed or leaving mid-service sends `ckBye` and is parked, then
     released after 15 s, as any chef who drops.
   - A new cook, or a new head chef from the waitlist, spectates the running
     service through the late-joiner path (`ckHello`, snapshot) and sits at
     the next one.
2. **The whole crew leaving ends the service with them.** That is fine,
   since the order book is the relay's, and the relay puts `cooking` orders
   back to `queued` (§2.5).
3. **A crew of one** (the head chef alone) is a party of one. Its hidden tab
   has no handoff target, so the runner pauses and guests wait. That is the
   shipped rule (`soloPaused || hidden && !handoffTarget`).
4. **Nothing in the sim needs the head chef.** The menu, name and theme
   reach the sim only through the next service's card.

### §3.5 A visitor's order in the sim: the guest

The shipped customers are NPCs from the seed's schedule, and a player's
order has no way in yet. Recommended: a new **host input**, so it is in the
frames, deterministic on every client and covered by the hash:

- **`guest { o, dish, sp }`**: one customer group of one member. `o` is the
  relay's order id, `sp` the visitor's leader species (from their presence),
  and `dish` the order.
  - The reducer builds an `Arrival` and calls `arrive()`
    (`kitchen-machine.ts:2147`, the same call the call bell makes), so the
    guest queues when no table is free.
  - For a timed dish (steak, hotcakes) the guest asks the **middle band**.
  - The guest **never storms off**, the patience assist's 0 rule.
  - Its `Order` carries **`mult: 0`**: no pay or tip into the shift
    (§2.6), and it never counts as lost.
- **`guestGone { o }`**: the order was canceled (the visitor left, say).
  The guest leaves without counting a loss, and a plate already made for it
  stays where it is.
- **Only the sim host injects.** It does so during `service` (not
  `lastOrders`), oldest `queued` first, and only for dishes on **this
  service's** menu, since the crates follow the menu. An order for a dish
  added since waits for the next service.
- On injecting, the host's client marks `cooking`. When the machine marks
  that order served, it marks `served`. A host that changed mid-service
  reads the state (which guests are seated, which are served) and marks
  only what the relay has not heard, and the relay ignores a repeated mark.
- **At the service's end** an unserved guest's order is marked back to
  `queued`, keeping its place.
- **The guest's bubble names the visitor** by pseudonym (from the world
  roster, never from a payload).
- No guest input reaches a run (`run` setups) or a solo service. The goldens
  carry no guest, so their outputs are unchanged.

### §3.6 What a service looks like in Zosma

| Option | What |
|---|---|
| **S1** one-day services at the chef's table (**recommended**) | The crew readies at the chef's table as today, and the table host deals. The card is locked to the café: the café's own room (`DEFAULT_BLUEPRINT_ID`, `open`, the drawn room of doc 45 §19), the café's menu, the table host's palette and assists |
| S2 the ten-day run | Rejected: checkpoints, the bank and planning are per-save party state and do not fit a public café whose crew turns over |
| S3 an endless "café hours" mode | A new machine phase with no NPC schedule; later, if S1's four-minute rhythm proves wrong for a public café |

- A Zosma party that is not the café's crew can still play its own shift at
  the chef's table (Solo, or Cook together). That is the unchanged path: the
  room shows whichever kitchen this client cooks in.
- Its members can order from the café between services, as visitors.

---

## §4 Dishes and the meal

### §4.1 Which dishes can go on a menu

**All 13 dishes in `RECIPES`** (`shared/config/cafe/recipes.config.ts:106`).
Measured on 2026-11-14 with `dishCookable` and `configProblem` in a
throwaway spec:

- every dish is cookable on every layout;
- on the café's own room, `open`, **every** 3-, 4- and 5-dish subset passes
  `configProblem`, crates included: 286, 715 and 1 287 menus, all of them.

| Id | Tier | Served | `basePay` | Meal buff (§4.3) | Max-belly bonus |
|---|---|---|---|---|---|
| `steak` | 0 | plate, timed (rare / medium / well) | 40 | hearty | 10 |
| `hotcakes` | 0 | plate, timed (fluffy / golden / crispy) | 35 | hearty | 10 |
| `apple_slices` | 0 | plate | 20 | bright | 10 |
| `oran_stew` | 0 | plate | 45 | hearty | 10 |
| `sitrus_sizzle` | 0 | plate | 35 | hearty | 10 |
| `dream_juice` | 0 | bottle | 30 | bright | 10 |
| `gummi_salad` | 1 | plate | 35 | bright | 10 |
| `cheri_chili` | 1 | plate | 55 | hearty | 10 |
| `blaze_fritter` | 1 | plate | 55 | hearty | 10 |
| `aspear_sorbet` | 1 | plate | 40 | bright | 10 |
| `leppa_smoothie` | 2 | bottle | 40 | bright | 15 |
| `lum_soup` | 2 | plate | 60 | hearty | 15 |
| `wonder_parfait` | 3 | plate | 80 | bright | 15 |

- **Which of them a head chef may list** is the lobby's own rule,
  `dishUnlocked` (tier ≤ their café level, or a prize dish). The client
  checks it against the head chef's own record, and the relay checks only
  the id and the menu's size.
- **The dish-id pattern.** Every id is lowercase snake case, 5–14
  characters. The contract's pattern must accept all 13 (for example
  `^[a-z][a-z0-9_]{0,31}$`), and `world-contract.spec.ts` pins every
  `RECIPES` id against it, so a new dish that breaks the pattern fails the
  unit suite. A pattern rather than an enum, so a new dish needs no relay
  deploy. On receive, a client drops a menu id it has no recipe for.

### §4.2 The cooked meal

The visitor eats what the menu says. Doneness, a burnt pan or a wrong band
change the shift's score only (and a guest scores nothing). A served meal is
a served meal.

### §4.3 What a meal does

**The code changes "belly restored".** Outside a run there is no belly, and
a run starts full (§1.6), so a meal cannot restore belly in town, and an
in-dungeon refill would mean carrying food the player already has.

| Option | What | For | Against |
|---|---|---|---|
| **B1** max-belly bonus for the next run (**recommended**) | Well rested's path: the next expedition's max belly is raised and starts full | One proven path (stamp, take on first floor, `RunResume`, `setRestedBellyBonus`), owner-local, the combat goldens hold at 0 | It is "a fuller stomach", not "restored" |
| B2 a one-time refill when belly first runs low | Packed lunch | Reads as "restored" | A new trigger in the engine's belly phase; arguably an item, which the bag already does |
| B3 no belly part | Buff only | Smallest | Drops half of the plan's dish design |

**The meal is one stamp in the save**: `{ dish, day }`, decided as
`townRecords.restaurant.meal`. It is opaque, so no schema bump.

- **Belly (B1).** The run's max belly gains the dish's bonus (10 for tiers
  0–1, 15 for tiers 2–3, capped at 15). It lasts **the whole run**. A bonus
  that ended after 3 floors would clamp belly the player had already been
  given.
  - It stacks with Well rested, since sleep is not food.
  - Survivalist's ×1.1 applies to the base 100 only, as it does for rested.
- **One meal buff slot**, for `BALANCE.cafeMeal.floors` (3) floors.
  - A new meal **replaces** the stamp, never stacks with it, and the slot is
    THE food-buff slot, so any later food buff writes the same one.
  - **Owner-local seams only** (doc 55): no attack, defense, accuracy, damage
    or regen buff. Those are the floor host's and are pinned by
    `combat-replay.golden.spec.ts`, and a peer's buff would have to be on the
    wire for the host to apply it.
  - The two buffs (`BALANCE.cafeMeal.buffs`):
    - **`hearty`**: one slow-down step on the belly drain's table, the
      same size as Energy Saver's (`cafeMealBellyDrainSteps`): 3/4 alone,
      1/2 with Energy Saver. Until #6317 (owner, 2026-12-12) the larger
      slow-down of the meal and the skill won and they never added up;
      Explorers of Sky's index model, which the belly now follows, sums
      every slow-down as a step (`docs/audit/belly-costs.md`).
    - **`bright`**: own EXP ×1.05, at the player's own award
      (`turn-engine.ts:7080`, `member.isPlayer` only, since teammates award
      their own). With Exp. Elite it is ×1.1.
  - A money buff was considered and dropped: Coin Watcher's seam is read
    only on the boss floor's payout (`boss-floor.ts:871`), so a "lucky" meal
    would need a new pickup seam for little.
- **When it is spent.** As Well rested: the take is armed by `startRun` for
  an expedition only (not the pit, a raid, a dojo bout or a spar) and spent
  when the first floor is built. A stamp is good for
  `BALANCE.cafeMeal.validGameDays` (2) game days, the same rule as rested.
- **How it ends.** The first floor is floor 1 of 3, and each new floor counts
  one down. It ends at 0, or on **leaving the dungeon** however the run ends
  (clear, faint, escape, retire, abandon). A parked run keeps its floors left
  in `RunResume.cafeMeal`, as it keeps `restedBellyBonus`.
- The dungeon log says it once at the first floor (a `dungeon.log.cafeMeal.*`
  line beside `dungeon.log.rested`), and the dungeon HUD shows a chip with
  the floors left.

### §4.4 `BALANCE` (all client numbers)

```ts
worldCafe: true,                        // the client's switch (§2.7)
cafeActivityMinIntervalMs: 10_000,      // == WORLD_CAFE.actMinIntervalMs; a spec holds them equal
cafeMeal: {
    price: 80,                          // Poké, into a sink, on serve
    wage: 20,                           // per dish served to someone else; wage × 4 ≤ price
    wageDailyCap: 400,                  // per game day = 20 dishes
    floors: 3,
    validGameDays: 2,
    maxBellyBonus: { byTier: [10, 10, 15, 15], max: 15 },
    buffs: {
        hearty: { bellyDrainSteps: -1 },
        bright: { xpMult: 1.05 },
    },
},
```

For scale: an Apple is 40 Poké for 50 belly, and a Big Apple 120. A shift
pays full up to `fullPayPokePerDay` (3 000) a game day. 80 Poké for a fuller
stomach and a three-floor nudge is a treat, not a tax, and the wage is a
tip jar beside the shift's own pay.

---

## §5 Where the code changes the plan

| # | The plan said | The code says | Recommendation |
|---|---|---|---|
| 5.1 | Menu ≤ 6 dish ids | A service's menu is 3–5 (`BALANCE.restaurantLobby`, enforced by `configProblem`), and the café's menu has to be a service's menu, or a visitor can order what no crate holds | Contract `menuMin` 3, `menuMax` 5; if the contract ticket has already shipped 6, the client never sends more than 5 and treats a longer menu as invalid |
| 5.2 | Sim host = longest-seated crew member | `electHost()` (lowest id) is the one election; the head chef is not its input | H1, keep it (§3.3) |
| 5.3 | Belly restored | No belly outside a run; a run starts full | B1, a max-belly bonus for the run (§4.3) |
| 5.4 | Account-age gate from the ticket's `ca` claim | `WorldTicketClaimsSchema` has no `ca` | An api-time and contract change: FLEET_TICKET below. The relay reads `WORLD_CAFE_MIN_ACCOUNT_AGE_H` only once the claim exists; until then the setting must be 0 (off), and the relay refuses to boot with a non-zero value and no claim support |
| 5.5 | Release after a 20 s disconnect grace | The relay drops a closed socket's session at once | The café keeps its own per-`sub` grace timer, beside the session; a resume `hello` inside it restores the role. Relay ticket work, not a contract change |
| 5.6 | "Crew's room code" | No crew room exists | R1: a relay-minted party share code (§3.2) |
| 5.7 | Visitor orders cooked | The sim's customers are NPCs only | A `guest` host input (§3.5) |
| 5.8 | Each player's name preset | R18 already stores one café name per save (`cafeName`) | Reuse it (§2.4) |
| 5.9 | A buff "small and capped" | Combat is the floor host's (doc 55) | Owner-local buffs only: `hearty`, `bright` (§4.3) |

---

## §6 Implementation map

Paths are from `apps/pmd-online/`. **Dependencies:** the contract
(`libs/pmd-shared/pmd-contracts/src/world.ts`: `t: 'cafe'` frames, `WORLD_CAFE`,
`WORLD_CAFE_THEMES`, the dish-id pattern) and the relay (`apps/pmd-world`)
are siblings outside this repo and ship first (§2.8 deploy order). A
worktree whose `libs/pmd-shared/pmd-contracts/dist` predates the contract fails
typecheck with "has no exported member" until `pnpm run build` there.

Every client ticket runs `pnpm run lint`, `pnpm run typecheck`,
`pnpm run test:dir` while iterating, and `pnpm run test` once.
`combat-replay.golden.spec.ts` and the kitchen goldens must stay green with
identical outputs. An automated job cannot run Playwright
(the monorepo's e2e guard refuses it), so the one e2e journey below is written in
the ticket and proven in CI.

### §6.1 client-cafe-state: the café's world state on the client

| File | Change |
|---|---|
| `src/app/features/multiplayer/lib/world-room.ts` | `cafe(op)` sends a `t: 'cafe'` client frame (returns false when not connected, like `report`); the receive switch gains `case 'cafe'` → an `onCafe` slot; cleared on room change and leave |
| `src/app/features/multiplayer/lib/world-room.spec.ts` | Café frames in and out; an unknown op from the server dropped; nothing sent outside `restaurant` |
| `src/app/features/multiplayer/lib/world-contract.spec.ts` | Pins the café frames, `WORLD_CAFE` against `BALANCE` (`cafeActivityMinIntervalMs`, `maxChefs` = `cooksMax` + 1, `menuMin`/`menuMax` = `BALANCE.restaurantLobby`, `nameMaxChars` = `signMaxChars`), every `RECIPES` id against the dish-id pattern, every `WORLD_CAFE_THEMES` id against `zosma-cafe.config.ts`, and a worst-case `full` snapshot ≤ `WORLD_MAX_FRAME_BYTES` |
| `src/app/features/multiplayer/services/party-session.service.ts` | Forwards the world room's café frames (`worldCafe` signal, `sendWorldCafe(op)`), torn down with the world room |
| `src/app/features/multiplayer/services/party-session-world.spec.ts` | The forward, and that a party-only session has no café |
| **new** `src/app/features/restaurant/lib/kitchen/zosma-cafe.ts` | Pure: apply `full` / `d`; derive my role (visitor, waiting #n, offered, cook, head chef), `canVolunteer`, `canOrder`, my open order, the served transitions as events; drop menu ids with no recipe |
| **new** `src/app/features/restaurant/lib/kitchen/zosma-cafe.spec.ts` | The reducer, the derived views, a served event fired once |
| **new** `src/app/features/restaurant/services/zosma-cafe.service.ts` | The Angular face: signals; ops; the activity signal on real input at most every `cafeActivityMinIntervalMs`; applies the head chef's preset on taking the role; on `crew { code }`, `joinParty(code)` after the "You'll leave your party" confirm; leaves the crew party when no longer crew, at the service's end |
| **new** `src/app/features/restaurant/services/zosma-cafe.service.spec.ts` | Over `FakeWorldSocket`; signed-out and `worldCafe: false` send nothing |
| `src/app/features/restaurant/lib/economy/restaurant-records.ts` (+ `.spec.ts`) | `zosmaMenu`, `zosmaTheme` read defensively; `cafeName` reused (no schema bump: `restaurant` is opaque) |
| `src/app/features/restaurant/services/restaurant-records.service.ts` | Write the preset |
| `src/app/shared/config/balance.config.ts` | `worldCafe`, `cafeActivityMinIntervalMs` |
| `src/testing/fake-world-socket.ts` | Café frames, offers, the crew code |
| `src/app/shell/test-api/test-api.service.ts`, `test-api-hooks.service.ts` | `cafeState()` behind `environment.debugHooks` |

### §6.2 client-cafe-ui: the counter, the menu board, the prompts

| File | Change |
|---|---|
| **new** `src/app/features/restaurant/ui/dialog/zosma-cafe/zosma-cafe-dialog.component.ts` (+ `.spec.ts`) | The counter: the café's status (vacant, claim window, "You're #3", offer with countdown, held, chef reconnecting, last orders); Volunteer / Withdraw / Accept / Decline; the head chef's settings (name through the existing `RestaurantSignFieldComponent`, `overlays/restaurant/sign/`; a 3–5-dish menu from `dishUnlocked`; owned themes; Open / Closed); the crew (asks, accept, remove, leave); the order book with marks; Report café name. `PmdDialogFrameComponent`, `libGameBtn`, `lib-game-menu`; keyboard, pad and touch parity |
| **new** `src/app/features/restaurant/ui/dialog/zosma-cafe/zosma-cafe-menu.component.ts` (+ `.spec.ts`) | The visitor's menu board: the menu with price and the meal's line, Order / Cancel, my order's state |
| `src/app/features/restaurant/scenes/restaurant.scene.ts` | Two walk-up stations shown only once a café snapshot exists: the counter and the menu board (`promptTargets`); the room's sign draws the café's name and theme; the "still cooking?" prompt through `DialogService.confirm` with the relay's deadline |
| `src/app/features/restaurant/scenes/restaurant-map.ts` (+ `restaurant-map.spec.ts`) | The two station markers |
| `src/testing/station-reach.ts` | Both stations proved standable |
| `src/app/features/restaurant/scenes/room/room-art.ts` (+ `room-art.spec.ts`) | Awning and cloth from the theme's `CAFE_COSMETICS` pair |
| **new** `src/app/features/restaurant/config/zosma-cafe.config.ts` (+ `.spec.ts`) | `ZOSMA_CAFE_THEMES`: id → awning, cloth, default-name key |
| `public/i18n/en.json`, `es.json`, `ja.json` | `story.zosma.cafe.*` (statuses, buttons, prompts, refusals, theme names) |
| `i18n/translation-state.json` | `pnpm run i18n:state` after adding es/ja |
| `src/app/i18n-keys.spec.ts` | `FAMILIES` for the template keys (theme ids, order states) |
| `e2e/tests/zosma-party.spec.ts` | One journey on its two players: one takes the café, the other orders and is served (CI only) |

### §6.3 client-dishes: the meal, the payment and the wage

| File | Change |
|---|---|
| `src/app/shared/config/balance.config.ts` | `cafeMeal` (§4.4) |
| **new** `src/app/shared/config/cafe/cafe-meals.config.ts` (+ `.spec.ts`) | Dish → buff and belly bonus for the 13; the spec fails a `RECIPES` id with no row |
| `src/app/features/restaurant/lib/economy/restaurant-records.ts` (+ `.spec.ts`) | `meal: { dish, day }`, `zosmaWage: { day, earned }` read defensively |
| `src/app/features/restaurant/services/restaurant-records.service.ts` (+ spec) | `eatMeal(dish)` (replaces), `takeMeal()` (Well rested's shape, valid `validGameDays`), `creditWage()` up to the cap |
| `src/app/features/restaurant/services/zosma-cafe.service.ts` | On my order's `served`: `SaveService.spendMoney(price)` then `eatMeal`; on a `served` that lists me as crew: `creditWage()` (writes nobody awaits end in `.catch(crashReports.reportRejection(...))`) |
| `src/app/features/dungeon/services/dungeon-run.service.ts` | Arm and take the meal beside Well rested (`takeRestedBellyBonus`, `:730`); `RunResume.cafeMeal?: { dish, floorsLeft }` |
| **new** `src/app/features/dungeon/services/cafe-meal.spec.ts` | Beside `well-rested.spec.ts`: expedition only, spent once, resume keeps floors left, ends on any run end |
| `src/app/features/dungeon/scenes/dungeon.scene.ts` | Hand the meal to the engine at floor build (beside `:3056`), count floors down, write it into the quicksave and resume (`:9585`, `:9697`, `:9772`), the log line |
| `src/app/features/dungeon/lib/turn-system/turn-engine.ts` (+ spec) | `setCafeMeal`: max belly (`:1269`), belly drain scale as `min(iq, meal)` (`processPersonalWorldPhase`), the player's EXP as `max(iq, meal)` (`:7080`); no meal leaves every number as today |
| `src/app/features/dungeon/ui/hud/` | The buff chip with floors left |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | `dungeon.log.cafeMeal.*`, the buff names, the chip |
| `src/app/features/dungeon/lib/turn-system/log-i18n.spec.ts` | Covers the new log keys (it greps `turn-system/`) |
| `src/app/features/wiki/wiki.content.ts` | A café-meal entry beside Well rested |

### §6.4 client-kitchen: guests in the shift, and the crew's table

| File | Change |
|---|---|
| `src/app/features/restaurant/lib/kitchen/kitchen-protocol.ts` | `KitchenHostInput` gains `guest { o, dish, sp }` and `guestGone { o }` |
| `src/app/features/restaurant/lib/kitchen/kitchen-parse.ts` (+ `kitchen-parse.spec.ts`) | Parse both, field by field |
| `src/app/features/restaurant/lib/kitchen/kitchen-protocol-surface.spec.ts` | Pins the two kinds |
| `src/app/features/restaurant/lib/kitchen/kitchen-machine.ts` (+ `kitchen-machine.spec.ts`) | Apply them: a one-member `Arrival` through `arrive()`, middle band for a timed dish, never storms off, `Order.mult` 0, a guest tag on the customer and order; `guestGone` leaves uncounted; served guest orders readable from the state |
| `src/app/features/restaurant/lib/kitchen/kitchen-golden.spec.ts`, `kitchen-run.golden.spec.ts` | Unchanged outputs (no guests) |
| `src/app/features/restaurant/services/restaurant-session.ts` | Host-side `injectGuest` / `removeGuest` queued onto the next frame; `onGuestServed`; a new host marks only what the state shows unmarked |
| `src/app/features/restaurant/services/restaurant-session.service.ts` | Wire to `ZosmaCafeService`: inject queued orders during `service`, mark `cooking` / `served`, put unserved guests back to `queued` at the end |
| `src/app/features/restaurant/services/restaurant-lobby.ts`, `restaurant-lobby.service.ts` (+ `restaurant-lobby.spec.ts`) | The Zosma card (café's room, café's menu, locked) when this party is the café's crew; the sit rule seats only peers whose `wid` is in the café's `crew` |
| `src/app/features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component.ts` | The locked card's view ("Today's menu is the café's") |
| `src/app/features/restaurant/scenes/customers/customer-bubbles.ts` | A guest's bubble names the visitor by pseudonym |
| `src/testing/restaurant-sync.spec.ts`, `restaurant-sync.harness.ts` | Guests over the lossy room: injected once, served once, the host leaves with a guest seated, `guestGone` mid-cook, every client on the same hash |
| `src/testing/restaurant-balance.spec.ts` | Unchanged (guests pay nothing) |

### §6.5 Corrections to the filed touches

- **`features/zosma-cafe/**` does not fit this repo.** `features/` holds the
  3D views and the wiki only. The UI belongs in
  `features/restaurant/ui/dialog/zosma-cafe/**`, the service in
  `features/restaurant/services/**`, and the pure state in
  `features/restaurant/lib/kitchen/zosma-cafe*.ts`.
- **`features/restaurant/scenes/**`** is too wide for every ticket.
  client-cafe-ui needs `restaurant.scene.ts`, `restaurant-map.ts` and
  `room/room-art.ts`. client-kitchen needs only
  `customers/customer-bubbles.ts`, and most of its work is
  `features/restaurant/lib/kitchen/**` and `features/restaurant/services/**`.
- **`features/multiplayer/lib/**`** narrows to `world-room.ts`,
  `world-room.spec.ts` and `world-contract.spec.ts` (client-cafe-state).
  `parse.ts` is not touched: café frames are parsed by the contract's
  `parseWorldServerFrame`, and guest inputs by `kitchen-parse.ts`.
- **`public/i18n/en.json`** is never alone: `es.json`, `ja.json`,
  `i18n/translation-state.json` (`pnpm run i18n:state`) and
  `src/app/i18n-keys.spec.ts` go with it.
- **Missing from the filed touches:**
  - client-cafe-state needs `features/multiplayer/services/party-session.service.ts`
    (3 065 lines, the hottest file in the app) and its world spec.
  - client-dishes needs `features/dungeon/services/dungeon-run.service.ts`,
    `features/dungeon/scenes/dungeon.scene.ts` and
    `features/dungeon/lib/turn-system/turn-engine.ts`, which collide with any
    dungeon lane running at the same time.
  - client-kitchen needs `features/restaurant/lib/kitchen/kitchen-machine.ts`, under the
    kitchen goldens.
- **Order:** client-cafe-state first. Then client-cafe-ui, client-kitchen and
  client-dishes in parallel, except client-dishes' `zosma-cafe.service.ts`
  edit, which waits on client-cafe-state. The engine and records half of
  client-dishes can start at once.

---

## §7 Proposed ticket (outside this lane)

The account-age gate (§2.2, §5.4) needs a claim api-time does not mint:

```
FLEET_TICKET_BEGIN
World ticket: an account created-at claim for pmd-world's café age gate
touches: apps/api-time/src/app-modules/pmd/** (the world-ticket mint; exact path unread, the submodule was empty in this worktree), libs/pmd-shared/pmd-contracts/src/world.ts, apps/pmd-world/src/tickets.ts, apps/pmd-world/src/tickets.spec.ts
apps: api-time, singularity
pmd-online doc 75 §5.4. `WorldTicketClaimsSchema` (`libs/pmd-shared/pmd-contracts/src/world.ts:751`) has sub, alias, aud, iat, exp and jti, and no account created-at. Add an optional `ca` (unix seconds, the account's creation time) minted by api-time's `POST /api/pmd/world/ticket`; carry it into the resume claims so a resumed session keeps it; the relay reads it for `WORLD_CAFE_MIN_ACCOUNT_AGE_H` (refusing `vol` and `ask` to a younger account, never the room). Optional in the schema for one deploy, like `auth_at`. Specs: a ticket with and without `ca` parses; a resume carries it. Acceptance: contracts build; api-time lint, typecheck, unit; pmd-world unit.
FLEET_TICKET_END
```

---

## §8 Open items

This doc changed no code. The café it maps was built after it (read in
`src/` on 2026-12-20); what is below is what is still owed.

- none (built after this doc; its four client tickets carry no id here) The
  café of §2–§6: the contract's `t: 'cafe'` frames, the relay's café, and on
  the client `features/restaurant/lib/kitchen/zosma-cafe*.ts`,
  `services/zosma-cafe*.service.ts`, `ui/dialog/zosma-cafe/`,
  `shared/config/cafe/cafe-meals.config.ts`, the guest host inputs and the
  dungeon's café meal.
- none (built after this doc) §7's account created-at claim: the contract's
  `WorldTicketClaimsSchema` carries an optional `ca` and pmd-world reads
  `WORLD_CAFE_MIN_ACCOUNT_AGE_H`. The api-time mint was not readable in this
  worktree.
- #4189 done: owner question 1, payment (§2.6). Pay on serve into a sink,
  plus a capped crew wage. The owner turned the café on at these prices on
  2026-12-27.
- none (done 2026-12-27, §9) The café's one e2e journey (§6.2) and its test
  hook (§6.1): `__pmdTestApi.cafeState()`, and `zosma-party.spec.ts`'s two
  players, one taking the café and cooking while the other orders, is served
  and pays.
- none (a relay change, proposed 2026-12-27) The crew's room code in the
  shape of a share code (§9.3): the relay mints 16 mixed characters where
  §3.2 decided a party's six.
- none (conditional on playtests, not approved) R2, a crew room beside the
  friend party instead of a crew party (§3.2), only if playtests show crews
  miss their parties.

---

## §9 Turned on (2026-12-27)

`BALANCE.worldCafe` is on. Before that, two to four real clients ran the café
on `apps/pmd-world` itself, started by `e2e/helpers/world-relay.ts`, never the
fake socket. Pictures: [`docs/reference/zosma-cafe/`](../reference/zosma-cafe/index.md).

### §9.1 What was played

- Volunteer, the claim window, the draw, the offer, open, order, cook,
  serve, pay, and leaving mid-shift. This is the committed journey in
  `zosma-party.spec.ts`, which also asserts that the relay struck neither
  player.
- A full crew of four over real WebRTC, with five visitors ordering and a
  fifth player asking to cook: the four clients never diverged.
- The head chef's connection lost (grace, then the next in line), the café
  closed with an order open, a visitor without 80 Poké, a player outside
  Zosma, and the relay restarted under a player at the counter.
- Mouse, keyboard, a controller's d-pad and A alone, and touch; a phone
  upright and sideways, and the largest text size.
- The previous release in the same room: it drops the café's frames, sends
  none, and chats and walks as before.

### §9.2 What it found, now fixed

- **A chef alone cooked for nobody.** One chef's shift ran on the loopback,
  and only a party's kitchen takes visitors' orders (§3.5), so the commonest
  café never served a dish. Under the café's card a shift now runs over the
  crew's room whoever is in it (`RestaurantScene.cooksForZosma`), and a chef
  alone there can still pause and leave. *Solo* deals the café's card while
  nobody else is in the room, and is not offered once somebody is.
- **A table of three or more could split** when a lower peer id sat down
  after the others: only the old host asked for the new host's table
  (`TableSessionService.reelectHost`). This was every shared table's fault,
  not the café's.
- **Nobody was told on screen** what they had to act on or had paid for. The
  visitor's dish is ready, what it came to once served, and an order the café
  dropped are screen notices, as are the crew's new orders, the requests to
  cook, and being taken on (`ZosmaCafePromptsService`).
- **The counter ran off the screen**, its title and close button with it, at
  1280×720 and below.
- **The theme changed only words.** The head chef's tablecloths are on the
  room's tables and the awning is over the counter's board (§2.4.1).
- **Two people were called "Head chef".** In the crew's kitchen the bar and
  the song list now mean whoever runs the café, not whoever hosts the shift,
  and the bar shows the café's own name to every cook.
- A head chef who lost their connection was named "…", and a visitor's open
  order disappeared from the counter when the café closed.

### §9.3 Where the build differs from §2–§3

- The relay has no way back to `placed`: an order left `cooking` when a
  service ends is seated again in the next one, and a `ready` one is the
  crew's to mark served at the counter.
- The head chef gives the café up by leaving the room. There is no button to
  step down.
- The crew's code is 16 mixed characters, not a share code. The crew's room
  works, but a party invite sent from it is refused by whoever receives it
  (`parsePartyInvite`) and reads as unanswered, and a reload does not rejoin
  the room. It is the relay's to change (§8).
