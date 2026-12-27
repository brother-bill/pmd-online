/**
 * Guild Register wire + queue shapes (doc 28). Plain JSON, Angular-free:
 * the save layer stores these verbatim in `pmdTownRecords`, RegistryService
 * adapts supported writes to the shared API contracts. Run reports are legacy
 * save data only; the backend has no run-report routes.
 *
 * Everything here is fire-and-QUEUE. The register is a networked door, and
 * doc 19 §7 is explicit that a networked door never becomes an error dialog
 * or a blocked hub: a mint that cannot reach the server is written to the
 * queue and replayed on the next successful sync, and the Pokémon is on the
 * roster either way — just without its seal until the reply lands.
 */

import type {
    AcquisitionSlotGrant,
    AttestationPayload,
    AttestationResponse,
    PrizeSource,
} from '@singularity/pmd-contracts';
import type { RosterOrigin } from '../../../core/services/database/database.service';

/** Local mint queue data, adapted to the origin-specific shared API contracts. */
export interface RegistrationRequest {
    /**
     * The roster id this Pokémon has RIGHT NOW (client-generated). Kept
     * locally to match a server mint response to the entry being rewritten.
     */
    localId: string;
    /**
     * The nature a quiz starter is filed under: the register's uniqueness key
     * for it, one row per nature per slot. Its own nature when it has one;
     * otherwise, and once the register has answered that nature with another
     * Pokémon, the next nature that suits the species (`starterMintNatures`).
     * Absent on legacy queues, which are filed under the same rule on replay.
     */
    nature?: string;
    /**
     * Natures the register answered with ANOTHER Pokémon for this one (its
     * row for the nature holds a different species, or a Pokémon already on
     * the roster). Never asked again for this entry.
     */
    takenNatures?: string[];
    /** The raid's week; never inferred from the current week. */
    weekKey?: string;
    species: string;
    dexNo: number;
    level: number;
    shiny: boolean;
    origin: RosterOrigin;
    recruitedAt: string;
}

/** Local receipt adapted from the shared MintResponse.pokemon envelope. */
export interface RegistrationReceipt {
    localId: string;
    /** The register's uuid — becomes the roster entry's primary key. */
    id: string;
    registeredAt: string;
}

/** Local release batch; posted one id at a time to /pmd/registry/:id/release. */
export interface ReleaseRequest {
    /** Server uuids (registered entries only — unregistered ones never post). */
    ids: string[];
}

/** One recruit made during a run, reported at run end (doc 28 §3.1). */
export interface RunRecruitReport {
    localId: string;
    species: string;
    dexNo: number;
    level: number;
    shiny: boolean;
    /** Floor the recruit joined on. */
    floor: number;
    recruitedAt: string;
}

/** Legacy queued run start. No shipped backend route; no longer posted. */
export interface RunStartReport {
    runId: string;
    dungeonId: string;
    /** Party runs share the starter's RunStartPayload.runSeed. */
    seed: number;
    floorCount: number;
    partyIds: string[];
    startedAt: string;
}

/** Legacy queued run end. No shipped backend route; no longer posted. */
export interface RunEndReport {
    runId: string;
    outcome: 'clear' | 'collapse' | 'escape';
    floorReached: number;
    recruits: RunRecruitReport[];
    endedAt: string;
}

/** A registry write waiting for the network, with its stable idempotency key. */
export interface QueuedRegistryWrite<TBody> {
    /**
     * Stable local queue identity, retained in the Idempotency-Key header.
     * Shipped routes deduplicate by acquisition context or released row id.
     */
    idempotencyKey: string;
    /** When it was queued; legacy run reports have a local retention limit. */
    queuedAt: string;
    body: TBody;
}

export type QueuedRegistration = QueuedRegistryWrite<RegistrationRequest>;

/**
 * A wild recruit's redemption waiting for the network (doc 28 §3.1.9). The
 * body is the slot grant itself, exactly as the server sent it: the three
 * keys it minted (`runKey`, `slotKey`, `acquisitionKey`) and the identity it
 * authored. Persisted the moment the offer is accepted and BEFORE the roster
 * write, so every send — the first and each replay — names the same grant
 * under the same Idempotency-Key. Nothing here is minted per attempt.
 *
 * Only a slot grant can make one. There is no shape that names an existing
 * roster entry, so no queue entry can ask the register to seal a Pokémon
 * the server did not grant first (§3.1.12).
 */
export type QueuedAcquisition = QueuedRegistryWrite<AcquisitionSlotGrant> & {
    /**
     * The recruit's roster id from before the grant: it was written the
     * moment the player said yes, and the granted entry replaces it
     * (`SaveService.takeGrantedIdentity`).
     */
    replaces?: string;
};
export type QueuedRelease = QueuedRegistryWrite<ReleaseRequest>;
export type QueuedRunReport = QueuedRegistryWrite<RunStartReport | RunEndReport> & {
    phase: 'start' | 'end';
};

/**
 * A Pokémon the player earned but could not take home because the roster was
 * at cap: a raid legendary or a Pit trial's. It waits on the register
 * (doc 28 §4) instead of evaporating — the Register page claims it the moment
 * there is space.
 */
export interface PendingPrize {
    /** Stable id so a double-claim can't materialize the same prize twice. */
    id: string;
    species: string;
    level: number;
    moves: string[];
    shiny: boolean;
    isBossRecruit: boolean;
    /**
     * The raid week it was won in — also what marks the week claimed once it
     * is taken home. Absent for prizes with no week to claim (the Pit's trial
     * legendaries), which are simply handed over.
     */
    weekKey?: string;
    /**
     * How the register files it once claimed. Only a prize is held now
     * (owner, 2026-12-22, doc 93 §5.3), but a save may still hold a `wild`, a
     * `pond` or an unprized `boss` from the day they were, and it is handed
     * over like the rest.
     */
    origin: 'raid' | 'boss' | 'wild' | 'pond';
    /**
     * The prize rule it was won under, handed to `addToRoster` when it is
     * claimed so the unlock audit ledger records the prize the holder won —
     * never re-derived from `origin`, which cannot tell a Pit trial from an
     * ordinary boss recruit.
     *
     * `null` and absent are different answers. `null` says it is an ordinary
     * recruit and no prize, so claiming it writes no ledger row. Absent means
     * it was held by a build that predates the field;
     * `RegistryService.claimPrize` says what those read as.
     */
    prizeSource?: PrizeSource | null;
    /** The spots a shiny Spinda was seen with (doc 94 §7), from the day a wild one could be held. */
    spotSeed?: number;
    /** The gender it was won with, null for a genderless species: its receipt says the same one (doc 28 §3.1.16). Absent, it is rolled as it joins. */
    gender?: 'M' | 'F' | null;
    /**
     * The run it was won in — dungeon, floor and the party's shared run seed.
     * Carried through the hold so the unlock audit ledger's row still names
     * the floor the prize came off when it is finally taken home, which may be
     * days later from a menu (owner 2026-09-21). Absent on prizes held by a
     * build that predates the ledger; the check reads that as "no floor
     * claimed", not as a false one.
     */
    run?: { dungeonId: string; floor: number; seed: string };
    wonAt: string;
}

/**
 * What `RegistryService.holdPrize` takes: a raid's prize or a Pit trial's
 * (`boss`), always with the rule it was won under. Any other Pokémon is
 * refused when there is no room, a shiny too (owner, 2026-12-22, doc 93 §5.3).
 */
export type PrizeToHold = Omit<PendingPrize, 'id' | 'wonAt' | 'origin' | 'prizeSource' | 'spotSeed'> & {
    origin: 'raid' | 'boss';
    prizeSource: PrizeSource;
};

/** Canonical API envelope; exact signed bytes travel unchanged to peers and cache. */
export type {
    AttestationPayload,
    AttestationResponse as SignedAttestation,
} from '@singularity/pmd-contracts';

/**
 * Why this device cannot seal a seat right now (doc 62 §10.6 lane 3).
 *
 * - `signed-out` — no account, so no attestation can be ours.
 * - `no-key` — no DEVICE key: the key store is unavailable, or WebCrypto has
 *   no Ed25519. (No REGISTER key to verify under surfaces as
 *   `no-attestation`, with `RegistryService.attestationRejection()` saying
 *   `no-key`.)
 * - `no-attestation` — nothing verified for this account: offline with no
 *   cache, the backend not deployed (404), or an answer that failed to
 *   verify (a dev build against a local api-time's ephemeral key).
 * - `legacy-attestation` — the only one we hold carries no `holder`.
 * - `holder-mismatch` — the one we hold names another device's key.
 */
export type SealRefusal =
    | 'signed-out'
    | 'no-key'
    | 'no-attestation'
    | 'legacy-attestation'
    | 'holder-mismatch';

/**
 * Everything a seat seal is built from, or why there is none. `sign` is the
 * device key's private half, used in place — the key itself never leaves the
 * store — and it rejects once the account or the stored key has moved on.
 */
export type SealMaterial =
    | {
          ok: true;
          /** The exact signed envelope; `payload` is its base64 bytes. */
          response: AttestationResponse;
          /** The verified, parsed statement, `holder.key === devicePublicKey`. */
          payload: AttestationPayload;
          /** base64 of the raw 32-byte Ed25519 public key. */
          devicePublicKey: string;
          sign(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
      }
    | { ok: false; reason: SealRefusal };
