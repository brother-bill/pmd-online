import { Injectable, computed, inject, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { SaveService } from '../save/save.service';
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
    QueuedRunReport,
    RegistrationReceipt,
    RunEndReport,
    RunRecruitReport,
    RunStartReport,
    SignedAttestation,
} from '../../../shared/lib/registry/registry-types';
import type { PmdRosterEntry, RosterOrigin } from '../database/database.service';

/** Where an answer came from, carried through like RaidScheduleService. */
export type RegistrySource = 'server' | 'local';

/**
 * Guild Register client (doc 28 — T7b).
 *
 * Three rules shape every method here, and they are why none of them
 * `throw` and none of them return an error to the UI:
 *
 * 1. OFFLINE IS A HARD REQUIREMENT (doc 19 §7 / doc 21 §6 OFF-1). The game
 *    is fully playable with the register down. A mint that cannot reach the
 *    server is queued and the Pokémon joins the roster anyway — unregistered
 *    until the queue drains. No unlock reads the network.
 * 2. THE SEAL IS THE SERVER'S TO GIVE. `registered` is only ever set from a
 *    server receipt, never optimistically. An unregistered Pokémon plays
 *    every solo mode; it just cannot enter a battle against another player.
 * 3. IDEMPOTENCY KEYS ARE PERSISTED, NOT GENERATED PER ATTEMPT. A key made
 *    at send time would mint a second row for the same Pokémon after a
 *    reconnect (decision 2026-09-09).
 *
 * The sparring lobby that CONSUMES `attestation()`/`verifyPeerAttestation`
 * is T5b and is deliberately not built here.
 */
@Injectable({ providedIn: 'root' })
export class RegistryService {
    private readonly auth = inject(PmdAuthService);
    private readonly reads = inject(PmdReadService);
    private readonly save = inject(SaveService);

    /** Last verified attestation, or null when signed out/offline/expired. */
    private readonly _attestation = signal<SignedAttestation | null>(null);
    readonly attestation = this._attestation.asReadonly();
    /** True when this player can be matched against another player (T5b). */
    readonly hasAttestation = computed(() => this._attestation() !== null);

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
                    // Every registry WRITE is keyed, so a replay after a
                    // half-delivered request returns the existing row
                    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            if (!res.ok) return null;
            this.reads.invalidate();
            return (await res.json()) as T;
        } catch {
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
    async register(entry: PmdRosterEntry, origin: RosterOrigin): Promise<PmdRosterEntry> {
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
            },
        };
        const receipt = await this.postRegistration(queued);
        if (!receipt) {
            await this.queueRegistration(queued);
            return entry;
        }
        return (await this.applyReceipt(receipt)) ?? entry;
    }

    private async postRegistration(
        queued: QueuedRegistration,
    ): Promise<RegistrationReceipt | null> {
        const receipt = await this.request<RegistrationReceipt>(
            '/pmd/registry/register',
            'POST',
            queued.body,
            queued.idempotencyKey,
        );
        // A reply that doesn't name a row is not a receipt — treat it as a
        // miss and let the queue retry rather than sealing on nothing.
        if (!receipt || typeof receipt.id !== 'string' || !receipt.id) return null;
        return { ...receipt, localId: receipt.localId || queued.body.localId };
    }

    /** Adopt the register's uuid + seal. Null when the entry has since gone. */
    private async applyReceipt(receipt: RegistrationReceipt): Promise<PmdRosterEntry | null> {
        return this.save.adoptRegisteredId(
            receipt.localId,
            receipt.id,
            receipt.registeredAt || new Date().toISOString(),
        );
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
        const res = await this.request<{ released: number }>(
            '/pmd/registry/release',
            'POST',
            queued.body,
            queued.idempotencyKey,
        );
        return res !== null;
    }

    // ─── field reports (doc 28 §3.1, decision 2026-09-09) ───

    /** Dungeon entry. Party runs share the starter's `RunStartPayload.runSeed`. */
    async reportRunStart(
        runId: string,
        dungeonId: string,
        seed: number,
        floorCount: number,
        partyIds: readonly string[],
    ): Promise<void> {
        await this.sendOrQueueRunReport('start', {
            runId,
            dungeonId,
            seed,
            floorCount,
            partyIds: [...partyIds],
            startedAt: new Date().toISOString(),
        });
    }

    /**
     * Clear, collapse or escape. When the end response carries minted rows,
     * those roster entries adopt the server uuids and gain their seals;
     * recruits the server did not register simply stay unregistered — no UI
     * accusation, and the Register page files them under origin "unfiled".
     */
    async reportRunEnd(
        runId: string,
        outcome: RunEndReport['outcome'],
        floorReached: number,
        recruits: readonly RunRecruitReport[],
    ): Promise<void> {
        const receipts = await this.sendOrQueueRunReport('end', {
            runId,
            outcome,
            floorReached,
            recruits: [...recruits],
            endedAt: new Date().toISOString(),
        });
        for (const receipt of receipts) {
            await this.applyReceipt(receipt);
        }
    }

    private async sendOrQueueRunReport(
        phase: 'start' | 'end',
        body: RunStartReport | RunEndReport,
    ): Promise<RegistrationReceipt[]> {
        const queued: QueuedRunReport = {
            phase,
            idempotencyKey: newIdempotencyKey(),
            queuedAt: new Date().toISOString(),
            body,
        };
        const res = await this.postRunReport(queued);
        if (res) return res.registered ?? [];
        await this.save.mutateTownRecords(records => ({
            patch: {
                pendingRunReports: pruneRunReports(enqueue(records.pendingRunReports, queued)),
            },
            result: null,
        }));
        return [];
    }

    private async postRunReport(
        queued: QueuedRunReport,
    ): Promise<{ registered?: RegistrationReceipt[] } | null> {
        return this.request<{ registered?: RegistrationReceipt[] }>(
            `/pmd/registry/runs/${queued.phase}`,
            'POST',
            queued.body,
            queued.idempotencyKey,
        );
    }

    // ─── queue drain ───

    /**
     * Replay everything the register hasn't heard yet. Called on a successful
     * sync (hub entry, sign-in). Safe to call at any time: signed out or
     * offline it is a no-op, and every replay is idempotent by key.
     *
     * Registrations drain FIRST — a release naming a Pokémon whose mint is
     * still queued has nothing to release yet.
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
            const receipt = await this.postRegistration(queued);
            if (!receipt) break; // still offline — keep the rest in order
            await this.applyReceipt(receipt);
            mintedKeys.push(queued.idempotencyKey);
        }

        const releasedKeys: string[] = [];
        if (mintedKeys.length === records.pendingRegistrations.length) {
            for (const queued of records.pendingReleases) {
                if (!(await this.postRelease(queued))) break;
                releasedKeys.push(queued.idempotencyKey);
            }
        }

        const reportedKeys: string[] = [];
        const freshReports = pruneRunReports(records.pendingRunReports);
        for (const queued of freshReports) {
            const res = await this.postRunReport(queued);
            if (!res) break;
            for (const receipt of res.registered ?? []) await this.applyReceipt(receipt);
            reportedKeys.push(queued.idempotencyKey);
        }

        // Dequeue by KEY from the doc as it is now, not from the snapshot this
        // drain started with: the posting above was network work, and anything
        // a town feature queued while it was in flight has to survive. Dropping
        // a confirmed key is idempotent; overwriting the queue with a stale
        // copy is how a mint gets replayed.
        await this.save.mutateTownRecords(current => {
            const nextReports = dequeueAll(pruneRunReports(current.pendingRunReports), reportedKeys);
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
        });
        await this.save.mutateTownRecords(current => ({
            patch: { pendingPrizes: current.pendingPrizes.filter(p => p.id !== prizeId) },
            result: null,
        }));
        return this.register(entry, prize.origin);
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
