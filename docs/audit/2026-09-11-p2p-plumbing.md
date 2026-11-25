# Audit — peer-to-peer session plumbing

**Date:** 2026-09-11
**Branch:** `fleet/job-475` (head `7d68700`, "feat(sync): the story record and banked Poké survive a cloud restore (#27)")
**Dimension:** multiplayer channels — party session, floor sync, tables, dojo, chat, home visiting
**Status:** audit only. No source, test, config or i18n file was changed. This document is the whole diff.

> **Follow-up, 2026-09-11:** F1, F2 and F3 have since been fixed together (one
> ticket, because they share four files) — see `shared/lib/multiplayer/parse.ts`,
> `shared/lib/missions/run-missions.ts`, `FloorSyncService.isHostSender`, and the
> `dropItem` block in `floor-host.ts`. Each has a spec that feeds a forged
> payload: `parse.spec.ts`, `run-missions.spec.ts`, `floor-drop-sweep.spec.ts`,
> `floor-sync.service.spec.ts`, `table-session.service.spec.ts`. F4–F10 are
> untouched and the worklist below still stands for them.

> **Follow-up, 2026-09-21** (docs passthrough): **F6 has a design** —
> [doc 39](../design/39-intent-reliability.md), PR #240, design only. See the
> status box on F6 itself. F4, F5 and F7–F10 are still untouched, and the
> `protocol.ts` / `floor-sync.service.ts` / `seq-table.ts` line numbers quoted
> throughout this document are as of `7d68700` (2026-09-11) and have drifted;
> trust the identifier names, not the line numbers. Also note
> `shared/lib/multiplayer/dojo-tickets.ts` in §0's file list moved to
> `shared/lib/economy/dojo-tickets.ts`, and `table-session.ts` is
> `core/services/party/table-session.service.ts`.

> **Follow-up, 2026-09-28:** **F7, F8, F10 and worklist item 7 are done.**
> F7: one `electHost` in `shared/lib/multiplayer/host-election.ts` (its own
> module — neither protocol file owns the rule), used by the floor, tables,
> dojo, café and betting pool; `PartySessionService.isFloorHost` deleted;
> `MAX_PEERS` enforced at the session's join handshake (a settled member at
> capacity refuses the arrival and sends it `partyFull`; the arrival leaves and
> shows `story.party.full`) — see the `MAX_PEERS` docblock and
> `party-session-full.spec.ts`. F8: the rule is stated once, in `protocol.ts`'s
> header, and cited from both hosts. F10: the `TableSessionService` docblock
> now says the `ended` outcome is the host's word and MP-1 rests on doc 26 §5.
> Item 7: `protocol-surface.spec.ts` pins the table kinds and `fs`/`rc`/`vf`.

> **Follow-up, 2026-09-28:** **F9 is done.** The designer-tunable timings
> moved into `BALANCE`, values unchanged: `TABLE_HASH_INTERVAL` →
> `yardHashEvery` (8), `TABLE_LEAVE_GRACE_MS` → `yardLeaveGraceMs` (20 000),
> the table sweep's `2_000` → `yardTableSweepMs`, `PRESENCE_INTERVAL_MS` →
> `partyPresenceIntervalMs` (3 000), `HOST_TICK_MS` → `homeVisitHostTickMs`
> (1 500), and the floor's `5000` hash cadence → `floorHashIntervalMs`. The
> `5000` pending-spend age-out no longer exists (seq-acked spends replaced it
> in cd75f766), so there was nothing to move. The 8-vs-4 disagreement was the
> owner's call: keep the shipped 8; doc 26 §5 now says 8. `protocol.ts`'s
> wire-semantic constants (`ROUND_TIMER_MS`, `SWEEP_STRIKES_*`, …) stay where
> they are, as this finding recommended.

---

## 0. Scope and method

Four features grew their own multiplayer channel between 2026-09-09 and
2026-09-11 and `party-session.service.ts` was edited by seven of the merged
commits. The question is how much of each channel is the same machinery
re-typed, and where the copies can drift apart.

Files read end to end:

| file | lines |
|---|---|
| `core/services/party/party-session.service.ts` | 712 |
| `core/services/party/floor-sync.service.ts` | 1068 |
| `core/services/party/table-session.service.ts` | 474 |
| `core/services/party/dojo-session.service.ts` | 202 |
| `core/services/chat/chat.service.ts` | 315 |
| `core/services/home/home-visit.store.ts` | 301 |
| `shared/lib/multiplayer/protocol.ts` | 323 |
| `shared/lib/multiplayer/floor-host.ts` | 555 |
| `shared/lib/multiplayer/seq-table.ts` | 476 |
| `shared/lib/multiplayer/dojo-ruleset.ts` | 164 |
| `shared/lib/multiplayer/dojo-tickets.ts` | 92 |
| `shared/lib/multiplayer/protocol-surface.spec.ts` | 71 |
| `shared/lib/chat/chat-protocol.ts`, `chat-log.ts` | 113 + 155 |
| `shared/lib/home/home-snapshot.ts` | 265 |

Plus the consuming edges needed to answer "does this reach a save write":
`floor-state.ts` (`applyEvent`, `presenceSweepVerdict`), the multiplayer
blocks of `dungeon.scene.ts` and `hub-world.scene.ts`, `yard-tickets.ts`,
and `save.service.ts`'s bag/storage writers.

Conventions audited against: `CLAUDE.md` "Canonical helpers
— never re-inline these", `../../guidelines/PROJECT.md` Definition of Done, and
the design docs the code cites — doc 19 §1 (MP-1), doc 19 §5.1, doc 26 §5,
doc 10 §2–§4.

### Verification run

```
pnpm exec eslint .                        ✅ clean
pnpm exec tsc --noEmit -p tsconfig.app.json  ✅ clean
pnpm run test                             ✅ 128 files / 1252 tests
e2e (Playwright)                          ⏭ skipped — fleet jobs are exempt
```

One thing worth recording because it cost ten minutes and will cost the next
person the same: on a **fresh worktree `pnpm run test` fails** with four
`TS2339` errors in `shared/lib/missions/pmd-contracts.spec.ts`
(`profile.story`, `home`, `townRecords` "does not exist"). That is a stale
`libs/pmd-shared/pmd-contracts/dist` — the worktree's `node_modules/@singularity/pmd-contracts`
symlinks to the worktree's `libs/`, whose `dist/` was built before #27 added
those fields. `pnpm --filter @singularity/pmd-contracts run build` first,
then the suite is green. Nothing in the source is broken. Not my dimension
to fix; noted so nobody chases it as a #27 regression.

---

## 1. Findings, most serious first

### Ranking rule used

Per the ticket: any peer payload that can reach a save write ranks first
whatever else is found (F1). Below that, things that **can silently
disagree between two clients** (F2–F6) outrank things that are merely
written twice (F7–F10).

| # | What | Bug or cost? | Blast radius |
|---|---|---|---|
| F1 | Peer payloads mint (and destroy) **permanent inventory** via two unvalidated channels | **Bug — MP-1 breach** | 4 files, protocol-adjacent |
| F2 | Floor intents trust `envelope.from`; table intents use the transport id | **Bug — identity spoof** | 2 files, 1 line |
| F3 | Floor events/snapshots accept any sender; only *one* of four host→peer paths checks | **Bug** | 2 files |
| F4 | Two different replay rules for the same seq'd event log | **Bug** | golden-spec risk |
| F5 | The Spar lobby replicates **no** seat state; the Yard built exactly that lobby a day earlier | **Bug + duplication** | 3 files |
| F6 | Lost peer→host intent: the table inherited the known gap with no backstop at all | **Bug** | 2 files |
| F7 | Host election written three times, one of them dead | Cost | 3 files, trivial |
| F8 | "hash event must not consume a seq" implemented and re-argued twice | Cost | 2 files |
| F9 | Multiplayer timing constants live in four places; two contradict doc 26 §5 | Cost | 5 files |
| F10 | `table-session.ts`'s MP-1 docblock claims a guarantee the code does not give | Cost (doc accuracy) | 1 comment |

---

### F1 — A peer's payload puts a permanent item in your save. **MP-1 breach.**

**What is duplicated / what is missing.** Six channels cross the wire.
Exactly two of them *parse* an untrusted payload; four *cast* it. The parse
pattern exists, is good, and was not reused:

| channel | boundary | treatment |
|---|---|---|
| `chat` | `party-session.service.ts:436` | `parseChatPayload` — `chat-protocol.ts:36-56`, called from `chat-log.ts:97` ✅ |
| `homeSnap` | `party-session.service.ts:429-432` (typed `unknown`, deliberately) | `sanitizeHomeSnapshot` — `home-snapshot.ts:184-216`, called from `home-visit.store.ts:173` ✅ |
| `dojoStart` | `party-session.service.ts:392,397-398` | **cast**, then partially normalized at `dojo-session.service.ts:105-118` (`normalizeRuleset` + seat filter) ⚠️ |
| `runStart` | `party-session.service.ts:350,360-362` | **cast**, no validation of any field except `dungeonId` ❌ |
| `intent` / `event` / `snap` | `party-session.service.ts:366-371, 442-449` | **cast** ❌ |
| `tblIntent` / `tblEvent` / `tblSnap` | `party-session.service.ts:403-425` | **cast** ❌ |

Two of those casts reach a permanent save write.

**Path A — forged item drop.** `dropItem` is an unvalidated ordered
pass-through: the host emits `itemDropped` for whatever `itemKey` a peer
names, with no check that the sender ever held it (`floor-host.ts:274-285`,
comment: *"the dropper already put it on their own floor"*). Every other
client materializes it (`floor-sync.service.ts:830-832` →
`dungeon.scene.ts:1975-1985`, `dungeonState.setItemAt`). Picking it up puts
it in the run inventory, and run end writes that inventory back:
`dungeon.scene.ts:2839` → `save.service.ts:849 returnLootToBag` (and
`bankToStorage` on a defeat), immediately followed by
`syncService.pushSnapshot()` at `dungeon.scene.ts:2851`. The minted item is
now in RxDB *and* on the server.

A modified client does not even need to be host: `event` has no sender check
(see F3), so it can emit `itemDropped` directly.

**Path B — forged shared missions.** `runStart.missions` is a cast
`Mission[]` (`party-session.service.ts:155-168, 360-362`) that becomes the
whole party's mission list (`hub-world.scene.ts:2491` →
`dungeon.scene.ts:4284-4291`). `spawnMissionObjectives` then honors
`type: 'find-item'` by doing `dungeonState.setItemAt(pos.x, pos.y, mission.target)`
(`dungeon.scene.ts:4371-4377`) — an arbitrary attacker-chosen item key on
your floor, feeding the same bag → save chain as Path A. The only filter is
`m.dungeonId === def.id` (`dungeon.scene.ts:4287`).

Credit where due: the mission *reward* path is correctly defended.
`ownsMission` (`dungeon.scene.ts:4327-4332`) requires a locally-accepted
mission doc before any `saveService` write, so a forged mission pays
nothing. The hole is the item **spawn**, which runs before that gate and
does not consult it.

**Path C — the same channel in reverse.** A forged `itemClaimed` naming a
tile you just optimistically picked from reaches `onClaimRejected`
(`floor-sync.service.ts:722-732` → `dungeon.scene.ts:1900-1910`), which
calls `removeFromInventory(itemKey, count)` or `earnRunMoney(-count)`. A
peer can subtract items and Poké from your run, which is then banked.

**Real duplication or justified separation?** Neither — this is a *missing*
reuse. `parseChatPayload` and `sanitizeHomeSnapshot` are the house pattern
for "a peer said this"; the floor and table channels skipped it. The
`homeSnap` docblock (`home-snapshot.ts:14-21`) states the discipline
exactly: *"the single gate every layout from outside this device passes
through"*. Nothing equivalent guards the two channels that can write a save.

**Bug or cost?** Bug, and the one the ticket says ranks first. Doc 19 §1
MP-1 is explicit: *"A peer's claim never writes a permanent unlock, key,
token, roster entry, item or Poké into your save… a peer handing you a sofa
is not [fine]."* `dropItem` is a peer handing you a sofa. It breaks on the
first modified client in a shared party; there is no timing condition and
nothing self-heals.

**Canonical home.** A `shared/lib/multiplayer/parse.ts` that does for
intents/events/snapshots/runStart what `chat-protocol.ts:36` does for chat —
returning `null` on anything unrecognized — plus two host-side rules the
pure layer should own: `dropItem` must be host-validated (or demoted to a
cosmetic hint that cannot create a claimable item), and `find-item` spawns
must come from a locally-accepted mission doc, i.e. the `ownsMission` gate
moved earlier.

**Effort and blast radius.** Touches `party-session.service.ts`,
`floor-host.ts`, `dungeon.scene.ts`, `hub-world.scene.ts` + new pure module
and specs. Coordinated across the fishing/dojo/yard tickets is *not*
required — the change is inside the floor spine. **But this is a protocol
decision, so per this ticket's own rules it is a separate ticket, not a
refactor. Recommend filing it as such, ranked P0.**

---

### F2 — The floor trusts `envelope.from`; the table explicitly refuses to. One question, two answers.

**What.**

- Floor: `party-session.service.ts:370` — `intents.onMessage = payload => this.onFloorIntent?.(payload as unknown as IntentEnvelope)`. The Trystero `context.peerId` is **dropped**. `floor-sync.service.ts:314` then does
  `this.session.onFloorIntent = envelope => this.handleIntent(envelope.from, envelope.intent)` — `from` is the sender's *claim*.
- Table: `party-session.service.ts:416-417` passes `context.peerId` through, and `table-session.service.ts:244-251` uses it with the comment
  *"`from` is the transport's identity, not the envelope's claim — otherwise any peer could act as any seat."*

Two implementations of the same idea, landed days apart, and the later one
documents the exact bug the earlier one has.

**Real duplication?** Yes, and divergent. `IntentEnvelope.from`
(`protocol.ts:146-151`) and `TableIntentEnvelope.from` (`seq-table.ts:84-88`)
are the same field with opposite trust levels.

**Bug or cost?** Bug. Concretely, on a sparring floor:
`{ from: <opponent>, intent: { kind: 'forfeit' } }` reaches
`FloorHost.validate` case `'forfeit'` (`floor-host.ts:335-338`), which is
*"always accepted"*, so the host orders `peerForfeited` + `matchEnded` for a
seat that never conceded. Note `faint` is correctly hardened —
`floor-host.ts:402-416` refuses unless the host's own presence view shows
`hp <= 0` — which makes the forfeit hole stand out as an oversight rather
than a policy. A forged `move` for another peer is worse in co-op: the
victim's shared position diverges, their drift back-stop fires, and at 15
strikes (~1.5 s) `dungeon.scene.ts:690-715` warps their real player.

No save write on its own, which is why it ranks below F1.

**Canonical home.** The table's rule. `party-session.service.ts` should hand
`context.peerId` to `onFloorIntent` the way it already does for
`onTableIntent`, and `floor-sync.handleIntent` should take the transport id
and ignore `envelope.from` (keeping the field on the wire so older peers
still parse).

**Effort and blast radius.** Two files, ~4 lines, plus a spec. No
coordination needed. Cheapest real fix in this report.

---

### F3 — Only one of four host→peer paths checks that the sender is the host.

**What.**

| path | sender check |
|---|---|
| `tblEvent` → `table-session.service.ts:231-242` | ✅ `if (from !== state.hostId) return;` — *"a stale ex-host cannot keep writing into a migrated table"* |
| `tblSnap` → `table-session.service.ts:281-289` | ❌ `context` never plumbed (`party-session.service.ts:424-425`); snapshot adopted **wholesale** |
| `event` → `floor-sync.service.ts:671` | ❌ `context` dropped at `party-session.service.ts:371` |
| `snap` → `floor-sync.service.ts:321-327` | ❌ `context` dropped at `party-session.service.ts:449`; only `snapshot.floor === state.floor` is checked, then `this.state = snapshot` |

**Real duplication?** Yes — four copies of "receive the host's word", one of
which has the check. The comment on the one that does explains why the other
three need it.

**Bug or cost?** Bug. Any peer can replace another peer's entire
`FloorSimState` or `TableState` at any time, or inject a single event into
everyone's reducer (`applyEvent` only requires `event.floor` to match and
`event.seq > state.seq`, `floor-state.ts:335-338`). This is the delivery
mechanism that makes F1 Path A available to a non-host. It is also a
robustness hazard independent of malice: a forged/garbled snapshot with
`peers: null` reaches `Object.values(this.state.peers)` at
`floor-sync.service.ts:1057` inside a WebRTC message handler, where a throw
has nowhere to go — precisely the failure `home-snapshot.ts:180-183`
("Never throws: this runs on a WebRTC message handler") was written to
avoid.

**Canonical home.** `party-session.service.ts` should pass `context.peerId`
on **every** `onMessage` — it already does for presence, stairs, emote,
sparRdy, dojoStart, chat, tblIntent, tblEvent, tblHello, tblBye, tblSnapReq
and homeSnap; the four exceptions are `intent`, `event`, `snap`, `tblSnap`
and `runStart`. Consumers then apply the table's rule.

**Effort and blast radius.** `party-session.service.ts` +
`floor-sync.service.ts` + `table-session.service.ts`, ~15 lines. Same files
as F1/F2 — **must not run in parallel with them.**

---

### F4 — Two different replay rules for the same "ordered, seq-numbered events" idea.

**What.**

- Floor (`floor-state.ts:334-341`): `if (event.seq <= state.seq) return state;` — anything *ahead* is applied, and `state.seq` jumps to it.
- Table (`seq-table.ts:170-179`): `if (event.seq !== state.seq + 1) return state;` — a gap is dropped, and `hasTableGap` (`seq-table.ts:157-161`) turns it into a snapshot request (`table-session.service.ts:237-241`).

**Real duplication or justified separation?** Real duplication with a
divergent answer. Both files describe themselves as the same pattern —
`seq-table.ts:16-19` says it copies the floor's shape *"on purpose"* — but
the ordering rule they copied is not the same rule.

**Bug or cost?** Bug on the floor side. The floor **applies an event it
knows it is missing predecessors for** and only *then* asks for a snapshot
(`floor-sync.service.ts:682-685`), and because `state.seq` has advanced past
the hole, the missing events can never be applied even if they arrive late.
The resync it depends on is not guaranteed: `onSnapshotRequest`
(`floor-sync.service.ts:316-320`) answers only while the recipient is still
host, so a request that races a host migration is answered by nobody and the
corrupted state persists until the 5 s hash check (`floor-sync.service.ts:1015-1023`)
happens to catch it — which it will, unless the divergence is in a field
`floorStateHash` does not cover.

The table's rule (drop, then ask) is the correct one and is the newer code.

**Canonical home.** The table's rule, moved into the floor reducer. **But
`combat-replay.golden.spec.ts` is the multiplayer-determinism guard over
exactly this reducer**, and CLAUDE.md requires it stay green with identical
outputs. Changing `applyEvent`'s admission rule is a golden-affecting
change. This is a flag, not a quick fix, and it needs its own ticket with
the golden re-run as the acceptance criterion.

**Effort and blast radius.** `floor-state.ts` + `floor-sync.service.ts` +
golden. High risk relative to the others. **Do not bundle with F1–F3.**

---

### F5 — The Spar lobby replicates nothing. The Play Yard built that exact lobby the day before.

> **Status, 2026-09-28 — fixed (minimum viable fix, not the shared lobby).**
> `DojoSessionService` now has one owner for the seat list: the lobby host,
> elected lowest-peer-id exactly like `electTableHost` and the betting pool.
> A take/leave is a request only for the SENDER, granted or refused by the
> host in arrival order; every client renders the host's list; and only
> seat 0 (the opener, doc 25 §4.3) may press Start, so one match spends one
> ticket. The seq-table lobby was not generalized: its seats live inside
> `TableHost`/`TableSessionService`, which this ticket was not to touch.

**What.** `seq-table.ts` contains a complete, replicated, seq'd lobby:
seats in join order with a `ready` flag (`seq-table.ts:38-44, 54-57`),
`seated` / `stood` / `readySet` / `started` events (`seq-table.ts:93-97`),
host-side validation of each (`seq-table.ts:313-345, 354-357`), and a
`canStart` predicate (`seq-table.ts:416-421`). It landed in #21.

`DojoSessionService` (#25, the next day) needs the same lobby — seats,
per-seat ready, a start gate — and hand-rolls a second one that puts **none
of it on the wire**:

- `takeSeat` / `leaveSeat` (`dojo-session.service.ts:136-145`) mutate a local `_seats` signal. There is no send. The spar-lobby UI calls them for *peers* too (`spar-lobby.component.ts:344-346 seatPeer`), so each client builds its own private seating chart.
- Only two messages exist: `sparRdy` (`party-session.service.ts:391,395-396`) and `dojoStart` (`:392,397-398`).
- `blockReason()` (`dojo-session.service.ts:162-170`) gates on `this._seats()` — the local guess — while the ready flags it checks arrived from the network.

**Real duplication or justified separation?** Real duplication, and the
weaker copy is the newer one. There is a defensible argument for *not*
putting the dojo lobby on the floor spine (a lobby exists before the floor
does — `protocol.ts:55-61` makes that case for `dojoStart` specifically, and
I accept it). There is no argument for not reusing the *yard's* lobby, which
also exists before its game does and solves the identical problem.

**Bug or cost?** Bug. Two clients can hold different seat lists and both
pass `blockReason()`. Both call `start()` (`dojo-session.service.ts:180-193`),
so **both spend a ticket** (`save.spendActivityTicket('spar')` at
`:182` — a real save write), and two `dojoStart` payloads race; `_pending`
is last-write-wins (`dojo-session.service.ts:113`), so which arena gets built
depends on arrival order and can differ per client. A seat A took on their
own screen but which B never recorded produces `blocked-not-ready` on one
screen and a startable lobby on the other, with no line explaining why —
the exact failure `SparBlockReason` was introduced to prevent
(`dojo-session.service.ts:156-161`).

Mitigating: `dojoStart.seats` is authoritative once it arrives
(`dojo-session.service.ts:116` filters to visible peers), so the *match*
converges even when the lobby did not. The damage is bounded to the lobby
and to double-spent tickets.

**Canonical home.** The lobby half of `TableState` — `seats`,
`readySet`, `canStart` — generalized out of `seq-table.ts` and shared, with
the dojo's `seatCountValid` / `seatRangeForMode` (`dojo-ruleset.ts:52-56,
157-164`) supplying the mode-specific seat range. Minimum viable fix if that
is too large: broadcast the seat list alongside `sparRdy` and make the
opener's copy authoritative.

**Effort and blast radius.** `dojo-session.service.ts`,
`party-session.service.ts` (one new action), `spar-lobby.component.ts`, +
specs. Touches `party-session.service.ts`, so **cannot run in parallel with
F1/F2/F3.**

---

### F6 — Lost peer→host intents: the floor has two partial answers, the table has none, the dojo has none.

> **Status, 2026-09-28 — fixed on all three channels.** The floor since
> 2026-09-25, the dojo lobby in #466, and the table channel on 2026-09-28
> (doc 39 §2.10's note says what was built and where it departs from the
> floor). The 2026-09-21 status below is kept as history.

> **Status, 2026-09-21 — still open; a design now exists.**
> [Doc 39 — Intent reliability](../design/39-intent-reliability.md) (PR #240,
> **design only, nothing under `src/` changed**) is the answer to this
> finding: per-sender intent seq, a host-published `intentsSeen` watermark
> carried as an *ordered event* so the ack inherits the reliable downstream
> channel, host-side dedupe against that watermark, and one outbox timer
> replacing the hand-rolled ones. Read doc 39 rather than re-deriving this
> section; it supersedes the "canonical home" paragraph below.
>
> Two corrections to the text below, both from the code moving under it:
> the floor now has **four** narrow back-stops, not two —
> `DEFEAT_REASSERT_INTERVAL_MS`, `CLAIM_REASSERT_INTERVAL_MS`,
> `reassertSelfFaint`, and the drift reconciler (doc 39 §1.2 tabulates them
> with current line numbers) — and every `protocol.ts` / `floor-sync.service.ts`
> line number quoted in this section has drifted since 2026-09-11
> (`DEFEAT_REASSERT_INTERVAL_MS` is `protocol.ts:464` today, not `:308-314`).
> The findings themselves still hold: the table and the dojo lobby have no
> backstop at all.

The ticket asks whether the new channels inherit the known gap (peer→host
intents have no ack or retry, so a lost message is a permanent split-brain
the state hash cannot see) or invented their own answer. Findings:

- **Floor — two partial answers, both narrow.** `DEFEAT_REASSERT_INTERVAL_MS` (`protocol.ts:308-314`) gives exactly one intent kind a re-assert loop (`dungeon.scene.ts:803`); `pendingSpends` ages out after 5 s (`floor-sync.service.ts:1030`) so a lost intent un-wedges the *local* turn gate without retrying the intent. The gap is real for every other kind.
- **Table — inherits it whole, with no backstop at all, and this is worse than the floor's version.** `TableHost.validate` rejection is *silent by design* (`seq-table.ts:304-310`: *"a table intent that loses arbitration has no optimistic local effect to roll back… there is nothing to tell the sender"*). That reasoning holds for a *rejected* intent and fails for a *lost* one. When a `move` intent is lost: no event is emitted, so `hasTableGap` never fires; both sides are identically behind, so `tableStateHash` never mismatches; and there is no round timer — `startSweep` (`table-session.service.ts:336-360`) only drops peers who left the *party*. The table stalls permanently on a player who already moved, and every detector the file has stays quiet. **New bug in a new channel, not an inherited one.**
- **Dojo lobby — no seq, no hash, no resync, and it self-heals into a wrong answer.** A lost `dojoStart` leaves one seat in the lobby while the others build the arena; the presence sweep then forfeits the missing fighter after `SPAR_SWEEP_STRIKES_FORFEIT` (= `SWEEP_STRIKES_GONE` = 2 strikes ≈ 6 s, `protocol.ts:316-323`, `floor-sync.service.ts:963-974`). A dropped packet becomes a recorded forfeit. A lost `sparRdy` leaves Start grayed with `blocked-not-ready` forever.
- **Chat — invented its own answer, and it is a good one.** Per-sender `seq` plus a `(ts, peerId, seq)` total order (`chat-protocol.ts:82-86`) and `(peerId, seq)` dedupe (`chat-log.ts:99-100`). It still has no retransmit, which is correct for chat: a lost line is lost and nothing diverges.

**Bug or cost?** Bug (table). **Canonical home:** the table needs the
cheapest thing that closes it — an intent seq per sender plus a host-side
"I have seen up to N from you" in the hello it already exchanges, or a
resend-until-echoed timer mirroring `DEFEAT_REASSERT_INTERVAL_MS`. **Effort:**
`seq-table.ts` + `table-session.service.ts` + `table-sim.spec.ts`. Does not
touch `party-session.service.ts` if the seq rides the existing envelope, so
it **can** run in parallel with F2/F3.

---

### F7 — Host election written three times; one copy is dead, and a fourth guard is unreferenced.

**What.** Byte-identical implementations of the same tie-break:

| site | body |
|---|---|
| `floor-host.ts:553-555` `electHost` | `[...peerIds].sort()[0] ?? ''` |
| `seq-table.ts:149-151` `electTableHost` | `[...peerIds].sort()[0] ?? ''` |
| `party-session.service.ts:507-513` `isFloorHost` | `candidates.sort()[0] === selfId` |

**Do they agree?** Yes — all three are "lowest peer id wins", so there is no
split-brain today. The ticket's specific worry (two different tie-breaks in
one app) does **not** materialize.

**Does the dojo re-implement it?** No. Sparring rides the floor's election
(`floor-sync.service.ts:615-621`) and `DojoSessionService` has no host
concept at all — which is F5's problem, not this one. Only the yard
re-implemented it.

**Real duplication?** The third copy is real and also **dead**:
`PartySessionService.isFloorHost` has no callers anywhere in `src`
(`test-api.service.ts:472` exposes the name but is wired to
`floorSync.isHosting()`). Same file, `isFull()` (`party-session.service.ts:499-501`)
is likewise uncalled, so `MAX_PEERS = 7` (`:214`) is documented and never
enforced.

The *candidate sets* differ legitimately — the floor elects among peers
whose presence names this floor, the table among peers who said `tblHello`
(`table-session.service.ts:309`). That part is justified separation. Only
the one-line tie-break is duplicated.

**Bug or cost?** Cost, with a latent bug: three copies that must agree and
nothing forcing them to. `floor-sim.spec.ts:361` and
`table-sim.spec.ts:184-186` test them separately; no test asserts they agree.

**Canonical home.** One `electHost` in `shared/lib/multiplayer/` imported by
both; delete `PartySessionService.isFloorHost`, and either wire `isFull()`
into the join path or delete it and `MAX_PEERS` with it.

**Effort.** 3 files, <20 lines, no coordination. Low risk, and lint will
catch the orphans.

---

### F8 — "A hash event must not consume a seq" is implemented twice and argued twice.

`floor-host.ts:541-549` and `seq-table.ts:444-451` carry the same trick
(`seq: this.nextSeq - 1`) and the same hard-won explanation — the floor's
version names the symptom (*"an endless snapshot-request loop every 5s"*),
the table's names the cause (*"a seq-bearing hash reads as a lost event to
the gap detector"*). Two hash-check sites likewise:
`floor-sync.service.ts:676-679, 1015-1023` and `table-session.service.ts:220-222`.

**Justified separation?** Partly. The two hashes cover different state and
fire on different cadences (floor: every 5 s from the host; table: every 8
moves) — that much is legitimately per-channel. The *seq exemption* is not
per-channel; it is a property of the seq'd-log pattern both files claim to
share.

**Bug or cost?** Cost. A third channel adopting the pattern will rediscover
it the expensive way.

**Canonical home.** State the exemption once in `protocol.ts`'s docblock (it
is already the file that documents the floor's wire contract) and have both
hosts cite it, or factor a tiny `SeqEmitter` both hosts hold. The latter is
the more invasive of the two and I would not push for it.

**Effort.** Comment-level, 2 files. Safe in parallel with anything.

---

### F9 — Multiplayer timing constants live in four places, and two of them contradict doc 26 §5.

CLAUDE.md: *"Tuning numbers: ALL of them go in `shared/config/balance.config.ts`."*
The multiplayer channels use four homes:

| home | examples |
|---|---|
| `balance.config.ts` ✅ | `yardNpcMoveDelayMs:337`, `chatRateLimitMs:528`, `homeVisitSnapTimeoutMs:496` |
| `protocol.ts` | `ROUND_TIMER_MS:294`, `FLOOR_SWEEP_INTERVAL_MS:296`, `SWEEP_STRIKES_*:298-307`, `DEFEAT_REASSERT_INTERVAL_MS:314`, `SPAR_SWEEP_STRIKES_FORFEIT:323` |
| `seq-table.ts` | `TABLE_HASH_INTERVAL:118`, `TABLE_LEAVE_GRACE_MS:125` |
| inline literals | `PRESENCE_INTERVAL_MS = 3000` (`party-session.service.ts:215`), `HOST_TICK_MS = 1500` (`home-visit.store.ts:65`), `2_000` table sweep (`table-session.service.ts:359`), `5000` hash cadence (`floor-sync.service.ts:330`), `5000` pending-spend age-out (`floor-sync.service.ts:1030`) |

There is a defensible reason for `protocol.ts` to hold wire-adjacent
constants (it must stay free of Angular and Phaser) — but so must
`balance.config.ts`, and `dojo-tickets.ts:1` already imports `BALANCE` into
a pure multiplayer module, so purity is not what is keeping them apart.

**Bug or cost?** Cost, plus one concrete drift already present: doc 26 §5
names `yardLeaveGraceMs = 20 000` and **`yardHashEvery = 4`** as BALANCE
keys. Neither key exists in `balance.config.ts`; the code has
`TABLE_LEAVE_GRACE_MS = 20_000` ✅ and **`TABLE_HASH_INTERVAL = 8`** ❌ — the
hash cadence is twice what the doc specifies. Harmless (a coarser
fingerprint, not a wrong one) but it is exactly the silent divergence a
single home prevents. Whether doc or code is right is a balance question and
outside my dimension; I am reporting the disagreement, not resolving it.

**Canonical home.** `balance.config.ts` for anything a designer would tune
(grace windows, cadences, strike counts); `protocol.ts` for things that are
genuinely part of the wire contract. I would not move the `SWEEP_STRIKES_*`
family — they are protocol semantics, not tuning.

**Effort.** 5 files, mechanical. Touches `party-session.service.ts` — **not
parallel-safe with F1/F2/F3/F5.**

---

### F10 — `table-session.ts`'s MP-1 docblock claims more than the code delivers.

`table-session.service.ts:49-51`: *"**MP-1**: results are recorded from the
state THIS client reduced from the ordered event log. A peer cannot assert
'you lost' into your save."*

The second sentence is not true. The table host authors the `ended` event
and the reducer applies its `MinigameOutcome` verbatim
(`seq-table.ts:250-254`); `payOut` (`table-session.service.ts:408-428`) reads
that outcome and writes `save.setYardRecords`. A host can assert a loss (your
`played` count rises, no tickets) or a win (`yardTicketsPerWin`, capped by
`yardTicketCapPerDay`). Becoming host is not hard — `onTableHello` adds any
sender to `members` and re-elects (`table-session.service.ts:253-258`).

**Is that an MP-1 breach?** **No — and this is why it ranks last rather
than beside F1.** Doc 26 §5 anticipates it precisely: *"a P2P result cannot
earn more than a solo one, so a claimed result is worth exactly what an
honest solo game is worth, and the daily cap bounds even that"*, and doc 19
§5.1 makes tickets deliberately claim-based. The *economics* are what make
MP-1 hold here, not local recomputation. Yard tickets buy only cosmetics
(`yard-tickets.ts:112-126`, doc 26 §5 prize wall).

**Bug or cost?** Cost — an inaccurate comment, and a load-bearing one: it is
the sentence a future reader will rely on when deciding whether a new table
payout needs validating. **Canonical home:** restate it as doc 26 §5 does
(parity with solo + daily cap), and say plainly that the `ended` outcome is
the host's word.

**Effort.** One comment. Safe in parallel with everything.

---

## 2. What is NOT duplication (and should be left alone)

Recorded explicitly, because these are the shapes a sweeping refactor would
wrongly collapse.

**`FloorHost` vs `TableHost`.** Two ~500-line host validators with the same
silhouette. `seq-table.ts:8-33` argues they are deliberate siblings rather
than a generalization: the floor carries combat-authority decisions and is
pinned by `combat-replay.golden.spec.ts`; a table is turn-based with one
board and no simulation, and delegates every rules question to a
`MinigameDef`. **I agree, and I checked the claim rather than taking it.**
The two `validate()` bodies share no case: the floor's cases are about
allowance, tiles and enemy state; the table's are about seats, phase and
`isLegalMove`. What they share is the *shape*, and the shape is already
shared correctly — as a documented convention. Generalizing them would put
the golden at risk for no gain. Leave them.

**Presence `vf` and `fs` as flat 0/1 numbers.** `PeerPresence.vf:101`
(guild seal, #24) and `.fs:109` (fishing pose, #27) were added by different
tickets, and flat-and-separate is **right**: `PresencePayload:113-152`
carries an index signature of `string | number`, presence is a fixed-shape
record, and older peers must keep parsing it — a nested object or a packed
bitfield would break them and would save a handful of bytes on a 3 s
heartbeat. There is *no* cheaper shared shape worth having.

The convention **is** written down, but three times in prose
(`party-session.service.ts:91-93`, `:103-109`, `chat-protocol.ts:13`) and
enforced once: `protocol-surface.spec.ts:48-70` pins `fs` (required on
`PresencePayload`, `0` in the local-status template, optional on
`PeerPresence`, sendable via `updateLocalStatus`) and pins nothing for `vf`,
`rc` or any future field. That is the only gap here, and it is cost: one
sentence of convention plus widening the existing spec's pin to the whole
0/1 family. Do **not** restructure the record.

**Chat's independent ordering.** `compareChatEntries` (`chat-protocol.ts:82-86`)
and the per-sender `seq` are not a re-typing of the floor's seq machinery.
The floor has one authoritative ordering host; chat deliberately has none
and needs a total order every client computes identically from the payload
alone. Different problem, correct answer.

**`ticketDayKey` (`dojo-tickets.ts:28-33`) vs `localDayKey` (`yard-tickets.ts:49-51`).**
Two day-key functions with **different formats** — `ticketDayKey` builds
local `YYYY-MM-DD` from `getFullYear/getMonth/getDate`; `localDayKey` uses
`toISOString().slice(0,10)`, which is **UTC**. So the yard's day rolls over
at UTC midnight and the dojo's at local midnight. This is a genuine
two-copies-that-must-agree hazard — but the two ledgers are separate by
design (doc 26 §5 yard tickets vs doc 25 §5 dojo/maze tickets), the caps are
independent, and `yard-tickets.ts:5-8` documents the day key as a caller
parameter awaiting `GET pmd/day`. **It is not P2P plumbing and I am not
claiming it as my finding** — flagging it here so whichever audit owns the
town-records/day-key dimension picks it up, since both call sites sit in the
services I read (`table-session.service.ts:421`,
`dojo-session.service.ts:55`).

---

## 3. Direct answers to the ticket's questions

**Host arbitration — do the yard tables and the dojo each re-implement it,
and do they agree?** The yard re-implements it (`electTableHost`); the dojo
does not (sparring rides the floor election, and the *lobby* has no host at
all — F5). All existing copies agree on "lowest peer id wins", so there is
**no split-brain tie-break**. There are three copies, one dead (F7).

**Sequence numbers, late joiners, replay.** `TableHelloPayload.seq`
(`party-session.service.ts:185-193`) is **not** a re-typing of the floor's
ordering machinery — it is an *addition* the floor lacks: a late joiner
announces how far it has got and the host pushes a snapshot unprompted
(`table-session.service.ts:259-262`). The floor has only the reactive path
(notice a gap, then ask). The table's is better and the floor should adopt
it, not the reverse. The floor and table **do** duplicate the gap rule
itself, with two different answers (F4). On acks/retries: the table invented
no answer and is worse off than the floor because it has no timer to break a
stall; the dojo lobby has no answer and converts a dropped packet into a
recorded forfeit; chat invented its own and it is correct (F6).

**Untrusted payload validation.** Complete cast-vs-parse list in F1's table.
Casts: `runStart`, `intent`, `event`, `snap`, `tblIntent`, `tblEvent`,
`tblSnap` (7). Partial: `dojoStart` (ruleset normalized, seats filtered;
`payload.seed`/`payload.seats` still assumed to be a number/array — a
non-array `seats` throws at `dojo-session.service.ts:116`). Parsed:
`chat`, `homeSnap` (2). Typed-but-unvalidated: `presence`, `stairsVote`,
`stairsRdy`, `emote`, `sparRdy`, `tblHello`, `tblBye`, `tblSnapReq`.
**Of those, the ones reaching a save write are `runStart` (missions →
find-item spawn → bag → `returnLootToBag`) and `event`/`intent` (`dropItem`
→ floor item → bag; `itemClaimed` → inventory removal).** Both are ranked
first as F1.

**Presence fields.** Flat-and-separate is right; see §2. The convention is
documented in prose and pinned only for `fs`.

**The protocol pin.** ✅ **Confirmed exact.** `protocol-surface.spec.ts:22-36`
pins 37 kinds (12 intents + 19 events + 6 sparring); a source scan of
`protocol.ts` yields exactly those 37, and the spec passes in the full suite.
Sparring's six (`faint`, `forfeit`, `matchEnded`, `matchRestarted`,
`peerFainted`, `peerForfeited`) are present, deliberate and annotated.
**Nothing slipped in unpinned in `protocol.ts`.**

One coverage note, not a pin failure: the guard's own docstring frames it as
"the floor protocol is multiplayer-load-bearing, so growth has to be a
deliberate edit here". Since it was written, the Play Yard added a **second**
wire protocol — `seq-table.ts`'s 12 `TableIntent` kinds (`:70-82`) and 11
`TableEventBody` kinds (`:92-103`) — entirely outside the guard, two of
which (`hostChanged`, `stateHash`) shadow floor kind names with different
types. The pin is accurate about what it pins and now covers roughly 60 % of
the app's wire kinds. Extending it to `seq-table.ts` is a spec-only change
and is the cheapest item in this report.

---

## 4. Prioritized worklist

### Fix first

1. **F1 — file a protocol ticket: untrusted peer payloads reach permanent inventory.** MP-1 breach, no timing condition, survives a reload and syncs to the server. Per this ticket's rules it is *"a separate ticket and the report should say so in one line"* — **this is that line, and F2/F3 belong in the same ticket** because they are the delivery mechanisms and they touch the same four files.
2. **F2 — `envelope.from` → `context.peerId` on the floor intent channel.** Four lines, no coordination, and the table already shows the shape. Highest value per line in the report.
3. **F3 — plumb `context.peerId` through the remaining five `onMessage`s and apply the table's `from !== hostId` check.** Same files as F2; do them together.

### Fix soon

4. **F5 — replicate the Spar lobby's seat state.** Real double-ticket spend and divergent lobbies today. Prefer sharing the yard's lobby half over hand-rolling a third one.
5. **F6 — close the table's lost-intent stall.** Its own permanent-stall bug with no detector; independent of the files above.
6. **F7 — one `electHost`; delete the dead `isFloorHost`; decide `isFull()`/`MAX_PEERS`.** Cheap, lint-verifiable, removes a copy before it can drift.
7. **Extend `protocol-surface.spec.ts` to pin `seq-table.ts`'s kinds and the `vf`/`rc` presence fields.** Spec-only; prevents the next channel from growing unpinned.

### Leave for now

8. **F4 — the floor's gapped-event replay rule.** Correct diagnosis, but the fix edits the reducer the combat golden pins. Needs its own ticket with the golden as acceptance, not a drive-by.
9. **F9 — constant homes.** Real convention drift, zero user-visible effect. Do it when something else is already open in those files, and resolve the `TABLE_HASH_INTERVAL = 8` vs doc 26 §5 `yardHashEvery = 4` disagreement with a designer, not an agent.
10. **F8, F10 — comments.** Fold into whichever ticket next touches those files.

### Leave alone permanently

`FloorHost`/`TableHost` as siblings; flat `vf`/`fs` presence fields; chat's
independent ordering. All three are justified separation and a refactor
would make them worse. See §2.

### Must not run in parallel

`party-session.service.ts` is the contention point — it was edited by seven
of the merged commits and it is the file every one of these findings routes
through.

- **Lane A (serialize strictly):** F1 → F2 → F3 → F5 → F9. All five edit `party-session.service.ts`; F1/F2/F3 additionally share `floor-sync.service.ts` and F1/F5 share the scenes. Running any two of these concurrently reproduces exactly the merge mess this audit was commissioned to describe.
- **Lane B (safe in parallel with Lane A):** F6 (`seq-table.ts` + `table-session.service.ts` only, provided the intent seq rides the existing envelope and adds no Trystero action — if it needs a new action it joins Lane A), F7's `electHost` consolidation (`floor-host.ts` + `seq-table.ts`; the `isFloorHost` deletion is one line and should be folded into whichever Lane A item runs first), and the spec extension in item 7.
- **Lane C (independent):** F4, once it has its own ticket. `floor-state.ts` + the golden; nothing else should be open on the floor reducer while it runs.

---

## 5. What I did not get to

Stated plainly, per the ticket.

- **No runtime verification of any exploit path.** F1, F2 and F3 are traced by reading every hop from `onMessage` to the `SaveService` call and are, I believe, correct as written — but I did not build a modified client and drive two peers to demonstrate a forged `dropItem` landing in a bag. Playwright is exempt for fleet jobs and a two-peer WebRTC harness is well beyond an audit's budget. **Treat the severity as argued, not measured.** The specific reads each claim depends on are cited to the line so a reviewer can check them without re-deriving the chain.
- **`floor-state.ts` read selectively.** I read `applyEvent`'s admission rule, `presenceSweepVerdict`, and the sparring helpers `floor-sync.service.ts` imports. I did **not** read all 645 lines, so I cannot say whether the per-event reducer cases hide further peer-trust issues. `floor-sim.spec.ts` (1084 lines) and the combat golden were run, not read.
- **`dungeon.scene.ts` (4400+ lines) sampled, not audited.** I followed the multiplayer callbacks registered at `:1871-2000`, the drift back-stop at `:680-720`, the mission spawn at `:4354-4379` and the run-end save at `:2820-2855`. Other callers of `floorSync`/`session` in that file are unreviewed, so the F1 save-reachability list is a **lower bound**, not an exhaustive one.
- **Trystero's own guarantees taken on trust.** I assumed `context.peerId` is the authenticated transport identity (the table channel's security rests on this) and that `send()` without a `target` broadcasts. Both are consistent with how the code is written throughout; I did not read the library to confirm, and if `context.peerId` is forgeable then F2's fix is insufficient and this needs revisiting.
- **The trade post (#26, draft) was not examined.** It is not on this branch and is not in my dimension, but it is the seventh channel and will land into the same `party-session.service.ts`. If the Lane A work above is not done first, it will arrive into a file that already has five open findings.
- **The doc↔code balance drifts I noticed** (`TABLE_HASH_INTERVAL` 8 vs doc 26 §5's 4; `yardTicketCapPerDay` 12 vs the doc's 10) are reported, not investigated. Balance reconciliation belongs to whichever audit owns `balance.config.ts`.
- **No i18n, a11y or asset-layer review.** Out of dimension.
