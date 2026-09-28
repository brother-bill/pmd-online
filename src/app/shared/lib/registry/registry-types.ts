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

import type { PrizeSource } from '@singularity/pmd-contracts';
import type { RosterOrigin } from '../../../core/services/database/database.service';

/** Local mint queue data, adapted to the origin-specific shared API contracts. */
export interface RegistrationRequest {
    /**
     * The roster id this Pokémon has RIGHT NOW (client-generated). Kept
     * locally to match a server mint response to the entry being rewritten.
     */
    localId: string;
    /** Absent on legacy queues; never inferred from the current profile/week. */
    nature?: string;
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
export type QueuedRelease = QueuedRegistryWrite<ReleaseRequest>;
export type QueuedRunReport = QueuedRegistryWrite<RunStartReport | RunEndReport> & {
    phase: 'start' | 'end';
};

/**
 * A raid legendary won but not yet taken home because the roster was at cap.
 * It waits on the register (doc 28 §4) instead of evaporating — the Register
 * page claims it the moment there is space.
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
    /** How the register files it once claimed. */
    origin: 'raid' | 'boss';
    /**
     * The prize rule it was won under, handed to `addToRoster` when it is
     * claimed so the unlock audit ledger records the prize the holder won —
     * never re-derived from `origin`, which cannot tell a Pit trial from an
     * ordinary boss recruit. Absent on prizes held by a build that predates
     * it; `RegistryService.claimPrize` says what those read as.
     */
    prizeSource?: PrizeSource;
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
 * The guild's signed attestation (doc 28 §7). The payload travels to peers
 * over P2P alongside its detached signature; a peer verifies it against the
 * contracts public key before believing anything it says. MP-1 still holds:
 * a verified attestation gates a MATCH, it never writes the local save.
 */
export interface AttestationPayload {
    [key: string]: string | number;
    /** The register's account id for this player. */
    playerId: string;
    /** How many of this player's roster entries carry the seal. */
    registeredCount: number;
    issuedAt: string;
    expiresAt: string;
}

/** A payload plus its detached base64 signature — what peers exchange. */
export interface SignedAttestation {
    payload: AttestationPayload;
    /** base64 ECDSA P-256 signature over the canonical payload JSON. */
    sig: string;
}
