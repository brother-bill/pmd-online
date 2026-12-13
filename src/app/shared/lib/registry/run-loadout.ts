import { RUN_LOADOUT_LIMITS, type RunItemRow, type RunLoadout } from '@singularity/pmd-contracts';

/**
 * The bag a dungeon run carries, as api-time hears it (#6247, `RunLoadoutSchema`
 * in pmd-contracts).
 *
 * Why: once a run starts, the bag it carries is in no uploaded save (the
 * items moved out of the saved bag into the run). User 696's Sky Tower run
 * left no save and no run row, and the bag came back only from a database
 * restore. So every run grant (`RegistryService.requestRunGrant`, the one
 * request an entry already makes) carries the bag as it went in, and Rest and
 * leave's upload carries the bag as it was suspended (`SuspendedRunState`).
 *
 * Both are reports, never evidence the client acts on: the server compares
 * the loadout with the last save of its slot as a report-only signal, and
 * neither can refuse or slow an entry.
 */

/** One stack of a run bag, as the run store and a parked run hold it. */
export interface RunBagStack {
    readonly itemKey: string;
    readonly count: number;
}

/**
 * A run bag as loadout rows: one row per stack, in bag order, as the bag lays
 * it out (a stackable item's 99 to a slot, one slot per copy otherwise). Never
 * throws and always fits the wire: a stack with no item id or no copies is
 * left out, an id over the wire bound too (no item id is that long), a count
 * is clamped to the row bound, and the rows stop at `RUN_LOADOUT_LIMITS.rows`.
 */
export function runLoadout(stacks: readonly RunBagStack[]): RunLoadout {
    const rows: RunItemRow[] = [];
    for (const stack of stacks) {
        if (rows.length >= RUN_LOADOUT_LIMITS.rows) break;
        const row = loadoutRow(stack.itemKey, stack.count);
        if (row) rows.push(row);
    }
    return rows;
}

/**
 * What a run picked up since its entry: the bag minus the loadout it carried
 * in, counted per item and kept in bag order, one row per item. An item the
 * run used up is not loot, so a count that went down gives nothing. Bounded
 * as `runLoadout` is.
 */
export function runLoot(bag: RunLoadout, entry: RunLoadout): RunLoadout {
    const carried = new Map<string, number>();
    for (const row of entry) carried.set(row.itemId, (carried.get(row.itemId) ?? 0) + row.qty);
    const held = new Map<string, number>();
    for (const row of bag) held.set(row.itemId, (held.get(row.itemId) ?? 0) + row.qty);
    const rows: RunItemRow[] = [];
    for (const [itemId, qty] of held) {
        if (rows.length >= RUN_LOADOUT_LIMITS.rows) break;
        const row = loadoutRow(itemId, qty - (carried.get(itemId) ?? 0));
        if (row) rows.push(row);
    }
    return rows;
}

function loadoutRow(itemId: unknown, count: unknown): RunItemRow | null {
    if (typeof itemId !== 'string' || itemId.length === 0 || itemId.length > RUN_LOADOUT_LIMITS.itemIdChars) return null;
    if (typeof count !== 'number' || !Number.isFinite(count)) return null;
    const qty = Math.min(Math.floor(count), RUN_LOADOUT_LIMITS.rowQtyMax);
    return qty >= 1 ? { itemId, qty } : null;
}
