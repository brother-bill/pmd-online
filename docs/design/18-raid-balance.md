# 18 — Raid Balance: one difficulty for a level-20 team and a level-80 team

> # ⚠ OPTIONS PAPER — NOT AN APPROVED DESIGN. DO NOT IMPLEMENT.
>
> _Provenance: **written by a fleet job**, not by the owner — created
> 2026-09-08 in `a0fc672` for fleet job #346 / ticket #140 ("Design: one raid
> difficulty that works for a level-20 team and a level-80 team"). The PR
> (#4) carries the runner's own footer, "Opened by the fleet runner", and no
> owner description._
>
> **§4's "Summit's Boon" was never owner-approved.** It was nevertheless
> built as PR #207 ("feat(raid): the Summit's Boon — a raid team is built at
> a raised level") and **the owner reverted it in PR #239**. None of
> `raidBoonLevel`, `raidBoonFloorLevel`, `raidBoonCeilingLevel`,
> `raidXpUsesBoonLevel`, `raidMaxLevelsPerRun`, `BALANCE.raidBoonLendsMoveset`
> or `raid-boon.golden.spec.ts` exists in the code today — every knob named
> in §4, §8 and §9 is fiction, and the "**recommended**" in §4's heading and
> the "ship it" verdicts in §5/§7 are this document's opinion, not a
> decision.
>
> **What is still true and worth reading:** §1 (the measured failure — the
> mode really is advertised ~57 levels above a first-clear player), §2 (the
> constraints, including the owner's "no separate easy/hard modes"), and the
> bug recorded in §3. The analysis is kept deliberately; it is the
> recommendation that has no standing.
>
> **Raid behaviour today** (re-checked 2026-10-12). The FIGHT is what
> `shared/config/raid-config.ts` says: `RAID_DUNGEON_LEVEL = 60`
> (`raid-config.ts:56`), `raidEnemyLevel()` ramping 60 → 68 over
> `RAID_FLOORS = 20`, `raidBossLevel()` = 78. Nothing scales to the party.
>
> **And nothing gates the door.** PR #243 (2026-09-21) added
> `BALANCE.raidMinLevel = 50`, which disabled the raid row until every party
> member was level 50 and re-checked it on the wire. **The owner reverted it
> the next day** (`ac97c4d8`, 2026-09-22, "Revert … #243"), and this
> document's banners went on describing the gate as shipped for three weeks.
> Today `git grep raidMinLevel -- src` is empty: the raid row is offered
> *and enabled* from the first clear of Tiny Woods
> (`raidUnlocked = progress.isCleared('tiny-woods')`,
> `dungeon-select-dialog.component.ts:1504`), and any party may enter at any
> level. The in-game guide says the same thing in so many words — "There is
> no level requirement to enter" and "nothing stops an under-levelled team
> walking in" (`features/wiki/wiki.content.ts:769`, `:1472`).
>
> So §1's **"and then lets them walk into it"** is still true, the mode is
> still a flat endgame wall with one difficulty, and a level-20 team and a
> level-80 team still cannot meaningfully raid together.
>
> Owner decision (2026-09-28): **not now — stability first.** None of A / B /
> C is to be built; this document stays as analysis for later. (That
> decision was recorded as leaving "the shipped entry gate
> (`BALANCE.raidMinLevel = 50`, #243)" as the answer for now. The gate had
> already been reverted when it was written, so — corrected 2026-10-12 — the
> answer for now is no gate at all.)

## Problem

Weekly raids are a fixed endgame wall. `RAID_DUNGEON_LEVEL = 60`
(`shared/config/raid-config.ts:43`), `raidEnemyLevel()` ramps 60 → 68 across
`RAID_FLOORS = 20`, and `raidBossLevel()` returns 78. None of those numbers
depends on who is playing.

The mode is nevertheless *offered* from the first clear of the game. The
dungeon-select row is gated on `raidUnlocked = progress.isCleared('tiny-woods')`
(`dungeon-select-dialog.component.ts:386`) — dungeon **1**, DL 3 — "raids open
alongside the pit, both are post-first-clear content." So the game advertises a
mode roughly 57 levels above the player's head and then lets them walk into it.

> **Briefly half-answered by #243, then reverted** (corrected 2026-10-12).
> #243 (2026-09-21) disabled the row until every party member was level 50
> (`BALANCE.raidMinLevel`); the owner reverted it on 2026-09-22
> (`ac97c4d8`). The walking-in stands again: the row is offered and enabled
> from dungeon 1 with no level check. The row's line is now
> `dungeon-select-dialog.component.ts:1504`; the measurement in §1 below is
> unchanged, because the fight itself was never touched.

The constraint from the owner is explicit, and it rules out the obvious fix:

> "Should be more approachable and playable for newer players. Not sure how to
> best balance raids against new players vs experienced. **I don't want to have
> separate easy/hard modes. Ideally something more clever.**"

One raid, one week, one boss, meaningful for a level-20 team and a level-80
team **in the same run** — because the mode's reward rule already assumes mixed
parties exist.

## 1 — The failure, measured

The player-side curve is one linear ramp
(`shared/config/dungeon-registry.ts:117-120`):

```ts
export function dungeonLevel(index: number): number {
    return Math.min(100, 3 + Math.round((index - 1) * 0.95));
}
```

Player level tracks dungeon index nearly 1:1 across the whole 104-dungeon main
quest, so "what level am I" and "how far in am I" are the same question.

| Quest point | Dungeon idx | DL / party level | vs raid F1 (60) | vs raid F20 (68) | vs boss (78) |
|---|---|---|---|---|---|
| Raids unlock (Tiny Woods cleared) | 1 | 3 | **+57** | +65 | +75 |
| Early game | 10 | 12 | **+48** | +56 | +66 |
| **"New player"** | ~20 | 21 | **+39** | +47 | +57 |
| Mid quest | 50 | 50 | +10 | +18 | +28 |
| Late quest | 70 | 69 | −9 | −1 | +9 |
| **Calibration point** | 80 | 78 | −18 | −10 | **±0** |

The raid is calibrated for a player around dungeon 80: mobs ten levels *under*
them, a boss exactly *at* them. That is a coherent endgame design. It is also
a design with a single audience.

### What +39 levels actually means

Stats come from the mainline formula at IV 15 / EV 0
(`turn-system/entity-stats-factory.ts:54-101`), and level enters the
`@smogon/calc` base-damage formula again through the `2L/5 + 2` term. Both
effects compound. Taking a base-70 species as the reference:

| | Level 20 | Level 55 | Level 78 |
|---|---|---|---|
| Max HP | 61 | 150 | 208 |
| Atk / Def | 36 | 90 | 125 |
| Damage level term (`2L/5+2`) | 10 | 24 | 33.2 |

Define **contribution** `c(L)` as the fraction of a calibration-point (level-78)
raid member that a level-`L` member is worth — outgoing damage
`(2L/5+2) × Atk(L)` relative to level 78, which for this stat model happens to
equal the survivability ratio `[HP(L)/HP(78)] ÷ [Def(78)/Def(L)]` to two decimal
places, so one number covers both directions:

| Level | c(L) — fraction of a level-78 raid member |
|---|---|
| 20 | **0.08** |
| 45 | 0.36 |
| 50 | 0.43 |
| 54 | 0.50 |
| 55 | **0.52** |
| 60 | 0.61 |
| 65 | 0.71 |
| 78 | 1.00 |

**A level-20 player is worth 8% of a raid member.** Time-to-kill against a
floor-1 mob is roughly 19× the calibration player's, while they die in one or
two hits. This is not "hard." It is not a mode.

### The damning part: the mode punishes its own social design

`pickRaidRecruit` exists so a veteran can re-run a raid purely to carry a
newcomer to their own copy (`raid-config.ts:95-125`). But boss HP is set by
body count, not by contribution (`dungeon.scene.ts:4429-4445`):

```ts
const extraMembers =
    this.entityGrid.getAllAllies().length +
    (this.session.isActive() ? this.session.peers().length : 0);
const hpMultiplier = isRaid
    ? BALANCE.raidBossHpMultiplier + BALANCE.raidBossHpPerExtraMember * extraMembers
    : ...;
```

With `raidBossHpMultiplier: 8.0` and `raidBossHpPerExtraMember: 4.0`, the
HP-per-contribution ratio for a party of one leader plus `n` extras each worth
`c` is `(8 + 4n) / (1 + nc)`. Against the solo baseline of `8.0`:

> **(8 + 4n) / (1 + nc) ≤ 8 ⟺ c ≥ 0.5**, for every `n`.

A guest is free if they are worth at least half a member and a tax otherwise.
At `c = 0.08` a level-20 guest makes the fight **38% harder** for the veteran
who invited them. Today, doing the generous thing the mode was built around is
mechanically punished. Any fix has to reverse that, and the 0.5 threshold is
not a matter of taste — it falls out of knobs we already shipped.

## 2 — What constrains any answer

1. **The reward rule is the point of the mode.** `pickRaidRecruit` ranks
   unclaimed players above claimed ones, then lets the seed pick among equals,
   over an id-sorted list so every client reaches the same answer
   (`raid-config.ts:115-125`). A veteran re-running the raid cannot take the
   prize off the newcomer. No proposal may weaken this or give a veteran a
   reason to refuse a guest.
2. **There is no server to arbitrate.** Trystero P2P, doc 10 §2.1 authority
   buckets: (1) deterministic-by-construction from the seed, (2)
   owner-authoritative and broadcast, (3) contested → floor host validates and
   emits ordered events. Every new mechanic must name its bucket.
3. **Determinism is guarded.** `combat-replay.golden.spec.ts` pins a fixed
   encounter byte-for-byte against `src/testing/goldens/combat-replay.golden.json`.
   The RNG stream is positional — "each helper consumes EXACTLY one draw"
   (`shared/lib/dungeon/rng.ts`) — so a mechanism that rolls anything shifts
   every later draw for anyone who takes that code path.
4. **Tuning numbers live in `shared/config/balance.config.ts`**, flat camelCase
   in the `BALANCE` object, each with a comment recording *why*.
5. **Offline is a hard requirement.** The game must be fully playable, saves
   included, with api-time down. `RaidScheduleService` is the pattern: resolve
   from the server, fall back to the local clock, carry `source: 'server' |
   'local'` so callers can tell (`core/services/raid/raid-schedule.service.ts`).
   **A difficulty that needs a round-trip to compute is the wrong difficulty.**
   Section 6 treats this as a first-class filter, not a footnote.

## 3 — Mechanism A: raid level anchor (bidirectional sync, enemy side)

The raid's level band is derived from the party and clamped, instead of being
the constant 60.

### Shape

```ts
// shared/config/raid-config.ts
/** The level band a raid run fights at. Resolved ONCE by the run starter. */
export function raidAnchorFor(leaderLevel: number): number {
    return Math.max(
        BALANCE.raidAnchorMinLevel,
        Math.min(BALANCE.raidAnchorMaxLevel, leaderLevel + BALANCE.raidAnchorOffset),
    );
}

export function raidEnemyLevel(floor: number, anchor: number): number {
    const clamped = Math.max(1, Math.min(RAID_FLOORS, floor));
    const progress = (clamped - 1) / Math.max(1, RAID_FLOORS - 1);
    return Math.min(100, anchor + Math.floor(progress * 8));
}

export function raidBossLevel(anchor: number): number {
    return Math.min(100, anchor + 8 + RAID_BOSS_LEVEL_BONUS);
}
```

`DungeonRunService` gains `_raidAnchor = signal(RAID_DUNGEON_LEVEL)`;
`startRaidRun(week, runSeed?, anchor?)` stores it; `dl()` returns the anchor for
raids instead of the constant (`dungeon-run.service.ts:214-238`). Every existing
call site (`enemyLevelFor`, `bossLevel`, the two offset spawns at
`dungeon.scene.ts:3998` and `:4127`) keeps working unchanged.

### Determinism story

Enemy levels are bucket 1 — deterministic by construction — but they now depend
on a scalar that is *not* derivable from the seed. It must be replicated the way
`raidWeekKey` already is. `RunStartPayload` (`party-session.service.ts:106-120`)
gains one field:

```ts
/** Raid runs only: the level band the STARTER resolved. Applied verbatim. */
raidAnchor?: number;
```

Sent at `hub-world.scene.ts:1766` beside the week key; applied verbatim in
`followPartyRun`. Followers must **not** re-derive it from their own leader
level — that is precisely the split-brain, and unlike a boss-HP disagreement it
would generate a different enemy roster on every floor. Absent field (older
peer) defaults to `RAID_DUNGEON_LEVEL`, i.e. today's behaviour. A build that
expects the field and does not receive it refuses to follow, mirroring
`hub-world.scene.ts:1685-1692`. Zero RNG draws consumed; the golden test does
not touch the raid path, so it stays green untouched.

### Effect on the claim rule

`pickRaidRecruit` is mechanically unchanged. The *prize* changes, and pleasantly:
the recruited legendary joins at `run.bossLevel()` (`dungeon.scene.ts:4519`),
which now scales with the anchor. Beat an anchor-25 raid, take home a level-~43
shiny. **The reward scales with the fight it cost**, which closes the obvious
exploit (anchor low, faceroll, pocket a level-78 god) for free. This is the
single best property any of the three mechanisms has and it should be carried
forward into whichever one ships, if it can be.

### Verdict — reject as the primary

One anchor per run is one difficulty per run. In a mixed party it is by
definition wrong for somebody: anchor to the veteran and the newcomer is still
scenery; anchor to the newcomer and the veteran spends twenty floors on a
faceroll. Scaling the enemy *per observer* is not available — enemy HP is
bucket 3, host-arbitrated, and two clients disagreeing about a mob's level is a
desync in a kill-mirrored fight.

That leaves A as a difficulty picker whose dial happens to be somebody's level.
It is the right answer if homogeneous parties turn out to be the common case
(four friends at level 25 get a real level-25 raid, which A delivers and nothing
else does). It is the wrong answer for the case the mode exists to serve. Keep
it on file.

### Bug found while specifying this

`spawnLevelFor` routes spawn-table entries that carry an explicit EoS level
through `clampSpawnLevel(explicit, dl, floor, totalFloors)`, which clamps
against `enemyLevelForFloor(60, floor, 20)` → 60..64 and hard-caps below
`bossLevel(60) - 1 = 64`. Formula-levelled spawns on the same floor climb to 68
via `raidEnemyLevel`. The two paths already disagree in raids today because
`clampSpawnLevel` has no raid-aware branch. This is a live bug independent of
this document and should be its own ticket.

## 4 — Mechanism B: The Summit's Boon (fixed boss, scaled party) — ~~**recommended**~~ REVERTED

> **Built as PR #207, reverted by the owner in PR #239 (2026-09-21).** Nothing
> in this section exists in the code. It was never approved — see the banner
> at the top of this file. Treat the whole section as a rejected option.

The enemy side is untouched. Mobs 60 → 68, boss 78, boss HP curve, enrage phase,
BP caps — all exactly as they are today. Instead, **inside a raid only, each
participant's team is constructed at a raised level.**

### Shape

```ts
// shared/config/raid-config.ts

/**
 * The level a team member fights a raid at. NOT a stat multiplier: the level
 * itself is raised before createEntityStats/getDefaultMoveset, so a level-20
 * Charmander enters as a level-55 Charmander with a level-55 kit. Never
 * lowers anyone — a level-80 leader fights at 80.
 */
export function raidBoonLevel(realLevel: number): number {
    const floored = Math.max(realLevel, BALANCE.raidBoonFloorLevel);
    return BALANCE.raidBoonCeilingLevel > 0
        ? Math.min(floored, BALANCE.raidBoonCeilingLevel)
        : floored;
}
```

Applied at exactly two construction sites, both gated on `run.isRaid()`:

- `createEntityStats(species, raidBoonLevel(member.level))` when building the
  player/ally entities for a raid run.
- `getDefaultMoveset(species, raidBoonLevel(member.level))` when
  `BALANCE.raidBoonLendsMoveset` is on.

Nothing else changes. Species and evolution stage are untouched — a level-20
Charmander stays a Charmander, so it is still recognisably *your* team rather
than a loaner. The persisted roster level and XP are never written; the boon
lives only in the in-run entity, and it evaporates at the hub.

The moveset lend is **load-bearing, not a nicety.** The contribution table in
§1 assumes comparable move base power. A level-20 team boon'd to a level-55
statline but still holding four 40-BP level-20 moves lands well under `c = 0.5`
and the whole derivation collapses. Ship both halves or neither.

### Why the floor is 55, and what 55 still costs you

55 is not a taste call, and it is not "now you're equal." From §1:

> A guest is free to bring, for any party size, exactly when `c ≥ 0.5` —
> because `raidBossHpPerExtraMember / raidBossHpMultiplier = 4.0 / 8.0 = 0.5`.

`c(54) = 0.500`. **54 is the break-even level and 55 is the first integer that
clears it**, at `c = 0.52`. The floor is derived from a knob we already shipped,
so if `raidBossHpPerExtraMember` is ever retuned the boon floor must move with
it — §9 pins that relationship as a test.

**The intended felt difficulty is "punching above your weight, and you know
it."** A boon'd player is deliberately still under-levelled: five levels below
the mob band's base, twelve below its top, twenty-three below the boss. Against
the raid's calibration player they deal ~52% of the damage, take 1.39× per hit
and carry 0.72× the HP pool — call it **half a raid member, in both
directions.** Concretely, that is meant to read as:

| Party | Combined contribution | Boss HP mult | Outcome we are designing for |
|---|---|---|---|
| Boon'd newcomer, solo | 0.52 | ×8 | Reaches floor ~12–16 and loses. **Intended.** A newcomer soloing a raid is not a thing we want. |
| Newcomer + veteran | 1.52 | ×12 | Clears. Slightly easier than the veteran's solo run — the guest genuinely helped. Guest takes the prize. |
| Four boon'd newcomers | 2.08 | ×20 | ~20% harder than a veteran solo, and they fold faster individually. Hard, plausible, a good story. |
| Veteran at 78–80 | 1.00+ | ×8 | Exactly the raid as it ships today. Unchanged. |

The gap between 55 and 78 is where the mode keeps its teeth, and it is filled by
everything the veteran *earned* rather than leveled: held items, IQ skills, a bag
deep enough for Reviver Seeds, move choice, and knowing that
`raidBossEnrageAtHpFraction: 0.3` turns the last third of the boss fight into a
1.19× damage phase. **The boon equalises the stat sheet and leaves preparation
as the difficulty axis.** That is the "something more clever" — not a hidden
mode, a change in what the difficulty is *made of*.

Raising the floor toward 60 or 65 (`c` = 0.61 / 0.71) would make raids reliably
soloable by newcomers and flatten that axis. Dropping it to 50 (`c` = 0.43) puts
the guest back under the break-even line and re-creates the tax. 55 is the
narrow band that clears break-even without erasing the veteran.

### Determinism story — the reason this is cheap

Per-player stats are **bucket 2, owner-authoritative, and already on the wire.**
Presence replicates `level` and `atk/def/spa/spd/hp/maxHp`
(`party-session.service.ts:38-39, :54-57`) precisely so the floor host can
resolve enemy attacks against its mirror of you. The boon needs **zero new wire
fields** — the boosted numbers simply *are* your stats for the duration of the
run, and they broadcast through the existing path. No new authority, no new
reconciler, no `RunStartPayload` change, no snapshot change. The only semantic
shift is that presence `level` becomes effective level, which its own comment
already anticipates ("remote-peer grid mirrors derive plausible stats from it").

The boon consumes no RNG draws. It is a `Math.max`.

**And it is divergence-tolerant.** Because the boon is owner-authoritative, a
client that computes a different boon value than its peers — an older bundle, a
different `raidBoonFloorLevel` — does not desync the simulation. Its stats are
its own; it broadcasts them; the host resolves against what was broadcast. A
mixed-version party plays a coherent, slightly uneven raid instead of a
split-brain one. Contrast mechanism A, where the same disagreement generates
different enemies and must be hard-guarded. This is a real robustness argument
for B and it matters more in a P2P game with no forced-update channel.

The corollary is that nothing validates your boon and a determined player could
edit their local RxDB to claim any level. That is already true of the entire
save — the README's standing decision is "client-authoritative RxDB; server
authoritative only for cross-player data." Co-op, no PvP, no leaderboard: the
exploit buys you nothing you could not already have. The one thing that *is*
protected is the prize, because `pickRaidRecruit` runs on every client over the
replicated `claimed` flags.

### Effect on the claim rule

**None.** `pickRaidRecruit`'s signature, `RaidRecruitCandidate`, the `rc`
presence flag, the `raid.claimed.<weekKey>` storyFlag, boss level 78 and the
legendary joining at 78 are all bit-identical to today. B is the only one of the
three mechanisms that touches nothing in the reward path.

And it repairs the disincentive from §1: a boon'd guest is worth 0.52 members
against a 0.5 break-even, so bringing them costs the veteran nothing. The mode's
generosity becomes free instead of taxed.

### The cost, stated plainly

Two, and neither is hidden.

**Your main-quest levels buy you nothing inside a raid until level 55.** That is
the literal price of one difficulty. It is bounded — the boon is gated on
`run.isRaid()` and cannot leak into the story quest — and the argument above is
that what it replaces (preparation) is the better axis anyway. But a player who
grinds from 20 to 50 will see their raid performance unchanged, and that should
be said out loud in the UI rather than discovered.

**XP.** A boon'd level-20 player killing level-68 mobs is the best XP/hour in
the game. `xpYield`'s catch-up term `((2E+10)/(E+R+10))^2.5`
(`progression/xp-engine.ts:33-37`) sits at ≈2.71 for `E=68, R=20`; with
`xpForLevel(L) = L³` a single raid would take them from 20 to around 37 and skip
a third of the content. Two knobs defuse it: `raidXpUsesBoonLevel` computes
`receiverLevel` from the boon level, collapsing the term to ≈1.26;
`raidMaxLevelsPerRun` caps real levels gained per run at 5. The raid stays a
prize and a taste of the endgame; it does not become the leveling path that
hollows out dungeons 20–60.

## 5 — Mechanism C: depth as the difficulty axis

The legendary can be met at three summits rather than only at the bottom.

### Shape

```ts
export const RAID_SUMMIT_FLOORS = BALANCE.raidSummitFloors; // [8, 14, 20]

export function isSummitFloor(floor: number): boolean {
    return RAID_SUMMIT_FLOORS.includes(floor);
}

/** The boss's level at the summit you chose to stop at. */
export function raidBossLevelAtSummit(floor: number): number {
    return Math.min(100, raidEnemyLevel(floor) + RAID_BOSS_LEVEL_BONUS);
}
```

| Summit | Mob level there | Boss level | Recruit joins at |
|---|---|---|---|
| Floor 8 | 62 | 72 | 72 |
| Floor 14 | 65 | 75 | 75 |
| Floor 20 | 68 | 78 | 78 |

`stairsLeadToBoss` (`dungeon-run.service.ts:244-248`) becomes summit-aware, and
the stairs offer a choice: descend, or challenge. Boss HP tapers by summit via
`raidSummitHpMultipliers: [0.6, 0.8, 1.0]`. In fiction: the deeper the mountain,
the older the god.

### Determinism story

Pure functions of floor number. Nothing new on the wire, nothing new persisted,
no RNG. Bucket 1 throughout. The party-agreement problem is already solved —
the `stairsVote` / `stairsRdy` actions exist (`party-session.service.ts:248-249`)
and gain a "descend or challenge" prompt. The deterministic tie-break must be
**descend**, so the safe default is more floors and nobody is ever dropped into
a surprise boss by someone else's vote.

### Effect on the claim rule

Unchanged; the claim fires on whichever summit you clear, and it is still one
claim per week. That creates a genuine decision rather than a mode: bail at
floor 8 with a level-72 legendary, or push to 20 for the 78 and risk the week.

### Verdict — ship it, but second

C is orthogonal to the entry problem. A level-20 team still dies on floor 1
against a level-60 mob at `c = 0.08`; three summits do not help someone who
cannot reach the first one. Ramping the early floors down to meet them instead
just hands veterans ten floors of boredom, which is where the "no separate
modes" constraint bites.

What C is genuinely good at is making a *shallow run a complete run*. It pairs
naturally with B, which fixes stats but not stamina: a boon'd newcomer with
level-55 PP on twenty floors is a long evening. B turns them into half a
veteran; C gives them a run they can finish. Sequence B, then C.

## 6 — Offline

**The recommendation is offline-native by construction.** `raidBoonLevel` reads
exactly two things:

1. The player's own roster leader level — RxDB, local, written by `SaveService`
   (`save.service.ts:146, :157, :176`).
2. `BALANCE.raidBoonFloorLevel` — a compile-time constant in the shipped bundle.

No network call, no server value, no clock. There is no degraded offline path
for the boon because there is no online path to degrade from; it produces the
identical number with api-time down, on a plane, forever.

The raid *as a whole* still has exactly one server dependency, which predates
this document and is unchanged: which week and which boss.
`RaidScheduleService.resolve()` GETs `/pmd/raid` with a 4 s abort and falls back
to `localWeek()` tagged `source: 'local'` on timeout, non-200, schema mismatch,
or any throw — it never rejects. The boon is orthogonal to `weekKey` and adds
nothing to that path.

Saving offline is likewise unaffected. The claim flag is a local storyFlag
`raid.claimed.<weekKey>` (`save.service.ts:296-304`) riding `profile.storyFlags`,
and the recruited legendary is written to the local roster. Both survive an
outage and sync later. The boon writes no new persisted state at all —
`raidMaxLevelsPerRun` needs the entry level, which lives in the existing
in-memory run state, not in a new document.

### The variant we are explicitly not building

It is tempting to let api-time deliver this week's `raidBoonFloorLevel` so
balance can be hotfixed without a redeploy. **Reject it.** A raid whose
difficulty cannot be computed offline is a raid that cannot be played offline,
and the fallback constant would immediately become the number that actually
matters while being the one nobody tunes.

If it is ever wanted anyway, the only legal shape is the `RaidScheduleService`
pattern verbatim: the constant in `balance.config.ts` is the real value and the
offline answer; the server value is a nudge; the **starter** resolves it once and
ships it on `RunStartPayload` beside `runSeed` and `raidWeekKey` so the party
agrees on one number rather than each client racing its own fetch. Note the
asymmetry with mechanism A here — because the boon is bucket 2, a client that
fell back while its peers did not is merely a little stronger or weaker, not a
desync. A is bucket 1 and a fallback split there generates different enemies.
**On the offline axis specifically, B degrades gracefully and A does not.**

## 7 — Recommendation

> ⚠ **This is the fleet job's recommendation, and it has no standing.** B was
> built (#207) and reverted (#239); A and C were never started. **The choice
> is an owner decision and it is still open.** What follows is the original
> argument, unedited, so the reasoning survives for whoever makes that call.
>
> Owner decision (2026-09-28): **not now — stability first.** Neither B nor
> A nor C is to be built; the #243 entry gate (`BALANCE.raidMinLevel = 50`)
> stands as the answer for now. (Corrected 2026-10-12: that gate was
> reverted on 2026-09-22, `ac97c4d8`, before the decision was recorded.
> Nothing stops an under-levelled team today — see the banner at the top.)

**Ship B. Follow with C. Keep A on file.**

The ticket frames the first option as "level sync in both directions." The
argument of this document is that level sync is the right idea applied to the
wrong side of the equation. On the **enemy** side it needs new replicated state,
hard-guards against desync, degrades badly offline, and can only ever produce one
difficulty per run — so in the mixed party the mode was built for, it is wrong
for somebody by construction. On the **player** side, one-directional and floored
rather than set, it needs no replication, no new authority, no golden churn and
no server, and it is the only one of the three where a level-20 and a level-80
player standing beside the same level-68 mob can have different relationships to
it.

**The trade being accepted:** the raid stops being a level check and becomes a
preparation-and-play check, and levels 20–54 buy you nothing inside it. In
exchange, a newcomer goes from 8% of a raid member to 52%, crosses the
break-even line where inviting them stops taxing the veteran who invited them,
and — most of the point — a newcomer who dies on floor 14 now dies *playing*.

The one thing worth stealing from A regardless of what ships: **the prize should
scale with the fight it cost.** B does not currently do that (the boss stays 78,
so the legendary joins at 78 for everyone). C supplies it — the summit you clear
sets the recruit's level — which is a second reason to sequence C right behind B
rather than treating it as optional.

## 8 — Knobs

> **None of these knobs exists.** They were added by #207 and removed by the
> revert #239. `BALANCE` today has no `raidBoon*`, `raidXpUsesBoonLevel` or
> `raidMaxLevelsPerRun`. Do not grep for them expecting a hit, and do not
> "restore" them from this section.

Flat camelCase in the `BALANCE` object, under the existing
`// ─── Weekly raids (raid-config) ───` section, each with a comment recording
the reason, per the house pattern in doc 01. **Named and defaulted here; added
by the implementation ticket, not this one.**

```ts
/**
 * "The Summit's Boon" (doc 18) — inside a raid ONLY, every team member is
 * built at max(real level, this). NOT a multiplier: the level itself is
 * raised before createEntityStats/getDefaultMoveset, so a level-20 team
 * fights with a level-55 statline and a level-55 kit.
 *
 * 55 is derived, not chosen: a guest stops taxing the party exactly when
 * their contribution reaches raidBossHpPerExtraMember / raidBossHpMultiplier
 * = 0.5, and level 54 is break-even for the reference species. Deliberately
 * five levels UNDER the 60-68 mob band — a boon'd player is worth about half
 * a calibration-point (level-78) member, so raids stay a preparation check
 * rather than becoming soloable by newcomers. Retuning
 * raidBossHpPerExtraMember means retuning this.
 */
raidBoonFloorLevel: 55,
/**
 * Boon'd members also borrow the moveset they would know at the boon level.
 * Load-bearing, not cosmetic: off, a level-20 team has a level-55 statline
 * and four 40-BP moves, lands under the 0.5 break-even, and the whole
 * derivation above collapses.
 */
raidBoonLendsMoveset: true,
/**
 * The boon never lowers anyone — a level-80 leader fights at 80. Set > 0 to
 * also cap a raid team from above. 0 (shipped) = no cap; dragging veterans
 * down is a different mechanic (doc 18 §3) and should be a deliberate choice.
 */
raidBoonCeilingLevel: 0,
/**
 * xpYield's receiverLevel is computed from the boon level, so the
 * under-levelled catch-up term does not compound with the boon (2.71x -> 1.26x
 * for a level-20 player against a level-68 mob).
 */
raidXpUsesBoonLevel: true,
/**
 * Real (persisted) levels a single raid run may add. Raids are the best
 * XP/hour in the game once the boon lets you survive them; uncapped, one run
 * takes a level-20 player to ~37 and skips a third of the main quest. The
 * raid is a prize and a taste of the endgame, not the leveling path.
 */
raidMaxLevelsPerRun: 5,
```

For the options the owner may prefer instead:

```ts
// Mechanism A — raid level anchor (doc 18 §3)
raidAnchorMinLevel: 25,   // floor; stops a level-5 starter producing a faceroll
raidAnchorMaxLevel: 78,   // ceiling; today's calibration point
raidAnchorOffset: 0,      // added to the starter's leader level before clamping

// Mechanism C — summits (doc 18 §5)
raidSummitFloors: [8, 14, 20],
raidSummitHpMultipliers: [0.6, 0.8, 1.0],
```

## 9 — Testing

> **The test plan for a reverted mechanism.** `raid-boon.golden.spec.ts` and
> `src/testing/goldens/raid-boon.golden.json` do not exist and should not be
> created. `raid-config.spec.ts`, `combat-replay.golden.spec.ts` and
> `balance.config.spec.ts` are real and green without any of this. Note also
> that this section's last two bullets ask for a Playwright probe and an e2e
> run: **fleet jobs do not run Playwright** — e2e gates the deploy in CI.

- **`raid-config.spec.ts`** — `raidBoonLevel` is monotone non-decreasing, never
  returns below the real level, returns the real level unchanged at ≥ 55, and
  respects `raidBoonCeilingLevel` when non-zero.
- **The break-even invariant.** A spec that asserts
  `contribution(raidBoonFloorLevel) >= raidBossHpPerExtraMember /
  raidBossHpMultiplier` for the reference species. This is the test that stops a
  future boss-HP retune from silently re-introducing the guest tax, and it is the
  single most valuable test in this list.
- **`combat-replay.golden.spec.ts` — must stay green with a byte-identical
  fixture.** This is the acceptance test for "the boon did not touch the tuning
  layer." The boon changes only the `level` argument passed to
  `createEntityStats` / `getDefaultMoveset`; the golden constructs its two
  entities directly at level 10 with `['Tackle']`, never enters the raid path,
  and `applyEnemyDamageTuning` gains no parameter. **A diff in
  `src/testing/goldens/combat-replay.golden.json` in the implementation PR is a
  bug, not an update — do not regenerate it.** Same for the existing assertions
  in `balance.config.spec.ts`.
  *(Contrast, for the record: a boon implemented as a damage multiplier would
  have to thread through `EnemyDamageTuningContext`, and only an
  optional-field-defaulting-to-1 would spare the fixture. Raising the level
  instead of multiplying the output is chosen partly for exactly this reason.)*
- **New `raid-boon.golden.spec.ts` + its own fixture** — a level-20-boon'd team
  against a level-68 mob at a fixed seed, so the boon's own numbers are
  regression-locked without mutating the existing golden.
- **Determinism sim**, in the `floor-sim.spec.ts` style — two simulated clients,
  same `runSeed`, leader levels 20 and 80: identical enemy roster, levels and HP
  on every floor, identical `pickRaidRecruit` output. Plus the divergence case
  from §4: a client with a different `raidBoonFloorLevel` produces different
  *own* stats and an identical *enemy* simulation.
- **Offline** — a spec that resolves a boon with `RaidScheduleService` stubbed to
  the `source: 'local'` fallback and asserts the identical boon level, and an
  e2e that completes a raid with the network blocked and confirms the claim
  storyFlag and roster write both land.
- **Playwright probe** against `ng serve --port 4201` via `window.__pmdTestApi`:
  a level-20 profile enters the raid; leader stats read as level-55 stats; floor
  1 is survivable; the persisted roster level after the run respects
  `raidMaxLevelsPerRun`; the boon is visible in the UI.
- **`pnpm run validate:story-keys`** — the boon banner is player-facing story
  text and must be i18n-keyed (`story.raid.boon.*`, en/es/ja), never inline
  English.

## 10 — Follow-on ticket shape

> **There is no follow-on ticket.** This section is what a fleet job read as
> a work order — PR #207 — for a design the owner had not approved. It is
> retained only so the revert is legible. **Nothing here is to be picked up
> without an explicit owner decision recorded in this document.**
>
> Owner decision (2026-09-28): the one recorded so far is **"not now"**
> (see the banner at the top), so there is still nothing here to pick up.

The implementation PR touches: `shared/config/balance.config.ts` (the five knobs
above), `shared/config/raid-config.ts` (`raidBoonLevel`), the raid entity
construction path in `core/scenes/dungeon/dungeon.scene.ts` (two call sites,
both gated on `run.isRaid()`), `shared/lib/dungeon/progression/xp-engine.ts`
(receiver level) and `core/services/dungeon-run/dungeon-run.service.ts` (entry
levels for the per-run cap), plus the boon banner and its i18n keys. It touches
no multiplayer file, no wire payload and no golden fixture — and if it does, one
of the arguments above was wrong and should be revisited before the code is.
