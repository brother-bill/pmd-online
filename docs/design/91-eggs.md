# 91 — Eggs: carried, walked and hatched, with egg moves and the 15 egg items

_Provenance: first written 2026-12-13 by fleet job 9476 as the plan that
[doc 88](88-exclusive-items.md) §11.1 asks for (ticket EX-8, #6449, epic
#84). **Rewritten the same day by fleet job 9482** after the owner answered
its gate. The owner's answer (2026-12-13) sets three rules: **be faithful to
Explorers of Sky and invent nothing except how an egg hatches**; **an egg
hatches once the game day has rolled over AND it has been walked 250 steps
in a dungeon in the bag**; and **newer Pokémon (not in EoS) can come from
eggs if they have egg moves**. The owner also supplied the sources in §1.
Everything else here is this plan's reading of those sources. Choices the
sources leave open are marked **(decided)** and can be overruled. The two it
would not make alone are in §12. **Nothing is built: no code, no schema, no
item.** Content lands through the tickets in §11 once the owner approves._

## §0 In one screen

- **What it unlocks.** The 15 egg exclusive items in `EOS_EXCLUSIVE_ITEMS`
  (group `egg`, doc 88 §2.2), and hatched Pokémon that know egg moves.
- **Where eggs come from** (§3). A daily board notice's "???" reward, as in
  EoS, where Eggs are a reward for missions listed as "???". The species
  comes from the base forms of the Pokémon on **the floor the mission was
  on**, and the gender from **that floor's number** (odd: male, even:
  female), as in EoS. EoS's other source, an Egg from a Juice Bar patron at
  Spinda's Café, has no host: our café is the cooking game (doc 45), with
  no drink counter.
- **One Egg at a time** (§3.4), as in EoS.
- **How it hatches** (§2), the owner's rule: **the game day has rolled over
  since the Egg arrived** (02:00 New York, the game's one day boundary,
  read from the server's clock) **and** the Egg has been **walked 250 steps
  in a dungeon** while in the bag. Either can come first. The Egg is an item
  in the bag, so it has to be carried into a dungeon.
- **What hatches** (§4). The species fixed at turn-in, **at level 1** (EoS).
  Its empty move slots are filled with random **egg moves** from EoS's own
  egg-move list (§5). For species newer than EoS, the list the owner
  supplied.
- **The egg item** (§6). One of the 15 babies may hatch with its egg item,
  which helps only that Pokémon. A female baby of a species that has both
  genders never does (EoS). **Owner question Q2:** no source gives EoS's
  chance.
- **A faint** (§2.4). **Owner question Q1:** the collapse cut would take a
  lone Egg (half of one, rounded down, leaves none). Is a carried Egg lost
  like any item, or is it kept?
- **The save** (§8). One `eggs` record on `pmdTownRecords`: **a save-schema
  version bump will be required.** pmd-contracts gains the egg rules the
  server re-runs and a register origin `egg`.
- **Children** (§11): EG-1 to EG-8.

---

## §1 What Explorers of Sky does, and the sources

| EoS | Here |
|---|---|
| An Egg is the reward of a mission listed as "???". | The same (§3). |
| The species is chosen at random from the base forms of the Pokémon on the floor the mission was completed on, whether or not that dungeon lets you recruit. | The same (§3.2). |
| Odd floors give males and even floors give females, where the species has both. | The same (§3.3). |
| An Egg can also come from a patron at Spinda's Café when you make a drink. | No host: there is no Juice Bar in the game (§3.5). |
| Only one Egg is kept at a time. | The same (§3.4). |
| The Egg waits at Chansey's Day Care and hatches after 6 to 9 days, where a day passes each time you leave a dungeon. | **The owner's rule replaces this** (§2): a day roll and 250 dungeon steps with the Egg in the bag. |
| The hatchling comes at level 1 and asks to join. | The same (§4). |
| Its blank move slots can be filled with random egg moves, and a Pokémon that already knows four moves at level 1 gets at most one. | The same (§5). |
| Each species draws from an egg-move list of its own, which is not the mainline games' list. | EoS's list for EoS's species, the owner's list for newer ones (§5.1). |
| A forgotten egg move can never be relearned. | Not changed here: the Guild Grounds' relearner already sells egg moves (§5.4). |
| A baby can hatch with its egg item, which helps only that Pokémon, and only while it is a baby. A female of a species with both genders never hatches with one. | The same (§6). |
| Legendary Pokémon cannot come from an Egg (Kecleon probably not either). | The same (§3.2). |

**The sources**, all supplied or pointed to by the owner on 2026-12-13:

- Stargleam's *Recruitment Guide (DS)* on GameFAQs, version 2.03, its
  "Methods of Obtaining Pokémon Eggs" section: the mission and café
  sources, the floor rule, the gender rule, the café species list.
- ShinxHijinx's PMD spreadsheet (the one Stargleam links), tab "[EoX]
  Eggs/Egg Moves": hatch time, level 1, the egg-move slot rule, the
  no-relearn rule, the female rule for egg items, the 15 egg items, and
  **each EoS species' egg-move list** (Gen 1 to 4; species with no egg
  moves are left off it). Tab "[EoS] Spinda's Café": the drink event
  chances and the café species list again.
- **The owner's egg-move list** ("Egg Moves For <species>", pasted
  2026-12-13): a list for Gen 1 to 8, Alolan forms included. It is a
  mainline-style list (Gen 7 and 8 moves such as Life Dew), not EoS's,
  so it is the source for species **newer than EoS** only (§5.1).
- Bulbapedia's Chansey Day Care page, read from search excerpts (it is
  behind a challenge for automated clients): "???" rewards, one Egg at a
  time, level 1 with egg moves, species and gender fixed when the mission
  is completed.

These guides are their authors' writing, so the repository does not carry
them (`docs/faq/README.md`). EG-1 saves the two egg-move sources under
`docs/faq/` (gitignored), adds their rows to that README, and commits only
the generated table (§5.1). The owner's list reaches EG-1 through its
ticket brief, which must quote the owner's 2026-12-13 answer.

**No source gives** the chance that a baby brings its egg item (§12 Q2),
which notices EoS lets carry "???", or how often a Pokémon with four
level-1 moves gets its one egg move. A search on 2026-12-13 found none.

## §2 How an egg hatches (the owner's rule)

An Egg hatches when **both** of these hold:

1. **The day has rolled over.** `gameDayKey(now) > receivedDay`, where
   `receivedDay` is the game day the Egg arrived on (`gameDayKey`,
   pmd-contracts `game-day.ts`: New York, 02:00). It does not need 24
   hours (owner): an Egg won at 01:30 has its roll at 02:00.
2. **It has been walked 250 steps** (`BALANCE.eggs.hatchSteps`, the owner's
   number) in a dungeon while it was in the bag.

### 2.1 The clock

- **The server's instant.** `receivedDay` and the roll check read
  `ServerClock.now()`, and only while `ServerClock.trusted()` is true, so
  changing the device's date does nothing. An Egg received while the clock
  is untrusted stores `receivedDay: null` and is stamped at the first
  trusted read, and the egg row says "Waiting to hear the time" until then.
- **The register checks it too** (decided). For a signed-in player a
  hatchling is a new Pokémon, and every new Pokémon is minted by the Guild
  Register (doc 28). EG-2 adds a register origin `egg`, whose mint api-time
  checks: this account claimed the notice, the notice carries an Egg by the
  shared rule (§3.1), the mint's game day is later than the claim's, and
  this Egg has not hatched before. A guest has no register, so a guest's
  Egg is checked on the client only, like every guest acquisition.

### 2.2 The steps

- **A step** is the leader landing on the next tile by walking
  (`DungeonPlayer.onStepLanded`). A warp, a knockback, a Teleport and a
  turn spent standing do not count. Every dungeon counts: story, daily,
  rescue, the Pit and the Dojo's floors.
- **Only with the Egg in the bag.** An Egg left with Kangaskhan keeps its
  count but gains no steps. The town, homes and camps count nothing.
- **Your own steps.** In a party each player's Egg counts that player's own
  leader. The count lives on the player's own client and is written to
  the Egg's record when the floor changes and when the run ends, like the
  run's other bag state.
- **Not checked by the server** (decided). Steps happen inside the P2P
  dungeon loop, which api-time never sees, so the register checks the day
  roll and leaves steps to the client, like every other in-dungeon event.

### 2.3 When it hatches

- **In town, never mid-dungeon** (decided). An Egg that meets both rules
  inside a dungeon finishes the run as an Egg. Back in town, one toast
  says "Your Egg is moving! It's about to hatch." and the Egg's row (in
  the bag, or at Kangaskhan's) gets **Hatch**. No dialog opens by itself.
  EoS's hatchling also waits for you in town.
- **A full roster.** At the register's cap (`rosterCap`, 1000) the Egg does
  not hatch. It says why and waits. An Egg is never lost to this.

### 2.4 A faint (owner question Q1)

The collapse cut (`applyCollapseItemLoss`, `expedition-settlement.ts`)
keeps `floor(qty × (1 − collapseItemLossPct))` of each row: half of one,
rounded down, is none. Under today's rule a carried Egg is **always lost**
when the team collapses unrescued. EoS has no case for it, because its
Eggs never leave the Day Care.

| | **A. Kept** (recommended) | B. Lost, like any item |
|---|---|---|
| Rule | On a collapse the Egg goes to Kangaskhan's storage with its steps and day kept | The cut takes it, as it takes a lone Apple |
| Player reads | "Your Egg was sent back to Kangaskhan." | "Lost: Egg" with the other lost items |
| Why | An Egg is one of a kind, at most one is held, and a new one waits on a lucky "???" notice | Carrying it is the risk the steps rule asks for |

A rescue keeps the whole bag, the Egg included, either way.

## §3 Where eggs come from

### 3.1 The notice

- **A daily board notice's "???" reward** (EoS's mission reward). Chosen by
  the notice's id, in a pure `boardEgg(mission)` in pmd-contracts (EG-1),
  shaped like `boardTreasure` (`board-treasure.ts`): a hash of
  `board-egg:<mission id>` against `BALANCE.eggs.boardChance`. It lives in
  pmd-contracts because api-time re-runs it (§2.1). Every player sees the
  same notice carry the same "???", and the grant id is fixed
  (`mission:<id>:egg`), so a second turn-in cannot pay twice.
- **Any rating** (decided). The first plan limited eggs to 5★ notices, but
  no source limits EoS's "???" to a rank, so this plan does not.
- **The chance** (decided, tunable): `boardChance: 0.05`, a placeholder for
  the owner to tune like any `BALANCE` number.
- **Daily notices only.** Story jobs and player rescues keep their own
  rewards.
- **One "???" per notice.** EX-3 also plans the type Dusts for the "???"
  slot (doc 88 §5). When `boardEgg` picks a notice, its "???" is the Egg,
  and EX-3's Dust rule reads the others. `boardTreasure` is a separate extra.
- **What the board says.** "???" in the reward column, with the accessible
  name "Mystery reward". The turn-in receipt says, in words: "You received
  an Egg! Carry it through a dungeon to help it hatch."

### 3.2 The species

- **From the mission's floor** (EoS). The candidates are the species on the
  spawn table of the notice's `dungeonId` at its `targetFloor`
  (`DungeonSpawnTablesService`), each walked back to its **base form**
  (`eggMoveBaseSpecies`: a Pikachu floor gives Pichu, a Golbat floor gives
  Zubat). Whether the dungeon lets you recruit does not matter.
- **Left out:** legendaries and mythicals (`isLegendarySpecies`; the spawn
  tables already leave them out), and Kecleon (EoS recruits it in its own
  way). A **species newer than EoS** (National Dex past 493, or a regional
  form) is a candidate only when it has at least one egg move in the
  owner's list (§5.1), which is the owner's rule.
- **Which one:** uniform over the candidates, drawn from the notice's id
  (`hash32(hashString('egg-species:' + missionId))`), never the gameplay
  RNG stream. Every player on that notice gets the same species, as every
  EoS player who took that job would.
- **Fixed at turn-in** (EoS: "when the mission is completed") and written to
  the Egg's record (§8), so a later spawn-table change does not touch an
  Egg already held.
- **A floor with no candidate** (decided): that notice carries no Egg.
  `boardEgg` alone cannot see the tables, so the board asks
  `eggSpeciesFor(mission)` too before showing an Egg's "???".

### 3.3 The gender

Odd `targetFloor` gives a male and even gives a female, where the species
has both. A species with one gender, or none, keeps its own.

### 3.4 One Egg at a time

- A player holds at most one waiting Egg (EoS), in the bag or with
  Kangaskhan.
- **A second Egg** (decided). A player holding an Egg sees an Egg notice's
  reward as "???" with the note "You can carry only one Egg." Turning it
  in pays its money and rank points and no Egg. The board is honest about
  it before the job is taken rather than after.
- **Co-op.** Each player turns a notice in for themselves, so each one who
  holds no Egg gets their own.

### 3.5 Not in this plan

- **Spinda's Café drinks.** EoS's café Eggs need a Juice Bar (make a drink
  from an item, a small chance of an "event": a recruit, a dungeon or an
  Egg). Our café is doc 45's cooking game and has none. If the owner wants a
  Juice Bar, its Egg list is the source's café list, and that is a ticket
  of its own.
- Eggs from raids, the Colosseum, story scenes or the market.

## §4 What hatches

- **The species and gender fixed at turn-in** (§3.2, §3.3).
- **Level 1** (EoS) (decided). `BALANCE.eggs.hatchLevel: 1`, not
  `BALANCE.starterLevel`: a hatch is not a new save's start. The first plan
  hatched at level 5, but the owner's answer asks for EoS, and EoS's
  hatchlings start at level 1.
- **Moves:** its level-1 moves (`pmdLevelUpMoves`, EoS's learnset), then
  egg moves in the empty slots (§5).
- **Coat:** the game's existing rule for a new recruit, seeded from the
  Egg's id with `mixSeed`. No shiny roll of its own.
- **How it joins:** the roster, not the party. For a signed-in player
  through the register's `egg` mint (§2.1). For a guest, the local add a
  guest's recruit uses. The unlock ledger records it like any new Pokémon.
- **The hatch dialog:** the Egg wobbles and cracks (a still frame under
  reduced motion), then the Pokémon's portrait (`loadSpeciesPortraitUrl`),
  its name and gender in words, a line naming each egg move and, with an
  item, "It came with a Thundershard. It helps only this Pichu." One
  button, `libGameBtn`, inside `PmdDialogFrameComponent`; keyboard, pad and
  touch alike; text in `public/i18n` (en, es, ja).

## §5 Egg moves

### 5.1 The list

- **One table, `EGG_MOVE_POOL`** (EG-1), generated by
  `scripts/generate-egg-move-data.ts` into a committed
  `egg-moves.generated.ts`, from two sources saved under `docs/faq/`:
  - **EoS species (National Dex 1 to 493): ShinxHijinx's EoS list** (§1).
    It is what EoS hatches with, and it differs from the mainline list
    (EoS Pichu can hatch with Volt Tackle; Gen 8's Pichu list has
    Electric Terrain instead).
  - **Newer species and regional forms: the owner's list** (§1).
  - The generator spells names the game's way (GrassWhistle → Grass
    Whistle, Faint Attack → Feint Attack, Hi Jump Kick → High Jump Kick)
    and fails on a name it cannot match to the move data, so a typo never
    becomes a silent gap.
- **`eggMovesFor` reads it** (decided). Today it reads the mainline dex, and
  its comment says EoS has no egg moves, which the sources show is wrong.
  One list serves the hatch and the relearner's egg page, so the two cannot
  disagree. It keeps its two rules: the base form's list (`eggMoveBaseSpecies`)
  and only moves the engine implements (`filterImplementedMoves`). A species
  on neither source has no egg moves.

### 5.2 How many

- **Every empty slot** is filled with a different random egg move
  (decided: the sources say the slots "can" be filled, and give no chance).
  A Pichu knowing Thunder Shock and Charm at level 1 hatches with two egg
  moves.
- **Four level-1 moves:** one egg move takes the last slot (decided; the
  sources cap it at one and say no more).
- **Drawn from the Egg's id** with `mixSeed(seed, EGG_MOVE_DRAW)`, never the
  gameplay stream. Picked at the hatch, then stored in the roster entry's
  `moves`. The server mirrors moves and never authors them
  (`RegisterMirrorSchema`), so the pick stays client-side.
- **The flag.** With `BALANCE.eggMovesEnabled` false, the hatchling knows
  only its level-1 moves, the same switch as the relearner's egg page.

### 5.3 The starters

EoS gives each gender- or partner-locked starter a preset egg move (the
sheet lists Vulpix: Faint Attack, Meowth: Hypnosis, Eevee: Flail and eight
more). That is a starter rule, not a hatch rule, and this plan does not
touch the starter. It is in §13 as a separate item.

### 5.4 Relearning

EoS never gives back a forgotten egg move. The game's Guild Grounds
relearner sells them (`eggMoveCost`, doc 30 §1.5), an existing feature this
plan does not change. §13 lists the difference for the owner.

## §6 The egg item

- **Who can bring one:** the 15 babies with an egg item in the source table
  (Pichu, Cleffa, Igglybuff, Togepi, Tyrogue, Smoochum, Elekid, Magby,
  Azurill, Wynaut, Bonsly, Mime Jr., Happiny, Riolu, Mantyke; checked
  against `eos-exclusive-items.generated.ts`, ROM ids 456 to 470).
  **Never a female of a species with both genders** (EoS). So a female
  Pichu never brings a Thundershard. Smoochum and Happiny, female-only,
  can.
- **The chance:** owner question Q2.
- **How it travels** (decided). An ordinary stack in the bag or storage
  (`thundershard`, qty 1), so every item site EX-1 builds for the
  `exclusive` category handles it unchanged. The **binding** lives in the
  Egg's record after the hatch: `{ rosterId, itemId }`.
- **Who it helps.** EX-1's bag hook adds one test for group `egg`: the item
  helps a team member only when a record binds that item to that member's
  roster id **and** the member's species is in the item's `appliesTo`
  (the baby only, so it stops helping when the Pokémon evolves, as in EoS).
  A Pichu recruited in a dungeon is not helped by a hatched Pichu's
  Thundershard. The item stays a valid input for Croagunk's any-five swap
  (EX-2).
- **Released or traded away.** The binding names a roster id the save no
  longer has, so it helps nobody. Exclusive items stay off the market
  (doc 88 §9 Q5).
- **Co-op.** EX-1's party name set carries an egg item with its roster id,
  `{ item, rosterId }`, through a `parse*` validator, so a guest's hatched
  Pichu is helped on the host's simulation and nobody else's Pichu is.
- **Effects.** Five have effect kinds the engine already has (`maxHpBoost`
  for Elekid, Magby, Azurill and Bonsly; `ppSaver` for Pichu) and can be
  built with EX-1. Five use `boxDropUp` (Cleffa, Igglybuff, Wynaut,
  Happiny, Riolu) and wait on EX-4. Three use `typeMatchupUp` (Tyrogue,
  Smoochum, Mime Jr.), one `thrownBounce` (Togepi) and one `regenScale`
  (Mantyke), which wait on EX-6. Each lowers `EXCLUSIVE_ITEMS_NOT_BUILT`
  as it lands.

## §7 The Marine Cache (doc 88 §11.2)

**No change** (decided). It stays an any-five swap. Phione is mythical, so
§3.2 leaves it out of every Egg, and Serebii's "held by hatched Phione" has
nothing to apply to.

## §8 The save and the contracts

**A save-schema version bump will be required.** Nothing is written here;
EG-3 writes it.

- **In the bag, an item `egg`** (one bag slot, qty 1, cannot be sold,
  traded, sent by Post Vault or listed). It can be deposited with
  Kangaskhan and taken back.
- **Its details, one `eggs` record on `pmdTownRecords`**, read through a
  tolerant `eggRecordOf`:

  | Field | Meaning |
  |---|---|
  | `id` | the grant id, `mission:<id>:egg` |
  | `species`, `gender`, `floor` | fixed at turn-in (§3) |
  | `receivedDay` | the game day it arrived, or null until the clock is trusted |
  | `steps` | dungeon steps walked in the bag, up to `hatchSteps` |
  | `state` | `waiting` or `hatched` |
  | `rosterId`, `itemId`, `hatchedAt` | written at the hatch; `itemId` null without an item |

  A hatched record without an item is dropped once its roster entry has
  landed. One with an item is kept, as the binding (§6). The bag's `egg`
  stack and the waiting record must agree; `eggRecordOf` treats a waiting
  record with no `egg` item anywhere as lost (the collapse, under Q1's B)
  and an `egg` item with no record as nothing.
- **Why there.** `pmdTownRecords` already syncs (`townRecords`, declared
  `z.unknown()` in pmd-contracts), so Eggs travel with a cloud save with no
  change to the save's contract. A new top-level property moves the
  schema's hash, so it needs a version bump with one identity strategy and
  `pnpm run generate:save-schema-fixture`. No new collection: RxDB's free
  tier caps open collections at 13, the game opens 15, and doc 74 is
  folding them down.
- **pmd-contracts** (EG-1): `boardEgg`, the hatch rule both sides read
  (`hatchSteps` is the app's; the day rule is shared), and `egg` in
  `RegisterOriginSchema`. api-time's register then needs the new origin
  (EG-2).

## §9 What the player sees

- **The bag row:** "Egg", with its state in words: "Walked 120 of 250
  steps", "Waiting for tomorrow", "Waiting to hear the time", "Ready to
  hatch!". A bar may sit beside the words, never instead of them.
- **Kangaskhan's counter:** the same row while it is deposited, with
  "Steps only count in your bag."
- **In a dungeon:** nothing per step. One log line when the count reaches
  250 ("Your Egg moved!").
- **The board, the receipt, the toast and the hatch dialog:** §3.1, §3.4,
  §2.3 and §4.
- **A bound egg item's bag row** names its Pokémon ("Pichu's"), beside
  doc 88 §6's "works from the bag" marker.
- **The wiki** gains an Eggs entry: where they come from, the day and the
  250 steps, one at a time, level 1 and egg moves, the egg items.

## §10 Fidelity, in one list

What EoS sets and this plan follows: "???" mission rewards; the species
from the mission floor's base forms; floor parity for gender; no legendary;
one Egg at a time; level 1; random egg moves in the empty slots, at most
one with four level-1 moves; EoS's own egg-move lists; the 15 egg items,
babies only, never a female of a two-gender species.

What the owner set: the hatch rule (a day roll and 250 steps in the bag),
and newer species with egg moves.

What this plan decided where the sources stop: the step's definition, the
hatch waiting for town, no rank limit and a 5% placeholder chance, the
second-Egg note, every empty slot filled, one list for the hatch and the
relearner, the record's shape. Two it leaves to the owner (§12).

## §11 Children

Filed only after the owner approves, all under EX-8 (#6449).

| # | Ticket | Depends on |
|---|---|---|
| EG-1 | Data and contracts: save both egg-move sources under `docs/faq/` (README rows), `scripts/generate-egg-move-data.ts` → `egg-moves.generated.ts`, `eggMovesFor` reads it (fix its comment); pmd-contracts `boardEgg`, the day rule, `egg` in `RegisterOriginSchema` | approval |
| EG-2 | api-time: the register's `egg` mint (claim exists, `boardEgg` true, a later game day than the claim, one per Egg id) | EG-1 |
| EG-3 | The save: the `egg` item (no sale, trade or listing), `eggs` on `pmdTownRecords` (version bump, identity strategy, fixture), `eggRecordOf`, an egg service in `features/town`, the narrow token the dungeon reaches it through (dungeon comes before town in `FEATURE_ORDER`) | EG-1 |
| EG-4 | The source: `eggSpeciesFor` (floor table, base forms, the exclusions, the owner's newer-species rule), gender by floor, the board's "???" and one-Egg note, the turn-in grant and receipt, `BALANCE.eggs` | EG-3 |
| EG-5 | The walk: the step count from `onStepLanded` with the Egg in the bag, written at floor change and run end; the collapse rule from Q1; the bag and Kangaskhan rows; the "Your Egg moved!" line | EG-3 |
| EG-6 | The hatch: the due check (trusted day roll and steps), the toast and Hatch action in town, the roster cap, level 1, level-1 moves, egg moves, coat, the item roll (Q2, the female rule), the register mint or a guest's local add, the dialog, i18n, the wiki entry; unit specs (same notice gives the same species, odd and even floors, a device clock moved forward hatches nothing, 249 steps hatch nothing, a deposited Egg gains no steps, a female Pichu never brings a Thundershard, a Pokémon with four level-1 moves gets one egg move) and one e2e journey on a pinned `ServerClock` | EG-2, EG-4, EG-5 |
| EG-7 | The egg items: EX-1's bag hook reads bindings, the co-op `{ item, rosterId }` set, then the 15 rows as their kinds are wired (five with EX-1, five after EX-4, five after EX-6) | EG-6, EX-1 |
| EG-8 | Art: an egg item icon, the wobble and crack frames (EX-7's lane) | in parallel |

## §12 Questions for the owner

| # | Question | Options | Recommended |
|---|---|---|---|
| Q1 | A carried Egg when the team collapses (§2.4) | A. Kept: sent to Kangaskhan with its steps and day. B. Lost, like any item (today's cut takes a lone one) | **A**: one Egg at a time and a rare source make a loss feel like a bug, and the walk is already the cost |
| Q2 | How often a baby brings its egg item (§6). No source gives EoS's chance; a female of a two-gender species never does | Always (when not excluded); a chance (say half) | **Always**: the female rule already halves it for most babies, and an item tied to one Pokémon cannot be had again |

## §13 Open items

- #6449 EG-1 to EG-8 (§11), filed as their own tickets once the owner
  approves this plan and answers §12.
- #6449 EoS's chance for an egg item, the notices EoS lets carry "???", and
  how often a four-move hatchling gets its egg move: if the owner finds a
  source, it replaces the decided reading in §3.1, §5.2 or §12 Q2.
- none (owner's call, outside this plan) EoS gives each locked starter a
  preset egg move (§5.3); the game's starters have none.
- none (owner's call, outside this plan) EoS never relearns an egg move;
  the Guild Grounds relearner sells them (§5.4).
- none (owner's call, outside this plan) A Juice Bar at Spinda's Café would
  bring EoS's second Egg source (§3.5).
- none (EG-2 decides it with api-time's code in hand) Whether api-time's
  board claim record keeps the game day EG-2's check needs, or the egg mint
  records its own, and whether the mint can also check the species against
  the floor's table.
