import { readSaveOwner } from '../../../core/services/sync/save-owner';
import { slotScopedKey } from '../../../core/services/save-slots/save-slot-pointer';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import { parseKitchenState } from '../lib/kitchen/kitchen-parse';

/**
 * Café days that closed while the save could not be written (doc 45 §16.4).
 * The results tell the player Spinda pays the day the next time they walk in,
 * so the closed day itself is kept until then, outside the save: in
 * `localStorage`, because what brings a closed save back is often a reload.
 *
 * Each day remembers whose save it belongs to and is only read back for that
 * one: another account signed in here must not be paid for it. Settling a day
 * twice is harmless (its pay-once key is on the ledger), so a day is dropped
 * only after it has been settled.
 */
export interface UnrecordedDay {
    /** The pay-once key: a service's id, or `runId:day`. */
    key: string;
    state: KitchenState;
    serviceKey: string;
    /** The game week, for a Weekly Shift. */
    week?: string;
}

interface StoredDay extends UnrecordedDay {
    owner: number | null;
}

export const UNRECORDED_DAYS_KEY = 'pmd.cafe.unrecordedDays';

function read(): StoredDay[] {
    let raw: unknown;
    try {
        raw = JSON.parse(localStorage.getItem(slotScopedKey(UNRECORDED_DAYS_KEY)) ?? '[]');
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) return [];
    return raw.filter(isRecord).flatMap(row => {
        const state = parseKitchenState(row['state']);
        if (!state || typeof row['key'] !== 'string' || typeof row['serviceKey'] !== 'string') return [];
        return [{
            key: row['key'],
            state,
            serviceKey: row['serviceKey'],
            ...(typeof row['week'] === 'string' ? { week: row['week'] } : {}),
            owner: typeof row['owner'] === 'number' ? row['owner'] : null,
        }];
    });
}

function write(days: readonly StoredDay[]): boolean {
    const key = slotScopedKey(UNRECORDED_DAYS_KEY);
    try {
        if (days.length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(days));
        return true;
    } catch {
        return false;
    }
}

/** The days still to settle on the save being played, oldest first. */
export function unrecordedDays(): UnrecordedDay[] {
    const owner = readSaveOwner();
    return read().filter(day => day.owner === owner);
}

/** Keep `day` for the next walk in. False when the device would not store it either. */
export function keepUnrecordedDay(day: UnrecordedDay): boolean {
    const owner = readSaveOwner();
    return write([...read().filter(row => row.key !== day.key || row.owner !== owner), { ...day, owner }]);
}

/** `key` is on the ledger now. */
export function dropUnrecordedDay(key: string): void {
    const owner = readSaveOwner();
    const days = read();
    const kept = days.filter(day => day.key !== key || day.owner !== owner);
    if (kept.length !== days.length) write(kept);
}
