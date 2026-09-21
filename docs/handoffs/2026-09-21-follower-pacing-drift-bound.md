# Handoff — 2026-09-21, the follower's pace: drift bound + the #448 verdict

| repo | branch | commit |
|---|---|---|
| `apps/pmd-online` | `fleet/job-831` | `a368435` fix(dungeon): bound what a drifted follower may do to catch up |

## Read this first: the reported bug was already fixed

The owner's "the partner is really shaky, they get blurry moving tile to tile
(noticing it with Pansage)" was fixed on 2026-09-20 in **`14e42e1`**, which is
in `main`. It is not species-specific and never was.

The ticket's analysis was right. `EnemyEntity.executeMove` had been sizing its
tween from `engine.stepDurationMs()` — what the **leader has LEFT** of his
step — so a follower covered a whole 24px tile in whatever fraction remained.
Decide 30% into the leader's step and that is ~1.43x his pace, with a
different multiple every round. Arrival was synchronised; velocity was not,
and velocity is the half you see. Under `pixelArt: true` a sprite crossing a
pixel-rounding boundary at a rate near the frame rate snaps between two
columns — that is the "blurry".

`14e42e1` replaced it with **distance over a constant speed**: the follower's
own distance at `gridWalkSpeedPxPerSec`, which is the leader's own arithmetic
(250ms across a tile, 354ms across a diagonal). Decisions resolve in the same
tick as the leader's commit, so starting together at one pace is what lands
them together. All four of the ticket's constraints hold: arrives with the
leader, constant within a step, same px/sec as the leader, diagonals cost
sqrt(2) longer. It is **not** a revert to the flat `MOVE_DURATION_MS = 200`,
which is what made allies arrive early and freeze.

So this job did the two things `14e42e1` left open.

## 1. The docs described the model it had just removed

Five places still said followers are handed the leader's remaining step:
`grid-walk.ts`'s header, the rationale on `clampStepDurationMs`,
`TurnEngine.stepDurationMs`, `DungeonPlayer.remainingStepDurationMs`, and
`BALANCE.dungeonWalkSpeedPxPerSec`. `grid-walk.ts` is explicitly the file you
are meant to read before touching any of this, and it was instructing the next
reader to reinstate the regression.

Each now records **both** failed models with what each one broke, so neither
can be rediscovered as a good idea. `stepDurationMs` is no longer read by any
walk; its doc says so, and `grid-walk.spec.ts` feeds it an absurd `337` so an
implementation that starts reading it fails loudly rather than coincidentally
agreeing.

## 2. Catching up was unbounded — the ticket's DRIFT question

The ticket asked what happens to a follower more than a tile behind, and
whether it is bounded. The honest answer was **no**, and "`clampStepDurationMs`
bounds it today" was only half true: that clamp bounds the **duration**, and
speed is distance over duration.

| drift | distance | duration | speed |
|---|---|---|---|
| 1 tile | 48px | 354ms (capped) | 1.41x leader |
| 5 tiles | 120px | 354ms (capped) | **3.5x leader** |

A different multiple every time — i.e. the exact varying-speed artifact this
subsystem was rewritten to remove, still live on the recovery path.

Duration and speed cannot both be bounded for an arbitrary distance. Cap the
duration and speed grows with the drift; cap the speed and a big drift crawls
while the round waits on it. **Round pacing wins**, so speed is now bounded at
the only place left — the distance:

- `maxCatchUpStepPx()` (grid-walk.ts) is the furthest a follower may **slide**
  home. At a diagonal's duration, covering exactly that distance is exactly
  `BALANCE.followerCatchUpSpeedMultiplier` (**2**) times the leader's pace, so
  closing a gap tops out at 2x. That reads as a deliberate hustle.
- Past it, `executeMove` **snaps** to the tile — the same resync `warpTo`
  already performs. A position that arrived discontinuously (a killed tween,
  an MP resync, an off-camera teleport) is honestly rendered as discontinuous,
  which is legible where a silent 3.5x sprint across the room is not.

The run multiplier cancels — it scales pace and the diagonal's duration alike
— so one distance covers walking and running both. The reach is ~2.8 tiles.

**Nothing on the normal path reaches this.** A real step is at most one
diagonal, well inside the bound; a spec asserts that, so it goes red if the
snap ever migrates onto ordinary walking.

## 3. Verdict on #448: same bug

Yes — and `14e42e1`'s own evidence is what settles it. `ally-tactics.spec.ts`
walked 1-3 tiles instead of 4 and **passed when a `console.log` was added**,
and CI measured `240 presses produced only 1 round` in `turn-pacing-probe`,
failing the deploy. Both are latency changing the outcome, because the round
boundary was gated on a follower whose duration was read from a
remaining-time figure that degrades as the box slows. A duration computed from
distance is constant and removes the coupling, which is why one fix closed
three faces of it. The spec has since also moved onto the shared `takeTurn`
helper (`e2e/helpers/dungeon-turn.ts`), which bounds by **turns taken** rather
than presses — belt and braces.

## Verification

`pnpm exec eslint .` clean, `tsconfig.app.json` + `tsconfig.spec.json` clean,
full unit suite **4532 passed / 330 files**. The two new drift specs were
confirmed to actually bite by removing the guard and watching
`resyncs rather than sprinting when the drift is past the reach` go red.

**No Playwright this run** — the job instruction was to skip it. That matters
for what is and is not claimed here: the motion artifact itself was verified
visually by `14e42e1` (which is the commit that fixes it), and this job's new
branch is drift-only and unreachable from normal walking, so the walking look
is unchanged by definition. If you want the visual pass anyway, the ticket's
acceptance criterion is the right one: walk straight and diagonal, run and
walk, and compare the follower's per-frame delta against the leader's — a
**constant** delta is the bar.

## Open question for the owner

`followerCatchUpSpeedMultiplier: 2` (reach ~2.8 tiles) is a feel number picked
to be clearly faster than walking without reading as a teleport. If a resync
snap ever looks abrupt in play, raising it widens the slide and shrinks the
snap; lowering it does the reverse. It is the only knob here.
