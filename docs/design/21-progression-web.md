# 21 — The Progression Web: Story Gates, Regions, Revisits

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by an automated job as a proposal**, not by the owner — PR #9, 2026-09-08, opened by the job runner for automated job #350 / ticket #151. Largely shipped (regions, gates, revisits — #213); the unshipped parts are still proposals_

**Status (2026-11-03): partly stale.** Current and built: gates, regions and
travel (§2.1–§2.2, #213), the `index` decision (§3), the offline rules (§6).
Corrected in place on 2026-11-03: §7's milestone rows. Superseded on
2026-11-03 by [doc 68](68-four-act-spine.md) (four-act spine, draft): the
"settled" dex-order roster below, and the story-beat anchors that assume the
eight-act numbering (`act2.rayquaza-summons`, `act3.the-road-north`, §2.4 and
§7). Not built: the revisit economy (M-E: tokens, clear counts, revisit
variants), thread manifests beyond the two shipped campaigns.

_Status: first pass, 2026-09-08. Supersedes [doc 02](02-dungeon-progression.md)'s
linear unlock chain and its index-derived level/floor curves. Doc 02's boss↔
tileset mapping (§4), spawn-table rules (§5), terrain traversal (§5.5), bonus
pool (§6) and validation scripts (§7) remain authoritative and are unchanged.
The narrative half is [doc 20](20-story-overhaul.md)._

**Two constraints bind everything below, with equal force:**

1. **Persistence is client-authoritative** RxDB with snapshot sync to api-time;
   the server is authoritative only for cross-player state (doc 09).
2. **The game must be fully playable offline, including saving progress.** Not a
   nice-to-have. §6 states the rule once and audits every mechanism in this
   document against it.

The **104-boss National Dex roster is settled** and is not touched here. This
document changes how those bosses are *reached*.

> **Superseded 2026-11-03 by [doc 68](68-four-act-spine.md) (four-act spine,
> draft).** The owner condensed the story to four acts, with a first campaign
> of roughly 30 to 40 dungeons and a reachable ending. Not every legendary is
> used; the dex-order roster as a boss gauntlet is a fallback, not the plan.
> The 104 registry entries and their `index` ids are untouched.

---

## §1 Why the linear chain fails

Today: `isUnlocked(index) => index <= highestUnlockedIndex`, one dungeon opening
when the previous closes, with

```
dungeonLevel(index)  = min(100, 3 + round((index − 1) × 0.95))
floorsForDungeon(i)  = min(100, 5 + 5 × floor((i − 1) / 5))     // +5 floors every 5 dungeons
```

Seven consequences, all observable in the shipped build:

**1. The map screen has exactly one actionable row.** A 104-entry list where
everything above your position is finished and everything below does not exist.
The player never chooses where to go, only whether to continue. A progression
system that never asks a question is a progress bar.

**2. The difficulty curve has no landmarks.** Every dungeon is ~0.95 levels
harder than the last, forever. There is never a dungeon you are dangerously
under-leveled for, and never one you return to and feel strong in. Both of
those feelings are the *entire* emotional range of a dungeon crawler, and a
uniform ramp deletes both.

**3. The back half is unplayable in one sitting.** Dungeon 60 is 60 floors.
Dungeon 100 is 100 floors. That is an hour-plus of identical corridors, and it
is mandatory, because it is the only door. The floor curve was designed to make
"104 dungeons" feel like an epic; it makes the last quarter a chore.

**4. Revisits have no reason to exist.** Boss recruit-on-revisit (doc 03) is the
only one, and it competes directly with the newest dungeon, which gives more XP
*and* the only progression. A rational player never goes back. Doc 02 §1 says
cleared dungeons "stay open forever (needed for revisit-recruit, missions, and
story quests)" — they stay open and stay empty.

**5. Story pacing is welded to the counter.** Doc 13 §6's acts *are* the rank
bands, which are functions of `index`. No beat can be early, late, optional or
chosen. This is doc 20 §1's cause #1, and it is fixed here, not there.

**6. Most of the game is invisible.** ~37 bonus tilesets, every side arc, and
every mid-game Keeper sit behind a wall of sequential clears. A player who
bounces off dungeon 34 never learns the game had a mailbox, a dojo, or a
refugee camp.

**7. Failure is a dead end.** Stuck at dungeon N means stuck, full stop — there
is no other activity that advances anything. The design offers no lateral move,
which is the standard answer to a difficulty wall.

## §2 The web: Regions, Threads, Gates

Three new concepts, one new predicate type. Everything else is existing data.

### 2.1 Gates

A `Gate` is a declarative predicate over player state. **Every gate is evaluated
locally against RxDB.** No gate kind may read the network — that is the offline
rule expressed as a type (§6).

```ts
export type Gate =
  | { kind: 'beat';    beat: string }                        // story.beats
  | { kind: 'cleared'; dungeonId: string; times?: number }   // repeat-clears
  | { kind: 'region';  regionId: string }                    // you have arrived
  | { kind: 'key';     keyId: string }                       // key items
  | { kind: 'token';   tokenId: string; count: number }      // revisit currency
  | { kind: 'rank';    tier: number }
  | { kind: 'choice';  choiceId: string; is: string }        // doc 20 §7 class 3
  | { kind: 'all' | 'any'; of: readonly Gate[] };
```

`DungeonDef` gains five fields and loses none:

```ts
interface DungeonDef {
  // …existing: id, index, displayName, tileset, boss, themeTags, weatherPool
  region: string;                                   // NEW — RegionDef id
  unlock: Gate;                                     // NEW — replaces index ordering
  tier: number;                                     // NEW — 1..10 difficulty band
  levelOffset?: number;                             // NEW — ±N within the band
  floors: number;                                   // NOW AUTHORED, was derived
  role: 'spine' | 'branch' | 'short' | 'challenge'; // NEW
}
```

### 2.2 Regions

A `RegionDef` is a place you travel to. ~8–10 of them, each holding 6–15
dungeons. **Arrival is itself a gate** — this is the owner's "travel to new
areas to unlock dungeons", and it is what gives difficulty permission to step in
bands rather than in +0.95s:

```ts
interface RegionDef {
  id: string;
  displayName: string;                  // i18n key
  travel: Gate;                         // what it takes to get here
  tierRange: readonly [number, number];  // the band its dungeons occupy
  hubStation?: string;                  // where you depart from
}
```

The dungeon-select screen groups by region instead of listing 104 rows. A locked
region shows its name and a one-line rumor (sourced from doc 20 §8's traveler
visitors), so the player can see there is a *there*.

### 2.3 Threads

Doc 13 §4's arcs, made load-bearing. A `ThreadDef` is the manifest doc 14 §8
already asked for — id, flag namespace, prerequisites, board entry point, and
**anchors** (which dungeon / floor / station each beat binds to). Threads own
beats; beats open gates. The rules from doc 13 §4 survive intact and now have
teeth:

- **The spine must complete with zero side threads finished.** Side threads may
  read spine beats; the spine never requires a thread beat.
- Every thread keeps its own flag namespace.
- New threads enter through the bulletin board — a content drop, not a code
  change.

### 2.4 Five worked examples

> **Superseded in part 2026-11-03.** The gate shapes below all stand. (a), (c)
> and (d) shipped as data in `regions.config.ts`, each in the reduced form §7
> describes; (b)'s acorns and (e)'s Rascal branch are not built. The beat names in (a) and (d)
> (`act2.rayquaza-summons`, `act3.the-road-north`) belong to doc 13's
> eight-act spine. They are declared in `regions.config.ts` and inert, so
> those doors open by other roads today. [Doc 68](68-four-act-spine.md)
> (four-act spine, draft) decides which beats Act 2 and Act 3 actually own;
> rename or drop these anchors when that act is written.

**(a) A story gate — the dungeon opens because of what happened.**

```ts
// Sky Tower does not open because Magma Cavern closed.
{ id: 'sky-tower', region: 'the-spine-of-the-sky', tier: 4, floors: 12,
  role: 'spine',
  unlock: { kind: 'beat', beat: 'spine.act2.rayquaza-summons' } }
```

`spine.act2.rayquaza-summons` is set by a board notice that appears once **any
two** of Kyogre / Groudon / Deoxys are cleared. The player picks which two, in
either order, and Rayquaza sends for them when the sky notices. Three routes
through the same act; one beat; no branching content.

**(b) A revisit with a reason.**

Tiny Woods stays 5 floors forever and becomes the Bidoof gang's payroll:

- One `acorn` token per **day key** per dungeon (§4) — capped, so it is a
  reason to return, not a farm.
- The boss floor swaps to a revisit variant: the gang running training drills,
  badly. Recruit-on-revisit (doc 03) already exists and rides along.
- Ambient chatter changes (doc 20 §5) — the town notices you keep going back.

Three acorns buys the gang's help shifting a boulder, which is the travel gate
for a region. **What the player is collecting**, across all revisits: region
tokens, boss recruits, and Refrain fragments (the collectible expression of doc
13's Keepers). All three are local state.

**(c) A repeat-clear gate.**

```ts
// The Ruin Scholars need two rubbings to work the dot-script.
{ id: 'aegis-cave-rock', region: 'the-sealed-coast', tier: 3, floors: 8,
  unlock: { kind: 'all', of: [
    { kind: 'beat',    beat: 'cipher.scholars-hired' },
    { kind: 'cleared', dungeonId: 'buried-relic', times: 2 },
  ] } }
```

This is the owner's "going back to a dungeon to do it multiple times", expressed
as a gate rather than a grind: two visits, and the second one is *narratively*
why the door opens.

**(d) Region travel as its own gate.**

```ts
{ id: 'the-northern-reach', tierRange: [4, 6], hubStation: 'gate',
  travel: { kind: 'all', of: [
    { kind: 'beat',  beat: 'spine.act3.the-road-north' },
    { kind: 'token', tokenId: 'acorn', count: 3 },   // the boulder, from (b)
  ] } }
```

Arriving opens the region's dungeons **as a cluster**, not a line — six doors at
once, in a tier band, and the player chooses. This is the single biggest change
to how the game feels.

**(e) A genuinely optional branch.**

The whole `rascal` thread: four `role: 'short'` dungeons, a mailbox, no spine
dependency, gated on `{ kind: 'choice', choiceId: 'rascal-report', is: 'let-run' }`.
Report them instead and an equally-sized Magnemite branch opens. **Neither is
required to finish the game**, and a second playthrough sees a different quarter
of it. This is doc 20 §7's consequence class 3, and it costs one `Gate` kind.

### 2.5 The shape this produces

| Was | Is |
|---|---|
| 104 rows, one actionable | ~9 regions, 3–8 doors open at a time |
| +0.95 levels per dungeon, forever | 10 tier bands, with steps *between* regions |
| 5→100 floors by index | authored per dungeon; spine capped at ~20, shorts 5–8 |
| Cleared = done | Cleared = a source of tokens, recruits, fragments |
| One route | A spine with genuinely optional branches, and choice of order within an act |

### 2.6 Story roads, and what the story asks for (R59, 2026-11-28)

A **story road** (`STORY_ROADS`, `regions.config.ts`) is a door the campaign
opens across regions, ahead of their travel gates: it ORs a second way in
onto each of its dungeons' own gates and owns none of them. The one shipped
is Act 4's `the-map-road` (doc 71 §1), drawn at `act3.map`. Each of its
eight doors opens with the movement whose Keeper it holds, because a run of
an Act 4 dungeon is the story's capped descent only while that Keeper's beat
is due (doc 68 §3.9, `story-descents.config.ts`). A door open earlier was the
full depth (56 to 99 floors, levels 89 to 100) with no story in it.

**The main story finishes without the long dungeons** (owner, #5072 R59:
"we save the longer dungeons for post game/story"). It asks for a dungeon
only through a beat that lives there or a gate that names its clear. The
ones it asks for are the 31 required of doc 68 §1 (Acts 1 to 3's 25 at
their registry depth, the last Vast Ice Mountain, #46, 27 floors; Act 4's
six as descents), plus the optional beats' dungeons. Past Act 3 it asks
only for Act 4's eight, each as a 15- to 40-floor descent at DL 48 to 53
(Act 3's ramp carried on, owner R59), with optional dungeons at that band
open beside each door for a player who wants the levels (doc 71 §1). Everything else, the 44 dungeons numbered 47
to 90 and the six numbered 93 to 98 above all, and every Act 4 dungeon
below its Keeper, is the post-game's, opened by the regions' own travel
gates (§2.2: the regions before them, or rank).

The dev line (Dev tools → Story → Story browser, `story-timeline.ts`) plays
exactly that: its simulated player clears the open dungeon a due beat lives
in, a gate names or a story boss waits in, else a door on the way to one.
Until R59 it cleared every open dungeon in index order, which put those 44
dungeons between Harrowfield (point 102) and Apple Woods (point 147), 172
points in all over 104 dungeons and about 3,000 floors. The line is now 122
points over 54 dungeons and 937 floors: Harrowfield is still point 102 and
Calyrex is point 103 (it was 147), and each point is still exactly the save
a player who got there by playing would hold (`story-timeline.spec.ts`).

**The voiced guardians stay on the line** (decided with R55, #1980). The
nine bosses that say the guardian template in their own voice
(`GUARDIAN_VOICES`: Magma Cavern Pit, Waterfall Pond, Final Maze, Mt. Steel
Depths, Great Canyon, Lush Prairie, Sky Peak Pass, Amp Plains, Northern
Desert, #28 to #45) are story bosses (`storyBossDungeons`), so the line
meets each one as a `boss` point when its door is open, as it meets Buried
Relic or the Aegis Caves. They are optional: no beat or gate asks for them,
and the story finishes without them. A post-game guardian on the plain
template (Craggy Coast, #47, and on) is not on the line at all.

## §3 Compatibility: untangling `index`

This is the bulk of the engineering, and most of it is about *not* breaking
things.

### 3.1 What `index` is today

| Role | Call sites |
|---|---|
| Unlock order | `ProgressService.isUnlocked(index)`; `database.service.ts:329` `highestUnlockedIndex: max(current, index + 1)` |
| Difficulty | `dungeonLevel(index)`, `recommendedLevel(index)`, `bossLevel`, `enemyLevelForFloor` |
| Floor count | `floorsForDungeon(index)`, called inside the registry's `def()` factory |
| Display band | `rankBand(index)` |
| Rescue difficulty | `rescue.service.ts` — `min(5, max(1, ceil(job.dungeonIndex / 21)))` |
| Rescue board filter | `bulletin-board-dialog.component.ts:456` — `j.dungeonIndex <= progress.highestUnlockedIndex` |
| **Server-side sanity check** | api-time `claimRescue` / `completeBoardMission` — `job.dungeonIndex > highestUnlocked` → `Forbidden` |
| Shared contracts | `DEFAULT_BOARD_DUNGEONS` (`libs/pmd-shared/pmd-contracts/src/mission.ts`); `libs/pmd-shared/pmd-contracts/src/board-gen.ts` `difficultyFor(index)` |
| Pit | `pit-config.ts` — **positional**, `DUNGEON_REGISTRY[segment % length]`, not index-keyed |
| Array identity | `getDungeonByIndex` → `DUNGEON_REGISTRY[index - 1]` — position ≡ index − 1 is an invariant |
| Goldens | `dungeon-registry.spec.ts`, `validate-dungeon-registry.ts` (contiguous 1..104) |

### 3.2 Correction: spawn tables are **not** keyed by index

`dungeon-spawn-tables.generated.ts` is
`Record<string, SpawnEntry[]>` **keyed by `DungeonDef.id`**, and the only runtime
consumer is `dungeon-run.service.ts:263` → `DUNGEON_SPAWN_TABLES[def.id] ?? []`.
`index` is a *generation input* — `scripts/generate-spawn-tables.ts` calls
`dungeonLevel(dungeon.index)` to pick the evolution-stage and BST band — not a
lookup key.

**Consequence:** decoupling `index` does not invalidate the 30k-line generated
file. Regeneration is needed **per dungeon, and only where re-tiering moves that
dungeon's level enough to change its stage/BST band.** §7's M-C sequences this so
the refactor commit and the retune commit are separate and separately
reviewable.

**Related hazard, worth stating once:** `id` is derived from `displayName` inside
the private `def()` factory
(`displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')`). Renaming a dungeon
silently changes its save key, its spawn-table key, and its mission `dungeonId`.
Any region-motivated rename must set `id` explicitly and keep the old string.

### 3.3 The decision: keep `index`, strip it of meaning

`index` stays. It remains contiguous 1..104 in National Dex order, the array
invariant holds, `validate-dungeon-registry.ts` keeps passing unchanged, and it
keeps feeding rescue difficulty, `board-gen.difficultyFor`, and the pit. Those
are cross-repo contracts (`libs/pmd-shared/pmd-contracts` is consumed by api-time, which is
a separate submodule) and changing them costs a coordinated three-repo release
for zero gameplay benefit.

What `index` stops being: **the unlock order**, **the difficulty curve**, and
**the floor curve**. That is the minimal cut, and it is the whole change.

### 3.4 The server guard, solved without touching the server

api-time rejects a rescue claim when `job.dungeonIndex > highestUnlockedIndex`
from the synced blob. Under a web, that comparison is meaningless — you might
have dungeon 40 open without 20.

**Solution:** keep syncing `highestUnlockedIndex`, recomputed as
`max(index over unlockedIds)` on every unlock. It degrades from a rule into a
*permissive upper bound*, which is exactly what an anti-abuse sanity check
should be (doc 09 already accepts client-authoritative progress and applies
checks only at cross-player surfaces). The **client** filter changes from
`j.dungeonIndex <= highestUnlockedIndex` to `progress.isUnlocked(job.dungeonId)`,
which is stricter and correct.

**Cost: zero contract change, zero api-time change, one client line.**
`PmdProgressSchema.highestUnlockedIndex` keeps its `max(105)` bound and its
meaning-for-the-server.

### 3.5 Migration: what happens to real saves

The repo has exactly one migration pattern and every collection follows it:
**additive optional fields, an identity strategy, and backfill deferred to a lazy
runtime path** (`StoryStateService.cast()` is the model). There is not one
non-identity migration in the codebase, so this is not the change to invent one
on.

| Collection | Change | Strategy |
|---|---|---|
| `pmdProgress` | v1 → v2: add optional `unlockedIds: string[]` | identity (`2: (d) => d`) |
| `pmdProfile` `story` | add optional `standing`, `tokens`, `keys` | none needed — `story` is a bare `{type:'object'}`; extend `PmdStoryRecord` + `EMPTY_RECORD`, exactly as `witnessed` already is |

**Lazy backfill, on first read in `ProgressService`:**

```
unlockedIds ??= { d.id | d.index <= highestUnlockedIndex } ∪ clearedIds
```

**The hard rule: no existing player is ever re-locked out of a dungeon they
could already enter.** An old save's open doors stay open, grandfathered, even
where the new web would not have opened them yet. A player mid-game keeps their
whole map; the web governs what opens *next*. This is non-negotiable and belongs
in the M-B test suite as an explicit case.

`highestUnlockedIndex` is retained and maintained (§3.4), so a v2 client and the
server keep agreeing.

### 3.6 The blocking prerequisite

`PmdProfileSchema` in `libs/pmd-shared/pmd-contracts/src/save-schema.ts` declares no
`story`, `heroRosterId`, `partnerRosterId` or `bankMoney`, and `z.object` strips
unknown keys. `SyncService.buildSaveBlob()` ends with
`PmdSaveBlobSchema.parse(blob)` — so **the entire structured story record is
discarded before the PUT**, and `restoreFromServer()` → `importBlob()` wipes the
local profile and reinserts the stripped version. Beats, choices, cast anchors
and (soon) standings/tokens/keys do not survive a cloud restore today.

Note what this is and is not: it is a **sync** bug, not an offline one. The local
RxDB record is correct and an offline player loses nothing, ever. It bites
precisely when a player signs in on a second device — which is the moment the
game promises their story is safe.

Fix = extend `PmdProfileSchema`, bump `SAVE_SCHEMA_VERSION` 1 → 2, teach the
server to accept both. Three repos (`libs/pmd-shared/pmd-contracts` + its checked-in
`dist/`, the api-time submodule, pmd-online). It is milestone **M-A** and it
blocks every persistent mechanism in both documents.

## §4 The unique-interactions catalog

Every row states what it gates, how often, which side of the client/server split
it lives on, and what happens with no network.

| Interaction | What it gates | Cadence | Side | Offline |
|---|---|---|---|---|
| **Munchlax's rock-paper-scissors** | Opens the Play Yard branch; a 5-day win streak yields a key | 1 scoring play per day key; unlimited unscored practice | **Client.** Day key server-preferred (§6). The *outcome* is never seeded — it is a game of choice. Munchlax's daily **bias** is seeded from the day key, so his tell (his chatter that morning) is honest and the same for everyone. | Plays normally on the local day key |
| **The well's coin flip** | Nothing hard. Pity counter guarantees the good prize on the 7th flip | 1 per day key | **Client outcome, server-preferred day.** Eligibility is `dayKey !== profile.lastFlipDay`. Verifying a coin flip server-side would protect nothing in an economy that is already client-authoritative (doc 09), so no route is proposed for it. | Flips normally |
| **The daily hub visitor** | Some carry a token or key — never as the only path | 1 per day key, ~30 rotation | **Server-preferred.** Shipped as `GET pmd/daily` → `{ dayKey, … }`; the visitor comes from `hubVisitorForDayKey` in `libs/pmd-shared/pmd-contracts/src/daily-gen.ts` (the proposal's `visitorId` / `rotationIndex` names were not used) | **Same visitor appears**, from the identical pure function on the device clock |
| **Weekday regulars** | Flavor + one weekly token | Weekly | Client, off the same day key | Identical |
| **Gang favors** (spend tokens) | Region travel | Per token | Client, local state | Identical |
| **Lantern wall** | A festival beat + cosmetic | Festival windows | Server (`POST/GET pmd/lanterns`), closed vocabulary | Yours renders + an authored set; **the beat completes** (doc 20 §6) |
| **Vow echoes at the well** | Flavor | On vow | Server (`GET pmd/well`) | ~20 authored "old echoes" |
| **The chorus** | Nothing — cosmetic | Continuous | Server (`GET pmd/chorus`) | Authored baseline |
| **Rescue jobs** (shipped) | Nothing in the web | — | Server | Tab empty; own collapse resolves locally (§6) |
| **Raid week** (shipped) | Nothing in the web | Weekly | Server-preferred, `RaidScheduleService` | Local ISO week — already implemented |

### 4.1 Two rules that keep this humane

**No gate may have a daily interaction as its only path.** Every daily-gated key
also has a slower non-daily route (a token chain, a quest, a purchase). Without
this rule the game becomes a chore-lock: a player who wants to progress on a
Saturday afternoon is told to come back tomorrow. It is also, not incidentally,
what makes the whole catalog compatible with §6 — an offline player who
mistrusts their own clock still has a road.

**No daily interaction may be missable.** Tokens accrue; streaks are the only
thing that resets, and streaks gate a cosmetic-adjacent key with a slow
alternative.

### 4.2 `GET pmd/day` — the one new route

> **Shipped as `GET pmd/daily` (corrected 2026-09-21.)** Client side:
> `core/services/daily-cycle/daily-cycle.service.ts`. Every `pmd/day` below is the
> proposal's name for it, not a route that exists.

Follows the `board`/`raid` template exactly: one Zod schema in
`libs/pmd-shared/pmd-contracts`, one `createZodDto`, one `PmdService` method, one
`PmdController` handler. ~15 lines, no entity, no migration, no module wiring
(`PmdModule` is already registered).

It ships with a fix, not just a feature: **`GET /pmd/board` and `GET /pmd/raid`
are behind a class-level `JwtAuthGuard` with no `@Public()` escape, and
`RaidScheduleService.fetchWeek()` sends no `Authorization` header.** Every call
401s and silently takes the local-clock fallback, so the "server owns the clock"
design is currently inert and the server route is effectively dead code. None of
the three handlers reads `@AuthUser()`, and guests must be able to play, so the
fix is `@Public()` on all three. Doc 09 §3's blanket "all routes guarded" rule
predates the existence of unauthenticated content routes and should be amended
to say so.

> **Fixed 2026-09-28.** Until then the `@Public()` half had not landed, and
> production showed it: a signed-in player opening the dungeon map got
> `GET /pmd/raid` → 401 six times in forty minutes while `PUT /pmd/save` from
> the same session authenticated. The raid call sends no token at all; the
> daily call sends one only when it holds a valid one, and `PUT /pmd/save`
> does not fire at all without one — so the save never shows the 401 the
> clock reads did. All three reads are now `@Public()` in api-time, throttled
> per IP for a guest (per account when a token is sent) under `clock-read`.

### 4.3 Accessibility (WCAG 2.2 AA, repo-wide requirement)

- **RPS**: a three-option listbox — keyboard (arrows + enter), gamepad
  (`LibGamepadService`), and touch all first-class. **No time pressure.** The
  tell is conveyed in Munchlax's dialogue, never by color alone. Result
  announced in a live region, not just animated.
- **Coin flip**: a button; result in a live region; the flip animation honors
  the app-level reduced-motion opt-out and the outcome is readable without it.
- **Visitor scenes**: the existing `StoryTextDialog` path, already compliant.
- **Region map**: every region reachable by keyboard and gamepad; locked regions
  expose their state as text, not as a dimmed color.

## §5 Home building — where it attaches, and what it honestly costs

Design-only. It gets its own document (`22-home-building.md`) and its own
milestone; this section exists to confirm the attachment points and that nothing
here blocks it.

**Where it attaches.** A `home` station in the hub (`HubStation` + a Tiled
"Stations" point, the same as every other station) leading to a `home` region —
a small owned map. Persistence is a new RxDB collection `pmdHome` (layout, owned
furniture, unlock state), carried as **one new optional field** in the save blob,
which is the *same* M-A prerequisite as the story record.

**What it costs, honestly.** The code is the cheap half: a grid placement editor,
collision, serialize/load, a rendering pass, an economy sink. The expensive half
is **art** — PMD has no furniture atlas, and the CDN's 145 tilesets and 950
Pokémon sprites contain nothing usable as placeable objects. A furniture
catalog is a commissioned or generated asset set with a hand-cleanup pass (doc
14 §5's Tier-2 pipeline is the precedent, and it is honest about AI output
needing hand-truing). **Assume the art dominates the schedule.**

**Multiplayer.** Live visiting is feasible with no server: a home layout is
bucket-2 owner-authoritative (doc 10 §2.1) and rides a snapshot channel like any
other owned state. **Asynchronous** visiting — walking through a friend's house
while they are offline — needs the server to hold the layout, which is a small
cross-player-data route, not a game server. Both are viable; the async version
costs one entity.

**Offline.** The whole feature is local by construction: your house is your save.
Visiting is the only networked part, and it degrades to "not available".

**Nothing in this rework blocks it, and two things help it:** regions give the
house a place to *be*, and the token economy (§2.4b) gives it a currency that
already exists.

## §6 Offline behavior

**The rule.** The game is fully playable offline, including saving progress. A
player with no network, or whose api-time connection fails, gets a working game
— not a degraded one that blocks. This has the same force as the
client-authoritative persistence rule, and it is a design constraint, not an
error-handling concern.

**Acceptable answers, in order of preference:**

1. **Deterministic local computation from the same shared tables.** The
   precedent is exact and already shipped: `RaidScheduleService` prefers
   api-time's clock, falls back to the device clock, and carries
   `source: 'server' | 'local'` so callers know which they got. The pure
   day/week math lives in `@singularity/pmd-contracts` and is shared *verbatim*
   between both apps — that sharing is what makes the fallback produce the same
   answer rather than a different one.
2. **A hardcoded default** — a fixed visitor, a fixed roster, a fixed set of
   lines — where a deterministic answer is impossible.
3. **Silently not happening**, and only where the content is genuinely optional.
   A daily visitor that does not appear is fine. A progression gate that cannot
   be opened is not.

**Never acceptable:** an error dialog, a spinner that never resolves, a blocked
hub, a story beat that cannot advance, or a save lost because a sync failed.

### 6.1 Two consequences, stated as rules

**OFF-1 — no progression gate may depend on a server answer.** Every `Gate` kind
in §2.1 reads RxDB and nothing else. There is no `{ kind: 'server' }` and there
must never be one: a gate that needed api-time would leave an offline player
stuck forever, with no recovery and no explanation. Tokens, keys, beats, clears
and choices are all local writes to the local database, and the sync is a backup
of them, never a source of them.

**OFF-2 — the multiplayer layer enriches a complete game; it never fills a hole
in one.** Doc 20 §6's rules MP-1/2/3 are the narrative statement of this. Every
beat, reveal and ending is reachable solo and offline. For each woven idea, doc
20 §6 names the specific authored thing the offline player sees instead — not
"it fails gracefully", but a written fallback that was designed on purpose.

### 6.2 The audit

Every mechanism in this document, against the rule:

| Mechanism | Offline answer | Kind |
|---|---|---|
| **Saving progress** | RxDB is the authority. Sync is a throttled snapshot backup (`PUSH_THROTTLE_MS`, `markDirty()`); a failed push is a no-op that retries. **No save is ever lost to a sync failure.** | 1 |
| All `Gate` evaluation | Local RxDB read (OFF-1) | 1 |
| Unlocks, `unlockedIds`, clears | Local write | 1 |
| Tokens, keys, Refrain fragments | Local write | 1 |
| Story beats, choices, standings | Local write | 1 |
| Region travel | Local gate evaluation | 1 |
| Revisit variants & recruit-on-revisit | Local | 1 |
| Difficulty tiers, floor counts | Static config | 1 |
| **Day key** (`dayKey`) | Shipped: `GET pmd/daily` preferred; device clock fallback via `utcDayKey`; `source: 'server' \| 'local'` carried, exactly as `RaidScheduleService` does (`DailyCycleService`) | 1 |
| **Daily visitor** | Same pure rotation over the same table on the local day key — **the same visitor appears** | 1 |
| Weekday regulars, market day | Local day key | 1 |
| Token day-caps | Local day key | 1 |
| RPS gate | Fully local; bias seeded from the local day key | 1 |
| Coin flip | Fully local; eligibility from the local day key | 1 |
| Ambient chatter (doc 20 §5) | Config module + local day key; no degradation at all | 1 |
| Daily mission board | Already local — `bulletin-board-dialog` calls `generateDailyBoard()` directly; the route has no consumer today | 1 |
| Raid week | Already implemented: local ISO week fallback | 1 |
| **Well of Answers** | ~20 authored "old echoes" | 2 |
| **Lantern wall** | Your lantern is stored locally and queued; wall shows yours + an authored set; **the festival beat completes** | 2 |
| Rescue board (browsing) | Empty tab with one authored line | 3 |
| Witnessed scenes | Does not happen; your own game plays every scene at full length | 3 |
| Threadlight | Does not happen; every destination reachable solo | 3 |
| Chorus counter | Authored baseline; cosmetic, nothing reads it | 3 |
| Home building | Entirely local; only *visiting* is networked | 1 |

### 6.3 The one real offline hazard: SOS collapse

Doc 05 ships a rule that a run awaiting rescue **blocks new story expeditions**.
Read naively, that strands an offline player: they collapse, the
`POST /pmd/rescues` never lands, and they are behind a lock whose release
condition lives on a server they cannot reach.

**Required behavior:**

1. **The SOS block arms only on a confirmed post.** If the rescue post fails or
   the player is offline, the run is a normal collapse — no block, ever.
2. **Abandon-or-resume is always available locally**, with no network, from the
   expedition board. The parked `runState` doc and its single-consumption
   inventory rule (doc 05) already make this correct; it just must not be gated
   behind a server round-trip.
3. **An offline collapse is never a worse outcome than an online one** — at
   worst the player forfeits the *chance* of a rescue, which is the optional
   part.

This is the only place in either document where the offline rule changes a
shipped behavior rather than constraining a new one, and it needs a test.

## §7 Build order

Each milestone is shippable on its own and sized for a single agent to take as
one ticket.

| # | Milestone | Size | What lands | Gate to ship |
|---|---|---|---|---|
| **M-A** | **Save-contract repair** ✅ (#27) | S | `story`, `heroRosterId`, `partnerRosterId`, `bankMoney` added to `PmdProfileSchema`; `SAVE_SCHEMA_VERSION` 1 → 2; server accepts both. Three repos + `libs/pmd-shared/pmd-contracts` `dist/` rebuild. | **Blocking.** Round-trip test: save with beats/choices → push → restore → beats/choices intact |
| **M-B** | **Unlock decoupling** ✅ 2026-09-21 | M | `Gate` type; `unlock` on every entry; `isUnlocked(id)`; `pmdProgress` v2 + `unlockedIds` + lazy backfill; rescue filter switched to id; `highestUnlockedIndex` maintained as `max(index)` | Existing goldens green. Explicit test: a v1 save keeps every door it had |
| **M-C** | **Difficulty decoupling** ◐ (authored floors 2026-10-26; `dungeonLevel` still takes `index`, no `tier`) | M | Two commits. (1) `tier` + `levelOffset` + authored `floors`; `dungeonLevel(def)` / `floorsFor(def)` take the def; data seeded from the current formulas so output is *identical* — golden asserts `tierLevel(def) === dungeonLevel(def.index)` for all 104. (2) Separately: retune, spine floors capped ~20, shorts to 5–8; regenerate only the spawn pools whose band moved | Commit 1 is a pure refactor and reviewable as one |
| **M-D** | **Regions & travel** ◐ 2026-09-21 | M | `RegionDef`; region-grouped dungeon select (a11y per §4.3); travel gates — all ten regions shipped as data. What is NOT here: the acorn boulder itself, because tokens are M-E, so the Northern Reach's doc-§2.4d road rides alongside two that exist today | Keyboard + gamepad navigable |
| **M-E** | **Revisit economy** | M | Tokens, per-day-key caps, revisit boss variants, the collection UI, Refrain fragments | Caps hold across a clock change |
| **M-F** | **Server day cycle** ✅ 2026-09-28 | S | **Client half SHIPPED** as `GET pmd/daily` + `DailyCycleService` (`core/services/daily-cycle/daily-cycle.service.ts`) and `utcDayKey`/`localDayKey` in `libs/pmd-shared/pmd-contracts/src/day-key.ts` — note the route is `pmd/daily` and the class is `DailyCycleService`, neither of them the name proposed here. Server half shipped 2026-09-28: `@Public()` plus a `clock-read` throttle on `board`/`raid`/`daily` in api-time | **Also repairs the live raid 401** (seen in production 2026-09-28). Offline test: airplane mode yields the same visitor |
| **M-G** | **Daily visitor** ◐ (24 personas, drawn in the square; no visitor kinds) | M | Rotation table (~30), visitor scenes, i18n, the four visitor kinds | Offline parity test |
| **M-H** | **Minigames** | M | RPS + coin flip + their a11y + pity counter | WCAG audit per §4.3 |
| **M-I** | **Ambient chatter** ✅ (`hub-chatter.ts`; `story.standing` is read but never written) | M | `hub-chatter.ts`, `story.standing`, pair staging, i18n, `validate-story-keys` taught to read config modules | Chatter identical for two peers in one square |
| **M-J** | **Threads on the web** ✗ (re-scoped 2026-11-03 to doc 68's four acts) | L (content) | Acts 2–3 re-mapped onto threads/regions; doc 20's cast writing lands here. _Since 2026-11-03: Act 2 of [doc 68](68-four-act-spine.md)'s four-act spine, one act at a time with owner approval_ | Spine completable with zero threads finished |
| **M-K** | **Home building** | — | Own doc (`22-home-building.md`), own milestone, after M-A | — |

**Recommended order:** M-A → M-B → M-C → M-F → M-D → M-E → M-G → M-H → M-I →
M-J. M-A first because everything persists through it; M-F early because it is
small and fixes a live bug; M-J last because it is content and wants the
structure finished.

**What actually shipped on 2026-09-21, and how it deviates.** M-B and M-D
landed together, because M-B's "zero visible change" gate turned out to be the
wrong shape for the work: the `unlock: {kind:'cleared', dungeonId: <previous>}`
default it proposes is the linear chain re-typed, and a table of 104 of those
is a refactor nobody can review for *design*. What went in is the real web —
ten regions, ten lateral routes, the §2.4 worked examples — so the visible
change is the one this document asks for, and the compatibility guarantee is
carried by §3.5's grandfathering rather than by the gates being a no-op.

Three places where the table deviates from this document, each because the
mechanism it names is a later milestone, and each written as an `any` so the
document's version is the FIRST branch and turns on for free when it lands:

- §2.4c's two rubbings (`{kind:'cleared', …, times: 2}`) is one rubbing —
  clear counts are not persisted until M-E, so `times: 2` is a door with no key.
- §2.4d's three acorns is one of three roads to the Northern Reach; tokens are
  M-E.
- Story-beat anchors above Act 1 (`act2.rayquaza-summons`,
  `act3.the-road-north`, `cipher.scholars-hired`) are declared and inert;
  Acts 2–3 are M-J. _(2026-11-03: the act2/act3 names come from the eight-act spine;
  doc 68's four acts may rename them.)_ `regions.config.spec.ts` plays the whole web out from a
  fresh save with no beats, no tokens, no keys and rank 1, and fails if any of
  the 104 is unreachable.

## Definition of done

_Ticked items landed 2026-09-21 (M-B + the unlock half of M-D). The table
itself is `shared/config/regions/regions.config.ts`; the evaluator is
`features/story/lib/progression/unlock.ts` over the existing `gate.ts`; the service is
`features/story/services/progression.service.ts`._

- [x] `Gate` type + `unlock` / `region` / `role` on every dungeon — as a
      placement table beside the registry rather than fields on `DungeonDef`,
      so `dungeon-registry.ts` keeps being the dependency-free file the node
      content scripts import and `index` stays an id (§3.3). `tier` and
      authored `floors` are M-C and are NOT in it.
- [x] `RegionDef` + `ThreadDef` config modules. Thread anchors (doc 14 §8) are
      not carried yet — threads here own a dungeon cluster and a gate, not
      per-beat anchors; that arrives with M-J.
- [x] `ProgressService.isUnlocked(id)`; `pmdProgress` v2 + `unlockedIds` +
      lazy backfill (and `arrivedRegionIds` alongside it, for §2.2)
- [x] **No v1 save loses access to any dungeon it could already enter** —
      `progress-migration.spec.ts`, over a fixture of real-shaped v1 saves
- [x] `highestUnlockedIndex` maintained as `max(index over unlockedIds)`;
      api-time untouched. The client rescue filter is now
      `isUnlocked(job.dungeonId)` (§3.4)
- [x] Region-grouped dungeon select with lateral routes, keyboard + gamepad,
      and a locked row that states its reason in words (§4.3)
- [ ] `dungeonLevel` / floor count take a `DungeonDef`, not an index; goldens prove the refactor commit changes no output
- [ ] Spawn tables regenerated only for dungeons whose band moved; `validate-dungeon-registry` still green
- [x] ~~`GET pmd/day`~~ **`GET pmd/daily`** + `DayCycleService` with
      `source: 'server' \| 'local'` — **shipped as
      `core/services/daily-cycle/daily-cycle.service.ts` `DailyCycleService`**
      (route `pmd/daily`, not `pmd/day`; class `DailyCycleService`, not
      `DayCycleService`). It carries `source`, caches a server answer for the
      day, falls back to `utcDayKey(now)` with `source: 'local'`, and logs
      clock skew rather than silently preferring the device. The `@Public()`
      half landed in api-time on 2026-09-28 (`PmdController`, `clock-read`
      throttle), after the raid 401 was seen in production
- [x] ~~`todayUtcKey()`~~ **`utcDayKey()` / `localDayKey()`** in
      `pmd-contracts` — shipped, and as TWO functions rather than one, which
      is the part the ticket got wrong: `libs/pmd-shared/pmd-contracts/src/day-key.ts`
      documents the split (UTC for shared content, local for per-player
      pacing caps) because stamping one clock everywhere let a player west of
      UTC collect a second full ticket allowance early, every day. Six
      `toISOString().slice(0, 10)` literals remain in `src/` for
      non-day-key purposes
- [ ] **Offline audit (§6.2) holds: every row verified in airplane mode, including "the same daily visitor appears"**
- [ ] **SOS block arms only on a confirmed rescue post; offline collapse always resolvable locally** (§6.3)
- [x] No `Gate` kind reads the network (OFF-1) — `offline-gates.spec.ts`
      holds it structurally (the six modules the web is evaluated by may not
      name an HTTP client, and may inject only RxDB-backed services) and
      behaviorally (the whole web evaluated with `fetch`/`XMLHttpRequest`
      sabotaged gives byte-identical answers)
- [ ] WCAG 2.2 AA on the region map and both minigames (§4.3)

## Open items

What this proposal leaves undone, as of 2026-12-20. The unbuilt milestones
are still an automated job's proposal (the provenance line); none of them
was approved by the owner, so none has a ticket.

- none (automated-job proposal, never approved by the owner) M-C, the
  difficulty decoupling: `dungeonLevel` and the floor count still take
  `index`; there is no `tier` / `levelOffset`, no retune and no spawn-pool
  regeneration (§7 M-C, Definition of done). Authored floors shipped
  2026-10-26.
- none (automated-job proposal, never approved by the owner) M-E, the
  revisit economy: tokens and their day caps, persisted clear counts (so
  §2.4c's two rubbings are one today), revisit boss variants, Refrain
  fragments, the collection UI, and the acorn road to the Northern Reach
  (§2.4d, §7).
- none (automated-job proposal, never approved by the owner) M-G's four
  visitor kinds; the 24 daily personas ship without them (§7 M-G).
- none (automated-job proposal, never approved by the owner) M-I's
  `story.standing`: the chatter reads it and nothing writes it (§7 M-I).
- #155 #153 M-H, Munchlax's rock-paper-scissors and the well's coin flip
  (§4, §4.3). Doc 26 builds the Play Yard around them. The code has an
  `rps` station on the Guild Grounds and a coin flip in the casino; no doc
  records either ticket closed.
- none (owned by doc 68) M-J, threads on the web: re-scoped on 2026-11-03
  to doc 68's four-act spine, one act at a time with owner approval.
- none (verification, not build work; the SOS flow was rebuilt since) The
  Definition of done's unticked checks: the §6.2 offline audit in airplane
  mode, the §6.3 SOS rule and the §4.3 WCAG pass. The SOS flow now has
  offline rescue codes and a local Abandon on the expedition board, so
  §6.3's wording may no longer match the code; re-check it before filing.
