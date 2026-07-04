import { Injectable, inject } from '@angular/core';
import { SAVE_SCHEMA_VERSION, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';

/**
 * Snapshot sync (design doc 09 §2). The client is authoritative; logged-in
 * players PUT the whole blob at checkpoints and GET it on login.
 *
 * Auth is not wired into pmd-online yet — getAuthToken() returning null
 * makes every network call a validated no-op, so checkpoints can already
 * call pushSnapshot() today. When Google login lands (ngx-auth), implement
 * getAuthToken() and set the api base URL; nothing else changes.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);

    /** TODO(auth): return the ngx-auth bearer token once login exists. */
    private getAuthToken(): string | null {
        return null;
    }

    private getApiBaseUrl(): string {
        return '/api';
    }

    /** Assemble (and schema-validate) the full snapshot from RxDB. */
    async buildSaveBlob(): Promise<PmdSaveBlob> {
        const [profile, roster, bag, progress] = await Promise.all([
            this.save.getProfile(),
            this.save.getRoster(),
            this.save.getBag(),
            this.db.getProgress(),
        ]);

        const blob: PmdSaveBlob = {
            profile,
            roster,
            bag,
            progress,
            savedAt: new Date().toISOString(),
            schemaVersion: SAVE_SCHEMA_VERSION,
        };
        // Validate locally with the exact schema the server enforces
        return PmdSaveBlobSchema.parse(blob);
    }

    /**
     * Checkpoint push (hub changes, floor advance, clear/fail). No-op when
     * not logged in; never throws into gameplay.
     */
    async pushSnapshot(): Promise<boolean> {
        const token = this.getAuthToken();
        if (!token) return false;
        try {
            const blob = await this.buildSaveBlob();
            const res = await fetch(`${this.getApiBaseUrl()}/pmd/save`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(blob),
            });
            return res.ok;
        } catch {
            return false;
        }
    }

    /** Login-time pull; returns the server blob (restore flow decides what to do). */
    async pullSnapshot(): Promise<PmdSaveBlob | null> {
        const token = this.getAuthToken();
        if (!token) return null;
        try {
            const res = await fetch(`${this.getApiBaseUrl()}/pmd/save`, {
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
}
