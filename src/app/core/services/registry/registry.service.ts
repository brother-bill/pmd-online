import { Injectable, computed, inject, signal } from '@angular/core';
import { MintResponseSchema, ReleaseResponseSchema } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { SaveService } from '../save/save.service';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import {
    dequeueAll,
    enqueue,
    newIdempotencyKey,
    pruneRunReports,
    queuesDiffer,
} from '../../../shared/lib/registry/registry-queue';
import {
    REGISTRY_PUBLIC_KEY_SPKI_B64,
    importAttestationKey,
    isAttestationFresh,
    isAttestationPayload,
    verifyAttestation,
} from '../../../shared/lib/registry/attestation';
import type {
    PendingPrize,
    QueuedRegistration,
    QueuedRelease,
    RegistrationReceipt,
    SignedAttestation,
} from '../../../shared/lib/registry/registry-types';
import type { PmdRosterEntry, RosterOrigin } from '../database/database.service';

/** Where an answer came from, carried through like RaidScheduleService. */
export type RegistrySource = 'server' | 'local';

interface RegistryFailure {
    key: string;
    status?: number;
}

/** Acquisition facts needed by the shipped mint routes, persisted for replay. */
export interface RegistrationContext {
    nature?: string;
    weekKey?: string;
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
 *    and releases by row id. Queue keys identify local writes.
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

    /** Last verified attestation, or null when signed out/offline/expired. */
    private readonly _attestation = signal<SignedAttestation | null>(null);
    readonly attestation = this._attestation.asReadonly();
    /** True when this player can be matched against another player (T5b). */
    readonly hasAttestation = computed(() => this._attestation() !== null);

    private readonly failures = signal<Record<string, RegistryFailure>>({});
    readonly failure = computed(() => Object.values(this.failures())[0] ?? null);

    private setFailure(path: string, failure: RegistryFailure | null): void {
        this.failures.update(current => {
            const next = { ...current };
            if (failure) next[path] = failure;
            else delete next[path];
            return next;
        });
    }

    private verifyKey: Promise<CryptoKey | null> | null = null;
    private syncInFlight: Promise<void> | null = null;
    private attestationInFlight: Promise<SignedAttestation | null> | null = null;

    // ─── transport ───

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * Signed-in, best-effort request. Null covers every "the register did not
     * answer" case — signed out, offline, 4xx, 5xx, malformed JSON — because
     * every caller reacts the same way: queue it and carry on.
     */
    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        body?: unknown,
        idempotencyKey?: string,
    ): Promise<T | null> {
        if (method === 'GET') {
            const result = await this.reads.read(path, body => body as T);
            // A read that the server REFUSED is reported the same way a write's
            // is. Without this the Register surfaces a failed mint and stays
            // silent about a failed attestation, purely because one is a POST
            // and the other goes through the shared read cache.
            if (result.status !== undefined) {
                this.setFailure(path, {
                    key: 'story.register.sync.http_error',
                    status: result.status,
                });
            } else if (result.source === 'server') {
                this.setFailure(path, null);
            }
            return result.source === 'server' ? result.data : null;
        }
        try {
            const token = await this.auth.getValidAccessToken();
            if (!token) return null;
            const res = await fetch(this.apiUrl(path), {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                    // Preserve the legacy queue key; server idempotency is
                    // by acquisition context for mints and row id for releases.
                    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            if (!res.ok) {
                this.setFailure(path, {
                    key: 'story.register.sync.http_error',
                    status: res.status,
                });
                return null;
            }
            const result = (await res.json()) as T;
            if (result === null) {
                this.setFailure(path, { key: 'story.register.sync.invalid_response' });
                return null;
            }
            // Both sides of this merge wanted something here and neither
            // replaces the other: the surfaced failure makes a 404 visible
            // instead of a silent console line, and the invalidation is what
            // stops the read cache serving a stale answer after a write.
            this.reads.invalidate();
            this.setFailure(path, null);
            return result;
        } catch {
            this.setFailure(path, { key: 'story.register.sync.unavailable' });
            return null;
        }
    }

    // ─── registration (doc 28 §1) ───

    /**
     * File a freshly acquired Pokémon with the register.
     *
     * Never throws and never blocks the acquisition: the caller has already
     * written the roster entry. On success the entry's id is REWRITTEN to the
     * register's uuid (cast anchors follow) and the seal is set; otherwise the
     * request waits in `pendingRegistrations`.
     */
    async register(
        entry: PmdRosterEntry,
        origin: RosterOrigin,
        context: RegistrationContext = {},
    ): Promise<PmdRosterEntry> {
        // The backend only mints these origins. Local recruits remain playable
        // without a seal; do not invent a generic mint or queue a known 404.
        if (!this.isMintable(origin)) return entry;
        const queued: QueuedRegistration = {
            idempotencyKey: newIdempotencyKey(),
            queuedAt: new Date().toISOString(),
            body: {
                localId: entry.id,
                species: entry.species,
                dexNo: entry.dexNo,
                level: entry.level,
                shiny: entry.shiny === true,
                origin,
                recruitedAt: entry.recruitedAt,
                ...context,
            },
        };
        const receipt = await this.postRegistration(queued);
        if (!receipt) {
            await this.queueRegistration(queued);
            return entry;
        }
        return (await this.applyReceipt(receipt, { origin, weekKey: context.weekKey })) ?? entry;
    }

    private async postRegistration(
        queued: QueuedRegistration,
    ): Promise<RegistrationReceipt | null> {
        const { origin, species, nature, weekKey } = queued.body;
        const contextKey = `registration:${queued.body.localId}`;
        if ((origin === 'quiz' && !nature) || (origin === 'raid' && !weekKey)) {
            // Older queue entries did not store these facts. The current
            // profile/week cannot reconstruct the acquisition that made them.
            this.setFailure(contextKey, { key: 'story.register.sync.missing_context' });
            return null;
        }
        const path =
            origin === 'quiz'
                ? '/pmd/registry/starter'
                : origin === 'partner'
                ? '/pmd/registry/partner'
                : '/pmd/raid/claim';
        const body =
            origin === 'quiz'
                ? { nature, species }
                : origin === 'partner'
                ? { species }
                : { weekKey };
        const res = await this.request<unknown>(path, 'POST', body, queued.idempotencyKey);
        if (res === null) return null;
        const parsed = MintResponseSchema.safeParse(res);
        if (!parsed.success) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return null;
        }
        const pokemon = parsed.data.pokemon;
        // A replay may return a previous pick or a released/transferred row.
        // Never seal a different local Pokémon or resurrect a surrendered seal.
        if (
            !pokemon.id ||
            pokemon.status !== 'active' ||
            !['roster', 'vault'].includes(pokemon.holder) ||
            pokemon.origin !== (origin === 'quiz' ? 'starter' : origin) ||
            pokemon.species !== species ||
            pokemon.dexNo !== queued.body.dexNo ||
            pokemon.shiny !== queued.body.shiny
        ) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return null;
        }
        const roster = await this.save.getRoster();
        if (
            pokemon.id !== queued.body.localId &&
            roster.some(row => row.id === pokemon.id) &&
            roster.some(row => row.id === queued.body.localId)
        ) {
            this.setFailure(path, { key: 'story.register.sync.invalid_response' });
            return null;
        }
        this.setFailure(contextKey, null);
        return { localId: queued.body.localId, id: pokemon.id, registeredAt: pokemon.createdAt };
    }

    private isMintable(origin: RosterOrigin): boolean {
        return origin === 'quiz' || origin === 'partner' || origin === 'raid';
    }

    /** Adopt the register's uuid + seal. Null when the entry has since gone. */
    private async applyReceipt(
        receipt: RegistrationReceipt,
        context: { origin: RosterOrigin; weekKey?: string } | null = null,
    ): Promise<PmdRosterEntry | null> {
        const entry = await this.save.adoptRegisteredId(
            receipt.localId,
            receipt.id,
            receipt.registeredAt || new Date().toISOString(),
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
        await this.save.mutateTownRecords(records => ({
            patch: { pendingRegistrations: enqueue(records.pendingRegistrations, queued) },
            result: null,
        }));
    }

    // ─── release (doc 28 §4 "Set free") ───

    /**
     * Surrender the seals of released Pokémon. Unregistered ones never post —
     * the register has nothing to release — so the caller can pass the whole
     * freed batch and let this sort it out.
     */
    async release(freed: readonly PmdRosterEntry[]): Promise<void> {
        const ids = freed.filter(e => e.registered === true).map(e => e.id);
        if (ids.length === 0) return;
        const queued: QueuedRelease = {
            idempotencyKey: newIdempotencyKey(),
            queuedAt: new Date().toISOString(),
            body: { ids },
        };
        if (await this.postRelease(queued)) return;
        await this.save.mutateTownRecords(records => ({
            patch: { pendingReleases: enqueue(records.pendingReleases, queued) },
            result: null,
        }));
    }

    private async postRelease(queued: QueuedRelease): Promise<boolean> {
        // Legacy queue entries contain batches. Each server release is
        // idempotent by row id, so replaying a partially completed batch is safe.
        for (const id of queued.body.ids) {
            const path = `/pmd/registry/${encodeURIComponent(id)}/release`;
            const res = await this.request<unknown>(path, 'POST', undefined, queued.idempotencyKey);
            if (res === null) return false;
            const parsed = ReleaseResponseSchema.safeParse(res);
            if (
                !parsed.success ||
                parsed.data.pokemon.id !== id ||
                parsed.data.pokemon.status !== 'released'
            ) {
                this.setFailure(path, { key: 'story.register.sync.invalid_response' });
                return false;
            }
        }
        return true;
    }

    // ─── queue drain ───

    /**
     * Replay everything the register hasn't heard yet. Called on a successful
     * sync (hub entry, sign-in). Safe to call at any time: signed out or
     * offline pending writes remain queued. Replays use the server's
     * acquisition/row identity; unsupported legacy writes never hit HTTP.
     */
    async syncPending(): Promise<void> {
        this.syncInFlight ??= this.drain().finally(() => {
            this.syncInFlight = null;
        });
        return this.syncInFlight;
    }

    private async drain(): Promise<void> {
        if (!(await this.auth.getValidAccessToken())) return;
        const records = await this.save.getTownRecords();

        const mintedKeys: string[] = [];
        for (const queued of records.pendingRegistrations) {
            if (!this.isMintable(queued.body.origin)) {
                // Retire old generic mint requests for ordinary local recruits.
                mintedKeys.push(queued.idempotencyKey);
                continue;
            }
            const receipt = await this.postRegistration(queued);
            if (!receipt) continue; // one unsupported legacy mint must not block the others
            await this.applyReceipt(receipt, {
                origin: queued.body.origin,
                weekKey: queued.body.weekKey,
            });
            mintedKeys.push(queued.idempotencyKey);
        }

        const releasedKeys: string[] = [];
        // These already name server ids; an unrelated pending mint cannot
        // prevent their release.
        for (const queued of records.pendingReleases) {
            if (!(await this.postRelease(queued))) continue;
            releasedKeys.push(queued.idempotencyKey);
        }

        // Dequeue by KEY from the doc as it is now, not from the snapshot this
        // drain started with: the posting above was network work, and anything
        // a town feature queued while it was in flight has to survive. Dropping
        // a confirmed key is idempotent; overwriting the queue with a stale
        // copy is how a mint gets replayed.
        await this.save.mutateTownRecords(current => {
            // No run-report API exists. Retain legacy reports under the
            // existing bounded retention policy, but never POST them.
            const nextReports = pruneRunReports(current.pendingRunReports);
            const changed =
                mintedKeys.length > 0 ||
                releasedKeys.length > 0 ||
                queuesDiffer(current.pendingRunReports, nextReports);
            return {
                patch: changed
                    ? {
                          pendingRegistrations: dequeueAll(
                              current.pendingRegistrations,
                              mintedKeys,
                          ),
                          pendingReleases: dequeueAll(current.pendingReleases, releasedKeys),
                          pendingRunReports: nextReports,
                      }
                    : {},
                result: null,
            };
        });
    }

    // ─── unclaimed raid prizes (doc 28 §4) ───

    /**
     * Park a raid legendary the roster had no room for. It is NOT lost and
     * the week is NOT marked claimed — the prize waits on the register and
     * the Register page hands it over once space exists.
     */
    async holdPrize(prize: Omit<PendingPrize, 'id' | 'wonAt'>): Promise<PendingPrize> {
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
     * roster is still at cap (the prize stays exactly where it was).
     */
    async claimPrize(prizeId: string): Promise<PmdRosterEntry | null> {
        const records = await this.save.getTownRecords();
        const prize = records.pendingPrizes.find(p => p.id === prizeId);
        if (!prize) return null;
        if (!(await this.save.canAddToRoster())) return null;
        const entry = await this.save.addToRoster(prize.species, prize.level, {
            moves: prize.moves,
            isBossRecruit: prize.isBossRecruit,
            shiny: prize.shiny,
            toStorage: true,
            origin: prize.origin,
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

    // ─── attestation (doc 28 §7) ───

    /**
     * Fetch and verify the guild's attestation, cached until it expires.
     * Called on hub entry when signed in; returns null (never throws) when
     * signed out, offline, expired, or the signature does not check out.
     */
    refreshAttestation(): Promise<SignedAttestation | null> {
        // Share the local cache lookup too: concurrent cold reads can otherwise
        // both try to create town records before even reaching the HTTP owner.
        this.attestationInFlight ??= this.loadAttestation()
            .catch(() => {
                // An unavailable local save must not reject into the hub either.
                this._attestation.set(null);
                return null;
            })
            .finally(() => { this.attestationInFlight = null; });
        return this.attestationInFlight;
    }

    private async loadAttestation(): Promise<SignedAttestation | null> {
        const cached = await this.cachedAttestation();
        if (cached) {
            this._attestation.set(cached);
            return cached;
        }
        const res = await this.request<SignedAttestation>('/pmd/registry/attestation', 'GET');
        if (!res || !(await this.verifyPeerAttestation(res.payload, res.sig))) {
            this._attestation.set(null);
            return null;
        }
        await this.save.updateTownRecords({ attestation: res });
        this._attestation.set(res);
        return res;
    }

    /** The cached attestation if it is still fresh AND still verifies. */
    private async cachedAttestation(): Promise<SignedAttestation | null> {
        const stored = (await this.save.getTownRecords()).attestation;
        if (!stored || !isAttestationPayload(stored.payload)) return null;
        if (!isAttestationFresh(stored.payload)) return null;
        return (await this.verifyPeerAttestation(stored.payload, stored.sig)) ? stored : null;
    }

    /**
     * Verify an attestation a PEER handed us (T5b's lobby is the caller).
     *
     * MP-1: a pass gates a match and nothing else — it never writes a roster
     * entry, an item or an unlock into this save.
     */
    async verifyPeerAttestation(payload: unknown, sig: string): Promise<boolean> {
        if (!isAttestationPayload(payload)) return false;
        const subtle = globalThis.crypto?.subtle;
        if (!subtle) return false;
        this.verifyKey ??= importAttestationKey(REGISTRY_PUBLIC_KEY_SPKI_B64, subtle);
        return verifyAttestation({ payload, sig }, await this.verifyKey, subtle);
    }

    /** Presence flag (doc 28 §2): 1 = this player's leader wears the seal. */
    async presenceVerifiedFlag(): Promise<0 | 1> {
        const leader = await this.save.getLeader();
        return leader?.registered === true ? 1 : 0;
    }
}
