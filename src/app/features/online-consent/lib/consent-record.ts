import { ONLINE_CONSENT_VERSION } from '@singularity/pmd-contracts';

/**
 * This device's memory of an account's acceptance of the online-play notice:
 * `{ userId, version }` in localStorage. It is what the gate falls back on
 * when api-time cannot be asked (`OnlineConsentService`): an account that has
 * accepted the notice as it reads now is not shut out of a party by an
 * outage. It is never what grants consent; only `POST /pmd/online/consent`
 * does that, and api-time still checks its own record before a world ticket
 * or TURN credentials.
 *
 * Written whenever api-time says the account has accepted the current
 * version, and cleared when api-time says it has not.
 */
const STORAGE_KEY = 'pmd.online.consent';

interface ConsentRecord {
    userId: number;
    version: number;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function read(): ConsentRecord | null {
    try {
        const raw = storage()?.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const { userId, version } = parsed as Partial<ConsentRecord>;
        return Number.isInteger(userId) && Number.isInteger(version) ? { userId: userId!, version: version! } : null;
    } catch {
        return null;
    }
}

/** Has `userId` accepted the notice at this build's `ONLINE_CONSENT_VERSION` (or later) on this device? */
export function recordedConsent(userId: number | null): boolean {
    if (userId === null) return false;
    const record = read();
    return record !== null && record.userId === userId && record.version >= ONLINE_CONSENT_VERSION;
}

/** Remember that `userId` has accepted the notice at `version`. */
export function recordConsent(userId: number, version: number): void {
    try {
        storage()?.setItem(STORAGE_KEY, JSON.stringify({ userId, version } satisfies ConsentRecord));
    } catch {
        /* a full or blocked quota costs the outage fallback, nothing more */
    }
}

/** Forget `userId`'s acceptance (api-time said it is not current). Another account's record is kept. */
export function forgetConsent(userId: number): void {
    if (read()?.userId !== userId) return;
    try {
        storage()?.removeItem(STORAGE_KEY);
    } catch {
        /* nothing to undo */
    }
}
