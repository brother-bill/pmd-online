import { SAVE_ERRORS, SaveResponseSchema, type PmdSaveBlob } from '@singularity/pmd-contracts';

/**
 * The save revision handshake, the client's half (#2669; contract:
 * `SaveRevisionSchema` in pmd-contracts' save-schema).
 *
 * api-time keeps a revision counter per save, and moves it when the save is
 * replaced behind this device's back — an admin restore, a fix, a reset to
 * nothing. Every response says which revision it reflects. The device keeps
 * the revision it last ADOPTED, sends it with every PUT as `basedOnRevision`,
 * and the rule is the server's: a PUT based on a revision below the server's
 * is refused 409 `save.superseded`, and the device adopts the server copy
 * instead of pushing its stale one back over it.
 *
 * Absent means 0 on both sides, so a save nobody replaced (and an api-time
 * that predates the field) behaves exactly as before.
 *
 * ## localStorage, not RxDB
 *
 * For `last-synced.ts`'s reason: adopting a save wipes and refills every RxDB
 * collection, which is the moment this value is written. It carries the
 * account it was written under, so another account's revision is read as 0
 * rather than mistaken for this one's.
 */
export const SAVE_REVISION_KEY = 'pmd.sync.revision';

/**
 * One line to say after the page reloads (`transfer.*` keys, for the notice
 * banner). Adopting a reset throws the local save away and reloads, and the
 * banner is gone with the page — so the line is parked here and the next
 * `SyncService` raises it.
 */
export const SAVE_REVISION_NOTICE_KEY = 'pmd.sync.revisionNotice';

/** A server copy at a newer revision: the blob to adopt, or null for "start over". */
export interface ServerSave {
    readonly blob: PmdSaveBlob | null;
    readonly revision: number;
}

/**
 * The revision `userId` last adopted, or null when this device has never
 * recorded one for that account (a build from before the handshake, a fresh
 * profile, another account's record). The caller decides what null means —
 * the contract's default is 0.
 */
export function readAdoptedRevision(userId: number | null): number | null {
    try {
        const raw = localStorage.getItem(SAVE_REVISION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { revision?: unknown; userId?: unknown };
        const owner = typeof parsed.userId === 'number' ? parsed.userId : null;
        if (owner !== null && userId !== null && owner !== userId) return null;
        const revision = parsed.revision;
        return typeof revision === 'number' && Number.isInteger(revision) && revision >= 0 ? revision : null;
    } catch {
        return null;
    }
}

export function writeAdoptedRevision(revision: number, userId: number | null): void {
    try {
        localStorage.setItem(SAVE_REVISION_KEY, JSON.stringify({ revision, userId }));
    } catch {
        /* storage full or disabled: the next PUT is refused and adopts again */
    }
}

/** The revision a save response reflects (`revision`, absent = 0). */
export function responseRevision(body: unknown): number {
    const parsed = SaveResponseSchema.pick({ revision: true }).safeParse(body ?? {});
    return parsed.success ? (parsed.data.revision ?? 0) : 0;
}

/**
 * Is this 409 the revision refusal, rather than the `savedAt` one that asks
 * the player? Read from `code` or `message`, as every keyed api-time refusal is.
 */
export function isSuperseded(body: unknown): boolean {
    if (typeof body !== 'object' || body === null) return false;
    const fields = body as Record<string, unknown>;
    return fields['code'] === SAVE_ERRORS.superseded || fields['message'] === SAVE_ERRORS.superseded;
}

export function parkRevisionNotice(key: string): void {
    try {
        localStorage.setItem(SAVE_REVISION_NOTICE_KEY, key);
    } catch {
        /* the reset still happened; it just goes unannounced */
    }
}

/** The parked line, taken (so it is said once). */
export function takeRevisionNotice(): string | null {
    try {
        const key = localStorage.getItem(SAVE_REVISION_NOTICE_KEY);
        if (key) localStorage.removeItem(SAVE_REVISION_NOTICE_KEY);
        return key;
    } catch {
        return null;
    }
}
