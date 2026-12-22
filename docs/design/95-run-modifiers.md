# 95. Run modifiers on the Weekly Trial: Hallucination and Trawl first

_Provenance: **a design approved by the owner on 2026-12-21, with the
recommended answer to every question in §7; RM-1 to RM-4 built** (written by
fleet job 10618 on 2026-12-20, epic #85; the decisions recorded by fleet job
10939 on 2026-12-21). The player request is painnodanna's "Run
Modifiers" thread on Discord (2026-12-10): nine "ribbons", each with one
upside and at least one downside, written to go with seeded weekly runs.
the_pelipper_from_pmd added a balance read in the same thread. The owner
answered on 2026-12-19: **one modifier a week on the Weekly Trial (doc 87),
the same for everyone; start with Hallucination and Trawl; a short design
doc first.** The owner also wrote: "Make sure we are consistent with our
mechanics." So each modifier below is checked against the statuses, items,
abilities and seeded-run rules the game already has (§3, §4), and every
place it reuses one of them is named. The code was read at pmd-online
`b8f700b74` on 2026-12-20. This job could not read the Discord thread
itself, only the ticket's summary of it, so each modifier's rules here are
this job's reading of its name and summary. The owner approved them as
written on 2026-12-21 (§7)._

## §0 In one screen

- **Where:** the Weekly Trial only (doc 87 §4.1: 99 floors, the week's
  preset team and kit, solo, unlimited attempts, pinned contents). The Daily
  Descent and every other run carry no modifier.
- **What:** each game week names one modifier beside its preset. Everyone
  playing that week plays it. The gate row, the event panel, the floor
  banner and the result line all name it.
- **Hallucination:** every wild Pokémon looks like another
  Pokémon from its floor until a hit takes HP off it. This is the game's
  **Illusion** ability, applied to every wild body. In return, each floor's
  layout is revealed on arrival, which is the **Luminous Orb**'s effect.
- **Trawl:** on arrival, every item lying on the floor comes to
  the leader, as Explorers of Sky's **Trawl Orb** does. The leader keeps
  **one** of them, and the rest are gone.
- **No co-op work.** The Weekly Trial is solo (doc 87 §4.1). §5 says what
  each modifier would need before it could run in a party.
- **No generator bump, no save schema change, no server change** for the
  first two. The modifier is part of the week's pure definition in
  pmd-contracts, so the server derives it the same way it derives the
  preset (§2).
- **The name "Ribbon" is taken.** Ribbons are held items here (Joy Ribbon,
  Luminous Ribbon, the Sun and Lunar Ribbons, the keepsake Ribbon), so
  players read **"Omen"** (§1.2, decided 2026-12-21).
- **The order:** Trawl from the first modifier week, Hallucination the week
  after, then the two alternate (§1.3, decided 2026-12-21).

## §1 The frame every modifier shares

### §1.1 Rules

1. **One upside, one downside.** This is painnodanna's rule. Each modifier
   states both in one sentence, and the panel shows both.
2. **A run rule, not a status and not an item.** A modifier holds from the
   first floor to the last. It has no badge, no timer, no cure and no
   Wonder Tile interaction, because the statuses' machinery (`STATUS_META`)
   is built for things that start and stop on one body. Where a modifier's
   effect is an existing status, item or ability, the modifier **calls that
   code**. It never writes a second copy (§3, §4).
3. **Everyone sees the same thing.** Anything a modifier picks at random
   comes from its own stream, seeded by the floor's seed and never by the
   gameplay stream. This is the pattern of Illusion's guise and the wild
   movesets. Two players on the same week meet the same floors under the
   same modifier, and `combat-replay.golden.spec.ts` does not move.
4. **Nothing persists.** This is the seeded runs' rule (doc 87 §4.1). A
   modifier changes nothing in the save, and there are no rewards to farm.
   That answers two of the_pelipper_from_pmd's balance notes: Champion as
   "an excuse to farm Exp", and Blood as "a massive benefit you should always
   run with". With no choice and no payout, there is nothing to farm and
   nothing to always pick.
5. **The weekly's fairness rules still hold.** The preset team, the pinned
   contents (doc 87 §7 Q6) and the generator pin are unchanged. On a given
   week, every attempt meets the same floors, the same items and the same
   modifier. So the friends board compares like with like, and later the
   public board does too.

### §1.2 The word players read

"Ribbon" is already in the item registry (`joy_ribbon`, `luminous_ribbon`,
`sun_ribbon`, `lunar_ribbon`, the keepsake `Ribbon`), and
`docs/audit/belly-costs.md` names more (Diet Ribbon, Heal Ribbon). A run rule called a ribbon would read as an item
the team could hold.

- **Decided (owner, 2026-12-21): "Omen".** For example, "This week's omen: Trawl", or
  "Hallucination omen". The word appears nowhere in the English pack or the
  item registry today.
- The alternative was "Twist", which is free in the pack, but the Twist
  Band shares it.
- The code calls it a `SeededModifier`. Player text
  is keyed in en, es and ja (`seeded.modifier.*`), as all player text is.

### §1.3 Where it lives

- **pmd-contracts `seeded-gen.ts`:**
  - `SeededModifierId`, a union that starts as
    `'hallucination' | 'trawl'`.
  - `SEEDED_WEEKLY_MODIFIERS`: the rotation, with the first modifier week
    (`fromWeek`) and the ids in order, `['trawl', 'hallucination']`: Trawl
    on the first week, Hallucination the week after (§7 Q5).
  - `SeededWeek.modifier`, filled by `seededWeekFor`.

  The definition stays pure and shared, so the client (offline) and
  api-time (SR-4's attempts) derive the same week. A week before `fromWeek`
  has no modifier.
- **Rotation:** `(weeks since fromWeek) % length`, append only, as
  `SEEDED_WEEKLY_SCHEDULE` and `RAID_SCHEDULE` are. `fromWeek` is a week
  after the one the change ships in, so a week in progress never gains a
  modifier halfway through. This is the generator pin's deploy rule (doc 87
  §4.3) applied to modifiers.
- **One consequence of the rotation:** the presets cycle every 8 weeks. With
  2 modifiers, a given preset always meets the same modifier. A third
  modifier (3 is coprime with 8) breaks that pairing. The 2-modifier pairing
  is accepted for the first months rather than adding an indexing rule just
  for it.
- **The client** reads `run.modifier` in `seeded-run.ts` and hands it to
  `TurnEngine` and the scene as one value (`seededModifier`), so each
  modifier is a guarded branch at the place its effect already runs (§3.3,
  §4.3).

### §1.4 What the player sees

- **The gate:** the Weekly Trial's row and its event panel name the week's
  omen, with its upside and downside in one line each, beside the preset.
- **The run:** a floor-1 banner line on entering, through the dungeon log
  (`dungeon.log.seeded.modifier.*`), and the omen's name in the ground menu's
  run info.
- **The result:** the share line gains the omen, for example
  `Weekly Trial 2026-W52 · Trawl · B47F · 38:12 · Treecko, Torchic, Mudkip`.
- **Accessibility:** an omen is named in words everywhere. It is never shown
  only as an icon or a color (WCAG 1.4.1).

## §2 How it meets the seeded-run rules

| Doc 87 rule | With a modifier |
|---|---|
| Solo (§4.1) | Unchanged. Neither modifier needs a wire message (§5) |
| Pinned contents on the weekly (§7 Q6) | Unchanged, and it matters for Trawl: every player is offered the same items on each floor, so the pick is a decision, not luck. If the owner settles doc 87's open item the other way (reroll the weekly too), Trawl still works. The offer then differs per attempt |
| Generator pin (§4.3) | Neither modifier changes how a floor is built. Hallucination's guise stream is new, and it goes into `generator-version.ts`'s list of what a bump covers (as the wild movesets are), so a later change to it bumps the version. Adding it needs no bump, because no week before `fromWeek` has the omen |
| Reload resumes from the floor's arrival (§5.1.2) | Each floor's arrival replays, so Trawl's offer comes back the same and the pick is made again. The input log already marks the replay (`r`, §5.3.2) |
| Input log (§5.3.2) | Trawl's pick is a player choice. It goes through `TurnEngine.onPlayerInput` as a `choice` with prompt `trawl`, as `full-bag` and `learn-move` do, so a reviewer sees it. Hallucination adds no command |
| Records (§5.1.2) | Unchanged. The week's best is already per week, and the omen is the same all week |
| Nothing persists (§4.1) | Unchanged. An omen writes nothing |
| Server-held seed and boards (SR-4 to SR-8) | The omen is derived from the week key in pmd-contracts, as the preset is. The attempt routes carry no new field |

## §3 Hallucination

### §3.1 The rule

- **Downside:** every wild Pokémon looks like another Pokémon, drawn evenly
  from its floor's spawn table, its own species included. So a body that
  looks like a Geodude may be a Geodude, or a Pidgey wearing its face. The
  log calls the body by the name it wears. Its types, moves and stats stay
  its own, so a move can land far harder or softer than the face suggests.
  The first move or regular attack that takes HP off it shows it as it is.
- **Upside:** each floor's layout is revealed as the floor begins.

### §3.2 Consistency check

| Piece | Existing mechanic | How Hallucination uses it |
|---|---|---|
| A body drawn and named as another | **Illusion** (`turn-system/illusion.ts`, `EntityStats.illusion`, #6486 part 19). Its description: "drawn as that Pokémon, and the log calls it by that name … types, moves and stats stay its own … the first move or regular attack that takes HP off it ends the illusion" | **Reused as is.** Hallucination gives every wild body an `IllusionGuise`. The spawner already sets one at its three spawn paths. The log (`who`, `log-ref.ts`), the sprite (`drawnSpecies`) and the drop on a hit (`dropIllusion`) need no change |
| Picking the guise | `wildIllusionGuise`: the floor's spawn table, on a stream from the floor seed and the body's id, with no gameplay draw | The same function, widened: it takes a flag that says "any species" instead of "holders of Illusion only", and under Hallucination it keeps the body's own species in the pool (Illusion leaves out holders). Its own salt, so the two streams stay apart |
| A real Zorua or Zoroark | Its own Illusion | Keeps it. A guise already set is not replaced |
| Sprites | The guise is a species on the floor's own table, which the floor already loads | No extra sprite load. This is Illusion's existing property, not a new rule |
| The team's own Pokémon | Illusion never disguises a player's team to that player | Unchanged. Only wild bodies wear a guise |
| Kecleon and the Bazaar keeper | Shopkeepers are spawned apart (`isKecleonShopEnemy`) | **Never disguised.** An attack on a shopkeeper the player took for a wild Pokémon would be a theft fight no one chose, and that cannot be undone |
| Allies' move choice | Ally AI (`ally-move-scoring.ts`) reads the target's real types under Illusion today | Unchanged: allies are not fooled (§7 Q3). The omen is about what the **player** sees, and the tactics the player set still play well |
| The revealed map | **Luminous Orb / Wonder Orb** (`room-effect: 'reveal-map'`, `item-use-handler.ts`): every tile marked explored, and on a darkness floor the floor stays lit | **Reused.** The same store calls (`markExplored(wholeFloorTiles(...))`, `lightFloor`) run as the floor begins. They are moved into a small helper both callers use. A Luminous Orb used on such a floor still works, and it does nothing new |
| Cross-Eyed | Explorers of Sky's condition in which a Pokémon's view of others is scrambled. The owner decided on 2026-09-28 (doc 30 §1.1) that it **stays unbuilt**, because nothing in the game produces it | **Not reopened.** Hallucination adds no `StatusType` and no Cross-Eyed badge. It is Illusion, applied by a run rule. `UNMODELLED_STATUSES` in the wiki stays as it is |

### §3.3 Where it hooks in

- `enemy-spawner.ts`: where a wild body's guise is set today (the three
  `stats.illusion = guise` sites), ask for a Hallucination guise when the
  run's modifier says so and the body has none.
- `turn-engine.ts`: the floor-entry sequence (beside
  `applyFloorEntryPickup`) runs the shared reveal-map helper.
- Nothing in `combat-resolver.ts` changes. The hit that drops a guise
  already exists.

### §3.4 As built (RM-4, fleet job 11055, 2026-12-22)

- **The guise**: `wildIllusionGuise` takes `anySpecies`. A holder of Illusion
  is asked for its own guise first, on Illusion's own stream, so a Zorua
  wears the same face with the omen or without. Every other body, and a
  holder whose floor has nobody else on it, draws from the whole table on the
  omen's salt. `hallucination.spec.ts` pins the draws.
- **The hook**: `SpawnOptions.hallucination`, set by the scene from the run's
  omen. `wildSpawnLook` reads it, so the opening spawn, a Monster House wave
  and every later spawn (reinforcements, trap summons) are all covered. The
  scene builds the Kecleon shopkeeper and his hunters itself, without a
  guise, and the function refuses their ids as well. The Bazaar keeper is
  not a wild spawn.
- **The reveal**: `revealFloorMap` (`reveal-floor-map.ts`), called by the orb
  and by the floor-entry sequence. An arrival prints no line, since the
  floor-1 line already says it. It reveals what the orb does and no more: a
  hidden staircase stays hidden.
- **Spinda**: a Spinda drawn as another species loads that species' sheets
  with no spot seed, and shows its own spots when the guise drops. A species
  drawn as a Spinda wears the stock spots, as an Illusion holder does.
- **The drop's line** always names Illusion. It used to name the body's
  first ability when the body did not hold Illusion ("Its Run Away wore
  off!"), which no body in a guise could show before this omen. That is the
  one change in `combat-resolver.ts`.
- **A body in its own species' guise** still drops it on the first damaging
  hit, with Illusion's line ("Geodude was really Geodude! ..."). The line is
  unchanged (§3.2).

## §4 Trawl

### §4.1 The rule

- **Upside:** as a floor begins, every item lying on it comes to the leader.
  There is no walking for loot, and the player sees the whole floor's items
  before choosing.
- **Downside:** the leader keeps **one** of them, or none. The rest are gone
  for the floor.
- **What counts as "lying on the floor":** every floor tile holding an item
  that nobody has picked up (`TileState.hasItem`), the treasure row's Key
  included, so a player can choose the Key over an item. **Not** counted:
  - the Kecleon stall's wares (they are for sale, not lying about);
  - a sealed chamber's box and the Secret Bazaar's stock (they are behind
    their own door);
  - items buried in walls (they are in the wall, not on the floor);
  - Poké piles (they never go in the bag, so "keep one" means nothing for
    them; they stay where they lie, §7 Q4).
- **Only on arrival.** Items that turn up later on the floor (a foe's drop,
  a broken wall's buried item, a thrown item that lands) behave as they do
  today.

### §4.2 Consistency check

| Piece | Existing mechanic | How Trawl uses it |
|---|---|---|
| The pull itself | Explorers of Sky's **Trawl Orb**. It is not in this game: doc 06 left it out because the item handler's hook "can read one tile's item and write one tile's item" | Trawl adds the operation that was missing: a `DungeonStateManager` method that lists the floor's lying items (by the rules of §4.1) and takes them. It is the same shape as `rerollFloorItems`, which already walks every item tile. Nothing here adds the Trawl Orb **item**. That would be a separate change to the items, and this doc does not propose it |
| The pick | The full-bag prompt (`full-bag`, a `choice` through `onPlayerInput`) and the learn-move prompt | A `trawl` prompt of the same kind. Its list is a `lib-game-menu` over the gathered items, with a "Keep none" row. Its answer goes into the input log (§2) |
| A full bag | The full-bag swap prompt | Picking with a full bag goes to the existing swap prompt. Nothing new |
| Pickup and Honey Gather | Floor-entry abilities (`applyFloorEntryPickup`, `abilityFloorEntryFind`). Pickup takes a floor item | **Trawl runs after them**, in the same floor-entry sequence. A Pickup holder's find is its own, as it is on any floor, and Trawl offers what is left. This matters on real weeks: the `guild-apprentices` preset's Meowth is a Pickup species |
| Monster Houses | Their items lie in the house room, and the house wakes when the room is entered | The items are offered like any others, and the house still wakes when the room is entered, so it stays the danger it is |
| Kecleon theft | Taking wares without paying starts the shopkeeper fight | Never touched, because wares are not counted (§4.1) |
| The pinned contents | The weekly lays the same items for everyone (doc 87 §7 Q6) | The same offer on each floor for every player that week |

### §4.3 Where it hooks in

- `dungeon-state.ts`: the method that lists and takes the lying items.
- `turn-engine.ts`: the floor-entry sequence, after the Pickup and Honey
  Gather steps, asks for the pick and gives the kept item to the bag (or to
  the full-bag prompt).
- The scene: one gathering effect (the items fly to the leader) and the
  prompt. With reduced motion, the items simply vanish and the prompt
  opens.

### §4.4 As built (RM-3, fleet job 11053, 2026-12-21)

- **The operation**: `DungeonStateManager.getLyingItems` / `takeLyingItems`,
  in the floor's scan order. A detour room (`markDetourRoom`) lists nothing.
  That covers the sealed chamber and the Secret Bazaar (§4.1) and also the
  hidden staircase's treasure room, which §4.1 did not name: it is behind its
  own door too, and it lies between two floors rather than being one.
- **The pick**: `TurnEngine.applyTrawl`, right after `applyFloorEntryPickup`.
  `TrawlPickDialogComponent` lists the items as bag rows with "Keep none"
  last, and the bag's item box says what the one under the cursor does. It is
  asked even for a single item, and not at all on a floor with nothing lying
  on it. Escape and B do nothing: taking nothing is a row, so a stray press on
  arrival cannot cost the pick.
- **A full bag**: the kept item is laid at the leader's feet and the full-bag
  prompt asks. A swap leaves the dropped stack there. Leaving it leaves the
  kept item there, to walk back onto. The prompt and the log say "kept" and
  "at your feet" rather than "stepped on" and "stepped over".
- **The input log**: `{ kind: 'choice', prompt: 'trawl', keep }`, the kept
  item's key or null, and then the `full-bag` choice when it was asked. The
  log's token is `T.n` / `T-` in pmd-contracts' `seeded-input-log.ts`. A
  client pinned before it drops the pick and its log still reads. api-time
  has to run the contract with the token before a client that writes it
  plays an omen week (from 2027-W02), or it refuses that log.

## §5 Co-op, for later

The Weekly Trial is solo, so neither modifier needs any sync now. If a
modifier ever runs in a party (doc 87 §6 lists seeded party runs as out of
scope):

- **Hallucination needs nothing on the wire.** Every client builds the same
  guise from the same seed, id and table. That is exactly how a wild
  Zoroark's Illusion already works in a party, and the drop on a hit
  already replicates (`applyReplicatedHit`).
- **Trawl needs the host.** Floor items and pickups are host-authoritative
  (doc 55). A party Trawl would need a "floor trawled, kept X" message, and
  a rule for whose pick counts (the leader's, or one item per player). That
  is a design of its own, and the owner said on 2026-12-10 that multiplayer
  is the hard part. It is not part of this doc.

## §6 The other seven, for the record

Not designed here. Each one names the mechanic a later doc would check it
against first:

- **Blood:** the Kecleon stall's stock and prices (`dungeonShopStock`) and
  HP as payment. It touches shops, which is why it was not picked first.
- **Time:** a turn timer like the floor's wind (`BALANCE` wind turns) and
  KO penalties.
- **Battle, Champion, Iron, Chaos:** read against `BALANCE`'s EXP, enemy
  level and spawn knobs when they come up.
- **Meteor:** painnodanna based it on the Deoxys floors in Rescue Team. It
  needs its own floor rule, which probably means a generator change.

## §7 Questions for the owner (all answered 2026-12-21)

The owner approved the doc on 2026-12-21 with **the recommended answer to
every question**. The alternatives are kept for the record.

1. **The word.** **Decided: "Omen".** "Ribbon" is taken by held items
   (§1.2). The alternative was "Twist".
2. **Hallucination's upside.** **Decided: the revealed layout**, which
   reuses the Luminous Orb and gives the player a reason to like the omen.
   The alternative was EXP from damage dealt for the whole team, the Joy
   Ribbon's held effect (`xpFromDamage`) applied to everyone, its levels
   lasting only for the run.
3. **Are allies fooled too?** **Decided: no.** The omen is about what the
   player sees, and ally tactics keep working. The alternative was ally AI
   scoring moves against the guise's types, a change in
   `ally-move-scoring.ts`.
4. **Trawl's Poké piles.** **Decided: they stay on the floor**, since they
   are not bag items. The alternative was gathering them and paying them out
   in full, outside the one pick.
5. **Which comes first.** **Decided: Trawl first**, as the bigger change to
   how a floor plays and the one that builds the floor-items operation the
   Trawl Orb also lacked. Hallucination plays the following week, and the
   two alternate from there (§1.3). The alternative was both rotating from
   the same `fromWeek` with no order between them.

## §8 Tickets

Approved with the doc on 2026-12-21. Proposed by fleet job 10939 in its
final message as fleet tickets keyed `rm-1` to `rm-4`; they have no ids
yet (Open items).

| # | Ticket | Where | After |
|---|---|---|---|
| RM-1 | `SeededModifierId`, `SEEDED_WEEKLY_MODIFIERS` with its `fromWeek`, `SeededWeek.modifier`, golden vectors | pmd-contracts `seeded-gen.ts` | — |
| RM-2 | The client frame: `run.modifier` to the engine and the scene, the gate row and event panel, the floor banner, the ground menu's run info, the share line, keys in en, es and ja | `features/dungeon`, `features/town` | RM-1 |
| RM-3 | Trawl: the floor-items operation, the floor-entry pick, the `trawl` input-log choice, the gathering effect | `features/dungeon` | RM-2 |
| RM-4 | Hallucination: the widened guise function and its salt, the spawner hook, the shared reveal-map helper, the generator-version note | `features/dungeon` | RM-2 |

## Open items

- none (proposed by fleet job 10939 on 2026-12-21 as fleet tickets `rm-1`
  to `rm-4`, ids not known here) done: the build of §8, RM-1 to RM-4.
- none (the pmd-shared half of RM-3, fleet job 11053): the `libs/pmd-shared`
  pin to the commit with the `T` token. Until it moves, the Trawl pick
  reaches the recorder and is dropped (§4.4).
