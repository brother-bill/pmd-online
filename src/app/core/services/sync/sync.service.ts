import { Injectable, inject } from '@angular/core';
import { SAVE_SCHEMA_VERSION, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { decideSyncAction } from './sync-decision';
import type { SyncAction } from './sync-decision';

/** Checkpoint pushes coalesce to at most one per this window (doc 09 §2). */
const PUSH_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Snapshot sync (design doc 09 §2). The client is authoritative; logged-in
 * players PUT the whole blob at checkpoints and resolve restore/push/fork
 * on login. Everything degrades to a validated no-op when signed out.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);

    private lastPushAt = 0;
    private pushTimer: ReturnType<typeof setTimeout> | null = null;

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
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

    /** Immediate checkpoint push. No-op when signed out; never throws. */
    async pushSnapshot(): Promise<boolean> {
        const token = await this.auth.getValidAccessToken();
        if (!token) return false;
        try {
            const blob = await this.buildSaveBlob();
            const res = await fetch(this.apiUrl('/pmd/save'), {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(blob),
            });
            if (res.ok) this.lastPushAt = Date.now();
            return res.ok;
        } catch {
            return false;
        }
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
     * Post-login resolution (doc 09 §2). Returns what happened so the UI
     * can narrate it; 'offer-restore' is returned WITHOUT acting — the
     * caller asks the player and then calls restoreFromServer() or
     * pushSnapshot() ("keep local" resolves the fork by pushing).
     */
    async resolveOnLogin(): Promise<
        | { action: 'push' | 'restore-silent'; done: true }
        | { action: 'offer-restore'; done: false; serverBlob: PmdSaveBlob }
        | { action: 'offline'; done: true }
    > {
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
            const pushed = await this.pushSnapshot();
            return pushed ? { action: 'push', done: true } : { action: 'offline', done: true };
        }
        if (action === 'restore-silent' && serverBlob) {
            await this.restoreFromServer(serverBlob);
            return { action: 'restore-silent', done: true };
        }
        if (serverBlob) {
            return { action: 'offer-restore', done: false, serverBlob };
        }
        return { action: 'offline', done: true };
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
