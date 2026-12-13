import { Injectable, InjectionToken, inject } from '@angular/core';
import {
    canonicalHash,
    canonicalJson,
    checkScenePack,
    readScenePack,
    utf8,
    type ScenePack,
} from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { isQuotaExceededError } from '../../../core/services/database/save-storage-unavailable';
import { BALANCE } from '../../../shared/config/balance.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import {
    PLAYER_STORIES_DATABASE,
    UnreadableReporter,
    type PlayerStoriesRowBackend,
    type UnreadableReason,
    type UnreadableRecord,
} from './player-stories-db';

/**
 * A pack as it sits in the `packs` store: its canonical JSON (doc 90 §8),
 * that JSON's hash, its size and when this device last saved it. Keyed by
 * the pack's `id`, which the pack keeps across every edit.
 */
export interface StoredPackRow {
    /** `canonicalJson(pack)`, the bytes the hash and the limit are of. */
    readonly json: string;
    /** `scenePackHash(pack)`: the SHA-256 of `json`. */
    readonly hash: string;
    /** `json`'s UTF-8 length. */
    readonly bytes: number;
    /** `Date.now()` when it was written. */
    readonly savedAt: number;
}

/** A pack read back and checked: today's version, with the hash a save must name to replace it. */
export interface StoredPack {
    readonly pack: ScenePack;
    /**
     * The stored row's hash: what `save`'s `expect` names to replace it.
     * For a pack written at an older version, this is the hash of what was
     * written, not of the migrated `pack` (which saving writes anew).
     */
    readonly hash: string;
    readonly bytes: number;
    readonly savedAt: number;
    /** The version it was written at; below `SCENE_PACK_VERSION` when it was migrated on read. */
    readonly writtenVersion: number;
}

/** Every readable pack, newest first, and every row that was skipped. */
export interface PackListing {
    readonly packs: readonly StoredPack[];
    readonly unreadable: readonly UnreadableRecord[];
}

export type PackRead =
    | { readonly ok: true; readonly stored: StoredPack }
    | { readonly ok: false; readonly reason: 'missing' | 'unavailable' }
    | { readonly ok: false; readonly reason: 'unreadable'; readonly record: UnreadableRecord };

export interface PackSaveOptions {
    /**
     * The hash this pack had when the caller read it (`StoredPack.hash`),
     * or null for a pack that was never saved. A stored hash that differs
     * means another tab saved it since, and nothing is written. Leave it
     * out only to overwrite whatever is there (an import the player chose
     * to replace with).
     */
    readonly expect?: string | null;
}

export type PackSave =
    | { readonly ok: true; readonly hash: string; readonly bytes: number; readonly savedAt: number }
    /** The pack fails the contract (`checkScenePack`): never stored, so never read back unreadable. */
    | { readonly ok: false; readonly reason: 'invalid' | 'tooLarge'; readonly issues: readonly string[] }
    /** Another tab saved it since `expect` (or saved one first when `expect` was null). */
    | { readonly ok: false; readonly reason: 'conflict'; readonly storedHash: string | null }
    /** Over `BALANCE.playerStories.packStoreBytes` with the other packs. */
    | { readonly ok: false; readonly reason: 'quota'; readonly usedBytes: number; readonly limitBytes: number }
    /** The browser refused the write for space (`QuotaExceededError`). */
    | { readonly ok: false; readonly reason: 'deviceFull' }
    /** No IndexedDB here. */
    | { readonly ok: false; readonly reason: 'unavailable' };

export interface StoreUsage {
    readonly usedBytes: number;
    readonly limitBytes: number;
}

/** The `packs` store's rows: IndexedDB in the browser, `MemoryRowBackend` in specs, null with no IndexedDB. */
export const PLAYER_STORY_PACK_BACKEND = new InjectionToken<PlayerStoriesRowBackend | null>('PLAYER_STORY_PACK_BACKEND', {
    providedIn: 'root',
    factory: () => inject(PLAYER_STORIES_DATABASE)?.rows('packs') ?? null,
});

/**
 * The player's own scene packs on this device (doc 90 §8, PS-7), outside
 * the save: not per save slot, not in the cloud save, not in the save file.
 *
 * Every pack is checked against the contract before it is written and
 * again when it is read, so what comes out is a `ScenePack` at today's
 * version or a row reported as unreadable, never half of one. An unreadable
 * row is skipped, listed in `unreadable` and filed with the crash reporter
 * once a session; it is kept, because a pack from a newer build reads again
 * once this device runs that build.
 *
 * Two tabs: a save names the hash it read (`expect`), and the check and the
 * write happen in one transaction, so the slower of two tabs editing one
 * pack gets `conflict` instead of silently undoing the other's work. The
 * store's byte limit is checked in that same transaction.
 */
@Injectable({ providedIn: 'root' })
export class PlayerStoryStore {
    private readonly backend = inject(PLAYER_STORY_PACK_BACKEND);
    private readonly reporter = new UnreadableReporter(inject(CrashReportService));

    /** Whether this device can keep packs at all. */
    get available(): boolean {
        return this.backend !== null;
    }

    async list(): Promise<PackListing> {
        if (!this.backend) return { packs: [], unreadable: [] };
        const rows = await this.backend.readAll();
        const packs: StoredPack[] = [];
        const unreadable: UnreadableRecord[] = [];
        for (const row of rows) {
            const read = await readPackRow(row.key, row.value);
            if (read.ok) packs.push(read.stored);
            else unreadable.push({ store: 'packs', key: row.key, reason: read.reason });
        }
        this.reporter.report(unreadable);
        packs.sort((a, b) => b.savedAt - a.savedAt || a.pack.id.localeCompare(b.pack.id));
        return { packs, unreadable };
    }

    async get(id: string): Promise<PackRead> {
        if (!this.backend) return { ok: false, reason: 'unavailable' };
        const value = await this.backend.read(id);
        if (value === undefined) return { ok: false, reason: 'missing' };
        const read = await readPackRow(id, value);
        if (read.ok) return read;
        const record: UnreadableRecord = { store: 'packs', key: id, reason: read.reason };
        this.reporter.report([record]);
        return { ok: false, reason: 'unreadable', record };
    }

    async save(pack: ScenePack, options: PackSaveOptions = {}): Promise<PackSave> {
        const checked = checkScenePack(pack);
        if (!checked.ok) return { ok: false, reason: checked.reason, issues: checked.issues };
        if (!this.backend) return { ok: false, reason: 'unavailable' };
        const json = canonicalJson(checked.pack);
        const row: StoredPackRow = {
            json,
            hash: await canonicalHash(checked.pack),
            bytes: utf8(json).length,
            savedAt: Date.now(),
        };
        const limitBytes = BALANCE.playerStories.packStoreBytes;
        try {
            const outcome = await this.backend.write(checked.pack.id, row, { expect: options.expect, maxBytes: limitBytes });
            switch (outcome.kind) {
                case 'written':
                case 'unchanged':
                    return { ok: true, hash: row.hash, bytes: row.bytes, savedAt: row.savedAt };
                case 'conflict':
                    return { ok: false, reason: 'conflict', storedHash: outcome.storedHash };
                case 'quota':
                    return { ok: false, reason: 'quota', usedBytes: outcome.usedBytes, limitBytes };
            }
        } catch (error) {
            if (isQuotaExceededError(error)) return { ok: false, reason: 'deviceFull' };
            throw error;
        }
    }

    /** Remove a pack, readable or not, by its id. */
    async delete(id: string): Promise<void> {
        await this.backend?.delete(id);
    }

    async usage(): Promise<StoreUsage> {
        return { usedBytes: (await this.backend?.usedBytes()) ?? 0, limitBytes: BALANCE.playerStories.packStoreBytes };
    }
}

type RowRead = { readonly ok: true; readonly stored: StoredPack } | { readonly ok: false; readonly reason: UnreadableReason };

/**
 * A stored row back to a pack, trusting nothing about it: the row's shape,
 * its JSON, its hash against that JSON (a damaged row is not a different
 * pack), then the contract's own reader, which migrates an older pack and
 * refuses a newer one.
 */
export async function readPackRow(key: string, value: unknown): Promise<RowRead> {
    if (!isStoredPackRow(value)) return { ok: false, reason: 'shape' };
    let parsed: unknown;
    try {
        parsed = JSON.parse(value.json) as unknown;
    } catch {
        return { ok: false, reason: 'notJson' };
    }
    // The pack's own id must be the key it is filed under, or a save of it
    // would land on another row.
    if (!isRecord(parsed) || parsed['id'] !== key) return { ok: false, reason: 'shape' };
    let written: string;
    try {
        written = await canonicalHash(parsed);
    } catch {
        return { ok: false, reason: 'damaged' };
    }
    if (written !== value.hash) return { ok: false, reason: 'damaged' };
    const read = await readScenePack(value.json);
    if (!read.ok) return { ok: false, reason: read.reason === 'newer' ? 'newer' : 'invalid' };
    if (read.source !== 'pack') return { ok: false, reason: 'shape' };
    return {
        ok: true,
        stored: {
            pack: read.pack,
            hash: value.hash,
            bytes: value.bytes,
            savedAt: value.savedAt,
            writtenVersion: read.writtenVersion,
        },
    };
}

function isStoredPackRow(value: unknown): value is StoredPackRow {
    return isRecord(value) &&
        typeof value['json'] === 'string' &&
        typeof value['hash'] === 'string' &&
        typeof value['bytes'] === 'number' && Number.isFinite(value['bytes']) &&
        typeof value['savedAt'] === 'number' && Number.isFinite(value['savedAt']);
}
