# 91 — Eggs: one real day to hatch, an egg move, and the 15 egg items

_Provenance: written 2026-12-13 by fleet job 9476 as the plan that
[doc 88](88-exclusive-items.md) §11.1 asks for (ticket EX-8, #6449, epic
#84). The rule that an egg hatches after one day is the owner's (2026-12-12,
answering doc 88 §10 Q2: "an egg hatches after 1 real-life game day").
Everything else here is this job's proposal: **the owner has not approved
it.** Choices this job made are marked **(decided)** and can be overruled.
The three it would not make alone are in §12. Nothing is built: no code, no
schema, no item. Content lands through the tickets in §11 once the owner
approves._

## §0 In one screen

- **What it unlocks.** The 15 egg exclusive items in `EOS_EXCLUSIVE_ITEMS`
  (group `egg`, doc 88 §2.2), and a hatched Pokémon that knows an egg move
  from the start.
- **The timer** (§2). It runs on the server's clock (`ServerClock`), never the
  device's. An egg with no trusted server time does not tick, and changing
  the device's date cannot hatch it. For signed-in players api-time also
  refuses to register the hatchling early. **Owner question Q1:** is the line
  24 hours after the egg arrived (recommended), or the first daily roll at
  least 24 hours away?
- **Where it waits** (§3). With Kangaskhan in storage, never in the bag, so a
  faint cannot lose it. It takes no storage space. **Owner question Q2:**
  storage only (recommended), or also a nest at home for players with a
  home?
- **Where eggs come from** (§4). The "???" reward on a 5★ daily notice, the
  slot doc 88 §5 gives the Dusts. Chosen by the notice's id, like
  `boardTreasure`. That is the only source in this plan.
- **What hatches** (§5). One of the 15 babies whose egg items EoS has (Pichu,
  Cleffa, Igglybuff, Togepi, Tyrogue, Smoochum, Elekid, Magby, Azurill,
  Wynaut, Bonsly, Mime Jr., Happiny, Riolu, Mantyke), at
  `BALANCE.starterLevel`. Which one is fixed by the egg's id.
- **The egg move** (§6). One move from `eggMovesFor`, picked by the egg's id,
  in the hatchling's fourth slot. With `BALANCE.eggMovesEnabled` off, none.
- **The egg item** (§7). The hatchling may come with its egg item. The item is
  an ordinary bag stack, and the egg's record names the one roster entry it
  belongs to, so it helps that Pokémon and no other of its species. **Owner
  question Q3:** does every hatchling bring its item (recommended), or only
  some?
- **The Marine Cache** (§8). Unchanged: it stays an any-five swap.
- **The save** (§9). An `eggs` record on `pmdTownRecords`: **a migration will
  be required** (a version bump with an identity strategy). No new
  collection. pmd-contracts gains the egg rules the server re-runs and a
  register origin `egg`.
- **Children** (§11): EG-1 to EG-8.

---

## §1 What Explorers of Sky does, and what this plan keeps

| EoS (as far as the sources go) | Here |
|---|---|
| An Egg is a job reward. | A 5★ daily notice's "???" reward (§4). |
| Eggs wait at Chansey Day Care in Treasure Town. | They wait with Kangaskhan (§3). Chansey runs the Team Register in our square, not a day care, and the owner's brief names home or storage. |
| The Egg hatches later. The sources disagree on when: a number of jobs, or a random number of days. | One real day on the server's clock (owner, §2). |
| The hatchling is level 1 and knows egg moves. | `BALANCE.starterLevel` (5), the game's one starting level, and one egg move (§5, §6). |
| Its species is fixed when the job is done. | Fixed by the egg's id, which the job's id fixes (§5). |
| A baby may hatch with its egg item, which helps only that Pokémon. | The same, tied to the roster entry (§7). |

**Where the facts come from.** Doc 88 §2.1's sources. The Mystery Dungeon
Wiki's item pages give the 15 egg items, their effects and "may come with
that baby from an Egg". Bulbapedia's "Exclusive item" page, which the owner
pasted, gives "an item that came from hatching an Egg helps only that exact
Pokémon". A search on 2026-12-13 found Bulbapedia's Day Care page (behind a
challenge for automated clients, so read from search excerpts only) saying
hatchlings start at level 1 with egg moves, and the two disagreeing hatch
times above. No source found gives the chance that a hatchling brings its
item, which is why §12 Q3 asks.

The fidelity rule (doc 88 §1) governs the **items**: their stars, who they
help and their effects follow the source table exactly. How an egg reaches a
player is a gap EoS's shape does not fit (no Day Care, no job chain past 5★),
which the owner's 2026-12-12 answer fills: plan eggs, hatching after a day.

## §2 The hatch timer

### 2.1 The clock

- **The server's instant, always.** An egg records `receivedAt`, read from
  `ServerClock.now()`. It hatches when `ServerClock.now()` reaches its
  `hatchAt` **and** `ServerClock.trusted()` is true.
- **Untrusted means it waits.** Before the first good sync `now()` is the
  device's clock (`server-clock.service.ts`), so an egg received or checked
  then does not use it. An egg received while untrusted stores
  `receivedAt: null` and is stamped at the first trusted read. Its day starts
  when the game first has the server's time. The egg says so in words
  ("Waiting to hear the time"), never a frozen countdown with no reason.
- **Device sleep.** `ServerClock` re-syncs when the tab comes back, so an egg
  checked after a night with the laptop shut reads the right instant. Nothing
  here adds a timer of its own: the check runs when the player opens
  Kangaskhan's counter or enters town (§10), against `now()`.
- **The server's own check** (decided). For a signed-in player a hatchling is
  a new Pokémon, and every new Pokémon is minted by the Guild Register
  (doc 28). EG-2 adds a register origin `egg` whose mint api-time checks:
  this account claimed the notice, the notice carries an egg by the shared
  rule (§4), the claim's server time plus the hatch time has passed, and this
  egg has not hatched before. So for a signed-in player the server is the
  timer, and a hand-edited `receivedAt` gains nothing. When the client's
  clock says "due" but the register has not answered, the egg shows
  "Hatching…" and waits, the way a raid prize waits on the register
  (doc 28 §4). A guest has no register, so a guest's egg is checked on the
  client only, like every guest acquisition.

### 2.2 Where the line falls (owner question Q1)

| | **A. 24 hours** (recommended) | B. The first daily roll at least 24 hours away |
|---|---|---|
| Rule | `hatchAt = receivedAt + 24 h` | `hatchAt` = the first `nextGameDayRollover` instant at or after `receivedAt + 24 h` (02:00 New York) |
| Wait | exactly 24 hours, for everyone | 24 to 48 hours (49 across the autumn clock change), by the time of day the egg arrived |
| What the player reads | "Hatches in 9 hours", and the same time tomorrow | "Hatches at the daily roll after tomorrow's" |
| Fits | "one day" read literally; the countdown needs no explanation | the game's one day boundary (#1453): the board, caps and raids all roll at 02:00 New York, so every egg hatches with the new board |
| Clock changes | none: 24 hours of instants | the 23- and 25-hour game days come with it |

The recommendation is **A**. The owner's words were "one day", and B can make
an egg won at 03:00 New York wait nearly two days. #1453 is about which day
it is (the keys a board or a cap reads), and a timer is a length of time, so A
does not break it. B is a one-line change in the same field if the owner
prefers it, and the number itself is `BALANCE.eggs.hatchMs` either way.

## §3 Where an egg waits

- **With Kangaskhan, in storage** (decided for the first build). Every player
  has her counter. A home is something a player may not own yet (`pmdHome`'s
  `tier` is absent until they do).
- **Never in the bag.** It cannot be carried into a dungeon, so the collapse
  cut (doc 88 §3) never touches it. It is not an item stack at all (§9), so
  no bag, shop, market, Post Vault or trade site sees it.
- **No storage space.** Doc 57's limits count item copies, and an egg is not
  one. It needs no limit of its own either: at about one egg every five to
  ten days (§4), each gone a day later, nobody holds many.
- **A full roster.** When the roster is at the register's cap
  (`BALANCE` `rosterCap`, 1000), a due egg does not hatch. It says why and
  waits until a space is free. An egg is never lost.
- **Owner question Q2:** should a player with a home also be able to set an
  egg in a nest at home, where it can be seen wobbling? The timer would run
  the same in either place. Recommended: storage only now, and the nest as
  its own small ticket (EG-8) if the owner wants it, since EoS has no such
  thing and it touches the home editor.

## §4 Where eggs come from

- **The 5★ notice's "???" reward** (decided). A daily board notice of 5★,
  the board's top rating (EoS's "5★ and up"; our board stops at 5, and
  5★ notices come only from dungeons past index 85, one or two a day), may
  carry an egg as its "???" reward.
- **Chosen by the notice's id.** A pure `boardEgg(mission)` in pmd-contracts
  (EG-1), the shape of `boardTreasure` (`board-treasure.ts`): a hash of
  `board-egg:<mission id>` against `BALANCE`'s `boardEggChance`. It lives in
  pmd-contracts, not the app, because api-time re-runs it to check the hatch
  (§2.1). Every player sees the same notice carry the same "???", the board
  shows "???" before the job is taken, and the grant id is fixed
  (`mission:<id>:egg`), so a second turn-in cannot roll again.
- **The chance** (decided, tunable): `boardEggChance: 0.1`, about one egg
  notice every five to ten days. It is a placeholder for the owner to tune
  like any `BALANCE` number.
- **One "???" per notice.** EX-3 also puts the type Dusts in the "???" slot
  (doc 88 §5). When `boardEgg` picks a notice, its "???" is the egg, and
  EX-3's Dust rule reads the other notices. `boardTreasure` is a separate
  extra and can land on the same notice.
- **What the board says.** "???" in the reward column, with the accessible
  name "Mystery reward". The turn-in receipt says "You received an Egg! Kangaskhan
  will look after it." in words, not only with an icon.
- **Co-op.** A notice is turned in by each player for themselves, so each one
  who does gets their own egg.
- **Not in this plan:** eggs from rescues, raids, the Colosseum, story
  scenes or the market. Any of those is a new source the owner would ask for
  separately.

## §5 What hatches

- **The 15 babies** whose egg items are the source table's `egg` group, one
  each: Pichu (Thundershard), Cleffa (Fallen Star), Igglybuff (Fluff Dust),
  Togepi (Egg Shard), Tyrogue (Heroic Medal), Smoochum (Chic Shard), Elekid
  (Yellow Jewel), Magby (Red Jewel), Azurill (Blue Jewel), Wynaut (Laugh
  Dust), Bonsly (Guard Sand), Mime Jr. (Purple Jewel), Happiny (White Jewel),
  Riolu (Brave Dust) and Mantyke (Heal Dew). All 15 have sprites on the CDN
  (none is in `MISSING_SPRITE_DEX_NOS`).
- **Not the other babies.** Budew, Chingling, Munchlax and Toxel have no egg
  item in EoS (Toxel is not in EoS at all), so they do not hatch here.
  Phione is not a baby (§8).
- **Which one** (decided): uniform over the 15, from the egg's id:
  `EGG_BABIES[hash32(hashString('egg:' + eggId)) % 15]`, in pmd-contracts as
  `eggSpecies(eggId)` (EG-1), because the register checks the species it
  mints. The list lives there as data, and an app spec holds it equal to the
  source table's `egg` families, so the two cannot drift. Never the gameplay
  RNG stream: nothing here draws from it, and the combat replay golden is
  untouched.
- **Level** (decided): `BALANCE.starterLevel`, the game's one starting level,
  as doc 88 §11.1 already says. EoS's level 1 is noted in §1, and a level-1
  partner would be useless next to a team that reached 5★ notices.
- **Gender and coat** (decided): the game's existing rules for a new recruit,
  seeded from the egg's id with `mixSeed`. No shiny roll of its own.
- **Moves:** its level-up moves at that level (the same walk a recruit gets),
  the last three kept, plus the egg move (§6).
- **How it joins:** the roster, not the party. For a signed-in player through
  the register's `egg` mint (§2.1). For a guest, the local add a guest's
  recruit uses. The unlock ledger records it like any new Pokémon.

## §6 The egg move

- **From the list that exists** (decided). `eggMovesFor(species)`
  (`progression/move-learn.ts`) already returns a baby's egg moves: the
  mainline egg learnset of its base form, sorted, filtered to moves the
  engine implements. The hatch takes one:
  `moves[hash32(mixSeed(seed, EGG_MOVE_DRAW)) % moves.length]`.
- **Picked at hatch, then stored.** The pick reads the list as it is on the
  hatch day. Once the move is in the roster entry's `moves` it is the
  Pokémon's own, and a later engine change to the list does not touch it.
  The server mirrors moves and never authors them (`RegisterMirrorSchema`),
  so the pick stays client-side.
- **In the fourth slot**, after the three level-up moves kept, so a player
  sees it where a new move appears.
- **The flag.** With `BALANCE.eggMovesEnabled` false, the hatchling knows
  only its level-up moves, the same as the relearner's egg page being off.
  An empty list (no implemented egg move) means the same.
- **Forgotten later?** The Guild Grounds' egg-move page sells it back like
  any egg move (`eggMoveCost`, Silver rank). Nothing new is needed.
- **The spec.** EG-5's spec asserts every one of the 15 has at least one
  implemented egg move today, so a baby never hatches without one in the
  normal case.

## §7 The egg item, tied to one roster entry

- **How it travels** (decided). The item is an ordinary stack in the bag or
  storage (`thundershard`, qty 1), so every item site EX-1 builds for the
  `exclusive` category handles it unchanged: bag rows, storage, the collapse
  cut, Croagunk's swaps. The **binding** lives in the egg's record after the
  hatch: `{ rosterId, itemId }`. Doc 88 §11.1 said "the item records the
  roster entry"; this keeps that meaning without a new kind of bag row. An
  item id per Pokémon (`thundershard#<roster id>`) would make every one of
  doc 53 §1.3's item sites parse ids, for 15 items.
- **Who it helps.** EX-1's bag hook adds one test for group `egg`: the item
  helps a team member only when an egg record binds that item to that
  member's roster id **and** the member's species is in the item's
  `appliesTo`. A Pichu recruited in a dungeon is not helped by a hatched
  Pichu's Thundershard.
- **Evolution ends it** (decided, by the table). The source table lists only
  the baby (`appliesTo: { species: ['Pichu'] }`), and the fidelity spec holds
  implementations to the table. When the Pichu becomes a Pikachu, the
  Thundershard stops helping. The item stays a valid input for Croagunk's
  any-five swap (EX-2), so it is never dead weight.
- **Two bound copies of one item.** Two hatched Pichus each with their
  Thundershard, and one copy left in the bag after a faint: both Pichus are
  helped by it, as copies of one item never stack (doc 88 §1 rule 2). The
  record cannot say whose copy was lost, and the case needs two hatched
  Pichus on one team, so the plan accepts it.
- **Released or traded away.** The binding names a roster id the save no
  longer has, so it helps nobody. It does not follow the Pokémon to another
  player: exclusive items stay off the market (doc 88 §9 Q5), and a Pokémon
  trade carries no bag items.
- **Co-op.** EX-1's party name set carries an egg item with its roster id,
  `{ item, rosterId }`, through a `parse*` validator, so a guest's hatched
  Pichu is helped on the host's simulation and nobody else's Pichu is.
- **Effects and readiness.** Five of the 15 have effect kinds the engine
  already has (`maxHpBoost` for Elekid, Magby, Azurill and Bonsly; `ppSaver`
  for Pichu) and can be built with EX-1. Five use `boxDropUp` (Cleffa,
  Igglybuff, Wynaut, Happiny, Riolu), which waits on EX-4's foe box drops.
  Three use `typeMatchupUp` (Tyrogue, Smoochum, Mime Jr.), one
  `thrownBounce` (Togepi) and one `regenScale` (Mantyke), which wait on
  EX-6. Each lowers `EXCLUSIVE_ITEMS_NOT_BUILT` as it lands.
- **Owner question Q3:** does every hatchling come with its item?

## §8 The Marine Cache (doc 88 §11.2)

**Answer: no change** (decided). The Marine Cache stays an any-five swap in
the source table.

- The Mystery Dungeon Wiki, which carries ROM ids, gives it as an any-five
  swap. The owner kept that on 2026-12-12 (doc 88 §10 Q5).
- Serebii's "held by hatched Phione" would make Phione an egg Pokémon. Phione
  is not a baby, its item is not in the `egg` group, and this plan hatches
  only the 15 babies, so there is no Phione egg for the line to apply to.
- If the owner later wants a Phione egg (a story or event egg, say), the
  Marine Cache would gain a second source, never lose its swap. That would be
  a change to the source table and its fidelity spec, made in that ticket.

## §9 The save and the contracts

**A migration will be required.** Nothing is written here; EG-3 writes it.

- **The egg record** (decided): an `eggs` record on `pmdTownRecords`,
  read through a tolerant `eggRecordOf`, like the other opaque records there.

  | Field | Meaning |
  |---|---|
  | `id` | the grant id, `mission:<id>:egg` |
  | `source` | `board` (the only one) |
  | `receivedAt` | the server instant it arrived, or null until the clock is trusted (§2.1) |
  | `hatchAt` | from `receivedAt` and the Q1 rule, or null with it |
  | `place` | `storage` (and `home` if Q2 adds the nest) |
  | `state` | `waiting` or `hatched` |
  | `rosterId`, `itemId`, `hatchedAt` | written at the hatch; `itemId` is null when it came without its item |

  Species, gender and the egg move are not stored before the hatch: they
  follow from the id (§5, §6). A hatched record with no item is dropped once
  its roster entry has landed. One with an item is kept, because it is the
  binding (§7). A record is about 200 bytes, far under the record's 256 KiB
  cap.
- **Why there.** `pmdTownRecords` is already synced (`SyncService`
  sends it as `townRecords`, which pmd-contracts declares `z.unknown()`), so
  eggs travel with a cloud save with no contract or api-time change to the
  save. A new top-level property moves the schema's hash, so it needs a
  version bump with one identity strategy and `pnpm run
  generate:save-schema-fixture`, which is the migration above.
- **Why not a new collection.** RxDB 17's free tier caps open collections at
  13, the game opens 15, and doc 74 is folding them down. A 16th would cut
  against that.
- **Why not storage or the roster.** `pmdStorage` rows are item stacks keyed
  by item id with a count, and an egg needs its own times. A roster field for
  the binding would bump the roster schema and the register's mirror for 15
  items, where the egg record already exists.
- **pmd-contracts** (EG-1): `boardEgg`, `eggSpecies`, `EGG_BABIES`, the hatch
  time constant both sides read, and `egg` added to `RegisterOriginSchema`.
  api-time's register then needs the new origin value (EG-2), which may be a
  migration on its side too.

## §10 What the player sees

- **Kangaskhan's counter** gains an Eggs page: each egg with the time left in
  words ("Hatches in about 9 hours", "Ready to hatch!", "Waiting to hear the
  time", "Hatching…"). A countdown is text, never a bar alone.
- **A nudge once.** When an egg turns due while the player is in town, one
  toast: "An Egg at Kangaskhan's is moving!" No dialog opens by itself, and
  nothing interrupts a dungeon.
- **The hatch dialog**, opened from the Eggs page: the egg wobbles and
  cracks (a still frame under reduced motion), then the baby's portrait
  (`loadSpeciesPortraitUrl`), its name, a line naming its egg move and,
  with the item, "It came with a Thundershard. It helps only this Pichu."
  Then it joins the roster. One button, `libGameBtn`, inside `PmdDialogFrameComponent`;
  keyboard, pad and touch alike; text in `public/i18n` (en, es, ja) with
  states in words.
- **The bag row** of a bound egg item names its Pokémon ("Pichu's") as well
  as doc 88 §6's "works from the bag" marker.
- **The wiki** gains an Eggs entry: where they come from, the one-day wait,
  the 15 babies, and that the item helps only the Pokémon it came with.

## §11 Children

Filed only after the owner approves, all under EX-8 (#6449).

| # | Ticket | Depends on |
|---|---|---|
| EG-1 | pmd-contracts: `boardEgg`, `eggSpecies`, `EGG_BABIES`, the hatch time, `egg` in `RegisterOriginSchema`; an app spec holding `EGG_BABIES` to the source table's `egg` group | approval |
| EG-2 | api-time: the register's `egg` mint (claim exists, `boardEgg` true, claim time plus hatch time passed, one per egg id) | EG-1 |
| EG-3 | The save: `eggs` on `pmdTownRecords` (version bump, identity strategy, fixture), `eggRecordOf`, an egg service in `features/town`, and the bindings to the dungeon through a narrow token (dungeon comes before town in `FEATURE_ORDER`) | EG-1 |
| EG-4 | The source: the 5★ notice's "???" on the board, the turn-in grant and receipt, `BALANCE.eggs` | EG-3 |
| EG-5 | The hatch: the due check on the trusted server clock, the roster cap, species, gender, level, moves and the egg move, the register mint or a guest's local add, Kangaskhan's Eggs page, the toast, the hatch dialog, i18n, the wiki entry; unit specs (same id gives the same baby, a device clock moved forward hatches nothing, the 24-hour line, every baby has an egg move) and one e2e journey on a pinned `ServerClock` | EG-2, EG-4 |
| EG-6 | The egg items: EX-1's bag hook reads bindings, the co-op `{ item, rosterId }` set, then the 15 rows as their kinds are wired (five with EX-1, five after EX-4, five after EX-6) | EG-5, EX-1 |
| EG-7 | Art: an egg icon, the wobble and crack frames (EX-7's lane) | in parallel |
| EG-8 | Only if Q2 says yes: a nest at home that holds an egg | EG-5 |

## §12 Questions for the owner

| # | Question | Options | Recommended |
|---|---|---|---|
| Q1 | Where the hatch line falls (§2.2) | A. 24 hours after the egg arrived. B. The first daily roll (02:00 New York) at least 24 hours away, so 24 to 48 hours | **A**: "one day" read literally, the same wait for everyone |
| Q2 | Where an egg waits (§3) | Storage only; home only; storage, with a nest at home for players with a home | **Storage only**, the nest as EG-8 if wanted |
| Q3 | Does every hatchling bring its egg item (§7)? No source gives EoS's chance | Always; a chance (say half) | **Always**: eggs are rare, and an item tied to one Pokémon that missed cannot be had again |

## §13 Open items

- #6449 EG-1 to EG-8 (§11), filed as their own tickets once the owner
  approves this plan and answers §12.
- #6449 The chance a hatchling brings its item in EoS is in no source this
  job could read (§1). If the owner has it, Q3 takes that number.
- none (EG-2 decides it with api-time's code in hand) Whether api-time's
  board claim record keeps the server time EG-2's check needs, or the egg
  mint records its own.
