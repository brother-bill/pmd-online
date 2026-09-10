/**
 * Guild Register wire + queue shapes (doc 28). Plain JSON, Angular-free:
 * the save layer stores these verbatim in `pmdTownRecords`, RegistryService
 * posts them, and the specs build them by hand.
 *
 * Everything here is fire-and-QUEUE. The register is a networked door, and
 * doc 19 §7 is explicit that a networked door never becomes an error dialog
 * or a blocked hub: a mint that cannot reach the server is written to the
 * queue and replayed on the next successful sync, and the Pokémon is on the
 * roster either way — just without its seal until the reply lands.
 */

import type { RosterOrigin } from '../../../core/services/database/database.service';

/** Body of POST /pmd/registry/register — one Pokémon, one row. */
export interface RegistrationRequest {
    /**
     * The roster id this Pokémon has RIGHT NOW (client-generated). The
     * server echoes it back so the reply can be matched to the local entry
     * whose id is about to be rewritten to the server uuid.
     */
    localId: string;
    species: string;
    dexNo: number;
    level: number;
    shiny: boolean;
    origin: RosterOrigin;
    recruitedAt: string;
}

/** Server reply to a mint: the uuid the roster entry takes on. */
export interface RegistrationReceipt {
    localId: string;
    /** The register's uuid — becomes the roster entry's primary key. */
    id: string;
    registeredAt: string;
}

/** Body of POST /pmd/registry/release — seals surrendered, for good. */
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

/** Body of POST /pmd/registry/runs/start. */
export interface RunStartReport {
    runId: string;
    dungeonId: string;
    /** Party runs share the starter's RunStartPayload.runSeed. */
    seed: number;
    floorCount: number;
    partyIds: string[];
    startedAt: string;
}

/** Body of POST /pmd/registry/runs/end. */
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
     * Client UUID persisted WITH the request (decision 2026-09-09): the
     * Idempotency-Key header must survive a reload, or a replay after a
     * crash would mint a second row for the same Pokémon.
     */
    idempotencyKey: string;
    /** When it was queued — the server rejects run reports older than 48 h. */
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
