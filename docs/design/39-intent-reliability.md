# 39 — Intent reliability (peer → host: seq, ack, resend)

_Provenance: written as an automated job's proposal in PR #240 (2026-09-21), with the
owner's §6 decisions folded in by PR #242. The dungeon-floor channel was
implemented on 2026-09-25, the dojo lobby and the table channel on
2026-09-28._

**Status: floor channel, dojo lobby and table channel built.** The table
channel (§2.10) landed on 2026-09-28 — see the note at the head of §2.10
for the three places it departs from the floor's shape. The dojo
lobby (§2.11) landed on 2026-09-28: `features/multiplayer/services/spar-lobby-link.ts`
drives the shared outbox and seen-book per (sender, recipient) link, with a
`sparAck` watermark reply and an epoch reset after a give-up; the arena
sweep never forfeits a seat still in `sparArrivals`; and an unacked start
aborts with a ticket refund and a voided pool. The shared
`intent-seen.ts` / `intent-outbox.ts` helpers and the dungeon wiring implement
the sequenced floor outbox, ordered watermark, dedupe, retry bound and
host-migration state described in §2.2–§2.9. The §2.12 sync chip and
give-up line (Q1, Q2) landed on 2026-10-07 — see the note at the head of
§2.12. Move-path collapsing (§4 step 8) landed on 2026-12-14 — see the
note at the head of §2.5.1. The Q3 refund (step 11) is built for the
Reviver Seed (2026-11-18) and for thrown and dropped items (2026-12-15,
#6482): see the note at the head of §2.12 and the §3.1 rows.
Measurements and remaining uncertainty are recorded in
`records/audit/2026-09-25-coop-intent-delivery.md`.

Owner brief: *"We need the best multiplayer experience that is in sync."*

Companion reading: [doc 10 §2 / §4](10-multiplayer.md) (authority buckets,
failure handling) and audit 2026-09-11 §F6 (`records/audit/2026-09-11-p2p-plumbing.md`)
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
(so the acknowledgment itself inherits the reliable downstream channel),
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
| Retransmit | `FloorHistoryPage` journal replay (`:208-262`) | four bespoke timers, one reconciler |
| Silent-divergence detector | 5 s `stateHash` (`:1800-1826`) | **none** (and the hash structurally cannot see a lost intent — see §1.3) |
| Whole-state heal | host snapshot (`:741-780`) | n/a |

### §1.2 The five back-stops that exist, and what each one covers

Each was added after a specific bug, and each covers exactly one intent:

| Back-stop | Where | Covers |
|---|---|---|
| `CLAIM_REASSERT_INTERVAL_MS` re-assert | `floor-sync.service.ts:1099-1115`, host answers a repeat with the standing verdict `floor-host.ts:304-390` | `claimItem` |
| `DEFEAT_REASSERT_INTERVAL_MS` re-assert | `dungeon.scene.ts:1193-1231`, idempotent host-side `floor-host.ts:421` | `defeatEnemy` |
| `reassertSelfFaint` | `floor-sync.service.ts:993-1004`, idempotent host-side `floor-host.ts:605-632` | `faint` |
| `reassertStairsWait` | `floor-sync.service.ts`, numbered newest-transition-wins state with a shared watermark | `stairsWait` |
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
| D8 | Dojo lobby handshake | `party-session.service.ts:547-554` (`sparRdy`, `dojoStart`) | No seq, no ack, no hash. A dropped `dojoStart` becomes a **recorded forfeit** — see §2.11. |

**The design rule that follows from this table:** *silence must stop being
an answer.* A sender cannot tell D1–D8 apart, and three of them (D4, D5,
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
     * deduped, never acked), i.e. exactly today's behavior.
     */
    seq?: number;
}
```

Properties, chosen deliberately:

- **Per sender, not global.** There is no clock or authority the floor loop
  can reach synchronously (§7 — the server exists, but the floor loop must
  not depend on it), so a sender is the only party that can number its own
  stream monotonically. This is the same shape chat already settled on and
  got right (`chat-protocol.ts:30-33`, `chat-log.ts:99-100`).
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

The acknowledgment is **not** a new peer-to-peer reply channel. It is a
field of the shared floor state, advanced by an ordered host event:

```ts
// floor-state.ts — FloorSimState
/**
 * Intent delivery watermarks: peerId → the highest seq from that peer the
 * host has CONTIGUOUSLY received (whatever it then decided to do about
 * it). Advanced by the `intentsSeen` event, so every client — including
 * the peer that will host this floor next — converges on it through the
 * same reducer as everything else. Missing on an older snapshot reads as
 * "nobody has been acked", which degrades to today's behavior.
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

(Corrected 2026-10-12: the flush window was never built — one event per
watermark advance, per sender; see the note in §2.4.)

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
dedupe layer itself visible instead of silent — and it is the property §8
leans on.

**Why not piggyback the watermark on the events the intent already
produces** (`FloorEvent.saw?: {from, seq}`)? Fewer messages, but it touches
every event on the wire, and it still needs a carrier for intents that
produce no event at all (refusals, sparring hits buffered until the round
flush, `damageEnemy`'s scene round-trip). Two carriers is worse than one
slightly chattier carrier. Revisit as an optimization if event volume ever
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

**Acking a refusal is an accepted trade-off (owner decision, Q5).** It
tells a modified client that its intent was read, rather than leaving it
guessing — a small information leak to anyone probing the betting-spectator
guard (D4). We take it, because the alternative punishes the honest case:
a legitimate client with a stale seat list, or one refused for a reason
that will never change, otherwise hammers the host for its full give-up
window and shows its player a sync warning that can never clear. **The
fairness/responsiveness trade only bites where a player can be cheated;
here nothing is at stake but a refusal already visible in the shared game
state, so responsiveness wins.** Noticing the probing is §8's job, not this
layer's — and §8 notes that the refusal counts this design produces are
exactly the signal for it.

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

**Not built (corrected 2026-10-12).** No `INTENT_ACK_FLUSH_MS` exists
(`git grep INTENT_ACK_FLUSH_MS` is empty in `src/` and in
`libs/pmd-shared/pmd-contracts`), and the host does not coalesce. What ships, in
`FloorSyncService.handleIntentEnvelope` (`floor-sync.service.ts:2548`): each
envelope that advances a sender's contiguous watermark (`record`,
`intent-seen.ts:64`) queues ONE `intentsSeen` for that sender alone, through
`broadcastAndApply` (`:2603`), BEHIND the work the released intents produce,
so the ack never lands ahead of its own move or attack. A duplicate whose
watermark the shared state already holds is answered with a snapshot sent to
that sender (`session.sendSnapshot`, `:2593`) instead of a second ordered
event. The sender retires its outbox on the event (`retireThrough`,
`intent-outbox.ts:89`, called at `floor-sync.service.ts:2879-2882`). The
original proposal follows, struck:

~~Flush cadence: `INTENT_ACK_FLUSH_MS = 250` (new constant in `protocol.ts`,
next to the reassert intervals it replaces). The host coalesces advances
and emits one `intentsSeen` through `broadcastAndApply`, on the existing
work queue so its seq ordering is allocated with everything else
(`:1321-1337`). It must **not** be emitted inside the world-tick barrier
path any differently from other host events — it rides `broadcastAndApply`
exactly as `stateHash` does today.~~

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
    /** Pairs a thrown item's two intents so a refund can never double-pay. */
    consumableRef?: string;
}
```

- **Allocation.** `submitIntent` stamps `seq = ++this.intentSeq` for every
  intent, host or not. A host applies its own synchronously and records its
  own watermark in the same step; it never enqueues into the outbox.
- **Retirement.** An entry leaves the outbox when
  `state.intentSeen[selfId] >= entry.seq`. That is the *only* retirement
  rule — no per-kind "did my effect land?" predicates, which is exactly
what makes this one mechanism replace four bespoke ones.
- **Resend.** On the existing `FLOOR_SWEEP_INTERVAL_MS` tick
  (`:792-797`, already the home of `reassertPendingClaims`), resend every
  entry older than **`INTENT_RESEND_INTERVAL_MS = 2000`** — the value
  `DEFEAT_REASSERT_INTERVAL_MS` / `CLAIM_REASSERT_INTERVAL_MS` already use
  (`protocol.ts:444-459`), **confirmed by the owner (Q6)** and kept so
  behavior is unchanged for the two kinds that have shipped with it.
  Resends go out **in seq order**, oldest first, so the host's contiguous
  watermark advances in the fewest rounds. The sweep tick is 3 s, coarser
  than the 2 s interval; if a tighter bound is ever wanted, the outbox gets
  its own interval rather than the sweep being sped up for everyone.
- **Give-up.** After **`INTENT_RESEND_MAX_TRIES = 10`** (≈ 30 s, owner Q6)
  an entry is dropped, logged through `mplog`, the client requests a
  snapshot, and the player is told — §2.12 for exactly what they see, §3.1
  for what is refunded.
- **Never replay local presentation on a retry (owner decision, Q4).** A
  resent `attack` is deduped host-side, so no second `peerActed` reaches
  anyone; the sender's own client must not re-play its VFX, sound, camera
  shake or log line either. Concretely: retries go out from the outbox
  timer, which calls the **transport** — never `submitIntent`, and never
  any scene hook. A retry is a network event, not a game event. This is a
  rule for every future intent kind, not a note about today's.
- **`move` is superseded, not queued (owner decision, Q7)** — with one hard
  rule: *anything that happened along the superseded path must still be
  accounted for.* §2.5.1 is that rule in full.
- **`damageEnemy` becomes retriable for the first time.** Today it is
  excluded by name because a replay would double-apply
  (`dungeon.scene.ts:1213-1219`). With host-side dedupe that argument no
  longer holds, and a landed hit that the host never heard is precisely the
  thing worth retrying. It stays in the outbox like everything else.

**The four bespoke back-stops are deleted:** `reassertPendingClaims`
(`floor-sync.service.ts:1099-1115`), `reassertPendingDefeats`
(`dungeon.scene.ts:1193-1231`), `reassertSelfFaint`
(`floor-sync.service.ts:993-1004`) and `reassertStairsWait`, plus the
`pendingDefeatReports` map, `faintReport` slot and stairs retry slot. The
stairs transition id/watermark itself stays: the generic envelope replaces
delivery, not newest-transition-wins semantics. `pendingClaims` **stays** — it is the optimistic-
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

#### §2.5.1 Superseding `move` without losing what happened on the way

> **Built 2026-12-14** (#6481), with three refinements the text below
> does not spell out. They come from the outbox's contiguous watermark: a
> seq can never be dropped, and "unacked" is not "never received", since
> the ack is coalesced.
>
> - **Every unacked free step is rewritten, not removed.**
>   `collapseFreeStep` (`features/multiplayer/lib/move-path.ts`) gives each
>   entry of the trailing run of free steps the newest landing tile and,
>   in `via`, its OWN tile followed by every later one. Each seq still
>   goes out; whichever reaches the host first carries the rest of the
>   walk from there, and one the host already applied is a duplicate as
>   before. The bound is on the run: at most `MOVE_VIA_MAX` (8) tiles in
>   any `via`, and a ninth older step starts a new run.
> - **The host passes its watermark over the seqs a `via` stood for**
>   (`cover` in `intent-seen.ts`, called from `handleIntentEnvelope`): a
>   move at seq N with `via.length` L acknowledges N..N+L, and a buffered
>   copy of any of them is dropped rather than applied after it, which
>   would walk the player back. The watermark is shared state, so a
>   migrated host inherits it.
> - **The reducer walks `via` as steps.** Each tile seats the player,
>   may join a fight (EXP participation) and counts toward the free-roam
>   tick; the landing step is judged from the last of them. The round
>   still closes at most once per event, and an occupied landing tile
>   rolls the whole walk back (`moveRejected`), not just its last step.
>
> The host hands its own intents to itself, so only a guest's outbox
> folds. Specs: `move-path.spec.ts`, `intent-seen.spec.ts`, the
> "collapsed walk" block of `floor-sim.spec.ts`, and "a free walk is
> resent as one move" in `floor-sync.service.spec.ts`.

The owner's rule (Q7) is that superseding must not silently drop a pickup
on a skipped tile, a trap that was stepped on, or a stairs tile. Worked
through, every one of those is already carried by something other than the
`move` intent — with exactly one exception, which this design closes rather
than waves at.

**Why superseding is safe at all.** Only entries the host has **never
acked** are candidates. If the host never received them, it never issued
`peerMoved` for them, so *no client anywhere* ever observed that step.
Superseding therefore cannot retract an observed event; it only decides
which unobserved position to report now. Reporting the latest is strictly
better than reporting a stale one the mover has already walked off.

**Where the consequences actually live:**

| Consequence on a skipped tile | Carried by | Survives supersede? |
|---|---|---|
| Item picked up | `claimItem` — its **own** intent, its own seq, never collapsed | ✓ |
| Item dropped (Trip-trap scatter, full-bag swap) | `dropItem` — own intent, own seq | ✓ |
| Walked out of the shop with unpaid wares | `kecleonTheft` — own intent, own seq | ✓ |
| Trap damage / status / KO | Owner-authoritative (doc 10 §2.1 bucket 2) — reaches others via presence, and its shared consequences are separate intents (`dropItem`, `faint`, `damageEnemy`) | ✓ |
| Warp trap / knockback destination | An ordinary absolute `move` — which is exactly what supersede reports | ✓ |
| Stairs | `stairsWait` is a floor intent, but its latest-state semantics use an explicit `floor`, a narrow `transitionId` and the shared `stairsTransitions` watermark. Retries keep that id; later on/off changes supersede it and old-floor reports are refused. The generic outbox may carry it later, but must preserve this newest-transition-wins rule | ✓ |
| **Per-step tile triggers on OTHER clients** — `onPeerStepped` → `checkPeerMonsterHouse` (`floor-sync.service.ts:445`, `:1407-1414`; `dungeon.scene.ts:2720-2723`) | The `peerMoved` event for **each** step | ✗ — the one real gap |

**The fix: supersede the position, carry the path.** The `move` intent
gains `via?: GridPos[]` — the tiles collapsed out of the outbox, in order,
excluding the landing tile. The host emits its single `peerMoved` for the
landing tile as today and copies `via` onto the event; every client runs
`onPeerStepped` over `via` in order **before** the landing tile. One
ordered position update, one allowance spend, and every per-step trigger
still fires for everyone. `via` is bounded at 8 tiles; past that the outbox
**stops collapsing and queues instead**, because truncating a path is the
silent drop the owner ruled out.

**Spending steps are never collapsed.** Only steps for which
`stepSpendsAction` is false — free-roam movement (`floor-state.ts`,
mirrored in `isSpendingIntent`, `floor-sync.service.ts:905-922`) — may
collapse. A step that spends round allowance stays its own entry, so
collapse can never quietly refund a turn. In practice this makes supersede
a free-roam mechanism: in combat the local turn gate (`pendingSpends`)
already bounds in-flight steps to one or two.

**If `via` cannot be delivered** — a future transport with a hard payload
cap, or a per-step trigger needing more context than a tile — then the
fallback the owner named applies: **queue every `move` instead of
collapsing**, accept the late-walk visual, and delete this subsection. The
correctness rule outranks the smoothness.

`reconcileSelfPosition` (`dungeon.scene.ts:1092-1131`) stays either way. It
is a reconciler, not a retry, and it heals classes of drift the outbox
cannot see (a *rejected* move, a warp, a knockback).

### §2.6 Host migration

`migrateHostIfNeeded` (`floor-sync.service.ts:1686-1694`) builds a fresh
`FloorHost` from `state.seq` and announces itself. Under this design:

- The new host's dedupe table is `this.state.intentSeen` — **already
  correct**, because it was reduced from the same ordered event log. No
  handshake, no "tell me your last seq", no reset.
- Senders do not renumber. Their outboxes carry the same entries with the
  same seqs to the new host, which deduplicates exactly the ones it already
  applied.
- The truncation case is a **handover** (2026-12-29). The old host's last
  broadcast can reach one client and not another, so a survivor may be ahead
  of the new host. This section used to say that rewinding the survivor's
  seq was self-consistent, because the discarded events carried their own
  `intentsSeen` advances. It was not: an intent the old host had
  acknowledged was already retired from the sender's outbox, so its number
  was a hole the new host waited on for ever, and the round the survivor had
  already played came round again as a round gap. The survivor now takes the
  new host's floor whole (`beginHandover`) and renumbers what that host never
  saw (`rebaseOutbox`).
- A peer the host's presence sweep removed while it was still on the floor
  has had its watermark pruned. On its own `peerLeftFloor` it renumbers its
  outbox from 1 and takes its seat back (`rejoinAfterSweep`), and until then
  the host drops, rather than buffers, anything on the old count.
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
  floor it referred to no longer exists. Consumables in those entries are
  refunded by the §3.1 rule, exactly as at give-up.

### §2.8 Downed players

`FloorHost.validate` drops action intents from a downed sender outright
(`floor-host.ts:165-171`), for a good reason — a `moveRejected` would warp a
body that is not supposed to be walking. Under this design the **ack still
happens** (step 4 precedes validation), so the sender learns "heard, and
nothing came of it" and stops resending. The dropped-outright behavior is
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
through `mplog` and **does not count it as a try**, so a player waiting on
a room does not burn their give-up budget on sends that never left.
Chat's `pendingChat` hold window (`:876-892`) is the precedent for the
shape, but chat's *drop after a window* rule is wrong here: a stale line is
noise, a stale intent is a desync, and the outbox's give-up rule (§2.5) is
the right bound.

### §2.10 The table channel (audit F6)

> **Built 2026-09-28.** `TableIntentEnvelope.seq`, `TableState.intentSeen`
> and the `intentsSeen` table event exist, `tableStateHash` mixes the
> watermark once it is non-empty, and `TableHost.receive` is the host half:
> dedupe on `(sender, seq)`, then `validate`, then ack — refusals included.
> `TableSessionService` numbers every intent (the host's own too), holds it
> in the shared outbox, and drives resend and give-up off its existing 2 s
> sweep. `table-sim.spec.ts` plays chess, Gummi Drop and Concentration out
> with a lost intent, a lost intent plus two lost resends, and a late
> duplicate, and requires the same log as a clean run. Three departures from
> the floor, all forced by a table being smaller than a floor:
>
> - **No buffering past a hole.** The host acks in the same batch as the
>   effects, so its dedupe book IS `state.intentSeen`, and `record` runs
>   with an ahead bound of 0: an early seq is dropped and the sender's
>   in-order resend brings it back. That is what makes a given-up entry
>   safe to drop: on the snapshot the give-up requests, `rebaseOutbox`
>   renumbers everything queued behind the hole from the host's watermark,
>   and nothing above that watermark can ever have been applied.
> - **The ack is immediate**, one `intentsSeen` per sequenced intent, not
>   coalesced on a flush timer — a table sees a handful of intents a minute.
> - **`through: 0` forgets a sender.** The host emits it when a peer says
>   `tblBye` (or its seat's grace runs out), so the same client re-opening
>   the table counts from 1 without being taken for its own old resends. A
>   duplicate is answered with a snapshot (the floor's "lost downstream
>   ack" reply), whose watermark settles a lost ack and a restarted count
>   alike.
>
> A host whose state carries no `intentSeen` at all is an older build (a
> new host has acked its own `sit` before anyone can see its table): it gets
> unsequenced intents and no resends, because it would apply every resend.
> There is no §2.12 banner on a give-up; the board is resynced from the
> snapshot, so a move that never landed is simply still the player's to make.

`tblIntent` (`party-session.service.ts:559`, `seq-table.ts:304-310`) has
**no** back-stop at all, and the audit is right that this is worse than the
floor's version: a lost table `move` emits no event, so `hasTableGap` never
fires; both sides are identically behind, so `tableStateHash` never
mismatches; and there is no round timer, so `startSweep`
(`table-session.service.ts:336-360`) only notices peers who left the
*party*. The table stalls permanently and every detector stays quiet.

The whole of §2.2–§2.5 applies unchanged, and it should be **the same
code**:

- `features/multiplayer/lib/intent-seen.ts` — pure watermark math:
  `record(seen, ahead, peerId, seq)`, `isDuplicate`, `prune(peerId)`,
  `reanchor(selfSeq, seen, selfId)`. No transport, no clock. Used by
  `FloorHost` and `TableHost` alike.
- `features/multiplayer/lib/intent-outbox.ts` — pure outbox: `allocate`,
  `retireThrough(seq)`, `dueAt(now)` → entries to resend, `supersede()`
  for the §2.5.1 rule, `giveUpAt(now)`. Clock passed in, never read. Its
  ack source is a **parameter**, because the dojo lobby (§2.11) feeds it a
  reply message where the floor feeds it a watermark.
- `TableIntentEnvelope` gets `seq?`; `TableState` gets `intentSeen?`;
  `TableEventBody` gets `intentsSeen`; `tableStateHash`
  (`seq-table.ts:265-280`) mixes it. `TableSessionService` drives the same
  outbox off its existing sweep.
- `TableHost.validate`'s "rejection is silent by design" comment stays true
  and gets a second sentence: rejection is silent, **receipt is not**.

### §2.11 The dojo lobby handshake (owner decision, Q8)

> **Built 2026-09-28**, with two deviations from the text below, both
> forced by the lobby being a set of pairwise links rather than one
> channel: `sparAck` carries `{ ep, seq }` — the receiver's contiguous
> watermark on that link, which acks every kind at once — rather than
> `{ kind, seq }`; and `ep` exists because a give-up leaves a hole the
> receiver's watermark can never pass, so giving up restarts the link.
> The abort line is `story.dojo.match.aborted`, shown in the Spar lobby's
> status line (the §2.12 banner does not exist yet).

Folded in at the owner's direction. The lobby is a **pre-floor** exchange —
no floor, no host, no reducer yet — so it cannot use the watermark; but it
can use the same outbox, the same discipline and the same 2 s / 10 tries.

**What is broken.** `sparRdy` and `dojoStart` are plain broadcasts
(`party-session.service.ts:547-554`) with no seq, no ack and no hash. A
lost `sparRdy` leaves Start grayed with `blocked-not-ready` forever
(`dojo-session.service.ts:117-123`). A lost `dojoStart` is worse: the
opener and the seats that heard it build the arena, the seat that did not
stays in the lobby, and the arena's presence sweep forfeits it after
`SPAR_SWEEP_STRIKES_FORFEIT` (= `SWEEP_STRIKES_GONE` = 2 strikes ≈ 6 s,
`floor-sync.service.ts:1747-1765`). **A dropped packet becomes a recorded
forfeit** — exactly what the owner ruled out.

**The design, in three parts:**

1. **Sequence and acknowledge the lobby payloads.** `SparSeatPayload` and
   `DojoStartPayload` each gain a per-sender `seq`; every recipient replies
   with a tiny `sparAck { kind: 'rdy' | 'start'; seq }`. The sender drives
   resends from the *same* `intent-outbox.ts` helper as the floor, with the
   same interval and try budget. An explicit reply message is right here
   and nowhere else in this design, because there is no ordered channel yet
   to carry a watermark — which is why the helper takes its ack source as a
   parameter (§2.10).
2. **A seat that never arrived cannot forfeit.** The arena sweep must tell
   *never arrived* apart from *arrived then vanished*. `sparArrivals`
   (`floor-sync.service.ts:685`, `:1246-1249`) already tracks lobby peers
   whose arena presence is still loading, but only for host election.
   Extend it: while a seat is in `sparArrivals` and has never produced
   floor presence, the sweep **never** forfeits it — it is pending, not
   absent. Only a seat seen on the floor at least once is eligible for the
   disconnect forfeit that exists today.
3. **Give-up aborts the match; it does not decide it.** If the opener's
   `dojoStart` is still unacked by a seat after its 10 tries, the match is
   **aborted**: the arena tears down, the lobby returns with its seats
   intact, the dojo ticket spent at `dojo-session.service.ts:206-240` is
   **credited back** through the same `TownRecordsService` ledger, and any
   betting pool locked before the broadcast is voided through the existing
   `SparBettingService.cancel()` (`spar-betting.service.ts:213-217`, which
   already sets `phase: 'refunded'`). **No result is written to the dojo
   record** — an abort is not a forfeit, not a draw and not a loss. The
   ticket is still spent *before* the broadcast, preserving today's
   invariant that a match can never exist that a ticket did not pay for;
   the refund is a compensating credit on the abort path only.

The opener sees the §2.12 banner with a lobby-specific line
(`story.dojo.match.aborted`); the seat that never got the payload sees
nothing unusual at all, because it never left the lobby.

### §2.12 What the player sees (owner decisions, Q1–Q3)

Three decisions, all of them "tell the player quietly, never block them".

> **Built (2026-10-07), Q1 and Q2.** `FloorSyncService.outboxPending` and
> `intentRecovering` (give-up → `finishIntentRecovery`, a desync or leaving
> the floor) drive ONE chip in `PartySidebarComponent`'s `.turn-banner`:
> "Syncing…" after `BALANCE.syncChipHoldMs`, "Reconnecting…" while
> recovering. Two departures from the text below. Q2's "reconnecting"
> is that chip's second state, not a `DungeonFloorBannerComponent` toast: it
> lasts exactly as long as the recovery instead of a guessed ~3 s. And the
> chip rides the banner's top border (out of the flow), because the fight
> banner's first line is `nowrap` with an ellipsis in a 170 px rail and
> would cut a chip placed inline after `danger-chip`. The scrollback line
> is `dungeon.log.mp.reconnecting` (`dungeon.scene.ts`,
> `onIntentGiveUp`). **Q3's premise has changed:** a give-up no longer
> drops payloads — they stay in the outbox until the host's watermark
> retires them — so "never acked" now ends in delivery or a desync, and
> the refund needs re-deciding before it is built. **Re-decided and built
> for the Reviver Seed (2026-11-18, doc 55 §4.6):** it comes back when the
> revive could not be queued, when a snapshot retires it with the body
> still down, or when the floor ends with it still in the outbox, never at
> the give-up itself. **Re-decided and built for thrown and dropped items
> (owner 2026-12-15, #6482):** an item comes back only when the intent it
> rode never reached the host. That is an intent that could not be queued,
> a host-resolved throw the host refused, or one still in the outbox when
> the floor ends (`FloorSyncService.takeUnsentItems`, read just before
> `stopFloor`, and before the bag is saved by a run's end or a Rest).
> Never at the give-up and never on `BALANCE.strikeOutcomeTimeoutMs`,
> for the Seed's reason. One `dungeon.log.mp.refunded` line per refund,
> and `dungeon.log.mp.refund-full` when the bag cannot take it back. The
> `consumableRef` pairing below was not built: each item rides one intent
> (§3.1), so there is nothing to pair.

**Q1 — a sync chip while the outbox is non-empty.** Option (c): a subtle
indicator, no modal, no input gate.

- **Placement.** `PartySidebarComponent`'s existing `.turn-banner`
  (`party-sidebar.component.ts:62-103`), as a sibling of the established
  `danger-chip`. That banner already lives in the HUD's `.right-rail`
  (`dungeon-hud-overlay.component.ts:41-43`) and already carries transient
  round state, so the chip reads as one more fact about the party rather
  than an error. The solo / party-of-one branch never renders it — there is
  no floor sync there to report on.
- **Threshold.** Shown once the outbox has been continuously non-empty for
  **> 2 000 ms** — one full resend interval, so an ordinary round trip
  never flickers it. Hidden the moment the outbox drains. A new
  `floorSync.outboxPending` signal drives it, and the 2 s hold lives in the
  component, not the service, so the service stays testable without a clock.
- **It never blocks input.** The HUD host is `pointer-events: none`
  (`dungeon-hud-overlay.component.ts:53-61`) and the chip adds none; it
  takes no focus, opens nothing, and — the part that matters — **does not
  gate `myTurn()` and does not disable a single control.** The engine's
  turn gate stays exactly what it is today. The chip reports; it does not
  govern.
- **A11y (WCAG 2.2 AA).** `role="status"` with `aria-live="polite"`, so it
  is announced between actions rather than interrupting one; an
  `aria-label` from `story.party.syncing-label`; text-plus-icon, never
  color alone (1.4.1).
- **Authoring.** The sidebar is inside `.overlay-wrapper`, i.e. *design
  space*: raw 1920×1080 px, font sizes multiplied by `--ui-font-scale`,
  never `--ui-scale`, no `vh`/`vw` (app `CLAUDE.md`, UI-magnification
  rules).
- **i18n.** New `story.party.syncing` / `story.party.syncing-label` keys in
  en/es/ja, checked by `pnpm run validate:story-keys`.

**Q2 — a transient "reconnecting…" banner at give-up.** When an entry
exhausts its 10 tries (§2.5):

- Reuse the centered transient-banner chrome of
  `DungeonFloorBannerComponent` (`dungeon-floor-banner.component.ts:47-48`,
  already `role="status"` and already the idiom for "the floor wants to
  tell you something"). Auto-dismisses after ~3 s; same
  `pointer-events: none` host, so it can never swallow a keypress or a tap.
- Paired with a scrollback line in the existing `dungeon.log.mp.*`
  namespace, alongside `recovering` / `recovered` / `desync` — because a
  banner that fades is not discoverable afterwards, and the log is where a
  player (or an agent reading a bug report) looks. Stored as
  `{ key, params }` and translated at RENDER time, per doc 30 §1.7 and the
  app's content rules — never a pre-built sentence.
- The snapshot request the give-up already triggers is what actually heals
  the floor; the banner only explains the pause.

**Q3 — refund consumables, and say so in one log line.** Any item consumed
locally whose intent the host **refused** or **never acked** returns to the
bag: Reviver Seeds first and foremost, and every other consumable by the
same rule (§3.1 is the per-kind table). The player is told with a **short
keyed log line** (`dungeon.log.mp.refunded`, param = the item name from the
registry) — **not a dialog**, not a modal, nothing to dismiss. A refund is
good news; it should cost the player one glance, not a click.

Double-refund protection, as proposed: a thrown item produces two intents
(`throwItem`, then `itemHitPeer`) for one object, so both carry the same
local `consumableRef` and the refund is keyed on it — at most one refund per
object, whichever of the pair gives up first. As built (2026-12-15) there is
no pair: the sheet-less `throwItem` is a cue that carries no item, and the
item rides exactly one intent (§3.1).

### §2.13 What does not change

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
`validate`, so the last column describes the host's behavior with the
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
| `enemyEffect` | **partly** | `status[]` is a set (idempotent); `boosts` are **deltas** (not) | a replayed Screech double-drops Defense | ack only; no `enemyEffectSet` |
| `dropItem` | no today | **make it yes:** mint `instanceId` from `d<from>:<seq>` instead of the host seq (`mintInstanceId`, `floor-host.ts:84-90`) — a duplicate then collides with the existing ledger entry | otherwise a second stack appears on the floor | ack; no `itemDropped` when that instance id already exists |
| `kecleonTheft` | no today | **needs a latch:** `shopTurnedHostile` has no shared-state flag — grep `floor-state.ts` finds none — so a duplicate re-pours the reinforcement wave. Add `shopHostile?: boolean` to `FloorSimState`, set by the event | otherwise a second Kecleon wave spawns | ack; no event when already hostile |

Two rows are *work*, not documentation: `dropItem`'s id derivation and
`kecleonTheft`'s latch (step 7 in §4). Both make the natural key survive a
migration truncation, which the watermark alone cannot promise.

Table intents (`seq-table.ts`) follow the same analysis: `sit` / `stand` /
`spectate` / `ready` are naturally idempotent (they guard on current seat
state), `addNpc` and the per-game `move` are not and rely on the watermark.

### §3.1 Refund or lost, at give-up (owner decisions, Q2/Q3)

The owner's rule: **the fairest outcome wins, decided per kind.** Worked
out from two principles — *a consumable whose effect never landed comes
back*, and *a spent turn stays spent* (refunding turns would let a stalled
player bank actions, which is less fair than losing one).

| Intent | At give-up | Why |
|---|---|---|
| `move` | **lost** | Nothing was consumed. `reconcileSelfPosition` puts the body where shared state says it is. |
| `attack` | **lost** | A turn, not an object. The swing was played locally once (§2.5's no-replay rule keeps it once); refunding the action would hand a laggy player a free turn. |
| `wait` | **lost** | Nothing to give back. |
| `throwItem` | **nothing at give-up; refund if it never reaches the host** (built 2026-12-15, #6482) | Only a host-resolved throw (doc 55 ticket 8, sent with the thrower's sheet) carries the item, out of the bag at decision time. A refusal, or a throw that could not be sent, puts it back in `ItemUseHandler.throwViaHost` with `mp.refunded` (`mp.refund-full` when the bag is full). One still in the outbox when the floor ends is refunded by the scene. A lost outcome is not refunded there: a late outcome still lands. The sheet-less `throwItem` is a cue for the other screens and carries no item, so the `consumableRef` pairing is dropped: each item rides one intent, the hit or the drop the throw ends in. |
| `itemHitPeer` | **nothing at give-up; refund if it never reaches the host, when the hit carries the item** (built 2026-12-15) | The first teammate a locally resolved supportive throw reaches carries the item (`PEER_ITEM_HIT`'s `fromBag`, `reportItemHitPeer`'s `owed`). A second teammate down a piercing line does not, and nor does a teammate beside a host-resolved throw, whose own intent carries it. Refunded when it could not be queued, or the floor ends with it in the outbox. |
| `claimItem` | **roll back the pickup** | The item was never ours. Today's `onClaimRejected` path (`:1084-1092`) reused verbatim — the tile keeps its item. |
| `reviveTeammate` | **refund the Seed** | Owner Q3, named explicitly. The teammate is still down and the Seed did nothing. |
| `dropItem` | **nothing at give-up; refund if it never reaches the host, when it left our bag** (built 2026-12-15) | Only a drop marked `fromBag` on `ITEM_DROPPED`: the full-bag swap, the leader's Trip-trap fall, a thrown item's landing or hand-off, a host throw's landing, the debug drop. Never the Collector's box, a sold ware or a shop return. The scene takes it off its own floor first. That is required: `reconcileFloorItems` never removes a local item the ledger lacks, and the host grants a claim on a tile with no ledger entry, so a copy left lying is a duplicate. One that could not be queued is refunded at once, or left where it fell when the bag is full (and a hand-off sends no cue). One still in the outbox at the floor's end is refunded while it still lies on our board (gone means we picked it up again). |
| `attackHitPeer` | **lost** | No consumable; a report about damage the attacker already resolved locally. |
| `defeatEnemy` | **lost** | A report. The enemy is dead on our screen and alive elsewhere until the snapshot heals it — which the give-up already requests. |
| `damageEnemy` | **lost** | A report. Heals at the next `enemyHpSet`. |
| `enemyEffect` | **lost** | A report. Heals with the enemy's next authoritative update. |
| `faint` | **lost** — and unreachable in practice | Parked host-side now (§2.5), so it never reaches give-up from the wire. |
| `forfeit` | **lost** | The presence sweep forfeits the seat anyway; the player has already left. |
| `kecleonTheft` | **lost** | The shop stays friendly for everyone else and the thief keeps the goods. The one row where "lost" favors the player — and exactly the kind of state §8 wants discoverable after the fact. |
| `dojoStart` (§2.11) | **refund the ticket, void the pool, abort the match** | Owner Q8: a dropped packet must never be recorded as a forfeit. |

Every refund emits one `dungeon.log.mp.refunded` line (§2.12, Q3). Every
"lost" row emits nothing beyond the give-up banner — a player does not need
a log entry per failed report, and the snapshot heal is already underway.

---

## §4 Migration plan

Twelve PR-sized steps. Each is independently shippable and leaves the game
working; each names its spec strategy. Estimates are dev-hours for someone
who has read this doc, spec-writing included. Every step runs the app's
verification checklist (`CLAUDE.md`).

| # | Step | Spec strategy | Est. |
|---|---|---|---|
| 1 | **Number the intents.** `IntentEnvelope.seq?`, `parseIntentEnvelope` validation, `submitIntent` stamps a per-floor counter, reset in `startFloor`/`stopFloor`. Nothing consumes it. | `parse.spec.ts`: absent seq parses (legacy), non-finite/negative/non-integer rejected. `floor-sync.service.spec.ts`: two intents get 1 then 2; a new floor restarts at 1. | ~2 |
| 2 | **The pure helpers.** `intent-seen.ts` + `intent-outbox.ts`, unwired. | New `intent-seen.spec.ts` / `intent-outbox.spec.ts`: contiguous advance, the bounded `ahead` set draining over a filled gap, overflow, prune, `reanchor` max-rule; outbox allocate/retire/due/supersede/give-up with an injected clock. Pure, no transport — the `floor-sim.spec.ts` idiom. | ~3 |
| 3 | **The ack.** `intentsSeen` event kind, `FloorSimState.intentSeen`, reducer case, `INTENT_ACK_FLUSH_MS` coalescing flush (never built, see §2.4), watermark recorded on receipt (before every guard). Peers record it and do nothing with it yet. | `floor-sim.spec.ts` additions in the existing style: feed intents through `FloorHost`, replay the log through two independent reducers, assert identical `floorStateHash` **and** identical `intentSeen`. `protocol-surface.spec.ts` for the new kind. `floor-sync.service.spec.ts`: a refused intent (downed sender, betting spectator) still advances the watermark. | ~4 |
| 4 | **Dedupe.** Drop `seq <= seen` before validation; re-ack. | `floor-sim.spec.ts`: the same `damageEnemy` twice applies once; the same `attack` twice spends once and the round does not double-advance; a `claimItem` replay still yields the standing verdict for a legacy (unsequenced) sender. | ~3 |
| 5 | **The one resend timer.** Wire the outbox into `submitIntent`; retire on `intentSeen[selfId]`; resend off a dedicated interval; retries call the transport only (Q4). **Delete** `reassertPendingClaims`, `reassertPendingDefeats`, `reassertSelfFaint`, `pendingDefeatReports`, `faintReport`; park `faint` host-side while its refusal waits (§2.5). | `floor-sync.service.spec.ts` with a fake transport that drops sends on demand: a dropped `reviveTeammate` is resent and lands; an acked one is never resent; a refused one stops; **a retry fires no scene hook** (assert the VFX/log callbacks are untouched — the Q4 guard). `floor-rejoin.spec.ts` for the faint parking (presence catches up a tick late → `peerFainted` still ordered). Existing claim/defeat specs are rewritten against the generic path, not deleted. | ~5 |
| 6 | **Lifecycle edges.** Outbox cleared on `stopFloor`; counter re-anchored via `max()` on `startFloor`/`adoptSnapshot` *before* the outbox drains; `intentSeen` pruned on `peerLeftFloor`; `sendFloorIntent` reports whether a transport existed, and a failed send does not burn a try. | `floor-rejoin.spec.ts`: leave and re-enter the same floor, assert the first post-rejoin intent is not deduped. `floor-sync.service.spec.ts`: intents submitted before the room exists are sent once it does, with the try counter still at zero; nothing crosses a floor transition. | ~2 |
| 7 | **Durable natural keys.** `dropItem` instance id from `d<from>:<seq>`; `shopHostile` latch for `kecleonTheft`. | `floor-item-ledger.spec.ts`: a duplicate drop does not create a second instance and the id is stable across a host change. `floor-sim.spec.ts`: a duplicate `kecleonTheft` emits one `shopTurnedHostile`. | ~2 |
| 8 | **Supersede `move` with `via` (§2.5.1).** `via?: GridPos[]` on the intent and on `peerMoved`; the outbox collapses only non-spending steps, bounded at 8, and queues past that; `onPeerStepped` replays `via` in order before the landing tile. | `floor-sim.spec.ts`: three collapsed free-roam steps produce one `peerMoved` carrying two `via` tiles, one spend, and a hash identical to three separate steps. `floor-sync.service.spec.ts`: `onPeerStepped` fires once per `via` tile, in order, then the landing tile — the Monster-House guard; a spending step is never collapsed. | ~4 |
| 9 | **Migration + fingerprint.** `intentSeen` mixed into `floorStateHash` (conditionally); migration specs; a `__pmdTestApi.setIntentLoss()` hook behind `?debug` plus an `mp-two-clients.mjs --intent-loss <pct>` scenario **for humans and CI**, not for unattended agents. | `floor-sim.spec.ts`: build host A, migrate to B via `resumeFrom`, assert B dedupes an intent A already applied, and that a `hostChanged` re-anchor which truncates events also regresses `intentSeen` so the sender's resend is re-applied exactly once. The two-client scenarios (`--walk --intent-loss 30`, `--kill-host --intent-loss 20`, plus the existing `--items` / `--dupe-probe`) are a deploy-gate check, run where e2e is run. | ~4 |
| 10 | **What the player sees (§2.12).** `floorSync.outboxPending` signal; sync chip in `party-sidebar.component.ts` behind a 2 s hold; give-up banner reusing the floor-banner chrome; `story.party.syncing*` and `dungeon.log.mp.*` keys in en/es/ja. | Component spec: chip hidden below 2 s, shown above it, gone on drain; `role="status"` + `aria-live="polite"` present; the solo branch never renders it. `pnpm run validate:story-keys`. A spec asserting **no control's disabled state changes while the chip is up** — the "never blocks input" promise, tested rather than asserted in prose. | ~4 |
| 11 | **Refunds (§3.1).** Built 2026-12-15 without the pairing (#6482, §2.12's note). `consumableRef` pairing; refund-on-give-up and refund-on-refusal for the five refunding kinds; one keyed log line each. | `floor-sync.service.spec.ts`: a given-up `reviveTeammate` returns the Seed exactly once; a thrown item refunds once across both of its intents, never twice; a *refused* (acked, no event) revive also refunds; a lost `attack` refunds nothing. | ~4 |
| 12 | **The table channel and the dojo lobby (F6, §2.10 + §2.11).** Same helpers into `TableIntentEnvelope` / `TableState` / `TableHost` / `TableSessionService`; `sparRdy` / `dojoStart` seq + `sparAck` + opener resends; `sparArrivals` blocks the forfeit sweep for a never-arrived seat; abort-and-refund replaces the forfeit. | `table-sim.spec.ts`: a dropped table `move` is resent and the table does not stall (today's F6 repro); a duplicate `addNpc` seats one NPC. `dojo-session.service.spec.ts`: an unacked `dojoStart` resends, then aborts — ticket credited, `SparBettingService.cancel()` called, **no dojo record written**. `floor-sync.service.spec.ts`: a seat still in `sparArrivals` with no floor presence is never forfeited by the sweep. | ~6 |

Sequencing notes: 1 and 2 are independent of each other and of everything
else. 3 must land before 4, and 4 before 5 (resending without dedupe is a
regression for `damageEnemy`). 6, 7, 8 and 9 can land in any order after 5.
10 depends on 5 (it renders the outbox) and 11 on 10 (it uses the log
line). 12's table half depends only on 2; its dojo half is independent of
the floor work entirely.

Steps 5, 11 and 12 touch service files other parallel work also edits
(`floor-sync.service.ts`, `table-session.service.ts`); the audit's
parallelism note applies — the table half of 12 does not touch
`party-session.service.ts` if the seq rides the existing envelope, but its
dojo half does (`sparAck` is a new action), so that half cannot run in
parallel with F1/F2/F3.

Doc work is **not** a step: the §5 edits to doc 10 and the README row
landed in this same PR, at the owner's direction.

---

## §5 Doc 10 edits (applied in this PR)

The owner asked for the docs to be made consistent in this PR, not later,
so these are made, not merely listed:

1. **§2 "Authority: floor-host arbitration"** — the intents bullet now says
   intents are per-sender sequenced and acknowledged by watermark, so the
   upstream hop is reliable too, with a pointer here.
2. **§2 host-migration bullet** — the watermark migrates as shared state,
   so a new host inherits dedupe without a handshake, and a truncating
   re-anchor regresses it on purpose.
3. **§2.1 bucket table** — *intent delivery watermarks* added to bucket 3's
   examples, plus a decision rule: a new contested-bucket mechanic rides
   the sequenced intent channel and inherits its retry, and must not
   hand-roll a resend timer. (This doc exists because three of them did.)
4. **§3 turn rotation** — a lost action intent is resent rather than
   waiting on the AFK backstop.
5. **§4 "Failure handling"** — a new **lost intent** bullet:
   resend-until-acked with a bounded give-up, and the note that the state
   hash is a *downstream* detector which structurally cannot see an
   upstream loss (previously recorded only in a code comment at
   `dungeon.scene.ts:1193-1211`).
6. **Definition of done (M8)** — the host-arbitration checkbox gains
   "…with sequenced, acknowledged intents"; the sim-test line gains the
   lossy-channel scenario from §4 step 9.
7. `docs/design/README.md` — index rows for this doc and for doc 38, which
   was also missing one.

---

## §6 Owner decisions (2026-09-21)

The questions this doc shipped with, and the answers, with where each one
landed. These are settled.

| # | Question | Decision | Lives in |
|---|---|---|---|
| Q1 | What does a peer see while an intent is unconfirmed? | A subtle HUD sync chip, shown once the outbox has been non-empty >2 s, that never blocks input | §2.12, §4 step 10 |
| Q2 | What happens at give-up? | A transient "reconnecting…" banner plus a keyed log line; refund-vs-lost decided **per intent kind**, fairest outcome wins | §2.12, §3.1, §4 steps 10–11 |
| Q3 | The Reviver Seed consumed for a refused revive | Refunded — as is every consumable whose intent was refused or never acked. The player is told with a short keyed log line, never a dialog | §2.12, §3.1 |
| Q4 | May a retried action replay local presentation? | **Never.** Retries call the transport only; a retry is a network event, not a game event | §2.5, §4 step 5 |
| Q5 | Acking a refusal leaks that it was read | Accepted, with the trade-off written down: fairness outranks responsiveness only where a player can be cheated, and nothing here is at stake but a refusal already visible in shared state | §2.4, §8 |
| Q6 | Is 2 s / 10 tries right? | Stands | §2.5 |
| Q7 | Supersede `move`, or queue? | Supersede — **provided everything along the superseded path is still accounted for.** Pickups, drops and thefts already have their own seq'd intents; traps and stairs never rode this channel; the one real gap (per-step tile triggers for teammates) is closed by carrying `via[]` on the collapsed move. Bounded at 8 tiles; spending steps are never collapsed; if `via` ever cannot be delivered, fall back to queueing | §2.5.1, §4 step 8 |
| Q8 | Fold in the dojo lobby handshake? | Yes. `sparRdy`/`dojoStart` get seq + `sparAck` + the same outbox; a never-arrived seat cannot be forfeited; give-up **aborts** the match (ticket credited, pool voided, no record written) instead of recording a forfeit | §2.11, §3.1, §4 step 12 |

### Uncertainties I could not resolve from the code

Not owner questions — engineering facts worth confirming before step 3
lands:

- **Trystero delivery semantics per action.** The design assumes
  `RTCDataChannel` defaults (reliable, ordered *per connection*), which is
  why the `ahead` set is a rare-path guard rather than a core mechanism. If
  Trystero 0.25 chunks large payloads or multiplexes actions in a way that
  can reorder, the `ahead` set becomes load-bearing and wants a wider bound.
- **Real event volume on a busy floor**, which decides whether the extra
  `intentsSeen` event is free (it looks free: ≤4 per second, tens of bytes)
  or whether the piggyback variant in §2.3 is worth doing up front.
- **Whether `enemyEffect`'s `status[]` is ever order-dependent downstream.**
  Treated here as a set; if any consumer cares about arrival order, the
  "partly idempotent" row in §3 needs revisiting.
- **Whether any per-step trigger besides `checkPeerMonsterHouse` hangs off
  `onPeerStepped`** by the time step 8 is built. Today it is the only one
  (`dungeon.scene.ts:2720-2723`); a second one rides `via` unchanged, but a
  trigger needing more than a tile position forces the queueing fallback in
  §2.5.1. *Answered when step 8 was built (2026-12-14):* the scene's
  `onPeerStepped` does three things, all from a tile alone (the collision
  marker, `checkPeerMonsterHouse`, and the ghost's `GhostStepQueue`), so
  `via` carries them all.

---

## §7 Scope

**There is a server, and this design does not pretend otherwise.** The game
has a backend and a database — save sync through `api-time`, the guild
register's server-minted records and attestations (doc 28), the post vault,
and the persistence contract in [doc 09](09-persistence-and-api.md). The
true statement is narrower, and it is the actual design constraint: **this
design adds no server dependency to the floor loop.** A dungeon floor is
arbitrated peer-to-peer by an elected host and keeps working with the
backend unreachable; the sequence numbers, watermarks, acks and resends
introduced here are all P2P and none of them needs a round trip to anything
outside the party. Where the server *is* the right home for something —
persisting a per-peer action log, for instance — that is named in §8 and
left to the ticket that owns it.

**Anti-cheat is a real concern, and it is out of scope *here*.** The
owner's standard is that a player who unlocked something that was not
available to them at the time must be **identifiable, logged and
discoverable** after the fact. This design does not implement that and must
not be mistaken for it: a sequence number stops *loss*, not *lying*. Bags,
HP and inventories stay client-authoritative (doc 10 §2.1 bucket 2, doc 19
§5.1), and the `from`-vs-transport-peer rule that already shipped
(`floor-sync.service.ts:695-700`) is the part that stops impersonation.
What this design hands that effort is §8; the mechanism itself belongs to
the separate **unlock-audit ticket** the operator is filing (2026-09-21;
no number at the time of writing).

Also out of scope: **lockstep** (optimistic local action stays — this only
completes the correction path), and any change to the downstream half of
the protocol (§2.13).

---

## §8 What this design gives a future audit

Recorded so the unlock-audit ticket can build on this rather than re-derive
it. **None of it is built by the steps in §4** — these are properties the
design creates, free, for someone else to use.

1. **A per-peer action log with no gaps.** `(from, seq)` is a dense,
   monotonic, per-floor sequence. The host receives every intent and now
   knows exactly which ones it has seen, so "everything peer P did on floor
   N" becomes a contiguous list rather than a reconstruction. Today there
   is no such list at all: an intent is handled and forgotten.
2. **A place to persist it, and a reason to trust it.** The host could
   write that list (kind, seq, tile, target — not payload secrets) beside
   the run record it already banks at run end, through the server that §7
   confirms exists. Because the watermark is in *shared* state, **every**
   client can derive the same list, so two peers' logs can be compared
   without trusting either one of them.
3. **Refusals are on the record.** §2.4 acks intents the host refused
   (D4/D5/D6), and the refusal reason is known at exactly that point — so
   "intents this peer sent that the host refused" is a cheap, already
   computed signal. A client probing the betting-spectator guard shows up
   in it, which is the answer to the Q5 trade-off: we accept the small leak
   *because* the probing becomes measurable.
4. **The dedupe layer is fingerprinted.** `intentSeen` rides
   `floorStateHash` (§2.3), so a client that tampers with its own watermark
   to replay a non-idempotent intent diverges from the party hash and pulls
   a snapshot — visibly, with a telemetry line, instead of silently.
5. **The remaining gaps are named, not hidden.** `kecleonTheft`'s "lost"
   row in §3.1 is the clearest case of value a player can end up holding
   that the floor never agreed to. Read the other way, the §3 table is a
   list of exactly which intents can move value without the host being able
   to verify it — and that list is the audit's starting scope.

## §9 The lossy-channel scenarios: first run (2026-12-19)

The two §4 step 9 scenarios ran for the first time on 2026-12-19, by hand,
on pmd-online `fcf1f37d4` plus the harness fix below. The box was a fleet
agent container: 4 CPUs, 8 GiB, load average about 5. Each run used one
headless Chromium with two contexts. The app was the e2e build
(`environment.debugHooks`, so `__pmdTestApi.setIntentLoss` is on), served by
`node scripts/e2e-serve.mjs` on 4201 instead of `ng serve`. The party paired
over the public Nostr relays in `PARTY_SIGNALING_RELAYS`, and each run's
floor was Tiny Woods on seed 20260802. Each scenario ran twice and **passed
all four times** (exit 0, every check ✓):

| scenario | run (UTC) | floor host | intents dropped / sent | resends | worst outbox depth | given up | end |
|---|---|---|---|---|---|---|---|
| `--headless --walk --intent-loss 30` | 09:15 | A | B 5/26 | B 7 | 2 | 0 | both at seq 81, fingerprint 3738884538, `intentSeen` equal |
| `--headless --walk --intent-loss 30` | 09:18 | A | B 9/30 | B 13 | 2 | 0 | both at seq 68, fingerprint 2246628407, `intentSeen` equal |
| `--headless --kill-host --intent-loss 20` | 09:17 | A, killed with B holding 2 unacked | B 9/28 | B 17 | 3 | 0 | B took the floor, outbox drained, no desync |
| `--headless --kill-host --intent-loss 20` | 09:20 | B, killed with A holding 2 unacked | A 7/27 | A 18 | 2 | 0 | A took the floor, outbox drained, no desync |

What the numbers do and do not say:

- Only the guest's hop is lossy in practice. The host applies its own
  intents locally and never sends them, so its counters read 0/0. A
  scenario run measures one peer's upstream hop at a time.
- The `--kill-host` run has one client left at the end, so it cannot make
  the same-seq fingerprint comparison. Its proof is that the two intents
  still unacked at the kill drained into the new host's floor with no give-up
  and no desync.
- The samples are small: 26 to 30 intents per lossy walk, from 30 seconds
  (`--loss-seconds`). A longer walk is the knob if a night ever needs more.
- Both runs logged a burst of `[EntityGrid] peer-… cannot step onto player`
  on the guest while its moves were being dropped. The host's view put the
  guest on its old tile, and the guest's predicted position blocked the
  host's walker there. It settled once the resends landed, and both runs
  ended in agreement. That is prediction under loss, not a failure.
- Entering the dungeon logged `ResizeObserver loop completed with undelivered
  notifications` as an unhandled crash report on both clients. It is not
  part of this scenario. `foreign-reports.spec.ts` sends that message on
  purpose today.

**The harness fix that run needed.** On the first try both clients timed out
on "A hub": `openClient` stamped only the quiz, and a save in that state now
plays into the quiz's result and the beach, not the square. It now spends the
e2e boot's `HUB_ENTRY_BEATS` before Play (`scripts/mp-two-clients.mjs`). That
broke every scenario in the harness, not just these two.

**Nightly (proposed, not installed).** The step goes in `e2e-nightly.yml`'s
`e2e` job after the quarantine pass. Its guard is
`steps.e2e-build.outcome == 'success'`: it serves the build that job already
made, runs both commands and stops the server. It starts as
`continue-on-error`, with its own warning in the summary, because it pairs
over public relays that the suite's `dojo-seal` deliberately avoids. It
becomes part of the verdict after a run of green nights. Agents cannot edit
`.github/workflows/`, so the step is filed under #6483 (Open items below).

---

## Open items

Checked against the code on 2026-12-15. Steps 1 to 8 and 10 to 12 of §4
are built, and step 9's fingerprint (`floorStateHash` mixes `intentSeen`),
loss hook and `--intent-loss` scenario;
this is what the design still leaves undone.

- #6481 done **Supersede `move` with `via`** (§2.5.1, §4 step 8, Q7).
  Built 2026-12-14; see the note at the head of §2.5.1.
- #6482 done **The Q3 refund for the other consumables** (§2.12, §3.1, §4
  step 11). Built 2026-12-15 by the owner's rule: a thrown or dropped item
  whose intent never reached the host comes back, with one
  `dungeon.log.mp.refunded` line per refund (`refund-full` when the bag is
  full). See the §3.1 rows.
- none (owner 2026-12-15 scoped refunds to intents that never reached the host)
  **The host's silent refusal of `dropItem` / `itemHitPeer`.** A host that
  receives one and drops it without an event (no such teammate on the
  floor, a tile it will not take) has acknowledged it, so nothing is
  refunded and nothing tells the sender: the item is gone.
- none (owner 2026-12-15 scoped refunds to intents that never reached the host)
  **A snapshot-retired host throw whose landing item is never put down.** A
  host-resolved throw that met nothing lands where its outcome says, and
  only its thrower puts the item down (`thrownItemRestingAt`). When a
  snapshot covers the throw's seq before that outcome reaches the thrower,
  the throw reached the host, so nothing is refunded, and the item is on
  no floor.
- #6483 **The lossy-channel scenario as a deploy-gate check** (§4 step 9,
  doc 10's Definition of done M8). Both halves are built (2026-12-14):
  `__pmdTestApi.setIntentLoss(pct)` (`PartySessionService.useTestIntentLoss`,
  dev or `environment.debugHooks` only, not `?debug`) drops that share of a
  peer's floor intents after the outbox counted the try, and
  `scripts/mp-two-clients.mjs --intent-loss <pct>` (with `--kill-host` for
  the host change) walks both clients under loss, lifts it, and exits 1
  unless intents were dropped, every outbox drained, nothing was given up
  at 50% or less, no client desynced, and both hash the same state at one
  seq (`roundState().fingerprint`). **First run 2026-12-19: both scenarios
  passed, twice each** (§9, with the harness fix it needed). What is left:
  no workflow runs them. The nightly-only step in `e2e-nightly.yml` that
  §9 describes is proposed under this ticket, for the owner to install.
