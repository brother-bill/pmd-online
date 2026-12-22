# 62 — The Dojo seat seal: verified per-Pokémon eligibility for sparring

_Status: **built** (lanes 0 and 3–7 in pmd-online; lane 7, the two-peer
e2e `e2e/tests/dojo-seal.spec.ts`, automated job 3534, 2026-10-16). Drafted as
architecture only (automated job 3411, 2026-10-15, child of #2259 / #2277): it
replaces the always-true `DojoSessionService.seatAttested()` with a protocol,
and splits the work into serialized child lanes (§9, re-cut in §10.6). No
key or deployment is part of this document; the operator prerequisite (§3)
still stands, so production seats refuse until the key pair is filled in._

_Amended by automated job 3442 (2026-10-16): §10 pins the exact wire contract and
re-serializes the lanes more narrowly. **Where §10 and §5.2 / §6 / §9
disagree, §10 wins.** It was re-read against pmd-online `61f3e23a1`,
api-time `feca4bc` and `libs/pmd-shared/pmd-contracts` at the same superproject commit,
and §1 still holds line for line._

Read with doc 28 §5 (the attestation), doc 25 §4.3–§4.5 (the lobby, and the
honesty about cheating) and doc 39 §2.11 (reliable lobby delivery).

---

## §1 What exists today (read 2026-10-15, pmd-online `5ea5baebe`)

| Piece | Where | State |
|---|---|---|
| Gate | `dojo-session.service.ts:202` `seatAttested()` | returns `true` for every seat; `blockReason()` already maps a false to `'unattested'` (:285) |
| Refusal line | `en.json:2621` `story.dojo.lobby.blocked-unattested` | keyed in en/es/ja, never shown |
| Signed roster | `libs/pmd-shared/pmd-contracts/src/attestation.ts` | `{ payload: base64(canonical JSON), sig: Ed25519 }`; payload `{ user, teamName, rankTier, issuedAt, expiresAt (+24h), pokemon[{ id, species, dexNo, shiny, mirrorHash, level, moves }] }` |
| Signer | api-time `GET /pmd/registry/attestation` (`pmd.controller.ts:323`, `pmd.service.ts:1200`, `registry-key.service.ts`) | JWT-authenticated; rows `holder: roster, status: active`; level/moves/hash from `row.mirror`, which `PUT /pmd/save` writes |
| Mirror hash | api-time `registry-mirror.ts` `mirrorOf()` → contracts `canonicalHash` | `{ level, xp, moves, iq, heldItem, statBoosts{6} }`, SHA-256 of canonical JSON. **No client copy of `mirrorOf`.** |
| Client adapter (#912) | `registry.service.ts` | fetch, verify, cache in `pmdTownRecords.attestation`, account/save-generation ownership; `checkPeerAttestation(payload, sig)` exists, **no caller** |
| Public key | `PMD_REGISTRY_PUBLIC_KEY = ''` | empty on purpose; every verify returns `no-key` until an operator fills it in |
| Presence `vf` | `party-session.service.ts:331`, filled from `leader.registered` | informational; unsigned |
| Lobby transport | `spar-lobby-link.ts` (`sparRdy` / `dojoStart` / `sparLobby` actions + `sparAck`) | reliable, stamped; `decodeSparLobby` drops an unknown `k` **without acking**, which stalls the link ~20 s and aborts whatever is queued behind it |
| Capability flag | — | none; presence parse drops unknown fields, so a new optional field is invisible to a legacy peer |
| Arena fighters | `dungeon.scene.ts:2391` (presence), `:3715/:8375` `applyCombatSheet` | a peer's fighter is built from unsigned presence and then from the attacker's own unsigned combat sheet |
| Start | `dojo-session.service.ts:303` | spend → `betting.lock` → send; **a lock that fails after a spend returns without refunding**, and `leftParty()` drops an in-flight start without refunding |

## §2 Why the current protocol cannot gate a seat

The attestation is a **bearer document**. It names an account (`user`), but
nothing in it names whoever is presenting it. Once a seat sends it to the party
(doc 28 §5 says it rides `dojoStart`), any peer who receives it can present it
as their own from a different Trystero peer id, and every check doc 28 §5 lists
still passes: a valid signature, no expiry, and the Pokémon present with
matching level and moves. A copied roster verifies from a foreign peer. The
24-hour TTL limits how long that works. It does not stop it.

Three other gaps follow from the same read:

1. **Positive-count / any-row substitution.** "The attestation verifies and
   lists *a* Pokémon" is not eligibility. Today nothing ties the seat to
   *which* row it fights with, so a seat could field an unsigned fighter
   beside a valid roster.
2. **The mirror is not checkable on the client.** Without a shared
   `mirrorOf`, a verifier can compare level and moves but not `xp`, `iq`,
   `heldItem` or `statBoosts`, which are combat inputs too.
3. **The arena does not read the verified fighter.** Even a perfect lobby check
   is undone when `DungeonScene` builds the peer from presence and sheets.

**So the backend has to change before any client edit can mean anything.**
§3 is that scope.

## §3 Necessary backend challenge scope (report, before editing)

Doc 28 §5's requirement is that a cached attestation keeps a player sparring
while the API is offline. That rules out a per-match, server-issued challenge
or ticket: such a ticket needs the server at match time, which is exactly the
time it may be down. So the binding goes into the attestation itself, as a
**holder key**:

- **Holder key.** The client generates an Ed25519 key pair per (device,
  account), with a **non-extractable** private half kept in IndexedDB. The
  RxDB save cannot hold a `CryptoKey`, so this is a small dedicated store keyed
  by `userId`. The key is dropped when the signed-in account changes.
- **`POST /pmd/registry/attestation` `{ holderKey: base64(raw 32 bytes) }`.**
  - JWT-authenticated and throttled exactly like today's GET.
  - It validates that the bytes import as an Ed25519 public key, and refuses
    with a keyed 400 otherwise.
  - It returns the same `{ payload, sig }` with one extra signed field:
    `holder: { alg: 'Ed25519', key }`.
  - The server stores nothing new. There is **no entity and no migration**:
    the signature is the record.
- **Contract (additive).**
  - `AttestationPayloadSchema` gains an optional `holder`.
  - An old client's `z.object` parse strips the unknown key after the
    signature check over the raw bytes, so a pre-upgrade build keeps verifying
    the new response. A pre-upgrade build simply cannot *use* it for a seat,
    which is correct.
  - `GET` stays as it is, without `holder`, for builds that predate this.
  - A new verifier treats a payload **without** `holder` as unusable for a
    seat (`legacy-attestation`) and re-fetches through POST when online.
- **Shared mirror.** `mirrorOf()` moves from api-time into
  `libs/pmd-shared/pmd-contracts` next to `RegisterMirrorSchema`, with a shared
  golden vector, so the client hashes a mirror with the same bytes the
  server signed.
- **What `holder` means, stated precisely.** "Whoever held this account's
  login at `issuedAt` registered this device key." It is account control
  plus a server snapshot of the roster and its last synced mirror. It is
  **not** a statement that anyone won, fought or played anything. It is not
  revocable inside its 24 h, and it does not stop a player lending their own
  account and device. Doc 25 §4.5's honesty applies unchanged.
- **Operator prerequisite (unchanged, not in any lane).** The empty
  `PMD_REGISTRY_PUBLIC_KEY` and api-time's `PMD_REGISTRY_PRIVATE_KEY`. Until
  an operator fills them in, every check returns `no-key` and **all PvP seats
  refuse**: shipping this gate closes production sparring until the key
  lands. That is the intended behavior, not a regression to work around. No
  lane generates, reads or commits a key; specs use ephemeral keys through
  `REGISTRY_ATTESTATION_PUBLIC_KEY`.

## §4 The seat proof: binding account → device → peer → match

A seat's eligibility is one **seal** with three layers. Each layer must verify,
in order:

```
attestation  (server, Ed25519 over payload bytes)  user U holds rows R, device key K, until T
seat proof   (device key K, Ed25519 over canonical bytes)
             { ctx: 'pmd-dojo-seat/1', peer: <sender's Trystero id>, nonce: <lobby nonce>,
               att: sha256(attestation payload bytes), pokemonId, mirrorHash }
declaration  (plain, hashed into the proof)
             { pokemonId, species, dexNo, shiny, mirror: RegisterMirror }
```

A receiver accepts a seal from `from` only if **all** of these hold:

1. The attestation verifies under the shipped key, has not expired (judged
   against the verifier's own clock), and carries `holder`.
2. The proof verifies under `holder.key`. `proof.peer === from` (the Trystero
   connection the frame arrived on). `proof.nonce` equals the lobby's current
   nonce (§5.2). `proof.att` is the hash of exactly these payload bytes.
3. The attestation contains a row with `id === declaration.pokemonId`, and
   that row's `species`, `dexNo` and `shiny` equal the declaration's. The
   row's `mirrorHash` is **non-null** and equals
   `canonicalHash(declaration.mirror)`. The row's `level` and `moves` equal
   `declaration.mirror.level` and `.moves`, which is redundant with the hash
   and kept as a cheap first check.
4. No other seat's verified seal names the same `user`, so one account cannot
   take two seats from two tabs.

**Self-check.** Before a seat is offered at all, our own client runs the same
four checks against its own seal, plus one more: **the selected roster entry,
read now, still produces the declared mirror**. A Pokémon that leveled,
learned a move, evolved or changed its held item since the last synced save no
longer matches its signed row. That is a self-refusal (§7), and it is never
covered up by quietly fielding the old snapshot.

**Not proof:** presence `vf`, the local `registered` flag, the seat list, a
count of signed rows, a different signed row, a username or alias, and any
copy of somebody else's attestation (it fails step 2, because the copier does
not hold `K`).

## §5 Lobby transport (minimal, additive)

### 5.1 Capability, and legacy peers

- **Presence gains `dsv: 1`** (dojo seal version), a new optional field in
  `parsePresence`'s table. A legacy build neither sends nor reads it.
- A peer **without** `dsv` is unsealed. Seating it is still allowed, because
  the seat list stays one shared truth, but `seatAttested(peer)` is false, so
  Start shows `blocked-unattested`. A legacy peer therefore fails closed, and
  nobody's lobby breaks.
- New lobby variants are sent **only to peers advertising `dsv`**, so a legacy
  build's `decodeSparLobby` never sees an unknown `k`. That avoids the
  20-second stall described in §1.

### 5.2 New `SparLobbyMessage` variants

> Superseded in part by §10.2. The `nonce` and `sealReq` kinds are dropped,
> and `seal` gains a withdrawal form.

These ride the existing reliable `sparLobby` link, gated by §5.1:

| `k` | Sender → receiver | Body | Purpose |
|---|---|---|---|
| `nonce` | lobby host → all `dsv` peers | `{ n: base64(16 random bytes), rev }` | Freshness. The host mints a new nonce on every seat-list publish, host migration and session reset. A seal over an older nonce is void. |
| `seal` | seated peer → all `dsv` peers | `{ att?: { payload, sig }, attRef: sha256hex, decl, proof }` | Seat binding. `att` is included only the first time per (receiver, `attRef`); later seals carry `attRef` alone. A receiver missing the bytes asks with `sealReq`. |
| `sealReq` | any → a seat | `{ attRef }` | Asks the seat to resend the full attestation, after a cache miss or a reload |
| `refuse` | seat → opener | `{ seed, reason }` | A `dojoStart` arrived and a seat is not eligible at receipt (§6). The opener aborts with a refund. |

**Validation.** `parseSparSeal` / `parseSparNonce` / `parseSparRefuse` go in
`features/multiplayer/lib/parse.ts`, per the app rule that every channel payload
passes a `parse*` validator, and `decodeSparLobby` calls them. The size bounds
are:

- `att.payload` ≤ a constant derived from `BALANCE.rosterCap`. This is about
  200 KB for a full 1,000-row roster and about 15 KB for a typical one.
- The full attestation crosses the wire once per receiver per `attRef`, which
  is why `attRef` exists. If a measurement shows that even once is too much, a
  later contract change can sign a Merkle root over the rows and send a leaf
  plus a 10-hash path instead. That is not part of this plan.

**Privacy.** A seal shows the seat's whole signed roster to its party. Parties
are invite-code friends, and presence already shows the leader. The lobby
copy should not imply otherwise.

### 5.3 Where it lives

- **Pure:** `features/multiplayer/lib/dojo-seal.ts`. This holds the proof's
  canonical bytes, the four checks and the eligibility book (§6). It has no
  Angular dependency, so specs drive it with real WebCrypto and ephemeral
  keys.
- **Service:** `DojoSessionService`.
  - It owns one book.
  - `seatAttested(peer)` becomes a synchronous read of it.
  - Applying a `seal` message starts verification. Peer join/leave, seat
    publish, `leftParty` and dispose bump the book's generation.
- **Party session:** only the `dsv` presence field and the three decoders.
  No new Trystero action, and no lease or broad API on
  `PartySessionService`.

## §6 Eligibility lifecycle

The book keys each seat on a **generation token**:

```
token = { peerId, roomEpoch, seatsRev, nonce, declDigest }
```

Every async verification captures the token when it starts. When it resolves,
it writes **only if the token is still current**. Otherwise its result is
discarded. A late callback can never approve a replacement peer, a reseated
lobby or a newer selection.

| Event | Effect |
|---|---|
| peer leaves / rejoins | its record is dropped (rejoin is a new token) |
| seat list changes (reseat, stand, host migration) | host mints a new nonce; **every** seal is void until re-signed |
| our selection, evolution, level, moves or held item change | our declaration digest changes; our seal is re-signed or self-refused |
| a peer's new `seal` | replaces its record (new `declDigest`), and approval waits on re-verification |
| `leftParty` / session reset / `roomEpoch` bump | book cleared |
| attestation `expiresAt` passes | record expires on a timer at the earliest `expiresAt`, re-checked at every read |
| verification resolves under a stale token | discarded |

### Start freshness and compensation

`start()` becomes:

1. Require every seat fresh, using the same check `blockReason()` uses but run
   at `now`, and capture the book generation.
2. **Only then** spend the ticket, and **re-check that the generation has not
   moved across the `await`**.
3. Lock the betting pool.
4. Send.

Any failure after the spend refunds through the one `abortStart` path. That
includes a lock that returns null and a generation that moved, which closes
the two refund gaps in §1. `leftParty()` with a start in flight refunds too.

**Receiving.** A seat checks every seat against its own book when a
`dojoStart` arrives. If any seat is not eligible, it does not enter the arena
and sends `refuse`. The opener treats that exactly like an unacked seat:
`abort`, void the pool, refund, write no result. A start that arrives after
our own eligibility lapsed is refused the same way. The start payload gains
`seals: Record<peerId, declDigest>`, so every client enters the same frozen
fighters (§9, lane 6).

## §7 Player-facing faces

Behavior (decided here, implementation lanes may collapse the keys):

| State | Line |
|---|---|
| A seat (any, us included) has no verified seal: unregistered fighter, legacy peer, bad proof, copied attestation | **reuse** `story.dojo.lobby.blocked-unattested` (Chansey's ledger line) |
| Our own fighter changed since its last sync | new `blocked-unsynced`. A different fix ("let the guild see them again"), so a different line. |
| No proof is possible here: signed out/guest, no cached attestation while offline, `no-key` | new `blocked-seal-unavailable`. The line says sparring with other players needs a filed team and the solo mazes are open. It does not mention keys or servers. |

All are keyed refusals in the Spar tab's existing reason slot, never a dialog
or a spinner (doc 21 §6 OFF-1).

The following stay open and are never gated: solo mazes, solo dojo, roster,
cooperative dungeon play, menus and the offline save. A cached valid
attestation plus the device key keeps an eligible player sparring with the API
down until `expiresAt`. A save push that lands (`PUT /pmd/save`) refreshes the
attestation, so the signed mirror follows the synced one.

## §8 What this plan refuses to do

- It does not use presence `vf`, the local `registered` flag, a signed count
  or a self-claimed user id as eligibility.
- It does not flip any `registered` flag, add an admin queue, bypass auth,
  generate or read a production key, or deploy.
- It does not claim that holding a seal is proof of a fight or a result.
  Damage stays attacker-computed (doc 25 §4.5).

## §9 Serialized child lanes

> Re-serialized by §10.6. The list below is the original split, kept for the
> record.

Each lane ships, goes green and merges before the next starts. Paths are the
narrowest known today.

1. **Contract** (`libs/pmd-shared/pmd-contracts`).
   - Optional `holder` on `AttestationPayloadSchema`.
   - Move `mirrorOf()` here with a golden vector.
   - Seat-proof canonical bytes plus verify.
   - Specs with real Ed25519 and ephemeral keys.
   - Rebuild `dist`.
2. **Backend** (api-time `pmd.controller.ts`, `pmd.service.ts`,
   `registry-key.service.ts`).
   - `POST /pmd/registry/attestation { holderKey }`, with GET unchanged.
   - `mirrorOf` imported from contracts.
   - No entity, no migration.
   - Deploying it is an operator action.
3. **Account key proof** (pmd-online `core/services/registry/`).
   - Device key store: IndexedDB, non-extractable, per user, dropped on
     account change.
   - `RegistryService` fetches with `holderKey` and refuses a cached
     attestation whose `holder` does not match the device key.
   - Refresh after a save push.
   - Specs: real crypto, account swap, offline cache.
4. **Lobby transport**.
   - Files: `features/multiplayer/lib/dojo-seal.ts`, `parse.ts`,
     `spar-lobby-link.ts`, `party-session.service.ts` (the `dsv` field only),
     `dojo-session.service.ts` (`seatAttested` from the book), and the
     i18n keys of §7 in en/es/ja.
   - Specs: parser regressions; legacy peer fails closed; copied attestation
     from a foreign peer; another owned row; null mirror; departure, reseat,
     selection change, evolution, mirror change, session reset, expiry, late
     async under a stale token.
5. **Start compensation** (`dojo-session.service.ts`).
   - Freshness before spend.
   - Generation re-check across the await.
   - Refund on lock failure and on `leftParty` in flight.
   - `refuse` handling.
   - Specs for each path.
6. **Frozen arena** (`dungeon.scene.ts`, `remote-peer-entity.ts`, the start
   payload in `protocol.ts`).
   - Peer fighters are built from the verified declaration (species,
     `min(attested level, cap)`, moves, boosts).
   - A sheet cannot exceed the declaration.
   - `combat-replay.golden.spec.ts` stays identical.
7. **Two-peer browser coverage**, batched later. One e2e: two cold pages, one
   sealed and one unsealed. Start refused; seal both; start; arena fighters
   match the declarations.

The operator prerequisite (§3, public/private key) is outside every lane.

---

## §10 Wire contract and narrower lanes (automated job 3442, 2026-10-16)

This is still architecture. It pins every byte the lanes will put on the wire,
so lane 4 is a transcription and not a design. It also removes two message
kinds §5.2 did not need.

### 10.1 What was re-read, and what it changed

- `seatAttested()` still returns `true` (`dojo-session.service.ts:202`).
  `blockReason()` still maps a false to `'unattested'` (:285).
- `start()` still spends and then returns on a failed `betting.lock` without
  refunding (:310–314). `leftParty()` still nulls `inFlight` without refunding.
- api-time `feca4bc` has only `GET registry/attestation`
  (`pmd.controller.ts:323`). There is no holder key anywhere, and
  `mirrorOf()` lives only in `registry-mirror.ts`.
- `AttestationPayloadSchema` has no `holder`. `PMD_REGISTRY_PUBLIC_KEY` is
  still `''`.
- `RegistryService.checkPeerAttestation` (#912) verifies the server's
  signature over a peer's bytes. It deliberately does not check the account
  (`checkAttestation` does that for our own account only), and it still has no
  caller.
- **The fighter a seat fields is the save leader.** `startSparring` builds the
  run from the party that is present, and `DungeonScene` builds the local
  fighter from `getLeader()` (`dungeon.scene.ts:1014`). So "the selected Pokémon" in this doc means
  **the save leader when the seal is made**. A leader swap is a selection
  change.
- The lobby decoders live in `spar-lobby-link.ts`, not in
  `party-session.service.ts`. Their field validators go in `parse.ts`. Party
  session's only part is therefore the presence field (§10.2a).
- `PartySessionService.connectionEpoch()` already exists. It bumps whenever
  we leave the room, and on teardown. It is the `roomEpoch` in §6's token, and
  no new API is needed. A peer's departure does not bump it, which is why
  `onPeerLeft` drops that peer's record itself.

### 10.2 The messages

**(a) Presence: `dsv: 1`.** This is one optional entry in `PRESENCE_OPTIONAL`
(`int 1..1`), set on `localStatus` by every build that implements this
section.

- It is a **capability** ("I speak §10"), not eligibility. It is advertised
  whether or not we hold a seal.
- A peer whose last parsed presence lacks `dsv` is *legacy*. This is separate
  from `SparLobbyLinks.isLegacy`, which is about stamps.

**(b) `seats` gains `n`.** The host's existing seat-list message carries the
lobby nonce:

```
{ k: 'seats', seats: string[], n?: string /* base64, 16 random bytes */, ep, seq }
```

- **Replaces §5.2's `nonce` kind.** A nonce is minted inside every
  `publishSeats()` call, and only there. That covers a seat change, a stand-up,
  host migration (the new host republishes) and the fresh-host handover.
  `decideSeat`'s refusal branch, which re-sends the unchanged list to one
  requester, re-sends the **current** `n`, not a new one.
- **§6's `seatsRev` collapses into `n`.** One seat list means one nonce, so the
  token loses a field.
- `seats` is already in `SUPERSEDED`, so a resend never carries a stale nonce.
- A legacy decoder reads only `seats`, so it ignores `n`. A legacy *host*
  never sends `n`, so no seat in its lobby can seal, and every dsv client shows
  `blocked-unattested`. That fails closed and breaks nobody's lobby.
- `decodeSparLobby` parses `n` with `parseSparNonce` (base64, exactly 24
  chars, decodes to 16 bytes). A malformed `n` drops the **whole** message,
  exactly like a malformed seat list.

**(c) `seal`.** A seated peer sends this to every **dsv** peer. It is the only
new kind on `sparLobby` besides `refuse`.

```
{ k: 'seal', seal: null | {
    n:      string,              // the nonce this proof is over
    attRef: string,              // sha256 hex of the attestation payload BYTES (64 chars)
    att?:   { payload: string, sig: string },   // see "carrying att" below
    decl:   { pokemonId, species, dexNo, shiny, mirror: RegisterMirror },
    proof:  string               // base64 Ed25519 signature by holder.key (88 chars)
  }, ep, seq }
```

- `seal: null` is a **withdrawal**: "I no longer stand behind my last seal".
  It is sent on self-refusal (§10.5), on standing up, and when our attestation
  expires. It replaces §5.2's implicit "stop sending". Without it, a receiver
  keeps a seal for a leader we have since swapped out, and lane 6 would build
  the old fighter.
- Both forms go in `SUPERSEDED` under the one supersede kind `'seal'`, so
  only our newest statement is ever in flight.
- **Carrying `att`.** A seal includes `att` to a receiver **until a seal that
  carried that `attRef` has been ACKED on the current link epoch**. It is not
  enough that one was *sent*. `supersede` rewrites an unacked entry in place,
  so "sent once, then `attRef` only" can lose the bytes when the first seal is
  superseded before its ack. A link give-up (new epoch) resets this.
- **§5.2's `sealReq` is dropped.** A receiver keeps the bytes for
  (`from`, `attRef`) for as long as that peer is in the room. A reload is a
  new Trystero id, so the sender's link to it is new and `att` rides again.
  Nothing is left to request.

**(d) `refuse`.** A seat sends this to the opener, and only to a **dsv**
opener:

```
{ k: 'refuse', seed: number, reason: 'unattested' | 'stale' }
```

- `'stale'` means the start's `n` or `seals` (below) do not match the
  receiver's book. `'unattested'` means some seat has no verified seal at
  receipt.
- The `reason` is a diagnostic. It is never shown verbatim, and the opener
  shows its own keyed line.
- The link still **acks** the frame. Acks are transport, and a refusal is an
  answer.

**(e) The start payload gains `n` and `seals`.** `DojoStartPayload` in
`protocol.ts`:

```
{ bettingPoolId?, seed, ruleset, seats, n?: string, seals?: Record<peerId, declDigest> }
```

- A legacy receiver's `receiveStart` rebuilds the payload from the four
  fields it knows, so it ignores both new ones.
- A dsv receiver requires both, and requires `n` to equal its current nonce
  and every seat's `declDigest` to equal its own book's entry for that seat.
  If not, it does not enter the arena and sends `refuse` with `'stale'`.

**Parser bounds** (`parse.ts`, one function each: `parseSparNonce`,
`parseSparSeal`, `parseSparRefuse`; `decodeSparLobby` calls them):

| Field | Bound |
|---|---|
| `attRef` | `/^[0-9a-f]{64}$/` |
| `proof` | base64 that decodes to exactly 64 bytes |
| `att.sig` | base64 that decodes to exactly 64 bytes |
| `att.payload` | ≤ `MAX_SEAL_ATTESTATION_B64` = `4 * ceil((1024 + BALANCE.rosterCap * MAX_ATTESTED_ROW_JSON) / 3)` |
| `MAX_ATTESTED_ROW_JSON` | measured, not guessed: a spec builds a row with every field at its schema maximum and asserts its canonical JSON fits |
| `decl.mirror` | `RegisterMirrorSchema` (contracts) |
| `decl.pokemonId` / `.species` | `parse.ts`'s existing `id()` |
| `decl.dexNo` | int 0..1025 |
| `decl.shiny` | boolean |
| `seals` | at most `MAX_WIRE_SEATS` entries; each value 64-hex |

An unknown `k` still decodes to null. That is why (c) and (d) go only to dsv
peers: §1's 20-second stall stays unreachable.

### 10.3 Canonical bytes

All three use contracts' `canonicalJson` / `canonicalHash` (SHA-256, lowercase
hex).

```
attRef     = hex(sha256(base64decode(att.payload)))          // the signed bytes, not a re-serialization
declDigest = canonicalHash(decl)                              // decl exactly as sent
proofBytes = utf8(canonicalJson({ ctx: 'pmd-dojo-seat/1', peer, n, att: attRef, decl: declDigest }))
proof      = Ed25519.sign(devicePrivateKey, proofBytes)
```

- `peer` is the **sender's** own `session.selfId`.
- **Where it lives.** The seat proof moves out of lane 1 into pmd-online
  (`features/multiplayer/lib/dojo-seal.ts`). The server never sees a seat proof,
  so contracts needs only `holder` and `mirrorOf`. That shrinks the
  cross-repo lane.
- **`declDigest`** is what `seals` in the start payload names. One digest
  stands for the exact Pokémon, its identity and its whole mirror.

### 10.4 Account → device → peer, stated exactly

| Link | Who vouches | With what |
|---|---|---|
| account U ↔ device key K | api-time | `holder.key` inside the server-signed payload; U was JWT-authenticated at `issuedAt` |
| K ↔ peer label P, lobby nonce N, Pokémon D | the holder of K | `proof` over `{ peer: P, n: N, att, decl: digest(D) }` |
| P ↔ the connection a frame arrived on | Trystero | `context.peerId`; the receiver requires `proof.peer === from` |
| D ↔ the signed row | api-time | row `id/species/dexNo/shiny` equal; `mirrorHash === canonicalHash(D.mirror)`, non-null |

Read together, a verified seal says exactly this: "the device that account U
registered in the last 24 h is, in this lobby, the peer labeled P, and fields
the row the server last synced as D."

What a seal does **not** cover:

- **P is a self-chosen label.** A Trystero peer id is generated by the joining
  client and carried through signaling. It is not an identity. The binding
  holds because only the holder of K can sign for the label P under the
  current nonce. A relay ("sign this for my label") needs K's holder to
  cooperate. That is account lending, and §3 already excludes it.
- **One account, one seat.** This is §4 check 4: a second verified seal naming
  the same `user` under another label is refused, which covers two tabs.
- **The match itself.** A seal is not proof of fighting or winning, and damage
  stays attacker-computed (§8).
- **Revocation.** There is none inside the 24 h window.

`checkPeerAttestation` stays the signature half. The holder, proof and row
checks are new, in `dojo-seal.ts`. `checkAttestation`'s
`payload.user === owner.userId` stays our **own** account check, and it never
applies to a peer.

### 10.5 Lifecycle, mapped onto today's hooks

The token is `{ peerId, epoch: session.connectionEpoch(), n, declDigest }`.
Each event maps to a hook that already exists:

| Event | Hook in `DojoSessionService` | Effect |
|---|---|---|
| a peer leaves | `onPeerLeft` | drop its record and its cached `att` bytes |
| a peer joins | `onPeerJoined` | nothing yet; presence (with `dsv`) has not arrived |
| a peer's `dsv` first seen | new: a `computed` over `session.peers()` | if we are seated and sealed, send our seal (with `att`) to that peer |
| a `seats` is adopted or published | `adoptSeats` / `publishSeats` | new `n`, so every record is void; if we are still seated, re-seal over the new `n` |
| we stand up | `leaveSeat` | send `seal: null` |
| a peer's `seal` arrives | `apply` | capture the token, verify asynchronously, write only if the token is still current |
| a peer's `seal: null` arrives | `apply` | drop its record |
| leave party, or `connectionEpoch` moves | `leftParty` | clear the book |
| dispose | `dispose` | clear the book; resolved verifications see `disposed` and write nothing |
| attestation expiry | one timer at the book's earliest `expiresAt` | drop that record; `seatAttested` also re-checks `expiresAt` on every read |

**Our own seal.** The lane builds it from three sources:

- `RegistryService`'s cached attestation, which must carry
  `holder.key === ourDeviceKey`;
- the device key;
- the leader, **read from the save at that moment**.

The self-check (§4) recomputes `mirrorOf(leader)` from the save. It does not
reuse any cached `decl`, so a level, move, evolution, held item or leader swap
made in a maze since the last seal is caught.

We re-run the self-check:

- on every re-seal;
- in `start()`, before the spend (§10.5 start).

A failed self-check:

- sends `seal: null`;
- drops our ready;
- surfaces `blocked-unsynced` (fighter changed) or `blocked-seal-unavailable`
  (no key, no attestation, signed out).

**Ready is gated on the book (new, decided).**

- A dsv client **will not set ready**, and drops ready it already holds, while
  any seat lacks a verified seal.
- Why: a legacy opener's `blockReason` still has always-true `seatAttested`,
  but it does require every seat ready. So a legacy opener can no longer spend
  a ticket on a match with a dsv seat in it.
- The only window left is a seat change racing a Start press. The new `n`
  voids every seal, dsv seats send `rdy: false`, and a start that slips in
  first lands on a dsv seat that does not enter (below).

**Start (the opener, dsv).**

1. Run `blockReason()`, then the self-check, and confirm that every seat's
   record matches the current token. Capture `{ epoch, n }` and the
   `seals` map.
2. `spendDojoTickets()`.
3. **Re-check across the `await`.** The epoch, `n`, the seat list and every
   seat's `declDigest` must be unchanged and unexpired. If not, refund through
   the one compensation path.
4. `betting.lock`. A null after a spend refunds through the same path.
5. Send `start` with `n` and `seals`, and record `inFlight`.

**The compensation path.** `abortStart` is widened. It also takes a "spent
but nothing was sent" case, and in that case it refunds without broadcasting
`abort`. `leftParty()` with `inFlight` set, or with a spend still awaiting,
refunds.

**Receiving a start (dsv seat).** The book is checked synchronously at
receipt. No verification may still be pending: a pending record counts as not
eligible.

- **Eligible:** enter the arena.
- **Not eligible, dsv opener:** send `refuse`. The opener runs `abortStart`
  (void the pool, refund, write no result), exactly like an unacked seat.
- **Not eligible, legacy opener:** do not enter, write no result, and send
  nothing a legacy build cannot decode. The legacy opener's ticket is lost on
  its own build. This is the one residual, it is reachable only through the
  race above, and it ends when that peer updates.

**What stays open, unchanged.** Solo mazes, the solo dojo, the roster,
cooperative dungeons, menus and the offline save. None of them read the book.

### 10.6 Serialized child lanes (replaces §9's split)

| # | Lane | Repo | Needs | Paths |
|---|---|---|---|---|
| 0 | **Refund gaps** | pmd-online | nothing | `dojo-session.service.ts` (+spec): refund on a null `betting.lock` after a spend, and on `leftParty` with a start in flight. Seal-independent, so it can go first. |
| 1 | **Contract** | `libs/pmd-shared/pmd-contracts` *(outside pmd-online)* | — | optional `holder: { alg: 'Ed25519', key }` on `AttestationPayloadSchema`; `mirrorOf()` moved here with a golden vector; rebuild `dist`. No seat proof (§10.3). |
| 2 | **Backend** | api-time *(outside pmd-online)* | 1 | `POST registry/attestation { holderKey }`, JWT plus the GET's throttle, keyed 400 on a key that will not import; GET unchanged; `mirrorOf` from contracts; no entity, no migration. Deploying it is an operator action. |
| 3 | **Device key** | pmd-online `core/services/registry/` | 1 (2 for live) | IndexedDB store keyed by `userId`, non-extractable Ed25519, dropped on account change; fetch through POST; refuse a cached attestation whose `holder.key` is not ours. Specs: real WebCrypto, account swap, offline cache, cleared key store. |
| 4a | **Seal, pure** | pmd-online | 1 | `dojo-seal.ts` (§10.3 bytes, the four checks, the token book); `parse.ts` (§10.2 parsers); `spar-lobby-link.ts` (`seats.n`, `seal`, `refuse`, the `att`-until-acked rule); `protocol.ts` (`n`, `seals`). Specs: copied attestation from a foreign peer, another owned row, a null `mirrorHash`, a wrong mirror, an expired one, a missing `holder`, two seats from one user, a stale token, every parser bound, and a legacy decoder that ignores `n`. |
| 4b | **Seal, wired** | pmd-online | 3, 4a | presence `dsv`; `DojoSessionService` (book, `seatAttested`, §10.5 hooks, ready gating, two new `SparBlockReason`s); `spar-lobby.component.ts` (reason slot only); en/es/ja for §7's two new keys. Specs: departure, reseat, leader swap, evolution, mirror change, `connectionEpoch` bump, expiry, a late verification under a stale token, and a legacy peer failing closed. |
| 5 | **Start freshness** | pmd-online | 0, 4b | §10.5 start steps 1–5; `refuse` handling; the dsv seat's checks on receipt. Specs per path, including a generation that moves across the spend `await`. |
| 6 | **Frozen arena** | pmd-online | 5 | as §9 lane 6, keyed by `seals[peerId]`; `combat-replay.golden.spec.ts` identical. |
| 7 | **Two-peer e2e** | pmd-online | 6 | as §9 lane 7, batched. |

What changed from §9:

- Lane 0 is new. It ships today's two refund bugs without waiting on keys.
- The seat proof moved from lane 1 into 4a.
- Lane 4 is split, so that the pure protocol and its parsers can merge and be
  reviewed before any service touches them.

### 10.7 Report: what pmd-online cannot do itself

Lanes 1 and 2, plus the operator prerequisite in §3, are outside pmd-online
and outside this job.

- The current protocol **cannot** bind an account to a peer. `GET
  registry/attestation` signs no holder, and a client cannot add one after
  the fact. So lanes 3–7 have nothing to stand on until lanes 1 and 2 land.
- Until the key pair is filled in, a shipped lane 4b refuses every PvP seat
  with `blocked-seal-unavailable`. That is the intended state, not a
  regression. Nothing in this section creates, reads or commits a key.

## Open items

Lanes 0 and 3–7 are built in pmd-online (status note), and lane 1's
optional `holder` is in `libs/pmd-shared/pmd-contracts/src/attestation.ts`.
What is left sits outside pmd-online:

- none (proposed as a fleet ticket by job 10667) The registry key step, §3's
  operator prerequisite: fill `PMD_REGISTRY_PUBLIC_KEY` (still `''` in
  `attestation.ts` on 2026-12-20) with the public half of api-time's
  `PMD_REGISTRY_PRIVATE_KEY`. Until it lands every check returns `no-key` and
  every production PvP seat refuses with `blocked-seal-unavailable` (§10.7).
  An operator action; no lane generates, reads or commits a key.
- none (proposed as a fleet ticket by job 10667) Confirm lane 2 (§10.6) is
  built and deployed in api-time: `POST /pmd/registry/attestation
  { holderKey }`, `mirrorOf` from pmd-contracts, the keyed 400. This doc does
  not record it landing, and the two-peer e2e stubs the POST, so it does not
  prove it.
