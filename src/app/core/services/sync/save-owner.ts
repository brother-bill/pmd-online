import { slotScopedKey } from '../save-slots/save-slot-pointer';
import type { LastSyncedStamp } from './last-synced';

/**
 * Whose save is this? The account the local save belongs to, persisted.
 *
 * Before this, nothing on the device said. A sign-out leaves the save where
 * it is (`PMD_AUTH_CONFIG.onLogout` does nothing to it), and account B
 * signing in on the same browser found account A's save with A's sync stamp
 * ignored (`stampForUser`), so the decision fell back to the clocks: B with
 * no cloud save had A's save PUT as theirs, and B with an older cloud save
 * had it overwritten by A's, silently (review of #1388, item 1).
 *
 * The owner is recorded at the first reconcile that gets the server's answer
 * for a signed-in account (`SyncService.runResolve`). A save that has never
 * been through one (a guest who never signed in) has no owner, and the first
 * account to sign in adopts it, as before.
 *
 * ## localStorage, not RxDB
 *
 * `last-synced.ts`'s reason: a restore wipes and refills every collection the
 * save lives in, and the owner is written around exactly those moments. It is
 * scoped per save slot (`slotScopedKey`), because each slot is its own save.
 */
export const SAVE_OWNER_KEY = 'pmd.sync.owner';

/**
 * Another account's save, put aside on this device when a different account
 * signed in and took it over (`SyncService.resolveForeign`). One per account
 * and slot: `pmd.sync.parked.<userId>`, slot-scoped. It is put back the next
 * time that account signs in here, so whatever it had played and not yet
 * pushed is never lost to the account that came after it.
 */
export const PARKED_SAVE_KEY_PREFIX = 'pmd.sync.parked.';

/** What is parked: the save, and the two sync notes that described it. */
export interface ParkedSave {
    /** The account the save belongs to. */
    readonly userId: number;
    /** When it was put aside (ISO). */
    readonly parkedAt: string;
    /** The save as `SyncService.buildSaveBlob` assembled it. Validated again on the way back. */
    readonly blob: unknown;
    /** Its `last-synced` stamp, when the stamp was its own. */
    readonly stamp: LastSyncedStamp | null;
    /** The revision it had adopted (`save-revision.ts`), when it had one. */
    readonly revision: number | null;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function isAccountId(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value);
}

/** The recorded owner, or null (never recorded, unreadable). */
export function readSaveOwner(): number | null {
    try {
        const raw = storage()?.getItem(slotScopedKey(SAVE_OWNER_KEY));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { userId?: unknown };
        return isAccountId(parsed?.userId) ? parsed.userId : null;
    } catch {
        return null;
    }
}

export function writeSaveOwner(userId: number): void {
    try {
        storage()?.setItem(slotScopedKey(SAVE_OWNER_KEY), JSON.stringify({ userId }));
    } catch {
        /* storage full or disabled: the next reconcile records it again */
    }
}

function parkedKey(userId: number): string {
    return slotScopedKey(`${PARKED_SAVE_KEY_PREFIX}${userId}`);
}

/** `userId`'s parked save on this device, or null. */
export function readParkedSave(userId: number): ParkedSave | null {
    try {
        const raw = storage()?.getItem(parkedKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ParkedSave>;
        if (typeof parsed !== 'object' || parsed === null || parsed.userId !== userId || !parsed.blob) return null;
        const stamp = parsed.stamp;
        return {
            userId,
            parkedAt: typeof parsed.parkedAt === 'string' ? parsed.parkedAt : '',
            blob: parsed.blob,
            stamp: stamp && typeof stamp.savedAt === 'string' ? stamp : null,
            revision: typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) ? parsed.revision : null,
        };
    } catch {
        return null;
    }
}

/**
 * Park a save. True only when it was written AND reads back identical (the
 * story browser's backup rule): a quota error must never be mistaken for a
 * save kept safe, because the caller is about to replace the original.
 */
export function writeParkedSave(parked: ParkedSave): boolean {
    const store = storage();
    if (!store) return false;
    const key = parkedKey(parked.userId);
    const raw = JSON.stringify(parked);
    try {
        store.setItem(key, raw);
        if (store.getItem(key) === raw) return true;
    } catch {
        /* fall through: nothing usable was written */
    }
    try {
        store.removeItem(key);
    } catch {
        /* nothing was written */
    }
    return false;
}

export function removeParkedSave(userId: number): void {
    try {
        storage()?.removeItem(parkedKey(userId));
    } catch {
        /* it is replaced the next time this account is parked */
    }
}
