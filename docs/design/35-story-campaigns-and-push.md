# 35 — Campaigns, and the story that comes to you

_Provenance: **written by the owner** (2026-09-20, `6d415c6`). Automated jobs have since edited it in place as each part shipped._

**Status (2026-11-03): current, with a historical diagnosis.** The push model
(§2–§5), the campaign registry (§6–§7), save compatibility (§8) and the
glossary (§10) describe the shipped code. §1 is the diagnosis as of
2026-09-20 and is kept as written, with a note. Corrected on 2026-11-03: §4's
post row and §9's "not yet wired". Two campaigns are registered, `act1` and
`square` (`features/story/lib/campaigns/`); the next one is Act 2 of
[doc 68](68-four-act-spine.md) (four-act spine, draft).

_Status: first pass, 2026-09-20. Answers the owner's note: **"story line should
be less opt in. then when done main story, can have other story campaigns going
on. new dlc stories, etc"**._

_Two changes, and they are independent. **§2–§5 make the existing story push
itself at the player** instead of waiting to be found. **§6–§9 turn "the story"
from one Act-1-shaped object into a registry of campaigns**, so a second, third
or downloadable campaign is content and not a refactor. Act 1 is migrated onto
the registry as the first campaign and its behavior is preserved beat for
beat._

Binding documents this one does not restate: [doc 13](13-story-and-narrative.md)
(premise, cast anchoring, §14 localization rules), [doc 14](14-story-production.md)
(§3 keyed say pipeline, §8 the story record), [doc 15](15-act-1-playout.md) (the
Act 1 scene table — **unchanged by this doc**), [doc 20](20-story-overhaul.md)
(voice, the ambient layer), [doc 21](21-progression-web.md) (gates; this doc
reuses `Gate`/`GateSnapshot` verbatim and adds no gate kind).

**The offline rule binds here too** (doc 21 §6 OFF-1). The director is a pure
function over the local RxDB save. Nothing in this document can put a network
read on the path between a player walking into the square and a beat playing.

---

## §1 The diagnosis: what "opt in" actually means today

> **Historical, 2026-11-03.** This section describes 2026-09-20. Act 1 is now
> twelve beats in `ACT1_CAMPAIGN`, not nine: the tutorial, the home arrival
> and the two-part wrongness (`act1.wrongness-posted`, `act1.wrongness-1`)
> were added. The awakening is the beach cold open, not the first hub entry,
> and the bell follows Mt. Blaze. The director now runs every row below.

Act 1 is not opt-in *everywhere*, and saying so blurs the real problem. Nine
Act-1 scenes ship, and they split cleanly in two:

| Fires because the player *played* | Waits for the player to *go and get it* |
|---|---|
| `act1.awakening` — first hub entry | `act1.guild-induction` — walk into the guild desk |
| `act1.alakazam-sighting` — hub entry after dungeon 1 | `act1.wrongness-1` — open the bulletin board |
| `act1.first-graypatch` — dungeon 3, floor 3 | `square.chat-intro` — walk into the guild desk again |
| `act1.vignette-bell` — hub entry after dungeon 4 | `square.pond` — walk to the Landing's pier |
| `act1.bidoof` / `act1.mewtwo` / `act1.lugia` — boss floors | `square.post-intro` — walk into the post station |
| `square.charter` / `square.plot` — hub entry | `square.yard` — walk into the Guild Grounds yard |

The left column is already a push model; `HubWorldScene.maybePlayStoryCutscenes`
runs on every hub entry, walks a priority list, and plays **one** beat. That
function is the shape this document generalizes — it is not the problem.

The right column is the problem, and it is worse than "six optional scenes",
because of what hangs off one of them. `act1.guild-induction` only fires if the
player walks into the guild desk. `square.charter` is gated on it. **Every**
town feature in `town-features.ts` is gated on `square.charter` or on
`act1.guild-induction` directly — the pond, the yard, the dojo, the plot, the
post. A player who never walks into the guild desk has Act 1's dungeon spine
available to them and **none of its town half**, with no indication that
anything is missing. The story did not decide to withhold that; the player's
pathing did.

So the diagnosis is narrower and sharper than "the story is opt-in":

> **Some beats live at a place, and a beat that lives at a place only happens
> to players who walk to that place.** The game has no way to say "you have had
> long enough to find this; it is coming to you now."

## §2 The push model

Give every beat a **home** and a **patience**.

- **Home** — where the beat naturally belongs: a station, a district, a boss
  floor, or the square itself. A player who goes there gets the beat, exactly
  as today. This is not removed; it is the *good* case.
- **Patience** — how many qualifying moments the beat will wait at its home
  before it stops waiting. When patience runs out the beat is **pushed**: the
  director hands it over at the next hub entry whether or not the player went
  looking. Ampharos stops standing at the desk and walks into the square.

`patience: 0` means "push at the first opportunity", which is precisely what
the left-hand column of §1 already does. **That is the migration**: every beat
that pushes today is declared `patience: 0` and behaves identically. Only the
right-hand column gains a number greater than zero, and that is the entire
behavioral delta of §2–§5.

### §2.1 Moments — the clock the director runs on

A **moment** is a named point in play at which the director is allowed to think.
It is deliberately a small closed set, because every one of them is a wiring
point in a scene:

| Moment | Raised when |
|---|---|
| `hub-enter` | the player arrives in the square or a district |
| `dungeon-clear` | a dungeon is cleared (`where` = dungeon id) |
| `boss-floor` | the boss floor is staged (`where` = dungeon id) |
| `floor-enter` | a floor is staged (`where` = dungeon id) |
| `station` | the player walks into a station (`where` = station key) |

Moments are *not* frames or turns. They are the handful of instants at which a
cutscene could legally interrupt, which is why the list is short and why it maps
one-to-one onto call sites that already exist.

### §2.2 How a beat is chosen

`runStoryMoment(moment, snapshot, state)` is pure — no Angular, no IO, no
clock — and answers with at most one beat:

1. **Campaigns** whose `gate` passes and which are not complete, in `order`.
2. **Beats** inside them that are not already in `snapshot.beats` (i.e. never
   played) and whose `requires` gate passes. These are *due*.
3. A due beat is **eligible** if either:
   - the moment *is* its home (`via: 'home'`) — the player walked to it, and it
     always plays; or
   - `waiting >= patience`, the moment is in `pushAt`, the player has not
     deferred it past `MAX_BEAT_DEFERRALS`, and nothing is resting
     (`via: 'push'`).
4. Sort eligible beats: `home` before `push` (a player standing in front of the
   thing beats a summons), then `priority` descending, then `waiting`
   descending (the beat that has waited longest goes first), then campaign
   order, then declaration order.
5. Return the first. **One beat per moment, always** — doc 15's "the square
   breathes between scenes" rule, now enforced by the director rather than by a
   `return` in a scene.
6. **Then** advance every due beat's `waiting` counter by one, for beats this
   moment counts toward (`pushAt`, default `['hub-enter']`), and burn one
   moment of rest. Advancing *after* the decision is what makes `patience: N`
   mean "N qualifying moments of grace" — advance first and `patience: 0` and
   `patience: 1` become the same thing. A beat does not count a visit to its
   own home as waiting: the player came, and is about to get it.

After a pushed beat plays, a **rest** of `BEAT_REST_MOMENTS` moments is set;
while resting, nothing pushes. `via: 'home'` ignores rest entirely, because the
player asked for it.

**A beat whose home is the hub is therefore always a `home` delivery**, since
arriving in the square *is* arriving at its home. That is not an oversight —
it is exactly what `maybePlayStoryCutscenes` does today, and it is why the
migration is a no-op for `act1.awakening`, `act1.alakazam-sighting`,
`act1.vignette-bell`, `square.charter` and `square.plot`. Rest and dismissal
(§3) govern **pushes**: a beat that belongs in the square was never an
interruption to begin with, and one-beat-per-moment still holds.

## §3 Skippable, and staying skippable

"Less opt-in" is not "unskippable cutscenes", and the difference is a rule, not
a vibe:

- Every pushed beat is **dismissible** unless it declares `dismissible: false`.
  Only beats the player cannot avoid anyway declare that — boss-floor beats,
  which *are* the boss fight, and the injected graypatch room.
- Dismissing a push records `deferred[beatId] += 1` and resets `waiting` to 0.
  The beat backs all the way off and returns after another full patience
  window, so a dismissal buys real quiet, not a two-second reprieve.
- After `MAX_BEAT_DEFERRALS` (3) dismissals the beat **stops pushing
  permanently**. It reverts to `via: 'home'` only and stays there forever.
- **Nothing is ever lost, and nothing is ever locked out.** A beat that stopped
  pushing is still at its home, still due, still playable, and still counts for
  campaign completion when it plays.

The asymmetry is the design: the game gets three chances to bring the story to
you, and you get an unlimited number of chances to go and get it.

### §3.1 The nudge

Before a beat pushes, while it is still waiting at its home, it may declare a
`nudgeKey` — one `story.*` line the town says about it. That is the cheap half
of "less opt-in" and it costs no cutscene: the square mentions that Ampharos has
been asking after the team. A beat with no `nudgeKey` simply waits quietly.

`summonsKey` is the other half: the line that introduces the beat when it is
pushed rather than found, so a scene written for "you walked into the guild"
still reads right when the guild walks into you.

Both are i18n keys (doc 13 §14). There are no inline strings anywhere in this
system.

## §4 What Act 1 actually gets

The numbers, in one table. Everything not listed is `patience: 0` and unchanged.

| Beat | Home | Patience | What changes |
|---|---|---|---|
| `act1.guild-induction` | `station:guild` | 1 | One hub entry to find the desk. Then Ampharos comes to the square. **This is the important one** — it un-gates the whole town half. |
| `act1.wrongness-1` | `board` | 2 | The canceled-escort note gets read aloud in the square if the board goes unopened. |
| `square.chat-intro` | `station:guild` | 1 | The Quick Chat badge is handed over rather than collected. |
| `square.pond` | `district:landing` | 2 | Whiscash sends word up from the pier. |
| `square.post-intro` | `district:landing` | 2 | Pelipper delivers, which is the joke. (The post moved to the Landing with doc 32, so its home is the district, corrected 2026-11-03.) |
| `square.yard` | `district:guild-grounds` | 2 | Munchlax comes to find the team. |

Six beats gain a number. No beat changes its trigger condition, its gate, its
content, its i18n namespace or its id. A save mid-Act-1 sees exactly the beats
it has not seen yet, in the order it would have seen them, and some of them
arrive rather than waiting.

## §5 Cadence, and why this cannot become a cutscene hose

Three separate brakes, each of which alone is sufficient:

1. **One beat per moment** (§2.2 step 6).
2. **Rest between pushes** — `BEAT_REST_MOMENTS`, so two pushed beats never land
   back to back even when both are overdue.
3. **Patience is per beat, waiting is per beat.** Beats become due at different
   times and wait independently; there is no "flush the queue" path.

The worst case is therefore: one beat, then a rest, then one beat. That is the
cadence doc 13 §5 already budgets for.

---

## §6 The campaign registry

Today the story is one object shaped like Act 1. The beat list is spread across
an `if`-chain in `HubWorldScene`, a second one in `DungeonScene`, and three
district scenes; "the story" is whatever those chains happen to agree on. There
is nowhere to put a second story, and no way to ask "is the main story done".

A **campaign** is the unit that fixes that:

```ts
interface StoryCampaign {
    id: string;                        // 'act1', 'square', 'dlc-frozen-coast'
    order: number;                     // tie-break only; gates decide availability
    nameKey: string;                   // story.campaign.<id>.name
    blurbKey?: string;                 // one line for a campaign list
    gate?: Gate;                       // when the campaign becomes active
    completionBeat?: string;           // stamped when every required beat is played
    beats: readonly StoryBeatDef[];
}
```

and a beat is the §2 shape:

```ts
interface StoryBeatDef {
    id: string;                        // 'act1.guild-induction' — the SAME id markBeat() takes
    requires?: Gate;
    home: StoryBeatHome;               // hub | station | district | boss | floor | board
    pushAt?: readonly StoryMomentKind[];
    patience?: number;                 // default 0 — pushes at once
    priority?: number;                 // default 0
    required?: boolean;                // default true — counts for completion
    dismissible?: boolean;             // default true
    nudgeKey?: string;
    summonsKey?: string;
}
```

Two campaigns ship: **`act1`** (doc 15's nine scenes) and **`square`** (doc 19's
town-feature unlocks, which were always a separate arc and are now allowed to
say so). `square`'s gate is `{ kind: 'beat', beat: 'act1.guild-induction' }` —
the dependency that was previously buried in five `if` conditions, written once.

### §6.1 No new gate kind

A campaign's availability is a `Gate` from `shared/lib/progression-gate/gate.ts`,
evaluated by the existing `evaluateGate` against the existing `GateSnapshot`. A
"campaign X is finished" gate is expressed as `{ kind: 'beat', beat: <X's
completionBeat> }`, which works because **every campaign declares a completion
beat and the director stamps it**. Act 1's is `act1.complete`, which
`DungeonScene` already writes after Lugia — so the post-main gate exists in every
save that finished the game before this document did.

This is deliberate. Adding a `{ kind: 'campaign' }` gate kind would make every
consumer of `Gate` (town features, home deeds, dungeon unlocks) need to
understand campaigns. Stamping a beat means they already do.

### §6.2 Ordering

Campaigns are **not a queue**. `order` is a tie-break for two campaigns that
are simultaneously active and simultaneously have a beat due; availability is
decided entirely by `gate`. Several campaigns running at once is the expected
state after the main story — that is the thing the owner asked for — and the
cadence brakes in §5 are what keeps that from being noise.

### §6.3 Completion

A campaign is complete when every beat with `required: true` is in
`snapshot.beats`. Completion is therefore **derived**, not stored: it cannot
drift from the beats, and it self-heals if content is added to a campaign later
(adding a required beat to a shipped campaign re-opens it, which is the correct
behavior for a content patch).

What *is* stored is `completedAt` — the timestamp the campaign was first
observed complete — because a derived boolean cannot tell you *when*, and a
campaign list wants to say "finished".


_Note, 2026-11-03: `square.complete` is stamped only through the director's
`played()` path. The post intro and any directly marked pond, yard or chat
beat skip the completion check, and nothing reads the beat yet (doc 61 §3.1,
§5 item 3)._

## §7 Adding a campaign, including DLC

Everything a new campaign needs, and nothing else:

1. **One module** under `features/story/lib/campaigns/` exporting a
   `StoryCampaign`, gated on whatever should open it —
   `{ kind: 'beat', beat: 'act1.complete' }` for a post-main campaign.
2. **Its i18n keys** in `public/i18n/{en,es,ja}.json` under
   `story.<campaignId>.*`, plus `story.campaign.<id>.name`. _(Owner,
   2026-11-03: only English is required for new acts; es/ja may follow.)_
3. **One line** in `campaigns/index.ts` registering it.
4. **Its scenes**, wired where any cutscene is wired.

**There is no step 5, and in particular there is no schema migration.** Campaign
scheduling state is a record keyed by campaign id inside the story record, which
is a freeform object in the RxDB profile schema and a `.passthrough()` object in
`PmdStoryRecordSchema`. A campaign id the client has never heard of survives a
save round-trip through api-time untouched — the contract's own comment
anticipates exactly this ("doc 20/21 add `standing`, `tokens` and `keys` to this
record later"). So:

- A DLC campaign's state appears the first time its first beat becomes due.
- Uninstalling a DLC campaign leaves its state in the save, inert, and
  reinstalling it resumes.
- The registry ignores state for campaigns it does not know (`byId` is walked
  from the registry, never from the save), and **never deletes it**.

`registerStoryCampaign()` is a runtime call rather than a static array for this
reason: a DLC bundle that is lazily loaded registers itself on load, and the
director picks it up at the next moment.

## §8 Save compatibility

**The single rule that makes this safe: the push model adds *scheduling* state,
never *truth* state.**

Whether a beat has happened is, and remains, `story.beats['spine.<id>'] === true`
— written by `StoryStateService.markBeat`, read by `hasBeat`, mirrored to the
flat `storyFlags` kebab boolean exactly as before. The director asks that
question first for every beat it considers. It follows that:

- **A mid-Act-1 save needs no backfill at all.** Its played beats are already
  recorded in the only place that matters, and a beat already in `beats` is
  never due, so it can never be re-shown. This is the property the operator
  asked for, and it is structural rather than tested-into-existence.
- The migration is purely additive: stamp `v: 2` and create an empty
  `campaigns` container.
- The migration is **idempotent** and **lossless**: it spreads whatever it
  found, so a newer client's unknown fields survive a round-trip through an
  older one.

### §8.1 The record, versioned

```
story = {
  v: 2,                           // absent === 1
  beats:     { 'spine.act1.awakening': true, ... },   // unchanged
  choices:   { 'spine.awakening-anthony': 'yes' },    // unchanged
  witnessed: { ... },                                 // unchanged
  campaigns: {
    rest: 0,
    byId: {
      act1:   { waiting: { 'act1.guild-induction': 1 }, deferred: {}, startedAt, completedAt? },
      square: { ... },
    },
  },
}
```

`migrateStoryRecord()` runs on read, not on write, and runs on every read — it
is cheap and pure, and doing it on read means a save that was written by an
older client, restored from a cloud blob, or imported from a peer is migrated
the moment it is looked at rather than the next time it happens to be written.

### §8.2 What v1 → v2 does derive

One thing, because it is free and makes the campaign list honest on the first
frame: `startedAt`/`completedAt` are seeded from the beats already present. A
save that finished Act 1 before this shipped reads as complete immediately, and
its post-main campaigns are available at the next hub entry rather than after
some invisible re-trigger. Both fields are derived from `beats`, so seeding them
is idempotent and cannot disagree with the truth state.

### §8.3 Forward compatibility

A record whose `v` is **greater** than this client's is returned untouched. An
older client must not "migrate" a newer record down; it reads the fields it
knows, ignores the rest, and writes back what it read. Combined with the
passthrough contract, that makes the story record safe to round-trip through any
two clients in either order.

## §9 What this document does not do

Honesty section, because the alternative is a design doc that reads as a
shipping claim.

- **It writes no new story content.** No new campaign is authored here. §7 is
  the recipe and there is a registry test that exercises it with a fixture
  campaign; the first real post-main campaign is a separate content ticket. _(2026-11-03:
  still unfiled; Act 2 of doc 68 is next, after its playout is approved.)_
- ~~**The director is not yet wired into the scenes.**~~ **Wired (corrected
  2026-11-03):** `hub-world.scene.ts` switches on the due beat id, and the
  boss floor, the Landing, the Guild Grounds and the plot raise moments. The
  rest of this item is the plan as written: the registry, the director,
  the record migration and the state service are implemented and tested; the
  call sites (`HubWorldScene.maybePlayStoryCutscenes`, `DungeonScene`'s boss
  hooks, the three district scenes, the bulletin board) are a separate,
  mechanical change: each `if (gate && !hasBeat(x))` chain becomes
  `const due = await director.moment(...)` plus a `switch` on `due.beat.id` over
  the same scene bodies that exist today. Until then the registry is the
  *declaration* of the story and the scenes are still its *execution*, and
  `campaign-registry.spec.ts` asserts the two agree on the beat ids.
- **It adds no gate kind, no RxDB schema version, and no contracts change** —
  see §6.1 and §7.

## §10 Glossary of the new persistent keys

| Key | Meaning | Written by |
|---|---|---|
| `story.v` | story-record version (absent = 1) | `migrateStoryRecord` |
| `story.campaigns.rest` | moments remaining before another push may land | director |
| `story.campaigns.byId.<id>.waiting.<beatId>` | qualifying moments the beat has waited at its home | director |
| `story.campaigns.byId.<id>.deferred.<beatId>` | times the player dismissed this beat's push | director |
| `story.campaigns.byId.<id>.startedAt` | ISO stamp, first beat of the campaign played | director |
| `story.campaigns.byId.<id>.completedAt` | ISO stamp, campaign first observed complete | director |

Every one of them is inside `story`, which is a freeform object in the RxDB
profile schema and a passthrough object in the save contract. Adding another row
to this table costs nothing.

### Home arrival and cold starts (2026-10-13)

The tutorial reward handoff calls `HomeDeedsService.grantTutorialPlot()` and
transitions to `Scenes.Plot` (with HubWorld registered for district exits and
party follow). This grants the tier-0 starter tent and stamps `square.plot`,
opening the west road using its existing gate. PlotScene stages the
Partner's welcome after the map fades in, cast from the party as it stands:
the Partner walks to the map's east exit, points toward town, and sets out the
plan (explore the world, recover the hero's memories), which the hero, unsure,
goes along with (doc 15, "The home welcome"). Successful dialogue records `home.arrival`.

Until the tutorial handoff lands, Persian's existing `square.plot` grant also
transitions to the plot. Old saves without a grant retain Persian's scene and
the closed west-road line. A save with an existing home is never downgraded by
a resumed tutorial grant. The welcome waits for a cast and an owned plot.

After `home.arrival`, Play cold-starts in the plaza, at HubWorld's
**spawnDefault**, like every other returning save (owner, 2026-11-01: the square
is where players head anyway, and the plot is one road west of it). Dungeon
returns retain their existing destinations. Only the tutorial's own seam starts
on the plot: a found child still owed the family's thanks, and a paid or skipped
rescue whose granted home still owes its welcome (`HomeArrivalService`). The
preview reads the save and never persists a counter, marks a beat or dismisses a
summon. A beat may still declare `spawn: 'plaza'` (Alakazam's sighting, the
bell, the Charter and the legacy plot grant do); with Play always opening there,
nothing reads it today.

Plot arrival raises no `hub-enter` moment. Unflagged beats and pushed summons
retain their patience, deferrals and rest until the player walks east into the
square. That entry runs the existing hub flow and story moment; Guild Grounds
continues to raise its own district entry. `spawn` chooses a cold-start location,
not a beat's home or its delivery rules: station/district summons still use
their existing scene handlers and are never marked by choosing a spawn.

## §11 Open items

- none (owned by doc 68: Act 2 is the next campaign, after its playout is approved) The first campaign after the main story (§9). This doc writes no story content, and the director, the registry and the scene wiring it describes all shipped.
