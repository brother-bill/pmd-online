/**
 * Crafting's save record (doc 53 §5): which recipes this player knows, on
 * `PmdTownRecords.crafting`. A recipe becomes known from the starter set
 * (§3.2) or a recipe scroll (§3.3), and is never forgotten, so the set only
 * ever grows.
 *
 * Ids this build does not recognise are KEPT. A save written by a newer
 * build (a phone) and opened by an older one (a laptop) would otherwise lose
 * the newer recipes here and push that loss back up on the next sync. The
 * recipe table filters `known` when it is displayed, never when it is stored.
 */
export interface PmdCraftingRecord {
    /** This record's own version. */
    v: 1;
    /** Known recipe ids — sorted, de-duplicated, possibly from a newer build. */
    known: string[];
}

/**
 * A bound on what a stored record can hold, so a corrupt or hostile blob
 * cannot grow every read without limit. Far above any recipe table; not a
 * tuning number.
 */
const MAX_KNOWN = 1024;

export function emptyCraftingRecord(): PmdCraftingRecord {
    return { v: 1, known: [] };
}

/** `ids` as stored: non-empty strings only, each once, sorted, bounded. */
function canonical(ids: readonly unknown[]): string[] {
    const kept = ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
    return [...new Set(kept)].sort().slice(0, MAX_KNOWN);
}

/**
 * The record as stored, read defensively: `townRecords` is `z.unknown()` in
 * the save contract, so nothing upstream has checked this shape. Non-strings
 * and duplicates are dropped; unknown recipe ids are not (see the file doc).
 */
export function craftingRecordOf(raw: unknown): PmdCraftingRecord {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return emptyCraftingRecord();
    const known = (raw as Record<string, unknown>)['known'];
    if (!Array.isArray(known)) return emptyCraftingRecord();
    return { v: 1, known: canonical(known) };
}

/** The record with `ids` known — the same object when every one already was (a no-op write). */
export function learnRecipes(record: PmdCraftingRecord, ids: readonly string[]): PmdCraftingRecord {
    const fresh = ids.filter(id => typeof id === 'string' && id.length > 0 && !record.known.includes(id));
    if (!fresh.length) return record;
    return { v: 1, known: canonical([...record.known, ...fresh]) };
}
