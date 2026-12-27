# 16 — Explorers of Sky FAQ Integration Roadmap

_Provenance: **written by the owner** (2026-07-16, `f43fcf3`). Automated jobs have since edited it in place as each part shipped._

Source data: `docs/faq/*.txt` — community FAQs for PMD: Explorers of Sky, data-extracted
from the gen-4 game. Every table stops at **dex #493 (gen 1–4)**; our game supports
**1000+ (gen 9)**, so every hardcoded EoS table needs a **gen-5+ fallback rule**.

Two invariants govern all integration:

1. **Newer-gen support** — EoS tables are reference for gen 1–4 only. Anything
   per-species needs an `@pkmn`/derivation fallback for #494+ (the pattern already
   used for abilities and moves). Type-keyed systems (Gummi affinity, type chart)
   generalize to all mons for free.
2. **Netcode** — classify every system: *static per-mon data* (learnsets, stat
   tables, recruit rates) is deterministic and MP-safe by construction; anything
   that **rolls RNG or mutates contested state** (recruit success, IQ-skill procs,
   generated dungeons) must be **host-authoritative on the shared seed**. Build-time
   generated `.ts` constants only — never parse the `.txt` at runtime (divergence risk).

---

## Per-system analysis

### Learnsets: modern lists, not Explorers of Sky's (owner 2026-12-14, #6785)
- **Source**: each species' modern level-up list, from the newest generation
  whose games teach it anything by level (`levelUpLearnset` in
  `shared/lib/pokemon-data/pmd-learnset.ts`, read from `@pkmn/data`): Scarlet/Violet
  where the species is there, otherwise the newest list it has (Sword/Shield for
  Lopunny, generation 7 for Chatot). Only that generation's rows are read. A form
  whose own learnset teaches nothing by level reads its base species'.
- **Replaced**: the Explorers of Sky table (`pmd-learnset.generated.ts`, from
  `learnset-guide.txt`, 492 species), with its @pkmn fallback for generation 5
  and later. One rule now covers every species, so a gen-4 and a gen-9 Pokémon
  learn by the same games' lists. The table, its generator and its helpers were
  deleted in #6785 part 5. What the switch did to the opening is
  `docs/audit/modern-learnsets.md`.
- **Kept from Explorers of Sky**: the spawn rule, `rollEosMoveset` (a wild
  Pokémon's four slots filled in order, each later move overwriting a random
  slot), which works over any list.
- **Saves**: a move only the old table taught stays on a Pokémon that knows it;
  the relearner offers the modern list only
  (`progression/explorers-moves-kept.spec.ts`).
- **Netcode**: static data, no concern.

### Recruit rates (`recruitment.txt`, ~492 mons) — ⚠ NETCODE BUG in existing code
- **Format**: per-species base % (can be **negative** for evolved forms; legendaries
  fixed 50%), + level bands, Fast-Friend/held-item bonuses, quiz first-recruit ×2.
- **Integration**: `pmd-recruit-data.generated.ts` `{baseRate, doubledRate?, boostable, fixed?, unrecruitable?}`;
  extend `progression/recruitment.ts` with EoS bands + item bonuses via `item-registry` `recruitBonus`.
- **Gen 5+ fallback**: BST/evolution-stage band formula matching the EoS distribution.
- **NETCODE (blocking)**: `turn-engine.tryWildRecruit()` rolls `gameplayRng()` **not
  gated by `isPuppet()`** and there is **no `recruited` protocol event** — recruit
  success is decided per-client off the local RNG stream and mutates roster state
  with no reconciliation. **Fix: host rolls, broadcasts `recruited {species,level,moves,pos,shiny}`,
  puppets apply.** Mirror the `enemyActed`/reinforcement pattern. Resolve leader-KO
  attribution host-side.

### IQ & Gummi (`iq skill.txt`)
- **Gummi → IQ is TYPE-KEYED** — `gain = typeEffectiveness(gummiType, monTypes)` →
  {≤0.25:+1, 0.5:+2, 1:+3, 2:+4, favorite/STAB:+5}, dual-type takes max. **Generalizes
  to all 1000+ mons for free** via the existing PMD type chart + an 18-entry
  gummi-color→type map. Flat sources: Wonder Gummi +15, Nectar +10.
- **IQ skills**: 62 skills, `{name, iqvReq, groups: bitmask, effect}`. Unlock when
  `iqv >= req && mon.group ∈ skill.groups`.
- **IQ groups (A–J)**: **per-species gen-4 table** — do NOT derive from type.
  Gen 5+ needs a derivation (egg-group + type k-NN over the known 493), persisted as
  a static override so it's deterministic across peers.
- **Netcode**: info/economy skills (Map Surveyor, Coin Watcher…) are free; **combat/
  movement skills with % procs (Extra Striker 33%, Sure-Hit, Absolute Mover) must
  resolve host-authoritatively on the seeded RNG.**

### Evolution (`evolution.txt`, ~246 evos)
- **Format**: 6 method tables — Level / Item / IQ / Move / Gender / Registered-mon.
  PMD signatures: trade→**Link Cable**, friendship→**IQ threshold**, Eevee day/night→
  **Sun/Lunar Ribbon**.
- **Integration**: `pmd-evolution.generated.ts` `{from,to,method,param,secondary}`;
  upgrade the Luminous Spring hub dialog to read it.
- **Gen 5+ fallback**: `@pkmn` `species.evos/evoType/evoItem/evoCondition`, mapping
  mainline conventions to EoS analogs.
- **Netcode**: evolution is a deliberate hub action on owned roster — owner-authoritative, low risk.

### Dungeons (`dungeon.txt` + `dungeon-pokemon.txt`, 95 dungeons)
- **`dungeon.txt`**: rich per-floor mechanics — layout archetypes, densities, weather,
  monster-house/shop/hidden-stairs %, trap tables, weighted item tables, boss events.
- **`dungeon-pokemon.txt`**: per-floor spawn tables (species/level/%/xp), story-gated flags.
- **Verdict**: **enrichment + a parallel "hardcoded EoS dungeons" nostalgia track**,
  NOT a replacement — our 104 procedural dungeons already cover all 1000+. Port a
  curated subset into a separate `EOS_DUNGEONS` set emitting the same `SpawnEntry[]`/
  floor-config shape. Hybrid: keep the gen-4 list as a guaranteed core roster, let the
  generator append a type-matched newer-gen tail.
- **Netcode**: build-time static constants; `%`→weight a deterministic transform;
  story-gating (`~after graduation~`) must resolve from **host-authoritative shared
  state**, not local save; per-floor levels via the existing deterministic helpers.

### Level-up stats (`level-up-stats.txt`, 493 mons) — ⚠ balance-breaking, opt-in
- PMD flat per-level tables (HP/Atk/SpA/Def/SpD, **no Speed**, cap L100).
- **NOT a drop-in**: different numeric scale than `@smogon/calc`; PMD used its own
  Atk/Def-difference formula. Adopting it invalidates every `BALANCE` scalar + combat
  golden and needs a PMD-native damage formula. **Treat as a later, opt-in migration**,
  or a parallel display/HP system. Keep the current `@pkmn` formula as gen-5+ fallback.
- **Netcode**: static data (the migration risk is balance, not netcode).

### SOS / Wondermail (`sos.txt`, `wondermail.txt`)
- **No decodable encoding** in these files (example codes + prose only) — exact EoS
  codes are out, and their fields are gen-4-dex-locked.
- **Value**: (a) the **mission-type taxonomy** — escort/bodyguard, treasure/item fetch,
  delivery, the arrest/outlaw family (pursue, thief, monster-house, impostor) — to
  enrich the bulletin board now; (b) the **shareable seed-driven code concept**, a
  natural multiplayer fit (publish a code → any peer regenerates the identical dungeon).
- **Integration**: enrich bulletin missions with the taxonomy; design our **own**
  version-tagged, wide-id (≥11-bit species) code format later.
- **Netcode**: shareable codes require a **pure `(seed, dungeon_id, floor)` generator**
  with versioned RNG so a code reproduces byte-identical dungeons for everyone.
- ✅ **Built 2026-09-21** (the code half; the taxonomy half followed on
  2026-12-22, below).
  `features/dungeon/lib/rescue-code/` is 100 bits — format, `GENERATOR_VERSION`, kind
  (SOS / A-OK / thank-you / mission), dungeon index, floor, 32-bit seed,
  **11-bit** dex, reserved, CRC-16 — rendered as 20 glyphs with no `O/0/I/1`
  in four groups of five. The purity prerequisite is `generator-version.ts`
  plus `floor-purity.spec.ts`, which pins three floors' full fingerprints to
  literals: floors cannot move without the version moving, so a stale code is
  refused by name rather than building the wrong floor. The offline loop
  (`rescue-code.service.ts`) is SOS → accept as a mission whose id IS the
  code → all-clear code back → the frozen run thaws, with no server in it.
  A board SOS hands out its code too (2026-12-06): an all-clear for a run
  that is also on the board first withdraws the board job
  (`RescueCodeService.redeemAokCode`), so nobody claims a team already home.
- ✅ **Built 2026-12-22** (the taxonomy half, #7152). The board's five types
  gained five special jobs, each a `variant` on its base type: bodyguard (an
  escort), treasure hunt (a find-item), and thief, monster house and impostor
  (outlaws). "Pursue" is not a job of its own: the thief is the outlaw that
  runs. Doc 05 §1 has what each stages and what completes it.

---

## Priority tiers

**Tier 0 — netcode correctness (do first):**
- ✅ **RESOLVED by redesign, not the fix above**: recruitment is now
  **owner-authoritative** (see the NETCODE header in `progression/recruitment.ts`) —
  `tryWildRecruit` only runs for the LOCAL player's KO and mutates that client's
  private roster, so no `recruited` protocol event is needed (broadcasting a
  private-roster mutation would be wrong). Puppets never roll: enemy combat is
  host-resolved and replicated, so the local RNG draw can't desync shared state.

**Tier 1 — high value, gen-safe, mostly unblocked:**
- ✅ **Movelist description re-import** (done — 464/465 moves now have PMD text).
- ✅ **Recruit-rate data + EoS formula** (`pmd-recruit-data.generated.ts` +
  `wildRecruitChance` with level bands, held-item mods, Fast Friend IQ; BST/prevo
  fallback for gen 5+).
- ✅ **Gummi → IQ system** (`pokemon-data/pmd-gummi.ts`, type-keyed; in-dungeon
  belly+IQ wired in `item-use-handler.ts`).
- ✅ **Learnsets**: modern lists, the newest generation per species (owner
  2026-12-14, #6785; `levelUpLearnset`, consumed by `entity-stats-factory.ts`
  movesets + `progression/move-learn.ts` level-ups). The Explorers of Sky
  import it replaced is deleted.

**Tier 2 — medium:**
- ✅ **Evolution data table** (`progression/pmd-evolution.generated.ts`; Luminous
  Spring dialog reads it).
- ✅ **IQ skills** — 62/62 (see the WIRED ledger atop `iq-skills.ts`; all
  owner-side resolution, no protocol events). 2026-07-22: Haggler (hub Kecleon
  buy/sell), Deep Breather (floor-entry PP top-up), and Survivalist's belly cap
  joined the wired set. House Avoider IS wired (2026-07-19). 2026-11-18: the
  last five inert skills (Escapist, Collector, Item Master, Item Catcher,
  Nature Gifter) got the closest effect on existing mechanics — doc 30 §1.5
  has each one — so all 62 do something; three of them (Course Checker,
  Exclusive Move-User, Status Checker) were already how the ally AI behaved.
  2026-12-26: a 63rd, Item Gatherer, is this game's own (doc 06 §3.13.1).
- ✅ **Bulletin mission-type variety** (escort / deliver-item / defeat-outlaw on
  the board).

**Tier 3 — large / opt-in:**
- **PMD-native stat + damage system** (balance-breaking migration) — not started.
- ✅ **Shareable Wondermail-style codes** (multiplayer social; our own encoding)
  — done 2026-09-21, see §SOS/Wondermail above.
- ✅ **Mission-type taxonomy** for the bulletin board (bodyguard, treasure
  hunt, thief, monster house, impostor) — done 2026-12-22 (#7152), see
  §SOS/Wondermail above.

## Unified dungeon format (done — the "ideal global format" + A/B blend)

`SpawnEntry` now carries optional `level` (EoS-authentic fixed spawn level; absent →
the per-floor `enemyLevelForFloor` formula) and `floors: [min,max]` (the floor band an
entry spawns on; absent → whole dungeon). Backward-compatible: existing `{species,weight}`
entries behave exactly as before. `buildEnemyPool(floor)` filters by band; the enemy
spawner uses `entry.level ?? rollLevel(options)`.

`generate-spawn-tables.ts` populates it, and hand edits go on top (doc 02 §5.1): the 39 of our 104 dungeons whose names match an
Explorers-of-Sky dungeon get that dungeon's **faithful per-floor bands** (species + level +
%→weight) as the CORE (A), plus a small type-matched **newer-gen tail** (floorless, weight 1)
for gen 5+ coverage (B). Five short ones (Craggy Coast, Tiny Meadow, Deep Dusk Forest, Rock
Path, Side Path) have part of that tail raised to weight 10 to 15 by hand (2026-12-23, doc 02
§5.1), with every Explorers row as it was. The other 65 dungeons stay procedural. Storylines/playthroughs layer
on top via the existing story system (dungeons are data the story references).

Netcode: spawn data is a build-time generated constant; `%`→weight and band filtering are
deterministic, so all peers build identical floors from the shared seed.

Each Tier ≥1 item follows the established pipeline: capture data → `generate-*.ts`
parser (name→`@pkmn` id) → `.generated.ts` → wire into the system → id-validation spec
→ headless probe. Netcode-touching items (recruitment, IQ skills, codes) additionally
require a host-authoritative-vs-puppet determinism test.

## Multi-hit combat (2026-09-17)

> **2026-12-03:** the retained differences below (dex hit counts, the
> 35/35/15/15 distribution, one accuracy check, `@smogon` power) are now
> governed by [doc 83](83-move-balance.md). Its §3.1 is the multi-hit
> path, §4.4 the hit cap for moves EoS never had, and §6(a) and §6(f) the
> owner's questions on power scale and long hit counts.
>
> **2026-12-05 (MR-1):** every EoS multi-hit move's count is now a
> committed EoS fact (Bulbapedia's Explorers rows; each matches the dex),
> Triple Kick's second and third kicks deal 2× and 3× as in Sky, and a
> non-EoS move is capped at 5 strikes (Population Bomb). See doc 83 §3.1.

Reference checked before implementation:

- `docs/faq/movelist.txt`, **Fury Attack**: 2–5 attacks in one turn;
  **Double Hit/Double Kick**: two attacks. `docs/faq/iq skill.txt`,
  **Concentrator** and **Practice Swinger**, discusses separate hits/misses
  within a multi-hit turn and the two accuracy values in Sky.
- [Fury Attack's Mystery Dungeon mechanics](https://bulbapedia.bulbagarden.net/wiki/Fury_Attack_(move)#Pok%C3%A9mon_Mystery_Dungeon_series):
  each strike checks accuracy, and a miss does not end the sequence. Sky's
  Fury Attack has 44% combined base accuracy and a 1% base crit rate.
- [Sky reverse-engineering notes, overlay29](https://github.com/UsernameFodder/pmdsky-debug/blob/master/symbols/overlay29.yml),
  `CalcDamage` / `DealDamage` / `PerformDamageSequence`: damage calculation
  rolls critical hits and the damage sequence checks accuracy. Each damaging
  strike gets its own calculation, including its own crit roll.

We now resolve/animate each strike separately, including its accuracy, crit,
variance, damage number, secondaries and contact reactions. Misses continue;
actual target or attacker faints stop subsequent rolls and animations. A
Reviver Seed intercept that restores HP can let the sequence continue (as in
Explorers; the stop-on-revival rule belongs to Super and later).

Deliberate retained differences: use the gen-9 dex's move classification and
fixed/ranged counts, including newer moves; retain the existing 35/35/15/15%
2–5 count distribution, single accuracy check using our move data, global
12% base crit rate plus existing modifiers, and existing Smogon-based damage
and enemy tuning. This change is not a port of Sky's two accuracy checks,
move-specific crit rates, power tables, or special multi-hit classifications
such as Outrage. The count distribution is now in `balance.config.ts`.

RNG order for a ranged multi-hit cast is one count draw, then accuracy →
crit → variance → applicable effects per attempted strike. Fixed counts need
no count draw; misses skip crit/variance; faints skip all remaining strikes.
No RNG helper changed. Non-multi-hit casts keep their previous draw order.
The existing Tackle replay golden is unchanged; scripted per-strike tests
assert draw counts and independent crit/miss outcomes. Enemy strikes carry
individual authoritative hit payloads; puppets never re-roll them. Player
visual intents preserve all strike offsets, which are cosmetic wall-clock
measurements and never feed the seeded combat stream.

## Open items

- #7152 done: the mission-type taxonomy for the bulletin board (§SOS /
  Wondermail, Tier 3). Five special jobs, each a `variant` on one of the five
  `MissionTypeSchema` types: bodyguard, treasure hunt, thief, monster house
  and impostor (doc 05 §1), on the daily board from 2026-12-28. The owner did
  not take the bigger versions, so nothing more is planned here.
- none (opt-in, not approved: Tier 3 adopts it only by choice, and nobody
  has chosen it) The PMD-native stat and damage system from
  `level-up-stats.txt` (§Level-up stats), which would invalidate every
  `BALANCE` scalar and the combat golden.
