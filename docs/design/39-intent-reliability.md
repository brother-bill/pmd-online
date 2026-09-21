# 39 — Intent reliability (peer → host: seq, ack, resend)

_Provenance: **written by a fleet job as a proposal**, not by the owner — PR #240, 2026-09-21, opened by the fleet runner. **Design only — nothing under `src/` changed, and the owner has not approved it.** Doc 18 is what happens when a fleet proposal is read as a work order: do not implement this without a recorded owner decision_

**Status: design, not built.** Nothing under `src/` changes until the owner
has read §6 (open questions) and §4 (migration plan). Audit date
2026-09-21, verified against `main` @ `582e484`.

Owner brief: *"We need the best multiplayer experience that is in sync."*

Companion reading: [doc 10 §2 / §4](10-multiplayer.md) (authority buckets,
failure handling) and [audit 2026-09-11 §F6](../audit/2026-09-11-p2p-plumbing.md)
(*Lost peer→host intents*).

---

## §0 The one-paragraph design

Host→peer is already a reliable ordered channel: every event carries a seq,
gaps pull a history page, a 5 s `stateHash` catches silent divergence, and a
snapshot heals what history cannot (`floor-sync.service.ts:194-345`,
`:1383-1394`, `:1800-1812`). Peer→host is a bare datagram —
`IntentEnvelope` is `{ from, intent, sentAt }` (`protocol.ts:227-232`) with
no seq, no ack and no retry, unchanged since it was introduced (`e8c204e`).
**That asymmetry is the bug.** The fix is to close the loop at the only
unreliable hop: give every intent a per-sender sequence number, have the
host publish "I have seen peer P through seq N" as an **ordered event**
(so the acknowledgement itself inherits the reliable downstream channel),
dedupe on the host against that watermark (which makes a retry safe even
for non-idempotent intents like `damageEnemy`), and drive all resends from
**one** outbox timer that replaces the three hand-rolled ones. Because the
watermark lives in the shared floor state, it migrates with the floor: a
new host inherits exactly the right "seen through" values from its own
reduced state, and when the `hostChanged` re-anchor truncates events the
new host never received (`floor-sync.service.ts:1370-1381`), the watermark
regresses with them — so peers re-send precisely the intents whose effects
were lost, and nothing else.

---

## §1 What is broken today

### §1.1 The channel

| Piece | Host → peer | Peer → host |
|---|---|---|
| Sequence number | `FloorEvent.seq` (`protocol.ts:398-402`) | **none** |
| Duplicate suppression | `event.seq <= state.seq` (`floor-sync.service.ts:1384`) | **none** |
| Gap detection | `seq !== state.seq + 1` → history request (`:1385-1388`) | **none** |
| Retransmit | `FloorHistoryPage` journal replay (`:208-262`) | three bespoke timers, one reconciler |
| Silent-divergence detector | 5 s `stateHash` (`:1800-1826`) | **none** (and the hash structurally cannot see a lost intent — see §1.3) |
| Whole-state heal | host snapshot (`:741-780`) | n/a |

### §1.2 The four back-stops that exist, and what each one covers

Each was added after a specific bug, and each covers exactly one intent:

| Back-stop | Where | Covers |
|---|---|---|
| `CLAIM_REASSERT_INTERVAL_MS` re-assert | `floor-sync.service.ts:1099-1115`, host answers a repeat with the standing verdict `floor-host.ts:304-390` | `claimItem` |
| `DEFEAT_REASSERT_INTERVAL_MS` re-assert | `dungeon.scene.ts:1193-1231`, idempotent host-side `floor-host.ts:421` | `defeatEnemy` |
| `reassertSelfFaint` | `floor-sync.service.ts:993-1004`, idempotent host-side `floor-host.ts:605-632` | `faint` |
| `reconcileSelfPosition` | `dungeon.scene.ts:1092-1131` | `move` — and it is a *reconciler*, not a retry: it re-reports where we actually stand, then rubber-bands after ~1.5 s |

Everything else is fire-and-forget. If lost, it is lost permanently:

| Intent | What a lost one costs |
|---|---|
| `enemyEffect` | Status / stat stages never reach the other sims. **Hash-invisible** (stages live in each client's engine, not in `FloorSimState`), and stages feed damage calc — so every subsequent damage number on that enemy is computed from different inputs on different screens. The quiet split-brain. |
| `damageEnemy` | A landed hit does nothing. Deliberately unretried today, because it is not idempotent and a replay would double-apply (`dungeon.scene.ts:1213-1219` says so explicitly). Self-heals *cosmetically* at the next `enemyHpSet`, which means the player watched a hit that never counted. |
| `reviveTeammate` | The Reviver Seed is already consumed locally (inventories are client-authoritative, doc 10 §5) and the teammate stays down. Worst single loss in the list: an irreversible item spent for nothing. |
| `attack` | The action is never ordered; the local turn gate un-wedges by age (`pendingSpends`, `:355-362`) and the swing simply never happened for anyone else. |
| `wait` | The round does not advance until the 60 s AFK backstop fires. |
| `throwItem` | Nobody else sees the throw; the paired `peerWaited` never lands (same round stall as `wait`). |
| `dropItem` | The stack exists on the dropper's floor only — the exact bug the intent was added to fix. |
| `attackHitPeer` / `itemHitPeer` | Owner-authority hits that never reach the owner. In a spar this is a hit that visibly landed and cost nothing. |
| `kecleonTheft` | The shop stays friendly for everyone but the thief. |
| `forfeit` | A seat that gave up keeps being waited on until the presence sweep forfeits it (6 s) — or, in co-op, forever. |
| `move` | Covered by the reconciler, at the cost of a visible rubber-band. |

### §1.3 Why the state hash cannot save us

`floorStateHash` (`floor-state.ts:869-916`) fingerprints positions, spends,
the item ledger, defeated enemies, downed peers and match state. A lost
intent is, by construction, an event that was **never issued** — so every
client agrees on the hash and only the sender's *local engine* disagrees.
`dungeon.scene.ts:1193-1211` documents this for `defeatEnemy`; the same
argument holds for `enemyEffect` (stages are not in shared state at all)
and for `damageEnemy` (enemy HP reaches shared state only via the host's
own `enemyHpSet`). The hash is a downstream detector. It cannot detect a
message that never arrived upstream.

### §1.4 Where an intent is actually dropped

Packet loss is not the main cause. Trystero rides `RTCDataChannel`, which
is reliable and ordered per connection by default — so most losses are
**application-level**, at points where the receiving client cannot yet (or
can no longer) act on what it was sent:

| # | Drop point | Code | Why it drops |
|---|---|---|---|
| D1 | Not in a room yet / room torn down | `party-session.service.ts:913-915` — `this.sendIntentAction?.(envelope)` | The optional-call swallows the send. No queue, unlike chat's `pendingChat` (`:876-892`). |
| D2 | Receiver is not the floor host | `floor-sync.service.ts:1276` — `if (!this.host \|\| !this.state) return;` | Join race, or mid-migration. |
| D3 | Handler not installed | `floor-sync.service.ts:699-700` installs `onFloorIntent`; `:872` clears it | Anything sent outside `startFloor`…`stopFloor` — i.e. across a floor transition — is dropped by both sides. |
| D4 | Betting-spectator guard | `floor-sync.service.ts:1273-1275` | Correct refusal, indistinguishable from loss by the sender. |
| D5 | Downed sender | `floor-host.ts:171` — `if (isDowned(...) && ACTION_INTENTS.has(kind)) return [];` | Correct refusal, silent. |
| D6 | Validation refusal | every `return []` in `FloorHost.validate` | Correct refusal, silent. |
| D7 | Table channel | `seq-table.ts:304-310` — "rejection is silent by design" | True for a *rejected* intent, false for a *lost* one. See §2.10. |

**The design rule that follows from this table:** *silence must stop being
an answer.* A sender cannot tell D1–D7 apart, and three of them (D4, D5,
D6) are legitimate refusals that a retry loop would hammer forever. So the
host must acknowledge **on receipt, before it decides**, and refusal must
never be the same wire outcome as loss.

---

## §2 The design

### §2.1 Why an ack on receipt is sufficient

Once the host has *received* an intent, everything downstream of it is
already reliable: the events it produces are seq-numbered, journalled, gap-
repaired and snapshot-healed. There is exactly one unreliable hop in the
system. So we do not need per-intent result delivery, retry-with-verdict,
or a request/response RPC — we need "I heard you", and the existing machinery
carries the consequences. This is why the design is small.

### §2.2 The wire: a per-sender sequence

```ts
export interface IntentEnvelope {
    from: string;
    intent: FloorIntent;
    sentAt: number;
    /**
     * Per-sender, per-FLOOR monotonic counter (1-based). The host dedupes
     * on it and publishes how far it has seen; absent means a peer on an
     * older build — treated as unsequenced (always processed, never
     * deduped, never acked), i.e. exactly today's behaviour.
     */
    seq?: number;
}
```

Properties, chosen deliberately:

- **Per sender, not global.** There is no global clock and no server; a
  sender is the only party that can number its own stream monotonically.
  This is the same shape chat already settled on and got right
  (`chat-protocol.ts:30-33`, `chat-log.ts:99-100`).
- **Per floor, not per session.** The seq space resets at `startFloor`.
  Floors are the unit of hosting, the unit of the snapshot, and the unit of
  the event journal, so anything narrower or wider needs extra rules for no
  benefit. (Rejoining the *same* floor is the one edge — see §2.7.)
- **Continuous across host migration.** The sender does *not* renumber when
  the host changes. That is what makes §2.6 work.
- **The host numbers its own intents too**, even though it routes them to
  itself synchronously (`floor-sync.service.ts:888-890`). Uniformity is
  worth more than the saved integer: a host that is demoted mid-floor
  (`reevaluateHost`, `:1670-1683`) keeps one unbroken seq space, and every
  spec can treat host and peer intents the same way.
- `seq` is optional on the wire and validated in `parse.ts` alongside
  `sentAt` (`parse.ts:424-431`) — a finite non-negative integer, or absent.

### §2.3 The ack: a watermark carried as an ordered event

The acknowledgement is **not** a new peer-to-peer reply channel. It is a
field of the shared floor state, advanced by an ordered host event:

```ts
// floor-state.ts — FloorSimState
/**
 * Intent delivery watermarks: peerId → the highest seq from that peer the
 * host has CONTIGUOUSLY received (whatever it then decided to do about
 * it). Advanced by the `intentsSeen` event, so every client — including
 * the peer that will host this floor next — converges on it through the
 * same reducer as everything else. Missing on an older snapshot reads as
 * "nobody has been acked", which degrades to today's behaviour.
 */
intentSeen?: Record<string, number>;
```

```ts
// protocol.ts — FloorEventBody
/**
 * "I have heard you through here." Coalesced: one event carries the
 * advance for every peer whose watermark moved since the last flush.
 * Emitted by the host at most every INTENT_ACK_FLUSH_MS (§2.4) and
 * immediately when a flush is already overdue.
 */
| { kind: 'intentsSeen'; through: Record<string, number> }
```

Three consequences worth being explicit about:

1. **The ack inherits the reliable channel.** A lost `intentsSeen` is a
   seq gap like any other, repaired by `FloorHistoryPage`. We do not have
   to make acks reliable; we get it.
2. **The ack is state, not a message.** So it survives host migration,
   snapshots and cold joins for free (§2.6, §2.7) and is checkable by the
   existing fingerprint.
3. **It costs bounded traffic.** One small event per flush window on a
   floor where anybody is acting, and *zero* on an idle floor. A party is
   ≤4 peers, so `through` is at most four `(id, int)` pairs.

`floorStateHash` includes `intentSeen`, mixed only when non-empty (the same
conditional trick `downed` and the sparring block already use,
`floor-state.ts:902-916`) so a party on a mixed build still agrees until
the first sequenced intent. Including it is what makes a divergence in the
dedupe layer itself visible instead of silent.

**Why not piggyback the watermark on the events the intent already
produces** (`FloorEvent.saw?: {from, seq}`)? Fewer messages, but it touches
every event on the wire, and it still needs a carrier for intents that
produce no event at all (refusals, sparring hits buffered until the round
flush, `damageEnemy`'s scene round-trip). Two carriers is worse than one
slightly chattier carrier. Revisit as an optimisation if event volume ever
measures as a problem — it is a strictly additive change on top of this
design.

**Why not ride the 5 s `stateHash`?** It is deliberately seq-free and never
applied through the reducer (`floor-host.ts:787-796`), so it cannot advance
shared state; and 5 s is far too slow to gate a 2 s resend timer.

**Why not presence?** Presence is owner-authoritative by definition (doc 10
§2.1 bucket 2) and lossy-by-sampling; the watermark is a contested-bucket
fact the host owns. Putting it in presence would be exactly the
wrong-bucket mistake §2.1 of doc 10 exists to prevent.

### §2.4 Host side: ack first, then decide, then dedupe

`FloorSyncService.handleIntent` (`:1272-1300`) grows a prologue, and the
order matters:

```
handleIntent(from, envelope):
  1. if (!this.host || !this.state) return          // D2: we cannot ack what we cannot own
  2. if (envelope.seq === undefined) → legacy path, process as today
  3. if (envelope.seq <= seen(from)) → DUPLICATE: re-ack, process nothing
  4. record(from, envelope.seq)                     // advances the watermark (contiguously)
  5. …existing guards and routing (betting spectator, damageEnemy, faint, validate)
```

- **Step 3 before step 5** is what makes retries safe: a duplicate never
  reaches `validate`, so a replayed `damageEnemy` cannot double-subtract
  and a replayed `attack` cannot double-spend.
- **Step 4 before step 5** is what makes refusal distinguishable from
  loss: D4, D5 and D6 all ack. A downed player's `attack`, a spectator's
  `move` and an out-of-allowance swing are all *answered*, so the sender
  stops resending, while a message that never arrived is never answered and
  is resent.
- **Step 1 deliberately does not ack.** A client that is not the host has
  no business acknowledging; the sender's retry is what carries it across a
  migration window.

`record()` is pure and lives in a shared helper (`intent-seen.ts`, §2.10):

```
record(peerId, seq):
  if seq === seen[peerId] + 1 → seen[peerId] = seq, then drain `ahead`
  else if seq > seen[peerId] + 1 → ahead[peerId].add(seq)   // bounded, 32
```

Out-of-order arrival should be vanishingly rare (the data channel is
ordered per connection); the `ahead` set exists so a reconnect that
reorders two intents does not stall the watermark permanently. A gap that
never fills simply holds the watermark, the sender resends the missing seq,
and the watermark then jumps over the whole drained run. Self-healing, no
timer. The bound (32) caps the memory a hostile client can make the host
hold; overflow drops the highest entries, which only costs a resend.

Flush cadence: `INTENT_ACK_FLUSH_MS = 250` (new constant in `protocol.ts`,
next to the reassert intervals it replaces). The host coalesces advances
and emits one `intentsSeen` through `broadcastAndApply`, on the existing
work queue so its seq ordering is allocated with everything else
(`:1321-1337`). It must **not** be emitted inside the world-tick barrier
path any differently from other host events — it rides `broadcastAndApply`
exactly as `stateHash` does today.

### §2.5 Peer side: one outbox, one timer

`FloorSyncService` gains an outbox that every non-host send goes through
(`submitIntent`, `:883-902`):

```ts
interface OutboxEntry {
    seq: number;
    intent: FloorIntent;
    firstSentAt: number;
    lastSentAt: number;
    tries: number;
}
```

- **Allocation.** `submitIntent` stamps `seq = ++this.intentSeq` for every
  intent, host or not. A host applies its own synchronously and records its
  own watermark in the same step; it never enqueues into the outbox.
- **Retirement.** An entry leaves the outbox when
  `state.intentSeen[selfId] >= entry.seq`. That is the *only* retirement
  rule — no per-kind "did my effect land?" predicates, which is exactly
  what makes this one mechanism replace three bespoke ones.
- **Resend.** On the existing `FLOOR_SWEEP_INTERVAL_MS` tick
  (`:792-797`, already the home of `reassertPendingClaims`), resend every
  entry older than `INTENT_RESEND_INTERVAL_MS = 2000` — the value
  `DEFEAT_REASSERT_INTERVAL_MS` / `CLAIM_REASSERT_INTERVAL_MS` already use
  (`protocol.ts:444-459`), kept so behaviour is unchanged for the two kinds
  that have shipped with it. Resends are sent **in seq order**, oldest
  first, so the host's contiguous watermark advances in the fewest rounds.
  Note the sweep tick is 3 s, coarser than the 2 s interval; if a tighter
  bound is wanted, the outbox gets its own interval rather than the sweep
  being sped up for everyone.
- **Give-up.** After `INTENT_RESEND_MAX_TRIES` (proposed: 10, ≈ 30 s) an
  entry is dropped, logged through `mplog`, and the client requests a
  snapshot — 30 s of unanswered intents means the host is gone and a heal
  is more honest than an unbounded queue. **What the player sees at that
  moment is an owner decision (§6 Q2).**
- **`move` is superseded, not queued.** The outbox holds at most one
  pending `move`; a newer one replaces it under a fresh seq (the stale one
  is retired locally and never resent, and the host acks the new seq, which
  covers the old one by contiguity only if the old was received — otherwise
  the old seq holds the watermark and the *new* move is resent, which is
  the right outcome anyway). Resending a stale absolute position is worse
  than sending the current one, and `reconcileSelfPosition`
  (`dungeon.scene.ts:1092-1131`) stays as the final backstop — it is a
  reconciler, not a retry, and it heals classes of drift the outbox cannot
  see (a *rejected* move, a warp, a knockback). **Open question §6 Q7.**
- **`damageEnemy` becomes retriable for the first time.** Today it is
  excluded by name because a replay would double-apply
  (`dungeon.scene.ts:1213-1219`). With host-side dedupe that argument no
  longer holds, and a landed hit that the host never heard is precisely the
  thing worth retrying. It stays in the outbox like everything else.

**The three bespoke back-stops are deleted:** `reassertPendingClaims`
(`floor-sync.service.ts:1099-1115`), `reassertPendingDefeats`
(`dungeon.scene.ts:1193-1231`), `reassertSelfFaint`
(`floor-sync.service.ts:993-1004`), plus the `pendingDefeatReports` map and
the `faintReport` slot. `pendingClaims` **stays** — it is the optimistic-
rollback ledger (`onClaimRejected`, `:1084-1092`), not a retry mechanism,
and only its `sentAt` field goes.

`faint` needs one extra move, because its refusal is *deferred*, not final:
the host refuses a faint it cannot corroborate in presence yet
(`floor-host.ts:605-632`), and presence lags the report by up to ~100 ms.
Under "ack on receipt", that ack would stop the retry and lose the KO
forever. **The retry moves host-side:** the host parks an un-corroborated
`faint` in a one-slot-per-peer pending map and re-evaluates it on each
presence sample, dropping it when the peer stands up, leaves, or ~5 s pass.
That is strictly better than retrying over the wire — it is one place, it
does not depend on the wire at all, and it removes a whole intent kind from
the retry taxonomy. (The alternative — a per-intent disposition field
`applied | refused | deferred` on the ack — is more general and was
rejected: it turns a watermark integer into a per-intent answer, and
`faint` is the only kind that needs it.)

### §2.6 Host migration

`migrateHostIfNeeded` (`floor-sync.service.ts:1686-1694`) builds a fresh
`FloorHost` from `state.seq` and announces itself. Under this design:

- The new host's dedupe table is `this.state.intentSeen` — **already
  correct**, because it was reduced from the same ordered event log. No
  handshake, no "tell me your last seq", no reset.
- Senders do not renumber. Their outboxes carry the same entries with the
  same seqs to the new host, which deduplicates exactly the ones it already
  applied.
- The truncation case is *self-consistent*, and this is the best property
  of the design. When the new host's `hostChanged` re-anchors a surviving
  peer's seq backwards (`:1370-1381`) because the old host's last broadcast
  reached one client and not another, the discarded events include their
  `intentsSeen` advances. So the watermark regresses with the effects, and
  each sender re-sends exactly the intents whose effects were lost — no
  more, no less. The comment at `:1357-1362` names "a lost `defeatEnemy`
  the hash structurally cannot notice" as the shape the fleet has already
  hit; this is the mechanism that closes it.
- `FloorHost.resumeFrom` (`floor-host.ts:75-77`) is unchanged. The
  event-seq space and the intent-seq space are independent by design; only
  the former is host-owned.
- A **demoted** host (`reevaluateHost`, `:1670-1683`) switches to the peer
  path mid-floor. Its `intentSeq` counter keeps counting, its outbox starts
  empty (everything it "sent" to itself was applied synchronously), and the
  snapshot it pulls from the winner carries that winner's `intentSeen` —
  which may be *behind* the ex-host's own count for itself. Retiring on
  `>=` means those older entries (there are none in the outbox) are
  irrelevant; new intents simply need seqs above what the new host has
  seen, which §2.7's `max()` rule guarantees.

### §2.7 Cold join, snapshot, and re-entering a floor

- **Snapshots.** `intentSeen` is part of `FloorSimState`, so it rides
  `sendSnapshot` / `adoptSnapshot` (`:322-345`, `:741-780`) with no extra
  work. A cold joiner inherits the party's watermarks.
- **Counter re-anchoring.** On `startFloor` and on `adoptSnapshot`, the
  sender sets `this.intentSeq = Math.max(this.intentSeq, state.intentSeen?.[selfId] ?? 0)`.
  This is the rule that handles **re-entering the same floor**: a peer who
  left and came back would otherwise restart at 1 while the host still
  remembers 12, and every new intent would be deduped as stale — a total,
  silent mute. Belt and braces: the host **prunes** `intentSeen[peerId]` in
  the reducer's `peerLeftFloor` case, so a genuine departure clears the
  watermark on every client at once.
- **Cold join before the first snapshot.** `coldJoin` state (`:311-320`)
  holds `state.seq === 0`; intents submitted in that window go to the
  outbox and are resent after the adopt. Nothing special is needed, but the
  `max()` re-anchor above must run *before* the outbox drains, or a
  pre-adopt entry can carry a seq the host will discard. Spec this
  explicitly (§4 step 6).
- **Floor transitions (D3).** `stopFloor` (`:832-874`) clears
  `onFloorIntent` and must also **clear the outbox and reset `intentSeq`**.
  An intent belonging to floor N must never be resent into floor N+1 — the
  seq space is per floor and the host's watermarks are fresh. Anything
  in-flight across the transition is genuinely lost, which is correct: the
  floor it referred to no longer exists.

### §2.8 Downed players

`FloorHost.validate` drops action intents from a downed sender outright
(`floor-host.ts:165-171`), for a good reason — a `moveRejected` would warp a
body that is not supposed to be walking. Under this design the **ack still
happens** (step 4 precedes validation), so the sender learns "heard, and
nothing came of it" and stops resending. The dropped-outright behaviour is
unchanged; only its observability is. That is the whole point of separating
"received" from "accepted".

One consequence to spec: a peer who goes down with entries still in its
outbox will have those entries acked-and-ignored on the next resend, which
retires them. No queue of zombie actions fires when they are revived.

### §2.9 The "not in a room yet" send path (D1)

`sendFloorIntent` (`party-session.service.ts:913-915`) drops the envelope
when `sendIntentAction` is undefined. With an outbox this needs no new
mechanism — the send simply fails and the entry is resent — but the send
path should stop lying about it: `sendFloorIntent` returns `boolean`
(whether a transport existed), and `FloorSyncService` logs a failed send
through `mplog` rather than counting it as a try. Chat's `pendingChat` hold
window (`:876-892`) is the precedent for the shape, but chat's *drop after
a window* rule is wrong here: a stale line is noise, a stale intent is a
desync, and the outbox's give-up rule (§2.5) is the right bound.

### §2.10 The table channel (audit F6)

`tblIntent` (`party-session.service.ts:559`, `seq-table.ts:304-310`) has
**no** back-stop at all, and the audit is right that this is worse than the
floor's version: a lost table `move` emits no event, so `hasTableGap` never
fires; both sides are identically behind, so `tableStateHash` never
mismatches; and there is no round timer, so `startSweep`
(`table-session.service.ts:336-360`) only notices peers who left the
*party*. The table stalls permanently and every detector stays quiet.

The whole of §2.2–§2.5 applies unchanged, and it should be **the same
code**:

- `shared/lib/multiplayer/intent-seen.ts` — pure watermark math:
  `record(seen, ahead, peerId, seq)`, `isDuplicate`, `prune(peerId)`,
  `reanchor(selfSeq, seen, selfId)`. No transport, no clock. Used by
  `FloorHost` and `TableHost` alike.
- `shared/lib/multiplayer/intent-outbox.ts` — pure outbox: `allocate`,
  `retireThrough(seq)`, `dueAt(now)` → entries to resend, `supersede(kind)`
  for the `move` rule, `giveUpAt(now)`. Clock passed in, never read.
- `TableIntentEnvelope` gets `seq?`; `TableState` gets `intentSeen?`;
  `TableEventBody` gets `intentsSeen`; `tableStateHash`
  (`seq-table.ts:265-280`) mixes it. `TableSessionService` drives the same
  outbox off its existing sweep.
- `TableHost.validate`'s "rejection is silent by design" comment stays true
  and gets a second sentence: rejection is silent, **receipt is not**.

The dojo lobby gaps the audit lists in the same finding (`dojoStart` /
`sparRdy` — no seq, no hash, and a dropped packet becoming a *recorded
forfeit*) are **out of scope for this doc**. They are a pre-floor
handshake, not an intent channel, and they deserve their own treatment.
Flagged here so the owner knows F6 is not fully closed by this work.

### §2.11 What does not change

The whole downstream half: `FloorEvent.seq`, the journal, gap repair via
`FloorHistoryPage`, the 5 s `stateHash`, snapshots, the presence sweep, the
round timer, `reconcileReplicatedEnemies`, `reconcileGhosts`,
`reconcileSelfPosition`. None of them is replaced, and the combat-replay
golden (`combat-replay.golden.spec.ts`) must stay green with identical
outputs throughout — no step here touches RNG draw order.

---

## §3 Per-intent idempotence

"Idempotence key" is what identifies a *repeat of the same real-world
event*. "On a duplicate" is what the host does when it sees one. Under
§2.4, a duplicate is caught by the `(from, seq)` watermark **before**
`validate`, so the last column describes the host's behaviour with the
watermark in place; the "Natural key" column is what protects us when the
watermark is unavailable (a legacy unsequenced peer, or a migration
truncation that regressed it).

| Intent | Naturally idempotent? | Natural key (watermark-independent) | Non-idempotent because | On a duplicate |
|---|---|---|---|---|
| `move` | no | — (absolute `to`, but the reducer spends allowance) | a replay spends a second action | ack only; no event |
| `attack` | no | — | double spend, double VFX, double `peerActed` | ack only; no event |
| `wait` | no | — | double spend | ack only; no event |
| `throwItem` | no | — | double `peerThrew` + double paired `peerWaited` | ack only; no event |
| `claimItem` | **yes** | the floor-item instance at `at` (`items[key].by`, `floor-state.ts:81-99`) | — | ack; plus keep today's standing-verdict re-emit (`floor-host.ts:304-390`) as belt-and-braces for a legacy peer — `itemClaimed` to the winner, `itemClaimRejected` to a loser |
| `reviveTeammate` | **yes** | `downed` membership of `targetPeerId` | — | ack; no event if the target is already up |
| `itemHitPeer` | no | — | the target owner re-applies a real effect | ack only; no event |
| `attackHitPeer` | no | — | damage/status applied twice; in a spar, buffered twice (`floor-host.ts:505-528`) | ack only; nothing pushed to `pendingPeerHits` |
| `faint` | **yes** | `isDowned(state, peerId)` | — | ack; no event. Deferred refusal is parked host-side (§2.5), not retried over the wire |
| `forfeit` | **yes** | `match.forfeited` membership | — | ack; no event |
| `defeatEnemy` | **yes** | `defeatedEnemies` membership (`isEnemyDefeated`) | — | ack; no event. The EXP roster was frozen by the first one and must not be recomputed |
| `damageEnemy` | no | — (no shared-state record; HP lives in the host's engine) | HP subtracted twice | ack only; the scene hook (`onEnemyDamageIntent`, `:1278-1282`) is **not** invoked |
| `enemyEffect` | **partly** | `status[]` is a set (idempotent); `boosts` are **deltas** (not) | a replayed Screech double-drops Defence | ack only; no `enemyEffectSet` |
| `dropItem` | no today | **make it yes:** mint `instanceId` from `d<from>:<seq>` instead of the host seq (`mintInstanceId`, `floor-host.ts:84-90`) — a duplicate then collides with the existing ledger entry | otherwise a second stack appears on the floor | ack; no `itemDropped` when that instance id already exists |
| `kecleonTheft` | no today | **needs a latch:** `shopTurnedHostile` has no shared-state flag — grep `floor-state.ts` finds none — so a duplicate re-pours the reinforcement wave. Add `shopHostile?: boolean` to `FloorSimState`, set by the event | otherwise a second Kecleon wave spawns | ack; no event when already hostile |

Two rows are *work*, not documentation: `dropItem`'s id derivation and
`kecleonTheft`'s latch (step 7 in §4). Both make the natural key survive a
migration truncation, which the watermark alone cannot promise.

Table intents (`seq-table.ts`) follow the same analysis: `sit` / `stand` /
`spectate` / `ready` are naturally idempotent (they guard on current seat
state), `addNpc` and the per-game `move` are not and rely on the watermark.

---

## §4 Migration plan

Ten PR-sized steps. Each is independently shippable and leaves the game
working; each names its spec strategy. Estimates are dev-hours for someone
who has read this doc, spec-writing included. Every step runs the app's
full checklist (`CLAUDE.md`) — lint, `tsc`, `pnpm run test`, and
`cd e2e && npx playwright test`.

| # | Step | Spec strategy | Est. |
|---|---|---|---|
| 1 | **Number the intents.** `IntentEnvelope.seq?`, `parseIntentEnvelope` validation, `submitIntent` stamps a per-floor counter, reset in `startFloor`/`stopFloor`. Nothing consumes it. | `parse.spec.ts`: absent seq parses (legacy), non-finite/negative/non-integer rejected. `floor-sync.service.spec.ts`: two intents get 1 then 2; a new floor restarts at 1. | ~2 |
| 2 | **The pure helpers.** `intent-seen.ts` + `intent-outbox.ts`, unwired. | New `intent-seen.spec.ts` / `intent-outbox.spec.ts`: contiguous advance, the bounded `ahead` set draining over a filled gap, overflow, prune, `reanchor` max-rule; outbox allocate/retire/due/supersede/give-up with an injected clock. Pure, no transport — the `floor-sim.spec.ts` idiom. | ~3 |
| 3 | **The ack.** `intentsSeen` event kind, `FloorSimState.intentSeen`, reducer case, `INTENT_ACK_FLUSH_MS` coalescing flush in `FloorSyncService`, watermark recorded on receipt (before every guard). Peers record it and do nothing with it yet. | `floor-sim.spec.ts` additions in the existing style: feed intents through `FloorHost` + the transport shim, replay the log through two independent reducers, assert identical `floorStateHash` **and** identical `intentSeen`. `protocol-surface.spec.ts` for the new kind. `floor-sync.service.spec.ts`: a refused intent (downed sender, betting spectator) still advances the watermark. | ~4 |
| 4 | **Dedupe.** Drop `seq <= seen` before validation; re-ack. | `floor-sim.spec.ts`: the same `damageEnemy` twice applies once; the same `attack` twice spends once and the round does not double-advance; `claimItem` replay still yields the standing verdict for a legacy (unsequenced) sender. | ~3 |
| 5 | **The one resend timer.** Wire the outbox into `submitIntent`; retire on `intentSeen[selfId]`; resend off a dedicated interval. **Delete** `reassertPendingClaims`, `reassertPendingDefeats`, `reassertSelfFaint`, `pendingDefeatReports`, `faintReport`; park deferred `faint` host-side. | `floor-sync.service.spec.ts` with a fake transport that drops sends on demand: a dropped `reviveTeammate` is resent and lands; an acked one is never resent; a refused one stops. `floor-rejoin.spec.ts` for the faint parking (presence catches up one tick late → `peerFainted` still ordered). Existing claim/defeat specs are rewritten against the generic path, not deleted. | ~5 |
| 6 | **Lifecycle edges.** Outbox cleared on `stopFloor`; counter re-anchored via `max()` on `startFloor`/`adoptSnapshot` *before* the outbox drains; `intentSeen` pruned on `peerLeftFloor`; `sendFloorIntent` returns whether a transport existed. | `floor-rejoin.spec.ts`: leave and re-enter the same floor, assert the first post-rejoin intent is not deduped. `floor-sync.service.spec.ts`: intents submitted before the room exists are sent once it does; nothing crosses a floor transition. | ~2 |
| 7 | **Durable natural keys.** `dropItem` instance id from `d<from>:<seq>`; `shopHostile` latch for `kecleonTheft`. | `floor-item-ledger.spec.ts`: a duplicate drop does not create a second instance and the id is stable across a host change. `floor-sim.spec.ts`: a duplicate `kecleonTheft` emits one `shopTurnedHostile`. | ~2 |
| 8 | **Migration + fingerprint.** `intentSeen` mixed into `floorStateHash` (conditionally); migration specs; `mp-two-clients.mjs --intent-loss <pct>` driving a `__pmdTestApi.setIntentLoss()` hook gated behind `?debug`. | `floor-sim.spec.ts`: build host A, migrate to B via `resumeFrom`, assert B dedupes an intent A already applied, and that a `hostChanged` re-anchor which truncates events also regresses `intentSeen` so the sender's resend is re-applied exactly once. Harness: `--dungeon --walk --intent-loss 30 --seconds 120` and `--kill-host --intent-loss 20` must end with both clients reporting the same floor hash; `--items` and `--dupe-probe` must still pass. | ~4 |
| 9 | **The table channel (F6).** Same helpers into `TableIntentEnvelope` / `TableState` / `TableHost` / `TableSessionService`; `tableStateHash` mixes `intentSeen`. | `table-sim.spec.ts`: a dropped table `move` is resent and the table does not stall (today's F6 repro); a duplicate `addNpc` seats one NPC. `table-session.service.spec.ts` for the outbox wiring. | ~4 |
| 10 | **Docs.** Apply the §5 edits to doc 10, add the row to `docs/design/README.md`, mark audit F6's floor/table halves closed. | n/a | ~1 |

Sequencing notes: 1→2 are independent of each other and of everything else.
3 must land before 4, 4 before 5 (resending without dedupe is a regression
for `damageEnemy`). 6, 7 and 8 can land in any order after 5. 9 depends
only on 2. 10 last.

Steps 5 and 9 both touch service files that other fleet work edits
(`floor-sync.service.ts`, `table-session.service.ts`); the audit's
parallelism note applies — 9 does not touch `party-session.service.ts` if
the seq rides the existing envelope, so it can run alongside 5.

---

## §5 Edits doc 10 will need (not made here)

Listed so the owner can see the blast radius on the canonical doc. **None
of these are applied yet.**

1. **§2 "Authority: floor-host arbitration"** (line ~39): the bullet
   "Non-host players send **intents** … host validates … broadcasts ordered
   **events**" gains a sentence: intents are per-sender sequenced and
   acknowledged by watermark, so the upstream hop is reliable too.
2. **§2 host-migration bullet** (line ~44): add that the intent watermark
   migrates as shared state, so a new host inherits dedupe without a
   handshake, and that a truncating re-anchor regresses it on purpose.
3. **§2.1 bucket table** (line ~57, bucket 3 "Contested / shared"): add
   *intent delivery watermarks* to the examples, and add a decision-rule
   line — any new contested-bucket mechanic rides the sequenced intent
   channel and inherits its retry; a mechanic must not hand-roll a resend
   timer (this doc exists because three of them did).
4. **§4 "Failure handling"** (line ~174): the bullets cover peer drop, host
   drop, desync detection and signalling. Add a fifth: **lost intent** —
   resend-until-acked with a bounded give-up, and the note that the state
   hash is a *downstream* detector and structurally cannot see an upstream
   loss (currently only recorded in a code comment at
   `dungeon.scene.ts:1193-1211`).
5. **§3 turn rotation** (line ~166): the 15 s soft timer bullet should note
   that a lost action intent is now resent rather than waiting on the AFK
   backstop.
6. **Definition of done (M8)** (line ~195): the "Host arbitration:
   intents/events, item first-claim, enemy turns" checkbox gains "…with
   sequenced, acknowledged intents", and the sim-test line gains the
   lossy-channel scenario from §4 step 8.
7. `docs/design/README.md` — **already done in this commit**: index rows for
   this doc and for doc 38, which was also missing one. Listed here only so
   the docs-consistency ledger is complete.

---

## §6 Open questions — **owner decisions, not mine**

These are product-behaviour calls. The design above works under any answer
to each; I have noted what I would do only where it is cheap to change
later.

- **Q1 — What does a peer see while an intent is unconfirmed?** Today
  everything is optimistic and silent: you swing, it looks like it landed,
  and if the intent was lost you find out never. Options: (a) keep silent
  optimism; (b) a subtle "unconfirmed" tint on the actor for >1 s; (c) a
  HUD indicator only when the outbox is non-empty for >2 s. This is the
  single biggest feel decision in the doc.
- **Q2 — What happens at give-up?** After ~30 s of unanswered intents
  (§2.5), the honest states are "we are not in sync and healing" or "you
  lost that action". Options: silent snapshot heal; a transient
  "reconnecting…" banner; or the existing hard desync screen. Relatedly:
  should the action be *refunded* to the player locally, or is it spent?
- **Q3 — A refused `reviveTeammate` and the consumed Seed.** The Seed is
  spent locally before the intent is sent. If the host refuses (the target
  stood up first), should the client refund it silently, refund it with a
  message, or keep it spent? A refund is mechanically easy now that
  refusals are observable; whether the player is told is yours.
- **Q4 — May a retried action look like it happened twice locally?** A
  resent `attack` is deduped host-side, so no second `peerActed` reaches
  anyone — but the *sender's* own client has already played its VFX. If a
  future step ever replays locally on retry, it would double-flash. I
  propose: never replay local presentation on a retry. Confirm.
- **Q5 — Acking a refusal tells a modified client it was read.** D4 (the
  betting-spectator guard) currently answers a cheating client with
  silence; under §2.4 it answers with an ack. That is a tiny information
  leak in exchange for a legitimate-but-stale client not hammering the host
  forever. Accept?
- **Q6 — Is 2 s / 10 tries the right envelope?** It matches the two
  intervals already shipped (`DEFEAT_REASSERT_INTERVAL_MS`), but nobody has
  measured real WebRTC round-trips in this game. Faster resends heal faster
  and cost traffic; the give-up bound decides how long a player can be
  invisibly out of sync.
- **Q7 — Should `move` be superseded (§2.5)?** Superseding means a laggy
  player's teammates see them *jump* to their latest tile rather than walk
  the queued path. Queueing every step means they see the whole walk, late.
  I lean superseded (it matches `reconcileSelfPosition`'s existing
  philosophy: position honesty beats replay fidelity), but it is visible to
  players, so it is yours.
- **Q8 — Scope of the dojo-lobby half of audit F6.** `dojoStart` /
  `sparRdy` are a pre-floor handshake this design does not cover, and today
  a dropped `dojoStart` becomes a **recorded forfeit** after ~6 s. Should
  that be folded in here, or tracked separately?

### Uncertainties I could not resolve from the code

Not owner questions — engineering facts I would want confirmed before
step 3 lands:

- **Trystero delivery semantics per action.** The design assumes
  `RTCDataChannel` defaults (reliable, ordered *per connection*), which is
  why the `ahead` set is a rare-path guard rather than a core mechanism. If
  Trystero 0.25 chunks large payloads or multiplexes actions in a way that
  can reorder, the `ahead` set becomes load-bearing and wants a wider bound.
  Verifiable with a `--intent-loss`-style probe in step 8.
- **Real event volume on a busy floor**, which decides whether the extra
  `intentsSeen` event is free (it looks free: ≤4 per second, tens of bytes)
  or whether the piggyback variant in §2.3 is worth doing up front.
- **Whether `enemyEffect`'s `status[]` is ever order-dependent downstream.**
  I have treated it as a set; if any consumer cares about arrival order,
  the "partly idempotent" row in §3 needs revisiting.

---

## §7 Non-goals

- **Not** a server. **There IS a backend** — api-time carries save
  snapshots, `pmd/day`, the daily board, the Guild Register, the Post Vault
  market and parcels, raid claims, rescues and home layouts (doc 09, doc 24,
  doc 28). What is true is narrower and is the actual non-goal: **no server
  in the live floor loop**, and this design does not want to put one there.
  (Corrected 2026-09-21: the original line read "There is no backend", which
  is the kind of sentence a later job builds on.)
- **Not** anti-cheat. Bags, HP and inventories stay client-authoritative
  (doc 10 §2.1 bucket 2, doc 19 §5.1). A sequence number stops *loss*, not
  *lying*; the `from`-vs-transport-peer rule already shipped
  (`floor-sync.service.ts:696-700`) is the part that stops impersonation.
- **Not** lockstep. Optimistic local action stays; this only makes the
  correction path complete.
- **Not** the dojo lobby handshake (§6 Q8).
