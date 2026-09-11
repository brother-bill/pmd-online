# Survey — singleton documents still written read-modify-write

**Date:** 2026-09-11
**Raised by:** the `pmdProfile` conflict ticket, step 3 ("then look for the
same shape elsewhere").
**This is a report. Nothing in it was changed.** The only collection touched
by that ticket is `pmdProfile`; the scope was deliberately held there because
the failing CI run contains 51 conflicts and every one of them names
`pmdProfile`. Nothing below is conflicting today.

## The shape being looked for

A singleton document (one row, id `'main'`) written by

```ts
const current = await getX();        // read
const updated = { ...current, ...patch, updatedAt: … };
await collection.upsert(updated);    // write, derived from a revision that
                                     // may already have been replaced
```

with an `await` between the read and the write and no revision check. Two
overlapping callers either take an `RxError (CONFLICT)` (RxDB refuses the
second write) or, when the timing misses, silently lose the first write.

A second, quieter variant: `getX()` that is find-or-**insert**. On a fresh
save every reader misses, and two of them insert the same primary key — a 409
from `insert` rather than from `upsert`. This is what remained in `pmdProfile`
after the mutator landed, and it is what most of the Playwright conflicts
actually were.

## Findings

### S1 — `pmdHome` has both variants and real concurrent writers

`SaveService.getHome` / `updateHome` (`save.service.ts`) is the same
read-modify-write pair `updateProfile` was, and `getHome` returns a bare
default rather than inserting, so it has no insert race — but every
`updateHome` is a whole-document upsert derived from an unguarded read.

Writers, and which are derived from their own earlier read:

| call site | shape |
|---|---|
| `home-residents.service.ts:102` (`move in`) | **derived** — `{ residents: [...ids, rosterId] }` off a `getHome()` several awaits earlier, behind a capacity check |
| `home-residents.service.ts:111` (`remove`) | **derived** — `ids.filter(...)` off its own read |
| `home-editor.store.ts:517` (autosave per placement) | whole `rooms` array from in-memory store state |
| `home-deeds.service.ts:142` (deed bought) | plain set (`tier`) |
| `home-deeds.service.ts:82` (grant repair) | plain set (`tier`, `visibility`) |
| `home.service.ts:165` (visibility toggle) | plain set |
| `hub-world.scene.ts:912` (Persian grants the campsite) | plain set |

The two `home-residents` sites are the F1 shape exactly: move a resident in
while the home editor autosaves a placement and one of the two is gone. The
editor autosaves on *every* placement (its own comment says so), so the window
is not hypothetical — it is just narrower than the profile's, because the home
UI is one dialog and cannot overlap itself the way money, rank and story flags
do.

**Cost if left:** a lost resident or a lost furniture placement, silently. No
conflicts observed in CI.

### S2 — `pmdProgress` has the shape with one writer

`DatabaseService.markDungeonCleared` (`database.service.ts:489`) reads
`getProgress()`, spreads `clearedIds` and `firstClearedAt`, and upserts the
whole document. `getProgress` is find-or-insert, so it carries the S-variant
insert race too.

It has exactly one caller (`ProgressService`, `progress.service.ts:46`), on
dungeon clear, and a save can only clear one dungeon at a time — so two
`markDungeonCleared` calls do not overlap in practice. The insert race is
reachable, though: `getProgress` is read on boot from the bulletin board, the
sync service and `ProgressService` alike, and on a fresh save those miss
together.

**Cost if left:** low today. It becomes S1-grade the moment a second thing
writes progress (a debug reset racing a clear, or multi-run clears).

### S3 — `getTownRecords` still has the insert race the mutator did not close

`SaveService.mutateTownRecords` (ticket #37) serialises the *writes*, but
`getTownRecords` is find-or-insert and is called unqueued from read-only
paths (`hasCollected`, `getYardRecords`, `TownRecordsService.getFishing`).
Two of those on a fresh save both insert `main`.

This is the same defect I had to fix in `getProfile` after the first e2e run,
and it is worth noting that the town-records fix has it too — the profile
version was only visible because the profile is read on every boot by three
services at once. The remedy is the same four lines: keep the fast path
unqueued, and queue the create.

**Cost if left:** a first-boot `CONFLICT` on a save that touches the Trade
Post or the Play Yard before anything has written town records. Not observed
in the CI run.

### S4 — `pmdRunState` is NOT this shape

`saveRunState` (`database.service.ts:551`) upserts a document the caller
supplies whole; it never reads-then-writes. Two quicksaves for the same
`dungeonId` could still collide at the RxDB level, but both callers are in
`dungeon.scene.ts` (`:4042`, `:4160`) on the floor-boundary path and are
awaited in sequence. Listed here so the next reader does not have to
re-derive that it is fine.

## Recommendation

S1 is the one worth a ticket: it has multiple genuine writers and two of them
are derived reads. S3 is four lines and can ride along with it. S2 is a
one-line note in `markDungeonCleared` until progress gains a second writer.
