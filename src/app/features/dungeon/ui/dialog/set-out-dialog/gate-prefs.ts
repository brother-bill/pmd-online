import { BALANCE } from '../../../../../shared/config/balance.config';

/**
 * The gate's per-device preferences, remembered on this device like the UI
 * scale, never in the save. Every read and write is guarded, so a private
 * window or blocked storage just starts from the default.
 *
 * - The rail's "Places with notices" filter (doc 69 §4 [N]).
 * - The carried-Poké warning's "Don't show again for 24 hours" (owner
 *   2026-12-06): until when it stays away.
 */
const NOTICES_ONLY_KEY = 'pmd:gate-notices-only';

export function readGateNoticesOnly(storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
    try {
        return storage?.getItem(NOTICES_ONLY_KEY) === '1';
    } catch {
        return false;
    }
}

export function writeGateNoticesOnly(value: boolean, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
    try {
        storage?.setItem(NOTICES_ONLY_KEY, value ? '1' : '0');
    } catch {
        /* not remembered; the filter still applies for this open */
    }
}

const MONEY_WARN_SNOOZE_KEY = 'pmd:gate-money-warn-snoozed-until';

/**
 * Whether Set Out should warn about the wallet carried in: above the
 * threshold, and not snoozed on this device. `snoozedUntil` is an epoch ms,
 * 0 for never; a snooze stamped in the future past its own length (a clock
 * set back) counts as expired rather than hiding the warning for good.
 */
export function shouldWarnCarriedMoney(
    wallet: number,
    now: number,
    snoozedUntil: number,
    threshold = BALANCE.dungeonMoneyWarnThreshold,
    snoozeMs = BALANCE.dungeonMoneyWarnSnoozeMs,
): boolean {
    if (!(wallet > threshold)) return false;
    return !(now < snoozedUntil && snoozedUntil - now <= snoozeMs);
}

export function readMoneyWarnSnoozedUntil(storage: Pick<Storage, 'getItem'> | null = safeStorage()): number {
    try {
        const until = Number(storage?.getItem(MONEY_WARN_SNOOZE_KEY) ?? 0);
        return Number.isFinite(until) && until > 0 ? until : 0;
    } catch {
        return 0;
    }
}

/** "Don't show again for 24 hours": stamped from `now`. */
export function snoozeMoneyWarn(
    now: number,
    storage: Pick<Storage, 'setItem'> | null = safeStorage(),
    snoozeMs = BALANCE.dungeonMoneyWarnSnoozeMs,
): void {
    try {
        storage?.setItem(MONEY_WARN_SNOOZE_KEY, String(now + snoozeMs));
    } catch {
        /* not remembered; the warning shows again next time */
    }
}

function safeStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}
