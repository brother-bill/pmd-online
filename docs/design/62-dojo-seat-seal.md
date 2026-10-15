# 62 — The Dojo seat seal: verified per-Pokémon eligibility for sparring

_Status: **architecture only** (fleet job 3411, 2026-10-15, child of #2259 /
#2277). Nothing here is built. It replaces the always-true
`DojoSessionService.seatAttested()` with a protocol, and splits the work into
serialized child lanes (§9). No code, entity, migration, key or deployment is
part of this document._

Read with doc 28 §5 (the attestation), doc 25 §4.3–§4.5 (the lobby, and the
honesty about cheating) and doc 39 §2.11 (reliable lobby delivery).

---

## §1 What exists today (read 2026-10-15, pmd-online `5ea5baebe`)

| Piece | Where | State |
|---|---|---|
| Gate | `dojo-session.service.ts:202` `seatAttested()` | returns `true` for every seat; `blockReason()` already maps a false to `'unattested'` (:285) |
| Refusal line | `en.json:2621` `story.dojo.lobby.blocked-unattested` | keyed in en/es/ja, never shown |
| Signed roster | `libs/pmd-contracts/src/attestation.ts` | `{ payload: base64(canonical JSON), sig: Ed25519 }`; payload `{ user, teamName, rankTier, issuedAt, expiresAt (+24h), pokemon[{ id, species, dexNo, shiny, mirrorHash, level, moves }] }` |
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
  `libs/pmd-contracts` next to `RegisterMirrorSchema`, with a shared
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
  lands. That is the intended behaviour, not a regression to work around. No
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
read now, still produces the declared mirror**. A Pokémon that levelled,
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

These ride the existing reliable `sparLobby` link, gated by §5.1:

| `k` | Sender → receiver | Body | Purpose |
|---|---|---|---|
| `nonce` | lobby host → all `dsv` peers | `{ n: base64(16 random bytes), rev }` | Freshness. The host mints a new nonce on every seat-list publish, host migration and session reset. A seal over an older nonce is void. |
| `seal` | seated peer → all `dsv` peers | `{ att?: { payload, sig }, attRef: sha256hex, decl, proof }` | Seat binding. `att` is included only the first time per (receiver, `attRef`); later seals carry `attRef` alone. A receiver missing the bytes asks with `sealReq`. |
| `sealReq` | any → a seat | `{ attRef }` | Asks the seat to resend the full attestation, after a cache miss or a reload |
| `refuse` | seat → opener | `{ seed, reason }` | A `dojoStart` arrived and a seat is not eligible at receipt (§6). The opener aborts with a refund. |

**Validation.** `parseSparSeal` / `parseSparNonce` / `parseSparRefuse` go in
`shared/lib/multiplayer/parse.ts`, per the app rule that every channel payload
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

- **Pure:** `shared/lib/multiplayer/dojo-seal.ts`. This holds the proof's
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

Behaviour (decided here, implementation lanes may collapse the keys):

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

Each lane ships, goes green and merges before the next starts. Paths are the
narrowest known today.

1. **Contract** (`libs/pmd-contracts`).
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
   - Files: `shared/lib/multiplayer/dojo-seal.ts`, `parse.ts`,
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
