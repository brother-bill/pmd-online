import { isRecord } from '../../../../shared/lib/util/is-record';
import type { KitchenAssists } from '../../lib/kitchen/kitchen-machine';
import { NO_ASSISTS } from '../../lib/kitchen/kitchen-machine';
import { ASSIST_ROWS } from './assist-rows';

/**
 * The assists this player last took into the Weekly Shift (doc 45 §20.6),
 * so a replay starts with them set. A device preference in `localStorage`,
 * like the Work assist beside it (`work-mode.ts`), and never part of the
 * record: nothing that shows a weekly best says which assists were on.
 */
export const WEEKLY_ASSISTS_STORAGE_KEY = 'pmd:restaurant-weekly-assists';

/** The stored assists; a missing or unknown level reads as the standard one. */
export function readWeeklyAssists(): KitchenAssists {
    const assists = { ...NO_ASSISTS };
    let raw: unknown = null;
    try {
        raw = JSON.parse(localStorage.getItem(WEEKLY_ASSISTS_STORAGE_KEY) ?? 'null');
    } catch {
        // Unreadable or blocked storage is no preference.
    }
    if (!isRecord(raw)) return assists;
    for (const { key, values } of ASSIST_ROWS) {
        const level = raw[key];
        if (typeof level === 'number' && Number.isInteger(level) && level >= 0 && level < values.length) assists[key] = level;
    }
    return assists;
}

export function writeWeeklyAssists(assists: KitchenAssists): void {
    try {
        localStorage.setItem(WEEKLY_ASSISTS_STORAGE_KEY, JSON.stringify(assists));
    } catch {
        // A full or blocked store keeps the default; the setting is a convenience.
    }
}
