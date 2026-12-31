import { isRecord } from '../util/is-record';

/**
 * How often this save has cleared each dungeon (doc 105 §4, "By clears"), on
 * `PmdTownRecords.dungeonClears`. `PmdProgress.clearedIds` says only that a
 * dungeon was cleared, never how often.
 *
 * - Counted from the update that added it. A dungeon cleared before that has
 *   no row until its next clear, which counts as its second.
 * - A run counts once. A page that closes while a clear is being settled
 *   settles the same run again when it is resumed, so each dungeon keeps the
 *   last run it counted. One is enough: a dungeon parks one run at a time.
 *
 * Pure, and tolerant of whatever the save holds: nothing upstream checks the
 * town records' shape.
 */
export interface PmdDungeonClearsRecord {
    v: 1;
    /** Dungeon id → its clears. */
    byDungeon: Record<string, DungeonClears>;
}

export interface DungeonClears {
    count: number;
    /** The last run counted (`runMark`). */
    run: string;
}

/** The run that cleared a dungeon. A seed can be played again as a fresh run, with a salt of its own; a resume keeps the salt. */
export interface ClearedRun {
    dungeonId: string;
    runSeed: number;
    /** `DungeonRunService.coatSalt`. */
    coatSalt: number;
}

function runMark({ runSeed, coatSalt }: ClearedRun): string {
    return `${runSeed}:${coatSalt}`;
}

function rowOf(stored: unknown, dungeonId: string): DungeonClears | null {
    const rows = isRecord(stored) ? stored['byDungeon'] : undefined;
    const row = isRecord(rows) && Object.hasOwn(rows, dungeonId) ? rows[dungeonId] : undefined;
    if (!isRecord(row)) return null;
    const { count, run } = row;
    if (!Number.isSafeInteger(count) || (count as number) < 1) return null;
    return { count: count as number, run: typeof run === 'string' ? run : '' };
}

/** The clears counted for `dungeonId`: 0 for one not cleared since the count began. */
export function dungeonClearsOf(stored: unknown, dungeonId: string): number {
    return rowOf(stored, dungeonId)?.count ?? 0;
}

/**
 * The record after `run` cleared its dungeon, or null when that run is
 * counted already. `clearedBefore`: the save had cleared the dungeon before
 * this run, which is one clear where the count has none.
 */
export function withDungeonClear(stored: unknown, run: ClearedRun, clearedBefore: boolean): PmdDungeonClearsRecord | null {
    const row = rowOf(stored, run.dungeonId);
    const mark = runMark(run);
    if (row?.run === mark) return null;
    const rows = isRecord(stored) && isRecord(stored['byDungeon']) ? stored['byDungeon'] as Record<string, DungeonClears> : {};
    const count = (row?.count ?? (clearedBefore ? 1 : 0)) + 1;
    return { v: 1, byDungeon: { ...rows, [run.dungeonId]: { count, run: mark } } };
}
