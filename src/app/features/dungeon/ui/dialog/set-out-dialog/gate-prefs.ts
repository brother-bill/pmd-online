import { BALANCE } from '../../../../../shared/config/balance.config';
import { isPromptSnoozed, readPromptSnoozedUntil, snoozePrompt } from '../../../lib/prompt-snooze';

/**
 * The gate's per-device preferences, remembered on this device like the UI
 * scale, never in the save. Every read and write is guarded, so a private
 * window or blocked storage just starts from the default.
 *
 * - The rail's "Places with notices" filter (doc 69 §4 [N]).
 * - The carried-Poké warning's "Don't show again for 24 hours" (owner
 *   2026-12-06): until when it stays away.
 * - The region Free Exploration shows (owner 2026-12-12, #6365 item 3):
 *   the last one picked on the region strip or the map.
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

const REGION_KEY = 'pmd:gate-region';

/** The region last picked on this device, as stored: unchecked, or null when none (or storage is blocked). */
export function readGateRegion(storage: Pick<Storage, 'getItem'> | null = safeStorage()): string | null {
    try {
        const value = storage?.getItem(REGION_KEY);
        return value ? value : null;
    } catch {
        return null;
    }
}

export function writeGateRegion(regionId: string, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
    try {
        storage?.setItem(REGION_KEY, regionId);
    } catch {
        /* not remembered; the pick still holds for this open */
    }
}

/**
 * The region Free Exploration opens on: the one remembered on this device
 * while it is still a region the player has reached, else the most recently
 * reached (the last arrived in route order), else the first. An unknown id
 * (a region renamed or removed since) and a shut one both fall back: a pick
 * read back never opens the gate on a list with nothing to enter.
 */
export function gateRegionDefault(
    stored: string | null,
    regions: readonly { readonly id: string }[],
    isArrived: (regionId: string) => boolean,
): string | null {
    if (stored && regions.some(region => region.id === stored) && isArrived(stored)) return stored;
    let latest: string | null = null;
    for (const region of regions) if (isArrived(region.id)) latest = region.id;
    return latest ?? regions[0]?.id ?? null;
}

const MONEY_WARN_SNOOZE_KEY = 'pmd:gate-money-warn-snoozed-until';

/**
 * Whether Set Out should warn about the wallet carried in: above the
 * threshold, and not snoozed on this device (`isPromptSnoozed`, which also
 * expires a stamp from a clock set back). `snoozedUntil` is an epoch ms, 0
 * for never.
 */
export function shouldWarnCarriedMoney(
    wallet: number,
    now: number,
    snoozedUntil: number,
    threshold = BALANCE.dungeonMoneyWarnThreshold,
    snoozeMs = BALANCE.dungeonMoneyWarnSnoozeMs,
): boolean {
    if (!(wallet > threshold)) return false;
    return !isPromptSnoozed(now, snoozedUntil, snoozeMs);
}

export function readMoneyWarnSnoozedUntil(storage: Pick<Storage, 'getItem'> | null = safeStorage()): number {
    return readPromptSnoozedUntil(MONEY_WARN_SNOOZE_KEY, storage);
}

/** "Don't show again for 24 hours": stamped from `now`. */
export function snoozeMoneyWarn(
    now: number,
    storage: Pick<Storage, 'setItem'> | null = safeStorage(),
    snoozeMs = BALANCE.dungeonMoneyWarnSnoozeMs,
): void {
    snoozePrompt(MONEY_WARN_SNOOZE_KEY, now, snoozeMs, storage);
}

function safeStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}
