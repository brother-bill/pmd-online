# Wild recruit acquisition: the client and the roster binding (ticket 6)

Fleet job 3500, 2026-10-16. This is ticket 6 of
[`wild-recruit-acquisition-protocol.md`](../../handoffs/wild-recruit-acquisition-protocol.md),
the client half of doc 28 §3.1. No gameplay call site asks for anything
yet. Ticket 7 wires `onWildRecruit` to it. Until api-time ships the routes
(ticket 4), every call misses and the recruit is local and unsealed, as it
is today.

## What changed

- `RegistryService` (`core/services/registry/registry.service.ts`):
  - `requestRunGrant({ dungeonId, partyRunId?, requestKey })` and
    `requestSlot({ run, floor, species, requestKey }, waitMs)` return an
    `AcquisitionAnswer`. That is a grant, or a miss with a reason and the
    keyed code. A miss never throws.
  - `requestSlot` waits at most `BALANCE.acquisitionSlotWaitMs` (1,500 ms).
    It drops a grant that does not answer the question it asked
    (`grantAnswersAsk`).
  - `acceptGrant(grant, { level, moves?, toStorage? })` runs §3.1.9 steps
    6–7 in fail-closed order:
    1. queue the redemption;
    2. `addToRoster` under `acquisitionKey`, with the granted coat and gender;
    3. redeem, then bind.

    It returns `{ entry, seal: 'sealed' | 'pending' | 'unsealed' }`.
  - `drain()` now has a `pendingAcquisitions` pass. It shares the mint
    queue's budget, spacing and 429 parking. `syncStatus().pending` counts
    redemptions too.
- `shared/lib/registry/acquisition-grant.ts` (new) holds the pure rules:
  - `grantAnswersAsk` and `grantMatchesEntry` (the binding rule);
  - `receiptMatchesGrant`;
  - the code → i18n key table and `parseAcquisitionCode`.
- `registry-queue.ts`: `redemptionExpired`, which retires a redemption once
  `redeemBy` is 24 h past by `ServerClock`.
- `registry-types.ts`: `QueuedAcquisition`. Its body is the slot grant
  verbatim.
- Persistence:
  - `PmdRosterEntry.acquisitionKey`, with `pmdRoster` going v8 → v9.
  - `PmdTownRecords.pendingAcquisitions`, with `pmdTownRecords` going
    v7 → v8.
  - Each bump has one identity migration, and the fixture was regenerated.
  - The blob already declares `acquisitionKey` (contracts, job 3485), so a
    cloud round trip keeps it. `save-round-trip.spec.ts` pins that.
- `SaveService`:
  - `addToRoster` takes `acquisitionKey`, and `gender: null` (genderless,
    never rolled).
  - `adoptRegisteredId` takes an `expect` guard, asked at the read that
    seals.
- i18n: `story.register.acquisition.*`, with a line for each of the 15
  contract codes plus `unknown`, in en/es/ja.

## Behavior (decided)

- **Binding is strict.** An entry is sealed only when its id and
  `acquisitionKey` are the grant's, and its species, coat and gender equal
  the grant's. The brief asked for this: "only when its species and shiny
  equal the grant's". Doc 28 §3.1.9 also allows a forward evolution, and
  that is **not** built. A recruit that evolves while its redemption is
  queued is retired unposted and stays unsealed. If that is wanted, loosen
  `grantMatchesEntry` and the drain's pre-check together, along
  `EVOLUTION_EDGES`.
- **Nothing is re-skinned, ever.** A receipt whose row disagrees with the
  grant seals nothing. It is kept and retried, bounded by `redeemBy` + 24 h.
  A refusal (`grant-expired`, `grant-unknown`, `protocol-unsupported`, any
  other final 4xx) retires the entry with its keyed Register line, and the
  recruit stays caught and unsealed. `roster-cap` keeps the entry, because
  the grant stays redeemable until `redeemBy`.
- **Only a slot grant can make a queue entry.** The drain posts one only
  while the roster still holds that grant's own unsealed entry. A forged or
  restored entry naming any other Pokémon, or a roster entry carrying a key
  with no queued grant, is never sent. The redeem body is
  `{ protocolVersion, slotKey, acquisitionKey }` and nothing else.
- **Keys are never minted per attempt.**
  - `runKey`, `slotKey` and `acquisitionKey` are the server's, and are
    persisted in the queue entry when the grant is accepted.
  - The redemption's Idempotency-Key is minted once, at queue time.
  - The run and slot Idempotency-Keys are the caller's `requestKey`: once
    per run instance, and once per offer.
- **Run and slot refusals are answers, not sync failures.** They go back to
  the caller (ticket 7 decides the copy in the dungeon). They are cleared
  from `failure()` so the Register page never shows "HTTP 400" for a day
  cap. Redemption refusals do show in the Register's existing
  `role="status"` notice. That notice is the only seal-status UI touched,
  so there is no new control to make accessible.
- **Local pre-checks only where the answer is certain.** A dungeon outside
  the catalog, or a species outside the floor pool, is never asked. The
  client does not pre-check `slotsUntil` against its own clock, because the
  server's receipt time is the judge.
- **Redemptions survive a cloud restore.** Queued mints are wiped, because
  they name local ids. Redemptions name server grants, and are gated on the
  restored roster.
- **`ServerClock` is resolved lazily**, on the first redemption judged.
  Building it arms a day-rollover timer, which looped forever under the
  pacing spec's `vi.runAllTimers`.

## Not done here (ticket 7, or a lane widening)

- **Persisting the run key across a park and resume**
  (`PmdRunState.acquisitionRunKey`, a `pmdRunState` bump, `RunResume`, and
  the three `saveRunState` writes in `dungeon.scene.ts` plus the
  `setResume` sites in `hub-world.scene.ts` / `rejoin-follow.ts`).
  - The plan put this in ticket 6. It is all call-site plumbing, and no
    caller requests a run yet.
  - The doc already says a resumed run with no `runKey` asks again (§3.1.5
    call 1), so nothing is lost without it.
  - Ticket 7's lane needs `database.service.ts`, `database.schema.ts`,
    `save-schema.fixture.ts`, `dungeon-run.service.ts`, `hub-world.scene.ts`
    and `rejoin-follow.ts` added if it takes this.
- **Server-side follow-ups (ticket 4).** If an entry changes between the
  redemption request and its receipt, the row exists server-side while the
  local entry stays unsealed. `reconcileRegister` has to treat a roster
  uuid that names a row, with no local seal, like any held row.

## Verification

From `apps/pmd-online/`, all green:

- `pnpm exec eslint . --no-cache` (exit 0)
- `pnpm run typecheck` (app, spec, editor, e2e, scripts)
- `pnpm run test`: 988 files, 15,163 tests
- `pnpm run validate:story-keys`: 4,778 keys
- New specs:
  - `registry-acquisition.spec.ts`: run and slot asks, half-delivered
    replay, mismatched receipt, evolved entry, refusals, roster cap, clock
    expiry, offline play, signed-out, and forged queue entries;
  - `acquisition-grant.spec.ts`: the pure rules.
- Updated specs:
  - `save-round-trip.spec.ts`: `acquisitionKey` through build → wire →
    import;
  - `town-records-schema.spec.ts`: v8.
- E2E skipped (fleet exemption).
