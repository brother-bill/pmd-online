# 98. Live type changes: what Double Shock would open up

_Provenance: **a feasibility answer, waiting on the owner's decision in §6;
nothing built** (fleet job 11094, 2026-12-22, part of #7114; #7403 is the
same request). The owner asked on 2026-12-21: "we should investigate how
feasible this feature is. are there other moves/types that can be lost if we
create this ability? or is it a one off?" The code was read and measured at
pmd-online `e491c950f`. The rules in §5 are this job's proposals._

## §0 In one screen

- **Not a one-off.** Two moves players already have promise a type loss that
  never happens: Double Shock and **Roost**. Four more withheld moves (Soak,
  Magic Powder, Forest's Curse, Trick-or-Treat) need exactly the same thing.
- **Feasible, and cheaper than the ticket assumed.** Those six can be
  **statuses**, and statuses already reach every co-op player. No new co-op
  field.
- **One real obstacle:** the damage calculator takes types from the species,
  not from the live body. A 12-line prototype removed it (§3).
- **Recommended:** build the six as one piece of work (§6, option A).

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
| AI Brooch (exclusive item, Conversion 2's effect) | Porygon line | yes, second group |
| Protean, Libero | nobody: hidden abilities only, which this game never gives (owner, 2026-12-06) | no |
| Mimicry | nobody in game (Galarian Stunfisk) | no |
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
  same-type bonus, a typeless body is hit neutrally by everything, a third
  type counts, and Soak on a Trevenant makes it weak to Electric.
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

## §5 Proposed rules

| Question | Proposal |
|---|---|
| A body with no type left | No same-type bonus, every hit neutral, no type immunity |
| Double Shock on a non-Electric user | Fails, as in the main series. The AI does not pick it |
| How long | Double Shock: the rest of the floor. Roost: until the user's next turn. The other four: Gastro Acid's 6 to 8 turns |
| Cures | A Heal Seed or Wonder Tile lifts the four a foe lays, not Double Shock's own price |
| Pure Flying user of Roost | Becomes Normal, as in the main series since generation 5 |
| Ground moves, terrain, weather chip, status immunities | Follow the live type. A status already held stays |
| Crossing water, lava, chasms and walls | Stays the species' own, so a Ghost turned Water inside a wall, or a Flying type over a chasm, is never stranded |
| Mega Evolution, evolution, a forme change | The status stays, applied to the new types |

Source limits: Bulbapedia refused this job's requests. The Double Shock rule
is the one `audit-move-mechanics.reference.ts` already cites. Roost's
Explorers of Sky behavior could not be confirmed (a Rescue Team DX guide says
the type loss lasts until the next turn), so the build must check it first.

## §6 The decision

- **A (recommended): the first group, six moves.** Double Shock and Roost do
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
Change, AI Brooch) is worth its own ticket after A. It is about as big again,
because of the new co-op value, for about ten species.

A cost of A to know about: 30 species met in game learn Soak, so wild Water
types would start using it on the team.

## Open items

- #7114 the decision in §6, then the first group's build.
- none (proposed by fleet job 11094, no id yet): the second group (§1, §2).
- none (proposed by fleet job 11094, no id yet): Castform's Forecast through
  the forme system (§1).
- none (proposed by fleet job 11094, no id yet): the Colosseum's Tera Shard
  never changes a damage roll (§4).
- none (proposed by fleet job 11094, no id yet): the five ability-swap moves,
  withheld for a reason that no longer holds (§4).
