import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, isDevMode, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
    ACQUISITION_CATALOG_VERSION,
    ACQUISITION_ERRORS,
    ACQUISITION_PROTOCOL_VERSION,
    AcquisitionRunGrantSchema,
    AcquisitionSlotGrantSchema,
    AttestationResponseSchema,
    DEFAULT_SAVE_SLOT,
    RedeemAcquisitionResponseSchema,
    acquisitionDungeon,
    acquisitionEligibility,
    type AcquisitionErrorCode,
    type AcquisitionRunGrant,
    type AcquisitionSlotGrant,
    type AttestationCheck,
    type AttestationPayload,
    MintResponseSchema,
    ReleaseResponseSchema,
    ReceiptPageSchema,
    RegisterReceiptsResponseSchema,
    RequestReceiptsResponseSchema,
    pmdRegister,
    type PostCredit,
    type PrizeSource,
    PAGE_LIMIT_MAX,
    type ReceiptPage,
    type ReceiptRequestItem,
    type ReceiptResult,
    type RecruitReceipt,
    type RegisterReceiptsResponse,
    type RegisteredPokemon,
    type RunEntryKind,
    type RunLoadout,
    type RunNumber,
} from '@singularity/pmd-contracts';
import { BALANCE, REGISTRY } from '../../../shared/config/balance.config';
import { PIT_ID } from '../../../shared/config/pit-config';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { GAME_CLOCK } from '../clock/game-clock';
import { CrashReportService } from '../crash-report/crash-report.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { SaveService } from '../save/save.service';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
import { activeSaveSlot } from '../save-slots/save-slot-pointer';
import {
    dequeueAll,
    enqueue,
    newIdempotencyKey,
    nextRelease,
    pruneRunReports,
    queuedReleaseCount,
    queuesDiffer,
    redemptionExpired,
    settleRelease,
} from '../../../shared/lib/registry/registry-queue';
import {
    acquisitionRefusalKey,
    grantAnswersAsk,
    grantMatchesEntry,
    isCatalogPending,
    parseAcquisitionCatalogVersion,
    parseAcquisitionCode,
    receiptFitsEntry,
    receiptMatchesGrant,
    rowRegistersReceipt,
} from '../../../shared/lib/registry/acquisition-grant';
import type { NoRunNumber } from '../../../shared/lib/registry/run-number';
import { LateRunNumberSchema, lateRunNumberRoute } from '../../../shared/lib/registry/late-number-contract';
import { idsWaitingToRegister, type WaitingRunBody } from '../../../shared/lib/registry/waiting-receipts';
import { within } from '../../../shared/lib/util/within';
import { registryPublicKeyFor, verifyAttestation } from '../../../shared/lib/registry/attestation';
import { isEggRosterFullRefusal } from '../../../shared/lib/registry/egg-mint-refusal';
import {
    ChangeGenderAnswerSchema,
    changeGenderRoute,
    genderChangeRefusal,
    type GenderChange,
} from '../../../shared/lib/registry/gender-change';
import { mintSpecies, starterMintNatures } from '../../../shared/lib/registry/starter-mint';
import type {
    PendingPrize,
    PrizeToHold,
    QueuedAcquisition,
    QueuedRegistration,
    QueuedRelease,
    RegistrationReceipt,
    RegistrationRequest,
    SealMaterial,
    SealRefusal,
    SignedAttestation,
} from '../../../shared/lib/registry/registry-types';
import {
    DatabaseService,
    type PmdRosterEntry,
    type PmdTownRecords,
    type RosterOrigin,
} from '../database/database.service';
import { SavePushedEvents } from '../sync/save-pushed';
import { DeviceKeyStore, type DeviceKey } from './device-key.store';
import { KeptRecruitsStore } from './kept-recruits.store';
import { AcquisitionCatalogMismatchService } from './acquisition-catalog-mismatch';
import { accountHoldIn, type AccountHold } from '../../../shared/lib/http/account-hold';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRoute, pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { environment } from '../../../../environments/environment';

interface AttestationOwner {
    userId: number | null;
    version: number;
    saveGeneration: number;
}

/**
 * The register's public key: `PMD_REGISTRY_PUBLIC_KEY` in a production build,
 * and in a dev build a local api-time's key when `environment.registryPublicKey`
 * names one (`registryPublicKeyFor`). Injectable so specs use ephemeral keys only.
 */
export const REGISTRY_ATTESTATION_PUBLIC_KEY = new InjectionToken<string>(
    'REGISTRY_ATTESTATION_PUBLIC_KEY',
    { providedIn: 'root', factory: () => registryPublicKeyFor(environment) },
);

/**
 * The prize rule a held prize from before `PendingPrize.prizeSource` existed
 * was won under. Read ONLY for a row with the field ABSENT: the builds that
 * wrote those held nothing but the raid legendary and the Pit's arena prize,
 * so there `boss` can only have been a Pit trial. A boss recruit held on
 * 2026-12-22 was no prize, and says so with `prizeSource: null`, which must
 * never be read from this table. Everywhere else `origin` says nothing about a prize.
 */
const LEGACY_HELD_PRIZE_SOURCE: Partial<Record<PendingPrize['origin'], PrizeSource>> = {
    boss: 'pit-trial',
    raid: 'weekly-raid',
};

/**
 * The prize rule to claim a held row under, or undefined for an ordinary
 * recruit. Not `??`: that reads an explicit `null` as absent, and a guardian
 * filed as a Pit trial is flagged `prize-floor-impossible` by the server
 * (Sentry 7749663525).
 */
function heldPrizeSource(prize: PendingPrize): PrizeSource | undefined {
    if (prize.prizeSource === undefined) return LEGACY_HELD_PRIZE_SOURCE[prize.origin];
    return prize.prizeSource ?? undefined;
}

/** The holder-key attestation route (doc 62 §3). The GET beside it signs no holder. */
const ATTESTATION_PATH = '/pmd/registry/attestation';

/** Why our OWN attestation was refused for want of a matching holder key. */
type HolderRefusal = Extract<SealRefusal, 'no-key' | 'legacy-attestation' | 'holder-mismatch'>;

interface RegistryFailure {
    key: string;
    status?: number;
    /**
     * The account is banned or under review (`accountHoldIn`). The write stays
     * queued, and the queue's own line promises the next sync files it, so the
     * Register notice shows this one instead.
     */
    held?: true;
}

/** The raid claim's route: the one register write a held account is refused. */
const RAID_CLAIM_PATH = '/pmd/raid/claim';

/** Why a raid prize has no seal, for an account api-time holds. */
const RAID_HOLD_KEYS: Readonly<Record<AccountHold, string>> = {
    banned: 'story.register.sync.raid_account_banned',
    frozen: 'story.register.sync.raid_account_frozen',
};

/**
 * What one attempt at a queued write means for the QUEUE it came from.
 *
 * The queue used to read a single `null` for every unhappy answer, which is
 * why a permanently refused write sat in it forever and re-fired on every hub
 * entry. These four are the distinctions it actually needs.
 */
type WriteVerdict =
    /** The server confirmed it. Dequeue. */
    | 'ok'
    /** It might still land later — offline, 5xx, 429, an expired session. Keep. */
    | 'retry'
    /** The server will never take it. Dequeue, and say why. */
    | 'drop'
    /** Nothing was sent, so nothing was spent (e.g. legacy mint context). Keep. */
    | 'skip';

/** The raw answer to a write, kept whole so the queue can judge it. */
interface WriteResult<T> {
    data: T | null;
    /** The HTTP status, when the server answered; absent for offline/abort. */
    status?: number;
    /** True when this client declined to send — budget spent or writes parked. */
    halted?: true;
    /** A refusal's parsed body, read only for writes that asked for it. */
    refusal?: unknown;
}

/**
 * What one pass over a queue may still send. Each pass hands its own to every
 * write it makes. A direct, player-initiated write carries none, so it neither
 * waits behind a pass in progress nor spends that pass's budget.
 *
 * The budget is counted per HTTP write, never per queue entry: a release
 * batch is one entry and as many writes as it has ids.
 */
interface Pacing {
    left: number;
    /** Writes sent so far; the first one waits for no gap. */
    spent: number;
    halted: 'budget' | 'rate-limited' | null;
}

interface WriteOptions {
    /** Keep a refusal's parsed body on the result. */
    readRefusal?: boolean;
    pacing?: Pacing;
}

/**
 * 4xx codes a LATER request can still fix, so the queue holds on to them:
 * 401/403 are "sign in again" (the session renewal is a different request),
 * 408/425 are "that did not arrive in time", 429 is "not yet". Every other
 * 4xx is the server saying no about the request itself, and replaying it is
 * how a queue entry becomes immortal.
 */
const RETRYABLE_CLIENT_STATUSES: ReadonlySet<number> = new Set([401, 403, 408, 425, 429]);

/**
 * Reads a registry WRITE makes stale — the attestation lists sealed Pokémon,
 * so a mint or a release changes it. Nothing else in the shared read cache
 * (the Post's listings, the player's alias) is affected, and dropping those
 * too meant re-fetching them out of the same budget the write had just spent.
 */
const REGISTRY_READ_PATHS = ['/pmd/registry', '/pmd/raid'] as const;

/** Queued writes still waiting, and when this client will next try them. */
export interface RegistrySyncStatus {
    /** Pending mints + pending wild-recruit redemptions + Pokémon still to release. */
    pending: number;
    /** Epoch ms of the earliest next attempt; 0 when writes are not parked. */
    retryAt: number;
}

const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** Every queued write the Register notice counts. */
function pendingCount(records: PmdTownRecords): number {
    return (
        records.pendingRegistrations.length +
        (records.pendingAcquisitions ?? []).length +
        queuedReleaseCount(records.pendingReleases)
    );
}

/** The acquisition protocol's three routes (doc 28 §3.1.5). */
const ACQUISITION_PATH = '/pmd/registry/acquisition';

/**
 * Why an acquisition ask came back with no grant. Every one of them means the
 * same thing to play — the recruit is today's local one, unsealed (§3.1.10's
 * "missed slots") — and the reason is for the caller's log line and copy.
 *
 * - `signed-out` — no account, so nothing to ask with (guests stay local).
 * - `ineligible` — this client's own catalog already says no; nothing sent.
 * - `refused` — the server said no; `code` names why when it said so.
 * - `offline` — no answer: no network, a 5xx, or writes parked by a 429.
 * - `timeout` — no answer inside the offer's wait; a grant after it is dropped.
 * - `invalid` — an answer that does not answer the question asked.
 */
export type AcquisitionMiss = 'signed-out' | 'ineligible' | 'refused' | 'offline' | 'timeout' | 'invalid';

export type AcquisitionAnswer<T> =
    | { ok: true; grant: T }
    | { ok: false; reason: AcquisitionMiss; code: AcquisitionErrorCode | null };

/** What a dungeon entry asks its run grant with (`RegistryService.requestRunGrant`). */
export interface RunGrantRequest {
    readonly dungeonId: string;
    readonly partyRunId?: string;
    readonly loadout?: RunLoadout;
    readonly entryKind?: RunEntryKind;
    readonly numberKey?: string;
    /** A Pit run's order (doc 106 §5.4): the game day it began on and its rule. Absent on the main quest's. */
    readonly pitDay?: string;
    readonly pitRule?: number;
    readonly requestKey: string;
}

/** What a redemption did to the roster entry it names. */
export type RedemptionOutcome =
    /** Redeemed and bound: the entry carries the seal now. */
    | 'sealed'
    /** Still queued — offline, parked, or `roster-cap` until a set-free. */
    | 'pending'
    /** Settled without a seal: refused, expired, or the entry is no longer the grant's. */
    | 'unsealed';

/**
 * The register's answer to an Egg's hatch (doc 91 §2.1, `pmdMintEgg`).
 *
 * - `minted`: the row, new or a replay's. Its id is the hatchling's roster
 *   id and its coat is the one shown (the register rolls it).
 * - `refused`: the register will never mint this Egg (400: no Egg on the
 *   notice; 404: the notice was turned in on no account of this player's,
 *   as when a guest turned it in). It hatches unregistered, as a guest's.
 * - `not-yet`: 409, before the Egg's due instant on the server's clock.
 *   Nothing changed; it hatches later.
 * - `roster-full`: 409, the account is at the roster cap
 *   (`isEggRosterFullRefusal`, doc 93 §5.3). Nothing changed; it hatches
 *   once a Set free makes room.
 * - `unreachable`: no answer, a 5xx, a 429 or a session to renew. It hatches
 *   later, so its seal and its coat are the register's.
 * - `signed-out`: a guest, never asked.
 */
export type EggMint =
    | { kind: 'minted'; pokemon: RegisteredPokemon }
    | { kind: 'refused' | 'not-yet' | 'roster-full' | 'unreachable' | 'signed-out' };

/** The register's egg route (`pmdMintEgg`). */
const EGG_MINT_PATH = '/pmd/registry/egg';

/** Acquisition facts needed by the shipped mint routes, persisted for replay. */
export interface RegistrationContext {
    nature?: string;
    weekKey?: string;
}

/**
 * Story flag: this save's quiz starters and Partner that were never filed (or
 * whose filing was given up on) have been queued with the register once
 * (`fileOwedMints`). A story flag so a cloud restore does not sweep again.
 */
export const REGISTER_OWED_MINTS_FLAG = 'register.owed-mints-filed';

/**
 * The queue entry that files `entry` with the register, or null when the
 * route can mint nothing on its line. A quiz starter and the Partner are
 * filed as their line's quiz starter or partner candidate (`mintSpecies`):
 * the roster id survives evolution, so one filed after the fact may have
 * evolved since.
 */
function registrationFor(
    entry: PmdRosterEntry,
    origin: RosterOrigin,
    context: RegistrationContext,
): QueuedRegistration | null {
    const route = origin === 'quiz' ? 'starter' : origin === 'partner' ? 'partner' : null;
    const minted = route ? mintSpecies(entry.species, route) : null;
    if (route && !minted) return null;
    return {
        idempotencyKey: newIdempotencyKey(),
        queuedAt: new Date().toISOString(),
        body: {
            localId: entry.id,
            species: minted?.species ?? entry.species,
            dexNo: minted?.dexNo ?? entry.dexNo,
            level: entry.level,
            shiny: entry.shiny === true,
            origin,
            recruitedAt: entry.recruitedAt,
            ...(context.nature ? { nature: context.nature } : {}),
            ...(context.weekKey ? { weekKey: context.weekKey } : {}),
        },
    };
}

/**
 * Guild Register client (doc 28 — T7b).
 *
 * Three rules shape every method here, and they are why none of them
 * block play; failures are exposed separately to the Register UI:
 *
 * 1. OFFLINE IS A HARD REQUIREMENT (doc 19 §7 / doc 21 §6 OFF-1). The game
 *    is fully playable with the register down. A mint that cannot reach the
 *    server is queued and the Pokémon joins the roster anyway — unregistered
 *    until the queue drains. No unlock reads the network.
 * 2. THE SEAL IS THE SERVER'S TO GIVE. `registered` is only ever set from a
 *    server receipt, never optimistically. An unregistered Pokémon plays
 *    every solo mode; it just cannot enter a battle against another player.
 * 3. ACQUISITION CONTEXT IS PERSISTED, NOT GUESSED ON REPLAY. The backend
 *    deduplicates mints by account + origin + nature/week (one partner),
 *    and releases by row id. Queue keys identify local writes. A quiz
 *    starter's nature is the one exception that is CHOSEN: a starter with
 *    none of its own, or whose nature's row is another Pokémon, is filed
 *    under the next nature that suits it, and the choice is persisted with
 *    the queue entry before it is replayed (#5850, `starterMintNatures`).
 *
 * The sparring lobby that CONSUMES `attestation()`/`verifyPeerAttestation`
 * is T5b and is deliberately not built here.
 */
@Injectable({ providedIn: 'root' })
export class RegistryService {
    private readonly auth = inject(PmdAuthService);
    private readonly reads = inject(PmdReadService);
    private readonly save = inject(SaveService);
    private readonly unlockLedger = inject(UnlockLedgerStore);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly clock = inject(GAME_CLOCK);

    /** Last verified attestation, or null when signed out/offline/expired. */
    private readonly _attestation = signal<SignedAttestation | null>(null);
    readonly attestation = computed(() => {
        const receipt = this._attestation();
        const payload = this._attestationPayload();
        return receipt && payload && Date.parse(payload.expiresAt) > Date.now() &&
            this.attestationOwner && this.ownsAttestation(this.attestationOwner) ? receipt : null;
    });
    /** True when this player can be matched against another player (T5b). */
    readonly hasAttestation = computed(() => this.attestation() !== null);

    private readonly failures = signal<Record<string, RegistryFailure>>({});
    readonly failure = computed(() => {
        const failures = Object.values(this.failures());
        return failures.find(failure => failure.held) ?? failures[0] ?? null;
    });

    private setFailure(path: string, failure: RegistryFailure | null): void {
        this.failures.update(current => {
            const next = { ...current };
            if (failure) next[path] = failure;
            else delete next[path];
            return next;
        });
    }

    private readonly publishedAttestationKey = inject(REGISTRY_ATTESTATION_PUBLIC_KEY);
    /** The e2e suite's ephemeral key, when it has handed one over (`useTestAttestationKey`). */
    private readonly testAttestationKey = signal<string | null>(null);

    /**
     * The key every attestation is verified under, ours and a peer's alike:
     * `REGISTRY_ATTESTATION_PUBLIC_KEY`, unless the e2e suite has replaced it.
     * Read at each verification, never snapshotted, so a key handed over
     * after boot reaches the dojo's seal book too.
     */
    attestationPublicKey(): string {
        return this.testAttestationKey() ?? this.publishedAttestationKey;
    }

    /**
     * Verify attestations under the public half of a key pair the two-peer
     * dojo e2e generated at runtime (`__pmdTestApi.useRegistryKey`); its
     * `page.route` stub of the attestation POST signs with the private half.
     * Refused outside a dev build or the e2e build's
     * `environment.debugHooks`: `?debug` installs the test hooks on a
     * production build too, and a player must never choose whose signature
     * the register's seal is.
     */
    useTestAttestationKey(publicKey: string): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('RegistryService.useTestAttestationKey: debug hooks only');
        }
        this.testAttestationKey.set(publicKey);
        // A refusal reached under the old key says nothing about this one, so
        // its retry back-off must not hold the next refresh.
        this.nextAttestationFetchAt = 0;
    }
    private readonly _attestationPayload = signal<AttestationPayload | null>(null);
    /** Only the payload returned by canonical signature verification. */
    readonly attestationPayload = computed(() => {
        const payload = this._attestationPayload();
        return payload && Date.parse(payload.expiresAt) > Date.now() && this.attestationOwner &&
            this.ownsAttestation(this.attestationOwner) ? payload : null;
    });
    private readonly _attestationRejection = signal<Extract<AttestationCheck, { ok: false }>['reason'] | null>(null);
    readonly attestationRejection = this._attestationRejection.asReadonly();
    private syncInFlight: Promise<number> | null = null;
    /** The one pass sending queued releases, whoever started it (`sendReleases`). */
    private releasesInFlight: Promise<void> | null = null;
    private readonly crashReports = inject(CrashReportService);
    private readonly db = inject(DatabaseService);
    private readonly destroyRef = inject(DestroyRef);
    private attestationOwner: AttestationOwner | null = null;
    private attestationTimer: ReturnType<typeof setTimeout> | null = null;
    private attestationDestroyed = false;
    private readonly attestationAccountEffect = effect(() => { this.syncAttestationOwner(); });
    private readonly deviceKeys = inject(DeviceKeyStore);
    private readonly catalogMismatch = inject(AcquisitionCatalogMismatchService);
    private readonly kept = inject(KeptRecruitsStore);
    /** Why the last attestation we checked could not be ours to seal with. */
    private readonly _holderRefusal = signal<HolderRefusal | null>(null);
    /**
     * Save pushes seen, and the push count the published attestation was
     * fetched after. Behind means the server has a newer mirror than the one
     * we hold signed, so the cache is a fallback rather than an answer.
     */
    private savePushes = 0;
    private attestationFreshAt = 0;

    constructor() {
        const stopListening = inject(SavePushedEvents).listen(() => this.onSavePushed());
        this.destroyRef.onDestroy(() => {
            stopListening();
            this.attestationDestroyed = true;
            this.clearAttestation();
            this.attestationInFlight = null;
        });
    }

    private clearAttestation(): void {
        if (this.attestationTimer !== null) clearTimeout(this.attestationTimer);
        this.attestationTimer = null;
        this._attestation.set(null);
        this._attestationPayload.set(null);
    }

    private syncAttestationOwner() {
        const next = { userId: this.auth.user()?.id ?? null, version: this.auth.accountVersion,
            saveGeneration: this.db.saveGeneration };
        const previous = this.attestationOwner;
        if (!previous || next.userId !== previous.userId || next.version !== previous.version ||
            next.saveGeneration !== previous.saveGeneration) {
            this.attestationOwner = next;
            this.attestationInFlight = null;
            this.nextAttestationFetchAt = 0;
            this.clearAttestation();
            this._attestationRejection.set(null);
            this._holderRefusal.set(null);
            this.attestationFreshAt = this.savePushes;
            // A hold is one account's, never the next one's to read.
            if (previous && next.userId !== previous.userId) this.setFailure(RAID_CLAIM_PATH, null);
            // A device key belongs to the account signed in NOW (doc 62 §3).
            // Signed out keeps it: a restoring or offline session reads as no
            // user too, and dropping there would re-key every boot.
            if (next.userId !== null && next.userId !== previous?.userId) {
                void this.deviceKeys.retainOnly(next.userId);
            }
        }
        return this.attestationOwner!;
    }

    private ownsAttestation(owner: AttestationOwner): boolean {
        return !this.attestationDestroyed && this.attestationOwner === owner && owner.userId !== null &&
            owner.userId === this.auth.user()?.id && owner.version === this.auth.accountVersion &&
            owner.saveGeneration === this.db.saveGeneration;
    }

    private publishAttestation(response: SignedAttestation, payload: AttestationPayload,
        owner: AttestationOwner): SignedAttestation | null {
        if (!this.ownsAttestation(owner) || Date.parse(payload.expiresAt) <= Date.now()) return null;
        this.clearAttestation();
        this._attestation.set(response);
        this._attestationPayload.set(payload);
        this._attestationRejection.set(null);
        this._holderRefusal.set(null);
        const expire = () => {
            if (!this.ownsAttestation(owner)) { this.clearAttestation(); return; }
            const remaining = Date.parse(payload.expiresAt) - Date.now();
            if (remaining <= 0) {
                this.clearAttestation();
                this._attestationRejection.set('expired');
            } else this.attestationTimer = setTimeout(expire, Math.min(remaining, 2_147_483_647));
        };
        expire();
        return response;
    }

    private attestationInFlight: Promise<SignedAttestation | null> | null = null;

    // ─── write pacing (doc 28 §5; prod 429 loop, 2026-09-22) ───

    /** Queued mints + releases, as last observed. Drives the Register notice. */
    private readonly _pending = signal(0);
    /** Epoch ms before which no write is sent. 0 = writes are open. */
    private readonly _retryAt = signal(0);
    /** What the Register UI tells the player instead of a bare HTTP code. */
    readonly syncStatus = computed<RegistrySyncStatus>(() => ({
        pending: this._pending(),
        retryAt: this._retryAt(),
    }));

    /** Doubles per 429, reset by the next write the server accepts. */
    private writeBackoffMs: number = REGISTRY.writeBackoffMs;
    /** Epoch ms before which the attestation POST is not worth repeating. */
    private nextAttestationFetchAt = 0;

    // ─── transport ───

    /** Every register route, through its route definition (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    /**
     * Signed-in, best-effort WRITE. Unlike a read this reports what the server
     * said, because the queue's decision — keep, drop, or stop sending
     * altogether — cannot be made from `null`.
     *
     * `path` is the route `send` POSTs to. It names the call's failure line
     * (`setFailure`), so the Register page's keys are what they always were.
     */
    private async write<T>(
        path: string,
        send: PmdCallSend,
        opts: WriteOptions = {},
    ): Promise<WriteResult<T>> {
        const { pacing } = opts;
        // A 429 the server has not yet forgiven applies to every write, not
        // just the path that earned it: the bucket is per ACCOUNT. Asking
        // again inside the cooldown is what turned one refusal into a loop.
        if (Date.now() < this._retryAt()) {
            if (pacing) pacing.halted ??= 'rate-limited';
            return { data: null, halted: true };
        }
        if (pacing) {
            if (pacing.left <= 0) {
                pacing.halted ??= 'budget';
                return { data: null, halted: true };
            }
            // Space them out. The hourly bucket does not care; the edge does.
            if (pacing.spent > 0) await delay(REGISTRY.drainSpacingMs);
            pacing.left--;
            pacing.spent++;
        }
        if (!this.auth.isSignedIn()) return { data: null };
        const answer = await pmdCall(send, { timeoutMs: REGISTRY.requestTimeoutMs, session: this.auth });
        if (!answer.ok) {
            // No answer (offline, timed out), or a 2xx whose body is not
            // JSON: the register could not be heard. No status, so the
            // queue keeps the write.
            if (answer.status === null || answer.refusal === 'malformed') {
                this.setFailure(path, { key: 'story.register.sync.unavailable' });
                return { data: null };
            }
            if (answer.status === 429) {
                // Drop this path's older `http_error`: `failure()` reports the
                // first entry, and a stale code would outrank the sentence
                // that explains why nothing is being sent right now.
                this.setFailure(path, null);
                this.backOffWrites(answer.retryAfter, pacing);
                return { data: null, status: 429 };
            }
            this.setFailure(path, {
                key: 'story.register.sync.http_error',
                status: answer.status,
            });
            if (!opts.readRefusal) return { data: null, status: answer.status };
            return { data: null, status: answer.status, refusal: answer.body };
        }
        const result = answer.data as T | null;
        if (result === null) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return { data: null, status: answer.status };
        }
        // Both sides of this merge wanted something here and neither
        // replaces the other: the surfaced failure makes a 404 visible
        // instead of a silent console line, and the invalidation is what
        // stops the read cache serving a stale answer after a write.
        // Only the register's OWN reads — see REGISTRY_READ_PATHS.
        this.reads.invalidate(REGISTRY_READ_PATHS);
        this.setFailure(path, null);
        // The bucket is refilling, so forget the doubling. Not `_retryAt`:
        // a success can arrive from a path the limiter never counted.
        this.writeBackoffMs = REGISTRY.writeBackoffMs;
        return { data: result, status: answer.status };
    }

    /**
     * Park writes after a 429, honouring `Retry-After` the way the read cache
     * already does — and stop the drain in progress, because every remaining
     * write in it would be answered by the same refusal.
     */
    private backOffWrites(retryAfter: string | null, pacing?: Pacing): void {
        const now = Date.now();
        const wait = retryAfterDelayMs(retryAfter, this.writeBackoffMs, now);
        this._retryAt.update(current => Math.max(current, now + wait));
        this.writeBackoffMs = Math.min(this.writeBackoffMs * 2, REGISTRY.writeMaxBackoffMs);
        this.setFailure('rate-limit', { key: 'story.register.sync.rate_limited', status: 429 });
        if (pacing) pacing.halted = 'rate-limited';
    }

    /** Keep it, or will the server never take it? */
    private verdictFor(result: WriteResult<unknown>): WriteVerdict {
        // Nothing was sent, so nothing was learned.
        if (result.halted) return 'retry';
        const status = result.status;
        if (status === undefined || status < 400 || status >= 500) return 'retry';
        return RETRYABLE_CLIENT_STATUSES.has(status) ? 'retry' : 'drop';
    }

    // ─── registration (doc 28 §1) ───

    /**
     * File a freshly acquired Pokémon with the register.
     *
     * Never throws and never blocks the acquisition: the caller has already
     * written the roster entry. On success the entry's id is REWRITTEN to the
     * register's uuid (cast anchors follow) and the seal is set; otherwise the
     * request waits in `pendingRegistrations`.
     *
     * `onPostCredit` hears what a raid claim paid into the Post Vault (doc 100
     * §6), when this ask's own answer says. It is not called for an older
     * server, a replay (which pays nothing again), or a claim that waits.
     */
    async register(
        entry: PmdRosterEntry,
        origin: RosterOrigin,
        context: RegistrationContext = {},
        onPostCredit?: (credit: PostCredit) => void,
    ): Promise<PmdRosterEntry> {
        // The backend only mints these origins. Local recruits remain playable
        // without a seal; do not invent a generic mint or queue a known 404.
        if (!this.isMintable(origin)) return entry;
        const queued = registrationFor(entry, origin, context);
        // Nothing on its line is a species the route can mint (Klefki).
        if (!queued) return entry;
        // A direct write that the server permanently refused is queued all the
        // same: the roster entry is in hand, the register may simply be
        // mid-deploy, and the queue is what the offline promise is made of.
        // The DRAIN is where "forever" lives, so that is where a second
        // refusal retires it — see `drain()`.
        const { receipt, body, postCredit } = await this.postRegistration(queued);
        if (postCredit) onPostCredit?.(postCredit);
        if (!receipt) {
            await this.queueRegistration({ ...queued, body });
            return entry;
        }
        return (await this.applyReceipt(receipt, { origin, weekKey: context.weekKey })) ?? entry;
    }

    /**
     * Ask the register to mint one queued registration. `body` is the request
     * as it stands after the ask, which the caller persists: a quiz starter
     * may have been given its nature here, or moved on to the next one.
     *
     * A quiz starter is asked under its own nature first. When the register
     * answers that nature with ANOTHER Pokémon (`'taken'`: its row for the
     * nature is a different species, or a Pokémon already on the roster), the
     * nature is recorded as taken and the next one that suits the species is
     * asked (`starterMintNatures`), so a starter is never refused forever for
     * a row it can never have. With none left, or for a Partner whose one row
     * is another Pokémon, the write is retired.
     */
    private async postRegistration(
        queued: QueuedRegistration,
        pacing?: Pacing,
    ): Promise<{ verdict: WriteVerdict; receipt?: RegistrationReceipt; postCredit?: PostCredit; body: RegistrationRequest }> {
        let body = queued.body;
        const contextKey = `registration:${body.localId}`;
        if (body.origin === 'raid' && !body.weekKey) {
            // Older queue entries did not store the week, and the current
            // week cannot reconstruct the acquisition that made them. No
            // request is made, so this costs no drain budget either.
            this.setFailure(contextKey, { key: 'story.register.sync.missing_context' });
            return { verdict: 'skip', body };
        }
        for (;;) {
            if (body.origin === 'quiz') {
                const nature = await this.starterNature(body);
                if (!nature) {
                    this.setFailure(contextKey, { key: 'story.register.sync.already_filed' });
                    return { verdict: 'drop', body };
                }
                if (body.nature !== nature) body = { ...body, nature };
            }
            const answer = await this.mint(body, pacing);
            if (answer.verdict !== 'taken') {
                if (answer.verdict === 'ok') this.setFailure(contextKey, null);
                return { verdict: answer.verdict, receipt: answer.receipt, postCredit: answer.postCredit, body };
            }
            if (body.origin !== 'quiz' || !body.nature) {
                this.setFailure(contextKey, { key: 'story.register.sync.already_filed' });
                return { verdict: 'drop', body };
            }
            body = { ...body, takenNatures: [...(body.takenNatures ?? []), body.nature] };
            delete body.nature;
        }
    }

    /**
     * The nature a quiz starter is asked under next: its own (the queue's),
     * then the profile's (a legacy queue entry from before the nature was
     * stored is most likely the hero's), then any other that suits it.
     */
    private async starterNature(body: RegistrationRequest): Promise<string | null> {
        const profileNature = body.nature ? null : (await this.save.getProfile()).quizNature;
        return starterMintNatures(body.species, [body.nature, profileNature], body.takenNatures)[0] ?? null;
    }

    /** One mint request, and what its answer means for this registration. */
    private async mint(
        body: RegistrationRequest,
        pacing?: Pacing,
    ): Promise<{ verdict: WriteVerdict | 'taken'; receipt?: RegistrationReceipt; postCredit?: PostCredit }> {
        const { origin, species, nature, weekKey } = body;
        const path =
            origin === 'quiz'
                ? '/pmd/registry/starter'
                : origin === 'partner'
                ? '/pmd/registry/partner'
                : RAID_CLAIM_PATH;
        // A second save slot mints its own starter and partner (api-time keys
        // them apart by slot); slot 1 sends what it always sent. The queue
        // lives in the slot's own save, so the slot sending is the one that
        // queued it.
        const slot = activeSaveSlot();
        const slotField = slot === DEFAULT_SAVE_SLOT ? {} : { slot };
        // No Idempotency-Key: api-time takes none on these three routes and
        // deduplicates by the acquisition itself (nature, slot, week). The
        // queue's key stays local, naming the entry to dequeue.
        const send: PmdCallSend =
            origin === 'quiz'
                ? pmdRouteSend(this.http, pmdRegister.pmdMintStarter, { body: { nature: nature!, species, ...slotField } })
                : origin === 'partner'
                ? pmdRouteSend(this.http, pmdRegister.pmdMintPartner, { body: { species, ...slotField } })
                : pmdRouteSend(this.http, pmdRegister.pmdClaimRaid, { body: { weekKey: weekKey! } });
        const res = await this.write<unknown>(path, send, { pacing, readRefusal: origin === 'raid' });
        if (res.data === null) {
            const verdict = this.verdictFor(res);
            const hold = origin === 'raid' ? accountHoldIn(res.refusal) : null;
            if (hold) this.setFailure(path, { key: RAID_HOLD_KEYS[hold], status: res.status, held: true });
            if (verdict === 'drop') {
                this.setFailure(path, {
                    key: 'story.register.sync.refused_mint',
                    status: res.status,
                });
            }
            return { verdict };
        }
        const parsed = MintResponseSchema.safeParse(res.data);
        if (!parsed.success) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return { verdict: 'retry' };
        }
        const pokemon = parsed.data.pokemon;
        // A replay may return a previous pick or a released/transferred row.
        // Never seal a different local Pokémon or resurrect a surrendered seal.
        const answersThisOne =
            !!pokemon.id &&
            pokemon.status === 'active' &&
            ['roster', 'vault'].includes(pokemon.holder) &&
            pokemon.origin === (origin === 'quiz' ? 'starter' : origin) &&
            pokemon.species === species &&
            pokemon.dexNo === body.dexNo &&
            pokemon.shiny === body.shiny;
        // The row is already on the roster as ANOTHER Pokémon (a retake that
        // scored the hero's nature again): adopting it would put two entries
        // on one id (`adoptRegisteredId` refuses), and it is not this one's.
        const roster = await this.save.getRoster();
        const heldByAnother =
            pokemon.id !== body.localId &&
            roster.some(row => row.id === pokemon.id) &&
            roster.some(row => row.id === body.localId);
        if (answersThisOne && !heldByAnother) {
            return {
                verdict: 'ok',
                receipt: { localId: body.localId, id: pokemon.id, registeredAt: pokemon.createdAt },
                postCredit: parsed.data.alreadyMinted ? undefined : parsed.data.postCredit,
            };
        }
        // The register already holds a row for this acquisition (the nature,
        // the slot's Partner, the week) and it is some other Pokémon. Asking
        // again gets the same row every time.
        if (parsed.data.alreadyMinted) return { verdict: 'taken' };
        this.setFailure(path, { key: 'story.register.sync.invalid_response' });
        return { verdict: 'retry' };
    }

    /**
     * Ask the register to mint the Pokémon an Egg hatched into (doc 91
     * §2.1, EG-2's `POST /pmd/registry/egg`). Asked BEFORE the roster write,
     * unlike the other mints: the register rolls the coat, and the hatchling
     * shows the register's coat, never one of its own. Never queued: an Egg
     * that cannot be minted now waits as an Egg (`EggMint`).
     */
    async mintEgg(missionId: string, species: string): Promise<EggMint> {
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };
        const send = pmdRouteSend(this.http, pmdRegister.pmdMintEgg, { body: { missionId, species } });
        const res = await this.write<unknown>(EGG_MINT_PATH, send, { readRefusal: true });
        if (res.data === null) {
            // An answer the hatch reads, not a fault for the Register page.
            if (res.status === 409 || res.status === 400 || res.status === 404) this.setFailure(EGG_MINT_PATH, null);
            if (res.status === 409) return { kind: isEggRosterFullRefusal(res.refusal) ? 'roster-full' : 'not-yet' };
            if (res.status === 400 || res.status === 404) return { kind: 'refused' };
            return { kind: 'unreachable' };
        }
        const parsed = MintResponseSchema.safeParse(res.data);
        const pokemon = parsed.success ? parsed.data.pokemon : null;
        // A row that is not this Egg's hatchling (another origin or species, a
        // released or traded one) is an answer this client cannot act on.
        if (
            !pokemon?.id ||
            pokemon.origin !== 'egg' ||
            pokemon.species !== species ||
            pokemon.status !== 'active' ||
            !['roster', 'vault'].includes(pokemon.holder)
        ) {
            this.setFailure(EGG_MINT_PATH, { key: 'story.register.sync.invalid_response' });
            return { kind: 'unreachable' };
        }
        return { kind: 'minted', pokemon };
    }

    /**
     * The unlock audit's row for a register mint the caller wrote to the
     * roster itself (an Egg's hatchling, `mintEgg`), as `applyReceipt`
     * records one for the queued mints.
     */
    async recordMinted(id: string): Promise<void> {
        const snapshot = await this.unlockLedger.snapshot(await this.save.getProfile());
        await this.unlockLedger.record('register-mint', id, snapshot);
    }

    // ─── a gender the player changes (doc 111 §4) ───

    /**
     * Ask the register to give one of its Pokémon the gender named. Asked
     * BEFORE anything is written here, and never queued: the item is spent
     * only on a `changed`. Its failures are the player's answer, no sync
     * trouble for the Register page.
     */
    async changeGender(id: string, gender: 'M' | 'F'): Promise<GenderChange> {
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };
        const path = `/pmd/registry/${encodeURIComponent(id)}/gender`;
        const res = await this.write<unknown>(
            path,
            pmdRouteSend(this.http, changeGenderRoute, { params: { id }, body: { gender } }),
            { readRefusal: true },
        );
        this.setFailure(path, null);
        if (res.data === null) {
            const { status } = res;
            if (status === 401) return { kind: 'signed-out' };
            if (status === undefined || status === 408 || status === 429 || status < 400 || status >= 500) return { kind: 'unreachable' };
            return { kind: 'refused', why: genderChangeRefusal(res.refusal) };
        }
        const parsed = ChangeGenderAnswerSchema.safeParse(res.data);
        const row = parsed.success ? parsed.data.pokemon : null;
        return row?.id === id && row.gender === gender ? { kind: 'changed' } : { kind: 'unreachable' };
    }

    /** The roster ids whose registration is on its way (`idsWaitingToRegister`). */
    async waitingToRegister(): Promise<ReadonlySet<string>> {
        return idsWaitingToRegister(await this.save.getTownRecords());
    }

    private isMintable(origin: RosterOrigin): boolean {
        return origin === 'quiz' || origin === 'partner' || origin === 'raid';
    }

    /** Adopt the register's uuid + seal. Null when the entry has since gone. */
    private async applyReceipt(
        receipt: RegistrationReceipt,
        context: { origin: RosterOrigin; weekKey?: string } | null = null,
        expect?: (current: PmdRosterEntry) => boolean,
    ): Promise<PmdRosterEntry | null> {
        const entry = await this.save.adoptRegisteredId(
            receipt.localId,
            receipt.id,
            receipt.registeredAt || new Date().toISOString(),
            expect,
        );
        // The seal itself is an unlock (owner 2026-09-21), and one of the two
        // the server can check HARD: it minted the row, so a ledger entry
        // naming a uuid this account does not hold is not a judgement call.
        // Recorded on the receipt rather than on the request, because a mint
        // that never reached the server never unlocked anything.
        if (entry && context) {
            const profile = await this.save.getProfile();
            // No `prizeSource` here: a mint has no floor rule. The server
            // checks these against `pmd_registered_pokemon` directly, which is
            // a harder check than any snapshot field could be — it minted the
            // row, so a uuid this account does not hold is not a judgement call.
            const snapshot = await this.unlockLedger.snapshot(profile);
            await this.unlockLedger.record('register-mint', receipt.id, snapshot);
            // A raid claim is its own fact with its own server table: the week
            // outlives the Pokémon (`pmd_raid_claim` exists precisely so
            // releasing the legendary does not free the week up again), so it
            // gets its own row rather than being inferred from the mint's.
            if (context.origin === 'raid' && context.weekKey) {
                await this.unlockLedger.record('raid-claim', context.weekKey, snapshot);
            }
        }
        return entry;
    }

    private async queueRegistration(queued: QueuedRegistration): Promise<void> {
        this._pending.set(
            await this.save.mutateTownRecords(records => {
                const pendingRegistrations = enqueue(records.pendingRegistrations, queued);
                return {
                    patch: { pendingRegistrations },
                    result: pendingCount({ ...records, pendingRegistrations }),
                };
            }),
        );
    }

    // ─── wild recruits: the acquisition protocol (doc 28 §3.1) ───

    /**
     * Open an acquisition run (§3.1.5 call 1): the `runKey` every slot of
     * this run is asked under. Never throws and never blocks play — any
     * answer but a grant is a run whose recruits are local, as today.
     *
     * `requestKey` is the Idempotency-Key. Mint it ONCE per run instance
     * (`newIdempotencyKey()`) and send the same one on every retry, so a
     * retry through a dropped response returns the run the server already
     * opened instead of opening a second one.
     *
     * `loadout` is the bag the run carried in (#6247, `runItemRows`): it
     * rides this request, the one a dungeon entry already makes, so a bag in
     * no uploaded save once the run starts is on the server all the same.
     * The save slot goes with it (absent is slot 1), so api-time compares it
     * with the right save. Neither can refuse or slow the grant: the server
     * checks the loadout after the grant is written, and reports a mismatch
     * only. Neither is in the request's idempotency hash, so a retry is the
     * same entry whatever it carries.
     *
     * `numberKey` is the run's number (§3.1.4), when it has one: its own, its
     * party's, or the one it was parked with.
     *
     * `entryKind` (job 9023) is which way in; absent is an expedition, the
     * only kind that takes wild recruits. Any other kind (a story descent, the
     * Pit, a raid, a dojo bout) opens a LOADOUT-ONLY run, asked only to carry
     * its bag to the server: `dungeonId` is then the activity's id
     * (`savedRunIdFor`), which need not be in the catalog, and its grant opens
     * no recruit slots. Sent only for those kinds, so an expedition's request
     * is the one it always was.
     */
    async requestRunGrant(ask: RunGrantRequest): Promise<AcquisitionAnswer<AcquisitionRunGrant>> {
        const expedition = (ask.entryKind ?? 'expedition') === 'expedition';
        // The catalog is the server's too: a dungeon outside it is refused
        // there, so asking would spend a request on a known answer. Only an
        // expedition's: a loadout-only run is never refused for its id.
        if (expedition && !acquisitionDungeon(ask.dungeonId)) {
            return { ok: false, reason: 'ineligible', code: ACQUISITION_ERRORS.dungeonUnknown };
        }
        const res = await this.acquisitionWrite(`${ACQUISITION_PATH}/runs`, pmdRouteSend(
            this.http,
            pmdRegister.pmdOpenAcquisitionRun,
            {
                body: {
                    protocolVersion: ACQUISITION_PROTOCOL_VERSION,
                    ...this.runBody(ask),
                    ...(ask.loadout ? { loadout: ask.loadout } : {}),
                },
            },
            { headers: { 'Idempotency-Key': ask.requestKey } },
        ));
        if ('miss' in res) return res.miss;
        const parsed = AcquisitionRunGrantSchema.safeParse(res.data);
        // A loadout-only run's catalog version is not checked by the server,
        // and its grant names no recruit floor, so neither is it here.
        if (
            !parsed.success ||
            parsed.data.dungeonId !== ask.dungeonId ||
            (expedition && parsed.data.catalogVersion !== ACQUISITION_CATALOG_VERSION)
        ) {
            return { ok: false, reason: 'invalid', code: null };
        }
        return { ok: true, grant: parsed.data };
    }

    /**
     * What opens `ask`'s run, less its bag: the same words however often and
     * however late it is asked, as its Idempotency-Key wants.
     */
    runBody(ask: RunGrantRequest): WaitingRunBody {
        const slot = activeSaveSlot();
        return {
            catalogVersion: ACQUISITION_CATALOG_VERSION,
            dungeonId: ask.dungeonId,
            ...(ask.partyRunId && ask.partyRunId.length <= 64 ? { partyRunId: ask.partyRunId } : {}),
            ...(slot === DEFAULT_SAVE_SLOT ? {} : { saveSlot: slot }),
            ...((ask.entryKind ?? 'expedition') === 'expedition' ? {} : { entryKind: ask.entryKind }),
            ...(ask.numberKey ? { numberKey: ask.numberKey } : {}),
            ...(ask.pitDay === undefined ? {} : { pitDay: ask.pitDay }),
            ...(ask.pitRule === undefined ? {} : { pitRule: ask.pitRule }),
        };
    }

    /**
     * Open a run that receipts wait for (§3.1.16), perhaps long after it
     * ended, as it was first asked. `later`: the register answered, and may
     * take it another time. `never`: it will not. `unheard`: no answer.
     */
    async openWaitingRun(body: WaitingRunBody, requestKey: string): Promise<{ runKey: string } | 'later' | 'never' | 'unheard'> {
        const res = await this.receiptWrite(`${ACQUISITION_PATH}/runs`, pmdRouteSend(
            this.http,
            pmdRegister.pmdOpenAcquisitionRun,
            { body: { protocolVersion: ACQUISITION_PROTOCOL_VERSION, ...body } },
            { headers: { 'Idempotency-Key': requestKey } },
        ));
        if (res === 'unheard') return res;
        if (res.data !== null) {
            const parsed = AcquisitionRunGrantSchema.safeParse(res.data);
            return parsed.success && parsed.data.dungeonId === body.dungeonId ? { runKey: parsed.data.runKey } : 'later';
        }
        const code = parseAcquisitionCode(res.refusal);
        // A new day has room again, and a register behind this build catches up
        const passing = code === ACQUISITION_ERRORS.runDayCap ||
            (code === ACQUISITION_ERRORS.catalogMismatch && isCatalogPending(res.refusal));
        return passing || this.verdictFor(res) === 'retry' ? 'later' : 'never';
    }

    /** Ask for the receipts of `items` (§3.1.16), at most a request's worth; one answer each. `refused`: this server takes no such request. */
    async requestReceipts(items: ReceiptRequestItem[]): Promise<ReceiptResult[] | 'refused' | 'later' | 'unheard'> {
        const res = await this.receiptWrite(`${ACQUISITION_PATH}/receipts`, pmdRouteSend(
            this.http,
            pmdRegister.pmdRequestReceipts,
            { body: { protocolVersion: ACQUISITION_PROTOCOL_VERSION, items } },
        ));
        if (res === 'unheard') return res;
        if (res.status === 400) return 'refused';
        const parsed = RequestReceiptsResponseSchema.safeParse(res.data);
        return parsed.success ? parsed.data.results : 'later';
    }

    /**
     * One page of the account's open receipts, newest first, and the places
     * left today (§3.1.17). Never from a cache: a receipt or a place may be
     * a moment old.
     */
    async listReceipts(cursor?: string): Promise<ReceiptPage | 'unheard'> {
        const answer = await pmdRoute(
            pmdRegister.pmdListReceipts,
            { query: { limit: String(PAGE_LIMIT_MAX), ...(cursor ? { cursor } : {}) } },
            { http: this.http, schema: ReceiptPageSchema, timeoutMs: REGISTRY.requestTimeoutMs, session: this.auth },
        );
        return answer.ok ? answer.data : 'unheard';
    }

    /** Register the receipts of `receiptKeys`, at most a request's worth. `held`: this account may not register now. */
    async registerReceipts(receiptKeys: string[]): Promise<RegisterReceiptsResponse | { held: AccountHold } | 'later' | 'unheard'> {
        const res = await this.receiptWrite(`${ACQUISITION_PATH}/register`, pmdRouteSend(
            this.http,
            pmdRegister.pmdRegisterReceipts,
            { body: { protocolVersion: ACQUISITION_PROTOCOL_VERSION, receiptKeys } },
        ));
        if (res === 'unheard') return res;
        const held = accountHoldIn(res.refusal);
        if (held) return { held };
        const parsed = RegisterReceiptsResponseSchema.safeParse(res.data);
        return parsed.success ? parsed.data : 'later';
    }

    /**
     * The register made `pokemon` for this receipt: its Pokémon takes the
     * register's id and the seal. True when it wears it now, also when an
     * earlier page had already given it.
     */
    async sealRegistered(receipt: RecruitReceipt, pokemon: RegisteredPokemon): Promise<boolean> {
        if (!pokemon.id || !rowRegistersReceipt(pokemon, receipt)) return false;
        const sealed = await this.applyReceipt(
            { localId: receipt.entryId, id: pokemon.id, registeredAt: pokemon.createdAt },
            { origin: 'wild' },
            current => current.registered !== true && receiptFitsEntry(receipt, current),
        );
        return sealed !== null || (await this.save.getRoster()).some(entry => entry.id === pokemon.id && entry.registered === true);
    }

    /** A write nobody waits for: its failures are no sync trouble on the Register page. */
    private async receiptWrite(path: string, send: PmdCallSend): Promise<WriteResult<unknown> | 'unheard'> {
        const res = await this.write<unknown>(path, send, { readRefusal: true });
        this.setFailure(path, null);
        return res.halted || res.status === undefined || res.status === 429 ? 'unheard' : res;
    }

    /**
     * Ask for a fresh run's number (§3.1.4), before its first floor: the key
     * its members open their runs with, and the coat number the run's coats
     * roll from. Waits at most `waitMs`, and an answer that lands later is
     * dropped: the run starts without a number, and may ask again on its way
     * (`requestLateRunNumber`). In place of a number it says why there is
     * none. Never throws.
     *
     * `layoutSeed` is the run's (`DungeonRunService.runSeed`), signed or not:
     * the floors read the same 32 bits either way. A dungeon the register
     * takes no recruits from asks nothing, as `requestRunGrant` does not.
     */
    async requestRunNumber(
        ask: { dungeonId: string; layoutSeed: number },
        waitMs: number = BALANCE.runNumberWaitMs,
    ): Promise<RunNumber | NoRunNumber> {
        return within(this.askRunNumber(ask), waitMs, 'no-answer');
    }

    /**
     * The same for a run already under way that has none: a number for its
     * floors from `fromFloor` on, the one after the floor it is asked on.
     * Nothing waits for it. Each call that is answered costs one of the day's
     * numbers, so ask at most once a floor.
     */
    async requestLateRunNumber(
        ask: { dungeonId: string; layoutSeed: number; fromFloor: number },
    ): Promise<RunNumber | NoRunNumber> {
        return this.askRunNumber(ask);
    }

    private async askRunNumber(
        { dungeonId, layoutSeed, fromFloor }: { dungeonId: string; layoutSeed: number; fromFloor?: number },
    ): Promise<RunNumber | NoRunNumber> {
        if (!this.auth.isSignedIn()) return 'signed-out';
        if (dungeonId !== PIT_ID && !acquisitionDungeon(dungeonId)) return 'refused';
        const res = await this.acquisitionWrite(`${ACQUISITION_PATH}/numbers`, pmdRouteSend(
            this.http,
            lateRunNumberRoute,
            {
                body: {
                    protocolVersion: ACQUISITION_PROTOCOL_VERSION,
                    dungeonId,
                    layoutSeed: layoutSeed >>> 0,
                    ...(fromFloor === undefined ? {} : { fromFloor }),
                },
            },
            { headers: { 'Idempotency-Key': newIdempotencyKey() } },
        ));
        if ('miss' in res) return this.noNumberWhy(res.miss);
        const parsed = LateRunNumberSchema.safeParse(res.data);
        if (!parsed.success || parsed.data.dungeonId !== dungeonId) return 'refused';
        // A server from before the field names no floor, and its number is as good
        return (parsed.data.fromFloor ?? fromFloor) === fromFloor ? parsed.data : 'refused';
    }

    private noNumberWhy(miss: AcquisitionAnswer<never>): NoRunNumber {
        if (miss.ok || miss.reason === 'signed-out') return 'signed-out';
        if (miss.reason === 'refused') return miss.code === ACQUISITION_ERRORS.runDayCap ? 'day-cap' : 'refused';
        // Asked to slow down, the register did answer
        return Date.now() < this._retryAt() ? 'busy' : 'no-answer';
    }

    /**
     * Ask for a recruit slot (§3.1.9 step 4), after the roll succeeded, the
     * roster cap check passed and the player ACCEPTED the offer: a refused
     * offer asks nothing, so it spends no slot (#6029). Waits at most
     * `waitMs`; a grant that lands later is dropped, and so is one that does
     * not answer the question asked (`grantAnswersAsk`). Either way the
     * recruit joins as the local one, and the server keeps counting the
     * abandoned slot.
     *
     * Nothing about the recruit is sent but its species and floor; no roster
     * entry is named, because none exists yet. `requestKey` is minted once
     * per offer.
     */
    async requestSlot(
        ask: { run: AcquisitionRunGrant; floor: number; species: string; requestKey: string },
        waitMs: number = BALANCE.acquisitionSlotWaitMs,
    ): Promise<AcquisitionAnswer<AcquisitionSlotGrant>> {
        const eligibility = acquisitionEligibility({
            catalogVersion: ask.run.catalogVersion,
            dungeonId: ask.run.dungeonId,
            floor: ask.floor,
            species: ask.species,
        });
        if (!eligibility.eligible) return { ok: false, reason: 'ineligible', code: eligibility.code };
        const path = `${ACQUISITION_PATH}/runs/${encodeURIComponent(ask.run.runKey)}/slots`;
        const answer = this.acquisitionWrite(path, pmdRouteSend(
            this.http,
            pmdRegister.pmdReserveAcquisitionSlot,
            {
                params: { runKey: ask.run.runKey },
                body: {
                    protocolVersion: ACQUISITION_PROTOCOL_VERSION,
                    catalogVersion: ACQUISITION_CATALOG_VERSION,
                    floor: ask.floor,
                    species: ask.species,
                },
            },
            { headers: { 'Idempotency-Key': ask.requestKey } },
        )).then((res): AcquisitionAnswer<AcquisitionSlotGrant> => {
            if ('miss' in res) return res.miss;
            const parsed = AcquisitionSlotGrantSchema.safeParse(res.data);
            const asked = {
                runKey: ask.run.runKey,
                floor: ask.floor,
                species: ask.species,
                dexNo: eligibility.dexNo,
                gender: eligibility.gender,
            };
            return parsed.success && grantAnswersAsk(parsed.data, asked)
                ? { ok: true, grant: parsed.data }
                : { ok: false, reason: 'invalid', code: null };
        });
        return within(answer, waitMs, { ok: false, reason: 'timeout', code: null });
    }

    /**
     * The player said yes to a granted offer (§3.1.9 steps 6 and 7), in the
     * order that fails closed:
     *
     * 1. the redemption is queued, under its queue key, BEFORE anything
     *    else — a crash after this leaves a queue entry with no roster entry,
     *    which the drain retires unposted;
     * 2. the roster entry is written FROM the grant: under `acquisitionKey`,
     *    with the granted species, coat and gender, and `origin: 'wild'`;
     * 3. the redemption is sent, and a receipt seals the entry in place.
     *
     * The recruit is on the roster whatever step 3 says. Offline, it waits in
     * the queue for up to `redeemBy` (§3.1.7); refused or expired, it stays
     * caught and unsealed, still the species, coat and gender it was granted.
     * Accepting the same grant twice queues and writes it once.
     */
    async acceptGrant(
        grant: AcquisitionSlotGrant,
        /**
         * `spotSeed`: the wild Spinda's spot seed it was seen with (doc 94 §7),
         * kept on the roster entry; `addToRoster` ignores it for any other
         * species, and rolls one for a Spinda without it.
         *
         * `replaces`: the recruit is already on the roster under this local
         * id and takes the granted identity (`takeGrantedIdentity`).
         */
        recruit: { level: number; moves?: string[]; toStorage?: boolean; spotSeed?: number; replaces?: string },
    ): Promise<{ entry: PmdRosterEntry; seal: RedemptionOutcome }> {
        const fresh: QueuedAcquisition = {
            idempotencyKey: newIdempotencyKey(),
            queuedAt: new Date().toISOString(),
            body: grant,
            ...(recruit.replaces ? { replaces: recruit.replaces } : {}),
        };
        const { queued, count } = await this.save.mutateTownRecords(records => {
            const current = records.pendingAcquisitions ?? [];
            const already = current.find(q => q.body.slotKey === grant.slotKey);
            const pendingAcquisitions = already ? current : enqueue(current, fresh);
            return {
                patch: already ? {} : { pendingAcquisitions },
                result: {
                    queued: already ?? fresh,
                    count: pendingCount({ ...records, pendingAcquisitions }),
                },
            };
        });
        this._pending.set(count);
        const replaced = recruit.replaces ? await this.save.takeGrantedIdentity(recruit.replaces, grant) : null;
        if (recruit.replaces && !replaced) {
            // Set free while the grant was on its way: there is nobody to seal
            await this.settleAcquisitions([queued.idempotencyKey]);
            throw new Error('The recruit left the roster before its grant came');
        }
        const written = replaced ?? await this.save.addToRoster(grant.species, recruit.level, {
            id: grant.acquisitionKey,
            acquisitionKey: grant.acquisitionKey,
            shiny: grant.shiny,
            gender: grant.gender,
            origin: 'wild',
            ...(recruit.moves ? { moves: recruit.moves } : {}),
            ...(recruit.toStorage ? { toStorage: true } : {}),
            ...(recruit.spotSeed !== undefined ? { spotSeed: recruit.spotSeed } : {}),
        });
        // The same gate the drain uses: only the grant's own entry is sent.
        const { verdict, sealed } =
            (await this.redeemable(queued)) === 'send'
                ? await this.redeem(queued)
                : { verdict: 'drop' as const, sealed: undefined };
        const settled = verdict === 'ok' || verdict === 'drop';
        if (settled) await this.settleAcquisitions([queued.idempotencyKey]);
        const entry = sealed ?? written;
        return {
            entry,
            seal: entry.registered === true ? 'sealed' : settled ? 'unsealed' : 'pending',
        };
    }

    /**
     * Finish what a closed page left half done: a Pokémon that was kept and
     * not yet written (`KeptRecruitsStore`), and a recruit whose granted
     * entry is on the roster beside the local one it replaces. Asks no
     * server, so it holds offline and signed out, and it runs before a town
     * or a floor can show both.
     */
    async settleReplacedRecruits(): Promise<void> {
        await this.kept.settle();
        const swaps = ((await this.save.getTownRecords()).pendingAcquisitions ?? []).filter(queued => queued.replaces);
        if (swaps.length === 0) return;
        const held = new Set((await this.save.getRoster()).map(entry => entry.id));
        for (const { replaces, body } of swaps) {
            if (replaces && held.has(replaces) && held.has(body.acquisitionKey)) await this.save.takeGrantedIdentity(replaces, body);
        }
    }

    /** One drain step for a queued redemption: send it, or retire it for free. */
    private async redeemQueued(queued: QueuedAcquisition, pacing: Pacing): Promise<WriteVerdict> {
        const ready = await this.redeemable(queued);
        if (ready !== 'send') return ready;
        if (pacing.halted) return 'retry';
        return (await this.redeem(queued, pacing)).verdict;
    }

    /**
     * May this queued redemption be sent at all? Only while its body is still
     * a well-formed grant, `redeemBy` is not a day gone by the server's
     * clock, and the roster still holds the grant's own entry, unsealed and
     * unchanged (`grantMatchesEntry`). Anything else is retired WITHOUT a
     * request (`drop`): the drain never asks the register about a Pokémon
     * that is not the one the grant was accepted as.
     */
    private async redeemable(queued: QueuedAcquisition): Promise<'send' | 'drop'> {
        const parsed = AcquisitionSlotGrantSchema.safeParse(queued.body);
        if (!parsed.success || redemptionExpired(queued, this.clock.now())) return 'drop';
        const entry = (await this.save.getRoster()).find(row => row.id === parsed.data.acquisitionKey);
        if (!entry || entry.registered === true || !this.isStillGranted(parsed.data, entry)) return 'drop';
        return 'send';
    }

    /**
     * Redeem one grant (§3.1.5 call 3) and bind the receipt. The body is the
     * two keys and the protocol version, never a Pokémon. The binding asks
     * `grantMatchesEntry` again at the moment of the seal, so an entry that
     * changed while the request was out is left unsealed rather than sealed
     * as something it no longer is.
     */
    private async redeem(
        queued: QueuedAcquisition,
        pacing?: Pacing,
    ): Promise<{ verdict: WriteVerdict; sealed?: PmdRosterEntry }> {
        const grant = queued.body;
        const path = `${ACQUISITION_PATH}/redeem`;
        // Keys only, and no Idempotency-Key: api-time declares none here,
        // the two keys are its own. The queue's key stays local.
        const res = await this.write<unknown>(
            path,
            pmdRouteSend(this.http, pmdRegister.pmdRedeemAcquisition, {
                body: {
                    protocolVersion: ACQUISITION_PROTOCOL_VERSION,
                    slotKey: grant.slotKey,
                    acquisitionKey: grant.acquisitionKey,
                },
            }),
            { readRefusal: true, pacing },
        );
        if (res.data === null) {
            const code = parseAcquisitionCode(res.refusal);
            // A full register keeps the grant redeemable until `redeemBy`
            // (§3.1.5), so a set-free can still make room for it.
            if (code === ACQUISITION_ERRORS.rosterCap) {
                this.setFailure(path, { key: acquisitionRefusalKey(code), status: res.status });
                return { verdict: 'retry' };
            }
            const verdict = this.verdictFor(res);
            // Every other refusal is final, the keyed ones above all
            // (`grant-unknown`, `grant-expired`, `protocol-unsupported`): the
            // recruit stays caught and unsealed, and the queue lets it go.
            if (verdict === 'drop') {
                this.setFailure(path, { key: acquisitionRefusalKey(code), status: res.status });
            }
            return { verdict };
        }
        const parsed = RedeemAcquisitionResponseSchema.safeParse(res.data);
        if (!parsed.success || !receiptMatchesGrant(parsed.data.pokemon, grant)) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return { verdict: 'retry' };
        }
        const sealed = await this.applyReceipt(
            {
                localId: grant.acquisitionKey,
                id: grant.acquisitionKey,
                registeredAt: parsed.data.pokemon.createdAt,
            },
            { origin: 'wild' },
            current => current.registered !== true && this.isStillGranted(grant, current),
        );
        return { verdict: 'ok', ...(sealed ? { sealed } : {}) };
    }

    /** `grantMatchesEntry`; with receipts on, also one that has evolved since it joined. */
    private isStillGranted(grant: AcquisitionSlotGrant, entry: PmdRosterEntry): boolean {
        return grantMatchesEntry(grant, entry, BALANCE.recruitReceipts);
    }

    /** Dequeue settled redemptions by key, from the queue as it is now. */
    private async settleAcquisitions(keys: readonly string[]): Promise<void> {
        this._pending.set(
            await this.save.mutateTownRecords(records => {
                const pendingAcquisitions = dequeueAll(records.pendingAcquisitions ?? [], keys);
                return {
                    patch: { pendingAcquisitions },
                    result: pendingCount({ ...records, pendingAcquisitions }),
                };
            }),
        );
    }

    /**
     * A run or slot ask, signed in and spoken for. Its failures are answers to
     * the caller, not register sync trouble, so the path's failure line is
     * cleared again: a day cap reached in a dungeon is not "Guild Register
     * could not sync" on the Register page.
     *
     * A catalog mismatch is also handed to `AcquisitionCatalogMismatchService`
     * with the catalog the server named (#7062): it reports the pair once per
     * device and takes the stale-build reload path, without holding up the
     * answer.
     */
    private async acquisitionWrite(
        path: string,
        send: PmdCallSend,
    ): Promise<{ data: unknown } | { miss: AcquisitionAnswer<never> }> {
        if (!this.auth.isSignedIn()) {
            return { miss: { ok: false, reason: 'signed-out', code: null } };
        }
        const res = await this.write<unknown>(path, send, { readRefusal: true });
        this.setFailure(path, null);
        if (res.data !== null) return { data: res.data };
        const answered = res.status !== undefined && !res.halted && res.status < 500 && res.status !== 429;
        if (!answered) return { miss: { ok: false, reason: 'offline', code: null } };
        const code = parseAcquisitionCode(res.refusal);
        if (code === ACQUISITION_ERRORS.catalogMismatch) {
            void this.catalogMismatch.noticed(parseAcquisitionCatalogVersion(res.refusal));
        }
        return { miss: { ok: false, reason: 'refused', code } };
    }

    // ─── release (doc 28 §4 "Set free") ───

    /**
     * Surrender the seals of released Pokémon. Unregistered ones never post —
     * the register has nothing to release — so the caller can pass the whole
     * freed batch and let this sort it out.
     *
     * Resolves once the batch is STORED, before the first request: the
     * Pokémon are already off the roster, so an id lost with a closed tab
     * would be a row nobody ever releases, still counting toward the server's
     * cap. Sending carries on in the background.
     */
    async release(freed: readonly PmdRosterEntry[]): Promise<void> {
        const ids = freed.filter(e => e.registered === true).map(e => e.id);
        if (ids.length === 0) return;
        const queued: QueuedRelease = {
            idempotencyKey: newIdempotencyKey(),
            queuedAt: new Date().toISOString(),
            body: { ids },
        };
        this._pending.set(
            await this.save.mutateTownRecords(records => {
                const pendingReleases = enqueue(records.pendingReleases, queued);
                return {
                    patch: { pendingReleases },
                    result: pendingCount({ ...records, pendingReleases }),
                };
            }),
        );
        // A pass in progress may have read the queue for the last time just
        // before this batch joined it, so one more follows it.
        const sending = this.releasesInFlight
            ? this.releasesInFlight.catch(() => undefined).then(() => this.sendReleases())
            : this.sendReleases();
        void sending.catch(this.crashReports.reportRejection('registry/release'));
    }

    /**
     * Send the queued releases, one pass at a time. The background send of
     * `release()` and `syncPending()` both come through here, and whoever arrives
     * second joins the pass in progress, so no id is ever out twice at once.
     *
     * `alreadySent` is how many writes the caller has just made, so the first
     * release keeps its distance from them.
     */
    private sendReleases(alreadySent = 0): Promise<void> {
        // Never from the story browser's dev slot (see `syncPending`).
        if (this.storyDev.active()) return Promise.resolve();
        this.releasesInFlight ??= this.releasePass(alreadySent).finally(() => {
            this.releasesInFlight = null;
        });
        return this.releasesInFlight;
    }

    /**
     * One pass over `pendingReleases`, on its own budget
     * (`REGISTRY.drainReleaseBudget`).
     *
     * The queue is read again before every request and each settled id leaves
     * it at once, so a pass cut short anywhere keeps exactly the ids still to
     * send. The pass ends when nothing is left, on a halt (budget, 429), when
     * the register cannot be heard, or when the account or save it began for
     * is no longer the current one: another account's 404 must not retire an
     * id this account still owes.
     *
     * An id answered with an error a later try may fix stays queued and the
     * pass goes on past it, so one bad row cannot hold up the rest.
     * `REGISTRY.releaseMissLimit` such answers in a row is an outage.
     */
    private async releasePass(alreadySent: number): Promise<void> {
        const account = this.auth.accountVersion;
        const generation = this.db.saveGeneration;
        const current = () =>
            this.auth.isSignedIn() &&
            this.auth.accountVersion === account &&
            this.db.saveGeneration === generation &&
            !this.storyDev.active();
        if (!current()) return;
        const pacing: Pacing = {
            left: REGISTRY.drainReleaseBudget,
            spent: alreadySent,
            halted: null,
        };
        /** Ids this pass has asked about: one request each, whatever came of it. */
        const asked = new Set<string>();
        let misses = 0;
        let refused = false;
        while (current()) {
            const id = nextRelease((await this.save.getTownRecords()).pendingReleases, asked);
            if (id === null || !current()) break;
            asked.add(id);
            const { verdict, path, status } = await this.postRelease(id, pacing);
            if (!current()) break;
            if (verdict === 'ok' || verdict === 'drop') {
                misses = 0;
                await this.settleRelease(id);
                if (verdict === 'drop') {
                    // One line for the pass, in place of the raw `http_error`
                    // each refused id left: `failure()` shows the FIRST entry,
                    // so a bare "HTTP 404" would win over the sentence that
                    // explains what happened to the queue.
                    this.setFailure(path, refused ? null : { key: 'story.register.sync.refused_release', status });
                    refused = true;
                }
                continue;
            }
            // Nothing sent, or nothing heard back: no later id fares better.
            if (pacing.halted || status === undefined) break;
            if (++misses >= REGISTRY.releaseMissLimit) break;
        }
        // Once per pass, not per id: the count is read out by a live region.
        await this.refreshSyncStatus();
    }

    /**
     * Ask the register to release one row. Idempotent by row id, so replaying
     * one whose answer was lost is safe, and it takes no Idempotency-Key: the
     * queue's stays local.
     */
    private async postRelease(
        id: string,
        pacing: Pacing,
    ): Promise<{ verdict: WriteVerdict; path: string; status?: number }> {
        const path = `/pmd/registry/${encodeURIComponent(id)}/release`;
        const res = await this.write<unknown>(
            path,
            pmdRouteSend(this.http, pmdRegister.pmdReleasePokemon, { params: { id } }),
            { pacing },
        );
        const status = res.status;
        if (res.data === null) return { verdict: this.verdictFor(res), path, status };
        const parsed = ReleaseResponseSchema.safeParse(res.data);
        if (
            !parsed.success ||
            parsed.data.pokemon.id !== id ||
            parsed.data.pokemon.status !== 'released'
        ) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return { verdict: 'retry', path, status };
        }
        return { verdict: 'ok', path, status };
    }

    /** Take one settled id out of the stored queue, as the queue is now. */
    private async settleRelease(id: string): Promise<void> {
        await this.save.mutateTownRecords(records => ({
            patch: { pendingReleases: settleRelease(records.pendingReleases, id) },
            result: undefined,
        }));
    }

    // ─── queue drain ───

    /**
     * Replay everything the register hasn't heard yet. Called on a successful
     * sync (hub entry, sign-in). Safe to call at any time: signed out or
     * offline pending writes remain queued. Replays use the server's
     * acquisition/row identity; unsupported legacy writes never hit HTTP.
     */
    async syncPending(): Promise<void> {
        // Never from the story browser's dev slot: its roster is a throwaway.
        if (this.storyDev.active()) return;
        this.syncInFlight ??= this.drain().finally(() => {
            this.syncInFlight = null;
        });
        // Releases come after the mints and outside their guard: a long
        // release queue takes a while, and a mint queued meanwhile must not
        // wait for it. They already name server ids, so an unrelated pending
        // mint cannot prevent their release.
        await this.sendReleases(await this.syncInFlight);
    }

    /** Read the queue lengths back into the Register notice. */
    async refreshSyncStatus(): Promise<void> {
        this._pending.set(pendingCount(await this.save.getTownRecords()));
    }

    /**
     * One pass over the queued mints and redemptions, BUDGETED. Answers how
     * many writes it sent.
     *
     * Three rules, and the loop shape below is all three of them:
     *
     * 1. A drain spends at most `REGISTRY.drainWriteBudget` HTTP writes on
     *    mints and redemptions, spaced. The server's bucket is 30/hour per
     *    account; this used to fire the entire queue on every hub entry.
     *    Releases have a bucket ten times that, and so their own budget
     *    (`sendReleases`).
     * 2. A 429 STOPS the pass and parks every write until `Retry-After`.
     *    Carrying on would earn the same answer for each remaining item and
     *    push the cooldown further out.
     * 3. Every item is settled or explicitly kept — never silently retried
     *    forever. `ok`/`drop` dequeue, `retry`/`skip` keep, and a halted pass
     *    keeps the untouched remainder for the next one.
     *
     * Work that costs no request (retiring a legacy generic mint) still
     * happens after a halt: it is free, and it shortens the next pass.
     */
    private async drain(): Promise<number> {
        await this.settleReplacedRecruits();
        if (!this.auth.isSignedIn()) return 0;
        await this.fileOwedMints();
        const records = await this.save.getTownRecords();
        this._pending.set(pendingCount(records));

        const pacing: Pacing = {
            left: REGISTRY.drainWriteBudget,
            spent: 0,
            // Already parked by an earlier 429: walking back into the hub is
            // not new information, so do not ask again to find that out.
            halted: Date.now() < this._retryAt() ? 'rate-limited' : null,
        };

        /** Registrations this pass finished with — confirmed OR retired. */
        const settledMints: string[] = [];
        /** Registrations kept, whose request changed (a starter's nature). */
        const revisedMints = new Map<string, RegistrationRequest>();
        /** Redemptions this pass finished with — sealed, refused OR retired. */
        const settledAcquisitions: string[] = [];
        for (const queued of records.pendingRegistrations) {
            if (!this.isMintable(queued.body.origin)) {
                // Retire old generic mint requests for ordinary local
                // recruits. Free — no request, so a halt does not skip it.
                settledMints.push(queued.idempotencyKey);
                continue;
            }
            // `continue`, not `break`: the retirements above are still
            // worth collecting from the rest of the queue.
            if (pacing.halted) continue;
            const { verdict, receipt, body } = await this.postRegistration(queued, pacing);
            if (body !== queued.body) revisedMints.set(queued.idempotencyKey, body);
            if (verdict === 'ok' && receipt) {
                await this.applyReceipt(receipt, {
                    origin: queued.body.origin,
                    weekKey: queued.body.weekKey,
                });
            }
            // A mint the server will never accept stops being asked about;
            // the Pokémon stays on the roster, playable, just unsealed.
            if (verdict === 'ok' || verdict === 'drop') {
                settledMints.push(queued.idempotencyKey);
            }
        }

        // Wild recruits (doc 28 §3.1.9): the same pacing and budget, and
        // the same settle-or-keep rule. A redemption that may not be sent
        // — expired, or its entry is no longer the grant's — is retired
        // for free, so a halt does not skip it either.
        for (const queued of records.pendingAcquisitions ?? []) {
            const verdict = await this.redeemQueued(queued, pacing);
            if (verdict === 'ok' || verdict === 'drop') {
                settledAcquisitions.push(queued.idempotencyKey);
            }
        }

        // Dequeue by KEY from the doc as it is now, not from the snapshot this
        // drain started with: the posting above was network work, and anything
        // a town feature queued while it was in flight has to survive. Dropping
        // a confirmed key is idempotent; overwriting the queue with a stale
        // copy is how a mint gets replayed.
        this._pending.set(
            await this.save.mutateTownRecords(current => {
                // No run-report API exists. Retain legacy reports under the
                // existing bounded retention policy, but never POST them.
                const nextReports = pruneRunReports(current.pendingRunReports);
                const pendingRegistrations = dequeueAll(
                    current.pendingRegistrations,
                    settledMints,
                ).map(queued => {
                    const body = revisedMints.get(queued.idempotencyKey);
                    return body ? { ...queued, body } : queued;
                });
                const pendingAcquisitions = dequeueAll(
                    current.pendingAcquisitions ?? [],
                    settledAcquisitions,
                );
                const changed =
                    settledMints.length > 0 ||
                    revisedMints.size > 0 ||
                    settledAcquisitions.length > 0 ||
                    queuesDiffer(current.pendingRunReports, nextReports);
                return {
                    patch: changed
                        ? {
                              pendingRegistrations,
                              pendingAcquisitions,
                              pendingRunReports: nextReports,
                          }
                        : {},
                    result: pendingCount({
                        ...current,
                        pendingRegistrations,
                        pendingAcquisitions,
                    }),
                };
            }),
        );

        return pacing.spent;
    }

    /**
     * Once per save: queue every quiz starter and Partner on the roster that
     * carries no seal and is not already queued (#5850, 2026-12-07). Until
     * then a starter picked outside its verdict's pair was never filed, and
     * one whose nature the register held for another Pokémon was given up
     * on, while the Partner beside it was sealed. The flag goes on after the
     * queue write, so a pass cut short sweeps again rather than never.
     *
     * Nothing is sent from here: the drain that follows files them, under the
     * same budget as every other queued write.
     */
    private async fileOwedMints(): Promise<void> {
        const profile = await this.save.getProfile();
        if (profile.storyFlags[REGISTER_OWED_MINTS_FLAG] === true) return;
        const [roster, records] = await Promise.all([this.save.getRoster(), this.save.getTownRecords()]);
        const queuedIds = new Set(records.pendingRegistrations.map(queued => queued.body.localId));
        const owed: QueuedRegistration[] = [];
        for (const entry of roster) {
            if (entry.registered || queuedIds.has(entry.id)) continue;
            // A save from before origins were recorded knows its cast by id.
            const origin: RosterOrigin | null =
                entry.origin === 'quiz' || entry.id === profile.heroRosterId
                    ? 'quiz'
                    : entry.origin === 'partner' || entry.id === profile.partnerRosterId
                    ? 'partner'
                    : null;
            if (!origin) continue;
            const nature = origin === 'quiz' ? (await this.save.natureOf(entry)) ?? undefined : undefined;
            const queued = registrationFor(entry, origin, { nature });
            if (queued) owed.push(queued);
        }
        if (owed.length > 0) {
            await this.save.mutateTownRecords(current => ({
                patch: {
                    pendingRegistrations: owed.reduce(
                        (queue, queued) =>
                            queue.some(q => q.body.localId === queued.body.localId) ? queue : enqueue(queue, queued),
                        current.pendingRegistrations,
                    ),
                },
                result: null,
            }));
        }
        await this.save.mutateProfile(current => ({
            patch: { storyFlags: { ...current.storyFlags, [REGISTER_OWED_MINTS_FLAG]: true } },
            result: null,
        }), { housekeeping: true });
    }

    // ─── held prizes (doc 28 §4, doc 93 §5.3) ───

    /**
     * Park a prize the roster had no room for. It is NOT lost, and a raid's week is NOT marked claimed —
     * it waits on the register and the Register page hands it over once space
     * exists.
     */
    async holdPrize(prize: PrizeToHold): Promise<PendingPrize> {
        const held: PendingPrize = {
            ...prize,
            id: newIdempotencyKey(),
            wonAt: new Date().toISOString(),
        };
        await this.save.mutateTownRecords(records => ({
            patch: { pendingPrizes: [...records.pendingPrizes, held] },
            result: null,
        }));
        return held;
    }

    async pendingPrizes(): Promise<PendingPrize[]> {
        return (await this.save.getTownRecords()).pendingPrizes;
    }

    /**
     * Take a held prize home. Returns the roster entry, or null when the
     * roster is still at cap (the prize stays exactly where it was). It joins
     * under the id it was held under, which is the one its receipt names
     * (`KeptRecruitsStore.hold`), so claiming it twice brings one.
     */
    async claimPrize(prizeId: string): Promise<PmdRosterEntry | null> {
        const records = await this.save.getTownRecords();
        const prize = records.pendingPrizes.find(p => p.id === prizeId);
        if (!prize) return null;
        if (!(await this.save.canAddToRoster())) return null;
        const prizeSource = heldPrizeSource(prize);
        const entry = await this.save.addToRoster(prize.species, prize.level, {
            id: prize.id,
            moves: prize.moves,
            isBossRecruit: prize.isBossRecruit,
            shiny: prize.shiny,
            toStorage: true,
            origin: prize.origin,
            ...(prizeSource ? { prizeSource } : {}),
            ...(prize.spotSeed !== undefined ? { spotSeed: prize.spotSeed } : {}),
            ...(prize.gender !== undefined ? { gender: prize.gender } : {}),
            // The run it was WON in, not the moment it was collected — the
            // ledger's floor rule is about where the prize came from.
            ...(prize.run ? { run: prize.run } : {}),
        });
        await this.save.mutateTownRecords(current => ({
            patch: { pendingPrizes: current.pendingPrizes.filter(p => p.id !== prizeId) },
            result: null,
        }));
        return this.register(entry, prize.origin, { weekKey: prize.weekKey });
    }

    // ─── attestation (doc 28 §7, doc 62 §3) ───

    /**
     * Fetch and verify the guild's attestation, cached until it expires.
     * Called on hub entry when signed in; returns null (never throws) when
     * signed out, offline, expired, the signature does not check out, or it
     * does not name this device's key as its `holder`.
     */
    refreshAttestation(): Promise<SignedAttestation | null> {
        const owner = this.syncAttestationOwner();
        if (!this.ownsAttestation(owner)) return Promise.resolve(null);
        if (this.attestationInFlight) return this.attestationInFlight;
        const pending = this.loadAttestation(owner)
            .catch(() => {
                if (this.ownsAttestation(owner)) this.clearAttestation();
                return null;
            })
            .finally(() => {
                if (this.attestationInFlight === pending) this.attestationInFlight = null;
            });
        this.attestationInFlight = pending;
        return pending;
    }

    /**
     * Resolves once nothing about our attestation is still on its way: the
     * stored session has been validated (`PmdAuthService.sessionReady`), and
     * every load already out (hub entry's, a save push's) has finished. It
     * starts no load of its own — so a caller about to change what a load
     * would see (`useTestAttestationKey`) can let the old work land first
     * without paying for one more round trip under the old answer.
     */
    async attestationSettled(): Promise<void> {
        await this.auth.sessionReady;
        for (let pending = this.pushRefresh ?? this.attestationInFlight; pending;
            pending = this.pushRefresh ?? this.attestationInFlight) {
            await pending;
        }
    }

    /**
     * A save push landed, so the server's mirror moved and the attestation we
     * hold signs the old one. Ask again — after any load already in flight,
     * which started before the push and may answer from the cache.
     *
     * One at a time: dialogs push directly, so pushes come in bursts, and a
     * push landing while this refresh is out still leaves the cache marked
     * behind for the next hub entry to ask about.
     */
    private onSavePushed(): void {
        this.savePushes++;
        if (!this.attestationOwner || this.attestationOwner.userId === null) return;
        this.pushRefresh ??= (this.attestationInFlight ?? Promise.resolve(null))
            .then(() => this.refreshAttestation())
            .finally(() => { this.pushRefresh = null; });
    }

    private pushRefresh: Promise<unknown> | null = null;

    private async loadAttestation(owner: AttestationOwner): Promise<SignedAttestation | null> {
        const owned = () => this.ownsAttestation(owner);
        // A replacement increments generation immediately but may still be
        // waiting for an old write. Read only after its queue position settles.
        const records = await this.db.withSaveMutation(owner.saveGeneration, owned, async active => {
            const current = await this.save.getTownRecords();
            return active() ? current : null;
        });
        if (!records || !owned() || owner.userId === null) return null;
        const key = await this.deviceKeys.getOrCreate(owner.userId);
        if (!owned()) return null;
        if (!key) {
            this.clearAttestation();
            this._holderRefusal.set('no-key');
            return null;
        }
        const stored = records.attestation;
        const cached = stored ? await this.checkAttestation(stored, owner, key) : null;
        if (!owned()) return null;
        // Not behind a save push: the cache IS the answer, offline or not.
        if (cached && this.attestationFreshAt >= this.savePushes) {
            return this.publishAttestation(cached.response, cached.payload, owner);
        }
        // Otherwise a cached one is still the best we have if no fresher one
        // arrives — it is valid, merely signed over an older mirror.
        const fallBack = () => {
            if (cached) return this.publishAttestation(cached.response, cached.payload, owner);
            this.clearAttestation();
            return null;
        };
        if (Date.now() < this.nextAttestationFetchAt) return fallBack();
        const pushes = this.savePushes;
        const res = await this.postAttestation(key, owned);
        if (!owned()) return null;
        const verified = await this.checkAttestation(res, owner, key);
        if (!owned()) return null;
        if (!verified) {
            this.nextAttestationFetchAt = Math.max(this.nextAttestationFetchAt,
                Date.now() + REGISTRY.attestationRetryMs);
            return fallBack();
        }
        // The database barrier serializes replacement against started writes;
        // the town-record mutator checks ownership again after its own queue.
        const persisted = await this.db.withSaveMutation(owner.saveGeneration, owned, async active =>
            this.save.mutateTownRecords(() => active()
                ? { patch: { attestation: verified.response }, result: true }
                : { patch: {}, result: false }));
        if (!persisted || !owned()) return null;
        this.nextAttestationFetchAt = 0;
        this.attestationFreshAt = Math.max(this.attestationFreshAt, pushes);
        return this.publishAttestation(verified.response, verified.payload, owner);
    }

    /**
     * `POST /pmd/registry/attestation { holderKey }` — the attestation with
     * this device's key signed in as `holder`. Null for every "no answer",
     * which the caller treats like an unverifiable one.
     *
     * Not `write()`: this asks for a statement, it changes nothing, and it is
     * throttled like the GET it replaces rather than out of the write bucket.
     */
    private async postAttestation(key: DeviceKey, owned: () => boolean): Promise<unknown> {
        if (!this.auth.isSignedIn() || !owned()) return null;
        const answer = await pmdCall(
            pmdRouteSend(this.http, pmdRegister.pmdCreateHolderAttestation, { body: { holderKey: key.publicKey } }),
            { timeoutMs: REGISTRY.requestTimeoutMs, session: this.auth },
        );
        if (!owned()) return null;
        if (answer.ok) {
            this.setFailure(ATTESTATION_PATH, null);
            return answer.data;
        }
        // Offline or timed out: the cache, if any, carries on. Silent, as
        // reads are. A 2xx that is not JSON is the route answering, with
        // nothing we can verify.
        if (answer.status === null) return null;
        if (answer.refusal === 'malformed') {
            this.setFailure(ATTESTATION_PATH, null);
            return null;
        }
        if (answer.status === 429) {
            this.nextAttestationFetchAt = Date.now() +
                retryAfterDelayMs(answer.retryAfter, REGISTRY.attestationRetryMs);
        }
        // Reported like any refusal, a 404 included — that is a backend
        // without the route (doc 62 §10.6 lane 2), and it leaves us with
        // no attestation rather than falling back to the holder-less GET.
        this.setFailure(ATTESTATION_PATH, { key: 'story.register.sync.http_error', status: answer.status });
        return null;
    }

    /**
     * Our OWN attestation: the signature, this account, and this device's key
     * as `holder`. A holder-less (legacy GET) one or another device's is
     * refused, so the next load asks the server for ours.
     */
    private async checkAttestation(response: unknown, owner: AttestationOwner, key: DeviceKey) {
        const result = await verifyAttestation(response, this.attestationPublicKey());
        if (!this.ownsAttestation(owner)) return null;
        this._attestationRejection.set(result.ok ? null : result.reason);
        // A valid peer signature is not evidence of this local account.
        if (!result.ok || result.payload.user !== owner.userId) return null;
        const holder = result.payload.holder;
        if (!holder) {
            this._holderRefusal.set('legacy-attestation');
            return null;
        }
        if (holder.key !== key.publicKey) {
            this._holderRefusal.set('holder-mismatch');
            return null;
        }
        return { response: AttestationResponseSchema.parse(response), payload: result.payload };
    }

    /**
     * What a seat seal is made from (doc 62 §10.5 "Our own seal"): the
     * published attestation, which names this device's key as `holder`, and a
     * signer for that key. Or why not. Reads only — it never fetches; hub
     * entry and save pushes are what keep the attestation current.
     */
    async sealMaterial(): Promise<SealMaterial> {
        const owner = this.syncAttestationOwner();
        const userId = owner.userId;
        if (userId === null || !this.ownsAttestation(owner)) return { ok: false, reason: 'signed-out' };
        const key = await this.deviceKeys.get(userId);
        if (!this.ownsAttestation(owner)) return { ok: false, reason: 'signed-out' };
        if (!key) return { ok: false, reason: 'no-key' };
        const response = this.attestation();
        const payload = this.attestationPayload();
        if (!response || !payload) {
            const refusal = this._holderRefusal();
            return { ok: false, reason: refusal && refusal !== 'no-key' ? refusal : 'no-attestation' };
        }
        // Published under a key that has since been dropped or replaced.
        if (!payload.holder) return { ok: false, reason: 'legacy-attestation' };
        if (payload.holder.key !== key.publicKey) return { ok: false, reason: 'holder-mismatch' };
        return {
            ok: true,
            response,
            payload,
            devicePublicKey: key.publicKey,
            sign: async bytes => {
                if (!this.ownsAttestation(owner)) throw new Error('seal material belongs to another account');
                return this.deviceKeys.sign(key, bytes);
            },
        };
    }

    /**
     * Verify peer bytes and return ONLY the signed, schema-parsed roster.
     * No local registered flag, username or unsigned fields are proof.
     * MP-1: this check never writes a roster entry, item or unlock.
     */
    checkPeerAttestation(payload: unknown, sig: string): Promise<AttestationCheck> {
        return verifyAttestation({ payload, sig }, this.attestationPublicKey());
    }

    /** Compatibility predicate for match callers; use checkPeerAttestation for the roster. */
    async verifyPeerAttestation(payload: unknown, sig: string): Promise<boolean> {
        return (await this.checkPeerAttestation(payload, sig)).ok;
    }

    /** Presence flag (doc 28 §2): 1 = this player's leader wears the seal. */
    async presenceVerifiedFlag(): Promise<0 | 1> {
        const leader = await this.save.getLeader();
        return leader?.registered === true ? 1 : 0;
    }
}
