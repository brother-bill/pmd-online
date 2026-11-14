# Enemies on different tiles on each client (2026-09-21)

Owner: *"sometimes I would see an enemy that my friend wouldn't. usually when
entering a new floor."*

`scripts/mp-two-clients.mjs` reproduced it. Nothing in the report's shortlist
turned out to be the cause: enemy motion **is** host-ordered (`enemyActed`),
puppets never run enemy AI, and no RNG draw is involved. Two separate defects
were producing the same symptom, and a third was found on the way.

## 1. The puppet applied one enemy step per walk animation

`TurnEngine.applyReplicatedEnemyMove` awaited the walk tween, and
`FloorSyncService` blocks its ordered queue — **reducer application
included** — on whatever a replay hands back (`waitForEffect` → `drainWork`).
So the host committed a whole round of enemy movement synchronously and the
peer dribbled it out at one enemy per ~350ms.

Measured (peer is A, host is B; both stamps are each client's own clock):

    B| +93.508s  #6 enemyActed enemy-1 move       ← host: four movers,
    B| +93.509s  #7 enemyActed enemy-0 move          broadcast inside 2ms
    B| +93.509s  #8 enemyActed enemy-3 move
    B| +93.510s  #9 enemyActed enemy-2 move
    A| +95.632s  #6 applied                       ← peer: 1.2s to apply them
    A| +95.909s  #7 applied
    A| +96.215s  #8 applied
    A| +96.610s  #9 applied

    ✗ DESYNC  enemies only A sees: enemy-2@21,25 enemy-3@18,13
              enemies only B sees: enemy-2@20,26 enemy-3@19,14

Three enemies, each exactly one step behind, for most of every round. The
drift back-stop (`DungeonScene.reconcileReplicatedEnemies`) could not repair
it: the SHARED state it compares against was stuck in the same queue.

Fixed by treating the grid commit as the state change, which is what the host
does — its mover batch commits synchronously and then animates in parallel.
`applyReplicatedEnemyMove` now returns `void`; the tween is chained per enemy
so two steps for one sprite can't fight, and a replicated ATTACK waits for
that enemy's walk before it swings (the host's order too).

## 2. A stale teammate mirror could veto an authoritative placement, forever

With the lag gone, the harness surfaced the rest — once it was allowed to
print `console.error`, which a keyword filter had been swallowing:

    B| !! [EntityGrid] enemy-0 cannot step onto peer-p8bd… at 7,22
    B| !! [EntityGrid] enemy-1 cannot step onto peer-p8bd… at 6,23
    A| !! [EntityGrid] refusing to stack kecleon-shopkeeper onto peer-u2W4… at 3,23

A `RemotePeerEntity` is a 100ms presence *sample* of another client's
position. It owns no sprite (the ghost does) and is re-derived every tick —
but it held its tile against everything, and the loser was dropped silently:

- a host-ordered enemy step → that enemy stayed a tile behind the host for as
  long as the mirror did (the drift back-stop refuses occupied tiles too, so
  nothing repaired it);
- a deterministic floor spawn → that client had **no shopkeeper at all**,
  which is the owner's "an enemy my friend wouldn't see", on floor entry.

So mirrors now yield: `EntityGrid.claim` / `claimStep` lift a mirror off a
tile a stronger claim needs (parking it on the tile the claimant vacates when
there is one), and the presence tick rebuilds any that were left un-indexed
(`EntityGrid.isIndexed`). Non-mirror occupants still keep the tile — two real
bodies on one square is the corruption `EntityGrid` exists to refuse — and
the step is retried by the back-stop rather than faked into the sprite.

## 3. The host seated players on its own enemies' tiles

`FloorHost.validate`'s move case checked `peerAt`, which only knows about
players. So the reducer accepted a step onto a tile the host's own enemy held,
and the host's local `EntityGrid` then refused the matching mirror step:

    A| !! [EntityGrid] enemy-3 cannot step onto player at 19,4   (×3, seconds apart)
    ✗ DESYNC seq 167  only A: enemy-3@18,4  |  only B: enemy-3@19,4

Structurally invisible: the mover's drift check compares against the shared
state that already agreed with them, and every other client's enemy drift
check refuses to warp an enemy onto an occupied tile. A move into an enemy is
now rejected the same way a same-tile race with a teammate is, and the mover
rolls back.

## The harness

Two changes, both about being able to see the bug rather than about the bug:

- `--walk` / `--advance <n>`. An idle party turns the round over only on the
  host's 60s AFK backstop — about five enemy phases in five minutes. Walking
  both players puts it back on gameplay cadence, and `--advance` exercises the
  floor-rebuild path the owner's report names.
- The desync diff now compares **at the same applied seq**
  (`roundState().seq` / `.replaying`, from `FloorSync.appliedSeq()`). The host
  applies its enemy batch the instant it broadcasts and the peer applies it
  ~80ms later; diffing across that window reports the network as a bug, often
  enough to bury a real one. Ticks that could not be compared are counted and
  printed at exit, so a client that is *persistently* behind still shows up.

## Where it stands

- Unit suite green, lint and `tsc` clean. `combat-replay.golden.spec.ts`
  unchanged. (4549 tests when the three defects were fixed; 4743 after the
  merge with `main` below, which brings its own specs and none of ours.)
- Harness, 340s, walking, two floor advances, with defects 1 and 2 fixed:
  **289 comparable ticks, 50 skipped, worst seq gap 3, one disagreement** —
  and that one was defect 3, `enemy-3 cannot step onto player at 19,4`.
- **Defect 3's fix has not been through the harness.** It is covered by
  `floor-sim.spec.ts` ('refuses to seat a player on a tile the host's own
  enemy holds' + the defeated-enemy release), but the run that would have
  measured it did not happen. Re-run before calling the owner's report closed:

      ng serve --port 4201
      node scripts/mp-two-clients.mjs --headless --watch --dungeon \
          --walk --advance 110 --seconds 360

## Merged with `main` (2026-09-21)

`main` landed shared EXP (#231), darkness floors (#218) and the Secret
Bazaar (#220) on four of the same files. One textual conflict, in
`floor-host.ts`: both sides added a named import to the same
`./floor-state` list — `enemyAt` (defect 3, here) and `defeatRoster` (the
EXP roster, #231). Both kept.

The rest merged clean and stays clean, because the two changes touch
different halves of the same machinery and neither assumes the other:

- **`floor-state.ts`** — #231 added the `enemyParticipants` ledger and
  `trackParticipation` hooks in the reducer; `enemyAt` is a pure read over
  `state.enemies`. They meet only in that both skip `pos.x < 0` and
  `hp === 0`, which is the same "not on the board" predicate
  `peersInDanger` already used.
- **`floor-host.ts` `validate`** — the enemy-tile rejection lands in the
  `move` case, the frozen roster in `defeatEnemy`. A rejected move is
  simply never reduced, so it joins no enemy's fight, which is right.
- **`floor-sync.service.ts` / `test-api.service.ts`** — #233 and #231
  added queries beside `appliedSeq()` / `isReplayPending()`; nothing reads
  the others.
- **`dungeon.scene.ts` / `turn-engine.ts`** — #231's `creditSharedDefeat`
  needs our live copy of the enemy *before* removal, which is a read; the
  replicated-step fix changed when the step is *committed*. `onEnemyActed`
  was already typed `void | Promise<void>` and `waitForEffect` already
  early-returns on a falsy effect, so the synchronous move still unblocks
  the ordered queue exactly as measured above.

Two things worth knowing for the harness re-run, neither of them a
regression:

- `__pmdTestApi.dungeonState().enemies` is **not** filtered by the new
  darkness visibility, so the desync diff still compares the whole board
  and a dark floor cannot fake a disagreement.
- Bazaar keepers are solid by tile flag (`hasBazaarStall`), not by being
  enemies, and they never move — so they never enter `state.enemies` and
  `enemyAt` never rejects a step near a stall.
