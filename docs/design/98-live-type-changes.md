# 98. Live type changes: what Double Shock would open up

_Provenance: **approved by the owner on 2026-12-22 (§6, option A: all six
moves) and built the same day** (part of #7114; #7403 is the same request).
The owner asked on 2026-12-21: "we should investigate how feasible this
feature is. are there other moves/types that can be lost if we create this
ability? or is it a one off?" §1 to §4 are that answer, read and measured at
pmd-online `e491c950f` before the build, so their "today" is the day before
it. §5 is what was built; its rules are the job's, under the owner's "as doc
98 recommends"._

## §0 In one screen

- **Not a one-off.** Two moves players already have promise a type loss that
  never happens: Double Shock and **Roost**. Four more withheld moves (Soak,
  Magic Powder, Forest's Curse, Trick-or-Treat) need exactly the same thing.
- **Feasible, and cheaper than the ticket assumed.** Those six can be
  **statuses**, and statuses already reach every co-op player. No new co-op
  field.
- **One real obstacle:** the damage calculator takes types from the species,
  not from the live body. A 12-line prototype removed it (§3).
- **Built:** those six, as one piece of work (§5, §6).

## §1 Every move and ability that changes a type

"Learners" are species met in game (spawn tables, starters, partners) that
learn the move by level.

### Moves

| Move | What it does to a type | Today | Learners | Could switch on |
|---|---|---|---|---|
| Double Shock | user loses Electric | in game, **type loss missing** | 1 (Pawmot) | yes, first group |
| Roost | user loses Flying until its next turn | in game and sold as a TM, **type loss missing, though its description promises it** | 32, and 9 by egg | yes, first group |
| Soak | target becomes pure Water | withheld | 30 | yes, first group |
| Magic Powder | target becomes pure Psychic | withheld | 1 (Hatterene) | yes, first group |
| Forest's Curse | target gains Grass | withheld | 2 (Phantump, Trevenant) | yes, first group |
| Trick-or-Treat | target gains Ghost | withheld | 2 (Pumpkaboo, Gourgeist) | yes, first group |
| Conversion | user takes the type of one of its moves | withheld | 3 (Porygon line) | yes, second group |
| Conversion 2 | user takes a type that resists each hit | withheld | 3 (Porygon line) | yes, second group |
| Camouflage | user takes the terrain's type | withheld | 2 (Kecleon, Mothim) | yes, second group |
| Reflect Type | user copies the target's types | withheld | 3 (Tentacruel, Gengar, Latias) | yes, second group |
| Burn Up | user loses Fire | not in the game's dex (unobtainable) | 0 | no: nobody could learn it |
| Electrify | retypes the target's **moves**, not its body | withheld | 3 | separate: Ion Deluge's rule for one body |
| Transform | becomes another species | withheld | 1 (Ditto) | no: species, sprite and moves would have to change too |

Moves that only **read** a type (Revelation Dance, Synchronoise, a Ghost's
Curse) would follow the live type once §3 is done.

### Abilities and items

| Ability or item | Holders in game | Could switch on |
|---|---|---|
| Color Change (takes the type of the hit) | Kecleon, whose only ability it is | yes, second group |
| Forecast (type follows the weather) | Castform, whose only ability it is | yes, **without this feature**: its weather forms are species of their own, and the forme system (Schooling, Relic Song) already carries a forme to the damage roll and the party. Whether the art exists was not checked |
| AI Brooch (exclusive item, Conversion 2's effect) | Porygon line | yes, second group. Built on its own the same day (doc 88 §8 EX-6g) |
| Protean, Libero | nobody: hidden abilities only, which this game never gives (owner, 2026-12-06) | no |
| Mimicry | Galarian Stunfisk, whose only ability it is (wild since doc 109) | not built: it follows the terrain, which only a solo floor has |
| Multitype, RKS System | nobody in game (Arceus, Silvally), and no plates or memories | no |
| Imposter | nobody: Ditto's hidden ability | no |

### Terastallization

A dungeon has none, so Tera Blast stays a Normal move and Tera Starstorm
needs nothing. The Colosseum's **Tera Shard** is affected, though: see §4.

## §2 Co-op data

A type change has to reach the floor host (which resolves every strike) and
every teammate's screen. How much that costs depends on whether the new type
is fixed by the move:

- **First group: no new field.** Each move always gives the same change, so
  it is one new status each (as Gastro Acid and Smack Down's Grounded are).
  Statuses already travel on the combat sheet (`statuses`), in presence
  (`st`), back to the attacker (`PeerSelfEffect.status` and `cured`), on a
  hit's target (`ReplicatedHit.status`) and to every copy of an enemy
  (`enemyEffectSet`). They already draw a badge, and end with the floor. An
  older build drops a status it does not know.
- **Second group: one new value, in five places.** The type is chosen in
  play, so it has to be sent: a short list of types on the sheet, in
  presence, in the self effect, on a hit and on an enemy effect, each held to
  the 18 real types on arrival. `abilityOverride` (#6486) is the pattern for
  the first three. The last two have none yet.

The ticket's plan (three new fields for Double Shock alone) is not needed.

## §3 The obstacle, measured

`pmd-damage.ts` builds both bodies from their species. Handing it live types
today changes nothing: a Thunderbolt at a Pidgeot "turned Normal" still rolls
52 to 66, super effective.

A prototype that lays the live types on the calculator's body, and again on
the copy it makes of it, took 12 lines. It was reverted after measuring:

- The same Thunderbolt rolls 37 to 47, neutral. Losing a type removes the
  same-type bonus, a typeless body is hit neutrally by everything, and Soak on
  a Trevenant makes it weak to Electric.
- The prototype got a **third type** wrong: the calculator only ever rolls a
  body's first two, so dividing its factor back out of all three made a hit
  weaker than it should be. The build divides out the first two alone.
- **No existing hit changed**: 381,840 sampled strikes, given each body's own
  types, came out identical. (Another 14,723 were left out: moves the
  calculator will not price without a real strike's context.)
- All 4,150 `turn-system` tests, the move-data tests and the co-op
  determinism golden passed unchanged.

The other rules (enemy AI, status immunities, weather chip, Ground traps, IQ
skills) already read the live body: 33 lines in 14 files.

## §4 What else it touches

- **The Colosseum's Tera Shard does not do its job today.** It sets its
  side's type, and the damage roll ignores that, so "turns the one type that
  best resists the other side's moves" never lowers a hit. With the prototype
  its bouts change, and only those: every sampled bout without the shard
  replayed identically. Fixing it moves the sim fingerprint, so the bout bank
  has to be regenerated. The first group can leave the Colosseum as it is, by
  passing only status-made types to the calculator.
- **Ability-swap moves** (Skill Swap, Role Play, Entrainment, Simple Beam,
  Doodle) are withheld because "a body's ability is not on the co-op wire".
  Since #6486 it is. That is a separate piece of work.

## §5 As built

**Behavior (decided, 2026-12-22).**

| Question | Rule |
|---|---|
| A body with no type left | No same-type bonus, every hit neutral, no type immunity |
| Double Shock on a user with no Electric | Fails before it aims, as in the main series. No AI picks it then |
| When Double Shock is paid for | When it lands damage. A miss, or nobody there, costs no type |
| How long | Double Shock: the rest of the floor. Roost: until the user's next turn. The other four: 6 to 8 turns, Gastro Acid's (`BALANCE.typeChangeTurns`), halved on a boss |
| Cures | A Heal Seed, a Wonder Tile or a team cure lifts the four laid on a target. Double Shock's and Roost's are the user's own doing, so no cure touches them, and Guts and Hex do not read them (`StatusMeta.ownPrice`) |
| Roost at full HP, or on a user that does not fly | Heals or fails as before, and no type changes |
| A pure Flying user of Roost | Normal meanwhile, as in the main series since generation 5 |
| A change that would change nothing | Fails (Soak on a pure Water type, Forest's Curse on a Grass type) |
| Two at once | Soak and Magic Powder replace every other one. Forest's Curse and Trick-or-Treat replace each other, and add to a Soaked body |
| Arceus, Silvally | Soak and Magic Powder fail: their type is their ability's |
| Ground moves, ground traps, terrain, weather chip, status immunities | Follow the live type. A status already held stays |
| Crossing water, lava, chasms and walls | The species' own, so nobody is ever stranded |
| Mega Evolution, evolution, a forme change | The status stays, applied to the new types |
| Beside AI Brooch's type (doc 88 §8 EX-6g) | The latest change wins. A state laid after the hit applies on top of the item's type (a Soak: Water) until it ends, and then the item's type is back. A hit after the state gives the item's type and takes every type state off, Double Shock's and Roost's included. A holder that is purely that type already is left as it is |
| When a boss, a wild Pokémon or a partner casts one of the four | Only when it makes one of the caster's own moves hit harder. A Soak from a body with no Electric or Grass move is never cast |

**How.**

- `turn-system/live-types.ts` is the one place. `liveTypes(body)` reads the
  species' types and the body's statuses together, and every type rule asks
  it. No state writes to `EntityStats.types`, so nothing has to be put back:
  a new floor starts without the statuses, and so with the types. AI Brooch
  does write it, and keeps the types it replaced (`EntityStats.typeShift`);
  `liveTypes` reads its type in the place of the species' own.
- Six statuses: `soaked`, `magicPowdered`, `forestCursed`, `trickOrTreated`,
  `discharged` (Double Shock), `roosting` (Roost).
- The calculator is told a body's types (`attackerRetyped`,
  `defenderRetyped`) only when a state or AI Brooch changed them
  (`retypedContext`), so every other hit is
  computed exactly as before. That also leaves the Tera Shard (§4) alone.
- **Co-op:** no new field (§2). A wild Double Shock user's spent type is sent
  as an enemy effect, because no hit carries what a move did to its own user.
  A player on an older build drops the states it does not know and sees the
  species' own types until it updates; the floor host's resolution decides
  the damage either way.
- **Co-op, beside AI Brooch:** the hit names the item's type
  (`ReplicatedHit.typeShift`), and each copy takes the states off as it takes
  the type (`takeTypeShift`), so this needs no field either.
- `live-types.spec.ts` and `self-ko-moves.spec.ts` pin the rules, and
  `exclusive-type-shift.spec.ts` the two together. The co-op
  golden, the Colosseum fingerprint and its bout bank did not move.

**Sources.** The Double Shock rule is the one
`audit-move-mechanics.reference.ts` cites. Explorers of Sky does take Roost's
Flying type away and put it back: pmdsky-debug names a `roost` flag, the
`original_types` it keeps, and `TryRestoreRoostTyping`. When exactly it puts
them back was not read; "until its next turn" is the main series' rule and
the one the move's description already gave.

## §6 The decision

- **A (chosen, owner 2026-12-22): the first group, six moves.** Double Shock and Roost do
  what they say, and Soak, Magic Powder, Forest's Curse and Trick-or-Treat
  join the game. One damage change, six statuses, one shared "live types"
  function, their lines in three languages and specs. No co-op protocol
  change, no save change. Estimated at 25 to 30 files.
- **B: only Double Shock and Roost.** The same damage change, two statuses.
  It saves little: the shared part is most of the work.
- **C: neither.** Double Shock stays plain damage and is recorded so in doc
  83 §3.16. Its description and Roost's then have to stop promising a type
  loss.

The second group (Conversion, Conversion 2, Camouflage, Reflect Type, Color
Change; AI Brooch is built, doc 88 §8 EX-6g) is worth its own ticket after A. It is about as big again,
because of the new co-op value, for about ten species.

A cost of A to know about: 30 species met in game learn Soak, so some wild
Water types now carry it, in place of whichever older move it pushed out.
They cast it only with an Electric or Grass move of their own to follow it.

## Open items

- #7114 done: the first group, all six moves (§5).
- none (proposed by fleet job 11094, no id yet): the second group (§1, §2),
  less AI Brooch, which doc 88 §8 EX-6g built. Its one type already travels
  (`typeShift`, `ty`), which is most of what Color Change needs (doc 88
  §11.4).
- none (proposed by fleet job 11094, no id yet): Castform's Forecast through
  the forme system (§1).
- none (proposed by fleet job 11094, no id yet): the Colosseum's Tera Shard
  never changes a damage roll (§4).
- none (proposed by fleet job 11094, no id yet): the five ability-swap moves,
  withheld for a reason that no longer holds (§4).
