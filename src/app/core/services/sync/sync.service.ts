import { Injectable, inject, signal } from '@angular/core';
import { SAVE_SCHEMA_VERSION, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { UnlockLedgerService } from '../unlock-ledger/unlock-ledger.service';
import { decideSyncAction } from './sync-decision';
import type { SyncAction } from './sync-decision';

/** Checkpoint pushes coalesce to at most one per this window (doc 09 §2). */
const PUSH_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Two saves that disagree, put to the player rather than silently merged.
 *
 * Both blobs are carried whole because the prompt has to be INFORMATIVE:
 * "restore or keep" answered blind is a question players get wrong in both
 * directions, and "keep local" on a stale device destroys the good save
 * deliberately. `save-conflict-dialog` reads team name, party size, money
 * and progress off these.
 */
export interface SaveConflict {
    /** The snapshot the server holds — the one a blind push would destroy. */
    readonly server: PmdSaveBlob;
    /** This device's snapshot, as it stood when the conflict was raised. */
    readonly local: PmdSaveBlob;
}

export type SyncOutcome =
    | { action: 'push' | 'restore-silent'; done: true }
    | { action: 'offer-restore'; done: false; serverBlob: PmdSaveBlob }
    | { action: 'offline'; done: true };

/**
 * Snapshot sync (design doc 09 §2). The client is authoritative; logged-in
 * players PUT the whole blob at checkpoints and resolve restore/push/fork
 * on login. Everything degrades to a validated no-op when signed out.
 *
 * ## Reconciliation runs on a RESTORED session, not just an interactive one
 *
 * `resolveOnLogin()` used to have exactly one caller — the sign-in dialog —
 * which meant the conflict guard only ran when the player actively signed
 * in. But the refresh token lives 7 days and `PmdAuthService` restores the
 * session silently, so on every returning visit inside that week (the
 * normal case) no dialog opened, nothing reconciled, and the first of ~30
 * `markDirty()` call sites PUT this device's blob over whatever the server
 * held, inside one throttle window. This service now starts that
 * reconciliation itself the moment it is constructed with a session in
 * hand, and **blocks every push until it has resolved** — a guard that runs
 * alongside the pushes it is guarding only narrows the race.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);
    private readonly unlocks = inject(UnlockLedgerService);

    private lastPushAt = 0;
    private pushTimer: ReturnType<typeof setTimeout> | null = null;

    /** Reconciliation in flight; every push waits on it. See `pushSnapshot`. */
    private reconciling: Promise<unknown> | null = null;

    private readonly _conflict = signal<SaveConflict | null>(null);
    /**
     * The unanswered restore/keep-local offer, if there is one. The host
     * (`SaveConflictHostService`) watches this and puts the choice on screen
     * wherever the player happens to be — boot, hub or a 409 mid-session.
     */
    readonly conflict = this._conflict.asReadonly();

    constructor() {
        // A stored session means reconciliation is OWED, and it is owed
        // before any push. Starting it here rather than from a caller is what
        // makes that ordering a property of the service: there is no window
        // in which something can inject SyncService, call markDirty() and
        // push past a guard that has not been kicked off yet.
        if (this.auth.isSignedIn()) {
            void this.hold(this.reconcileRestoredSession());
        }
    }

    /**
     * Hold the push gate for the duration of `work`, and release it only if
     * this pass is still the one holding it — a sign-in landing mid-boot must
     * not open a gate its predecessor is still behind. Nested holds are fine:
     * the inner one releases, the outer one then finds it is no longer the
     * holder and leaves the gate alone.
     */
    private hold<T>(work: Promise<T>): Promise<T> {
        const pass: Promise<T> = (this.reconciling = work.finally(() => {
            if (this.reconciling === pass) this.reconciling = null;
        }));
        return pass;
    }

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * Boot-time half of the fix: wait for the restored session to be
     * validated, then run the same resolution the sign-in dialog runs.
     *
     * The wait matters — `/auth/current-user` is what turns an expired
     * refresh token into a signed-out device, and reconciling against a
     * session the server has already rejected would push nothing and offer
     * nothing while still holding the push gate shut.
     */
    private async reconcileRestoredSession(): Promise<void> {
        await this.auth.sessionReady;
        if (!this.auth.isSignedIn()) return;
        await this.runResolve();
    }

    /**
     * Assemble (and schema-validate) the full snapshot from RxDB.
     *
     * The profile goes in whole: schema v2 declares `story`, the cast anchors
     * and `bankMoney`, so the parse below no longer strips them (doc 21 §3.6).
     * `home`/`townRecords` are omitted entirely when their collections do not
     * exist in this build — an absent key restores as "leave it alone".
     */
    async buildSaveBlob(): Promise<PmdSaveBlob> {
        const [profile, roster, bag, storage, missions, progress, home, townRecords] =
            await Promise.all([
                this.save.getProfile(),
                this.save.getRoster(),
                this.save.getBag(),
                this.save.getStorage(),
                this.save.getMissions(),
                this.db.getProgress(),
                this.save.getSyncExtra('home'),
                this.save.getSyncExtra('townRecords'),
            ]);

        // NOTE (doc 19 §1): `pmdTownRecords` is deliberately NOT in the blob
        // yet. The blob's Zod schema lives in `libs/pmd-contracts`, which is
        // the superproject repo rather than this submodule, and zod strips
        // unknown keys (doc 21 §3.6 / M-A) so smuggling the field through
        // would silently drop it. Play-Yard tickets are therefore local-only
        // until a `townRecords` field lands there — which costs nothing
        // offline (the local DB is the source of truth) and costs a device
        // swap when it happens.
        const blob: PmdSaveBlob = {
            profile,
            roster,
            bag,
            storage,
            progress,
            missions,
            ...(home === undefined ? {} : { home }),
            ...(townRecords === undefined ? {} : { townRecords }),
            savedAt: new Date().toISOString(),
            schemaVersion: SAVE_SCHEMA_VERSION,
        };
        // Validate locally with the exact schema the server enforces
        return PmdSaveBlobSchema.parse(blob);
    }

    /**
     * Hub-change checkpoint (doc 09 §2 "max 1/5min timer"): coalesces
     * bursts of writes into one PUT per window. Use pushSnapshot() for the
     * immediate checkpoints (run end, logout).
     */
    markDirty(): void {
        if (this.pushTimer) return;
        const wait = Math.max(0, this.lastPushAt + PUSH_THROTTLE_MS - Date.now());
        this.pushTimer = setTimeout(() => {
            this.pushTimer = null;
            void this.pushSnapshot();
        }, wait);
    }

    /**
     * Immediate checkpoint push. No-op when signed out; never throws.
     *
     * It is also a no-op while reconciliation is unfinished — it WAITS for a
     * resolution in flight, and refuses outright while an offer is sitting
     * unanswered on screen. Pushing then is precisely the overwrite the offer
     * exists to prevent, and "the player has not chosen yet" is not a licence
     * to choose for them. Nothing is lost by refusing: the local DB is the
     * source of truth, the checkpoints repeat, and answering the prompt
     * pushes (fork) or restores immediately.
     */
    async pushSnapshot(): Promise<boolean> {
        if (this._conflict()) return false;
        if (this.reconciling) await this.reconciling;
        // Re-read: the resolution we just waited on may itself have ended in
        // an offer, which is the commonest way to arrive here blocked.
        if (this._conflict()) return false;
        return this.putSnapshot();
    }

    /**
     * The PUT itself, with no reconciliation gate — the resolution paths use
     * this so they cannot wait on themselves.
     *
     * `fork` is the player's explicit "keep this device's save" (#458): the
     * server refuses a blob stamped older than the stored one with a 409 and
     * this flag is the one way through, so it is set by the restore prompt's
     * keep-local branch and by nothing else. A 409 anywhere else raises the
     * offer instead of being swallowed as a failed push.
     */
    private async putSnapshot(options: { fork?: boolean } = {}): Promise<boolean> {
        const token = await this.auth.getValidAccessToken();
        if (!token) return false;
        try {
            const blob = await this.buildSaveBlob();
            const res = await fetch(this.apiUrl(`/pmd/save${options.fork ? '?fork=true' : ''}`), {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(blob),
            });
            if (res.status === 409) {
                await this.raiseConflictFrom(res, blob);
                return false;
            }
            if (res.ok) {
                this.lastPushAt = Date.now();
                // The unlock audit ledger rides the checkpoint (owner
                // 2026-09-21). Here rather than on its own timer because a
                // successful PUT is proof of the two things a flush needs — a
                // valid token and a reachable server — and because a record of
                // what was unlocked is most useful next to the save it
                // describes. Deliberately not awaited: the checkpoint's answer
                // is about the SAVE, and a slow audit flush must not delay it
                // or, on failure, make a landed save report as a failed one.
                void this.unlocks.flush();
            }
            return res.ok;
        } catch {
            return false;
        }
    }

    /**
     * Turn the server's 409 into the same offer a login-time conflict raises.
     *
     * The refusal carries the stored save with it, so the player can be asked
     * without a second round trip. A body we cannot read (an old api-time
     * build, a proxy's HTML error page) falls back to a fresh GET — and if
     * THAT fails too the push simply stays failed, because an offer with no
     * server save in it has nothing to offer.
     */
    private async raiseConflictFrom(res: Response, local: PmdSaveBlob): Promise<void> {
        let server: PmdSaveBlob | null = null;
        try {
            const body = (await res.json()) as { blob?: unknown };
            const parsed = PmdSaveBlobSchema.safeParse(body.blob);
            server = parsed.success ? parsed.data : null;
        } catch {
            server = null;
        }
        server ??= await this.pullSnapshot();
        if (server) this._conflict.set({ server, local });
    }

    /** Login-time pull; null when signed out, unreachable, or no server save. */
    async pullSnapshot(): Promise<PmdSaveBlob | null> {
        const token = await this.auth.getValidAccessToken();
        if (!token) return null;
        try {
            const res = await fetch(this.apiUrl('/pmd/save'), {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return null;
            const body = (await res.json()) as { blob: unknown };
            if (!body.blob) return null;
            return PmdSaveBlobSchema.parse(body.blob);
        } catch {
            return null;
        }
    }

    /**
     * Post-login resolution (doc 09 §2), for the interactive sign-in. Returns
     * what happened so the dialog can narrate it; 'offer-restore' is returned
     * WITHOUT acting — the choice goes on `conflict()` and the player answers
     * it through `keepServerSave()` / `keepLocalSave()`.
     *
     * A restored session reconciles through the constructor instead, and both
     * routes share `runResolve` — so a second call while the boot pass is
     * still in flight joins it rather than racing it.
     */
    async resolveOnLogin(): Promise<SyncOutcome> {
        return this.runResolve();
    }

    /**
     * The resolution, gated. The gate closes BEFORE the first await, so a
     * `markDirty()` timer firing in the same tick is already blocked.
     */
    private runResolve(): Promise<SyncOutcome> {
        return this.hold(this.resolveNow());
    }

    private async resolveNow(): Promise<SyncOutcome> {
        const serverBlob = await this.pullSnapshot();
        const [profile, localIsFresh] = await Promise.all([
            this.save.getProfile(),
            this.save.isFreshInstall(),
        ]);

        const action: SyncAction = decideSyncAction({
            serverSavedAt: serverBlob?.savedAt ?? null,
            localUpdatedAt: profile.updatedAt,
            localIsFresh,
        });

        if (action === 'push') {
            const pushed = await this.putSnapshot();
            // A 409 here means the pull lied to us — an unreachable GET reads
            // as "no server save", and a stale tab or a slow clock gets past
            // decideSyncAction on its own. The server caught what we did not,
            // so ask rather than report a flat failure.
            const raised = this._conflict();
            if (raised) return { action: 'offer-restore', done: false, serverBlob: raised.server };
            return pushed ? { action: 'push', done: true } : { action: 'offline', done: true };
        }
        if (action === 'restore-silent' && serverBlob) {
            await this.restoreFromServer(serverBlob);
            return { action: 'restore-silent', done: true };
        }
        if (serverBlob) {
            this._conflict.set({ server: serverBlob, local: await this.buildSaveBlob() });
            return { action: 'offer-restore', done: false, serverBlob };
        }
        return { action: 'offline', done: true };
    }

    /** The prompt's "use the cloud save" branch. */
    async keepServerSave(): Promise<void> {
        const pending = this._conflict();
        if (!pending) return;
        await this.restoreFromServer(pending.server);
        // Cleared only after the import lands: a push racing in between would
        // be pushing a half-replaced save.
        this._conflict.set(null);
    }

    /**
     * The prompt's "keep this device's save" branch — a deliberate fork.
     *
     * It re-reads the local save rather than pushing the blob captured when
     * the offer was raised: the player may have kept playing while the
     * prompt was up, and "keep this device's save" means the one they have,
     * not a snapshot of it from a minute ago.
     */
    async keepLocalSave(): Promise<boolean> {
        if (!this._conflict()) return false;
        this._conflict.set(null);
        return this.putSnapshot({ fork: true });
    }

    async restoreFromServer(blob: PmdSaveBlob): Promise<void> {
        await this.save.importBlob(blob);
    }

    /**
     * Daily-board completion (doc 05 §2): idempotent server record for RP
     * audit integrity. Fire-and-forget; offline claims stay local-only.
     */
    async completeBoardMission(boardDate: string, missionId: string): Promise<void> {
        const token = await this.auth.getValidAccessToken();
        if (!token || !boardDate) return;
        try {
            await fetch(this.apiUrl('/pmd/board/complete'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ boardDate, missionId }),
            });
        } catch {
            /* offline — the local claim already went through */
        }
    }
}
