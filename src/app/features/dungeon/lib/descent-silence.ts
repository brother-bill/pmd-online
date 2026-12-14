import { DESCENT_SILENCE, type DescentSilenceRow } from '../config/descent-silence.config';

/**
 * What a floor of a story descent has lost (doc 71 §8): `wash` is the
 * graypatch's amount over the whole view (0 = full color, 1 = all gray), and
 * `music` is false where the floor plays no BGM.
 *
 * Pure and local: every client of a party derives the descent from the
 * starter's word (`DungeonRunService.descent`), so each one washes and
 * silences the same floors without a message.
 */
export interface DescentSilence {
    wash: number;
    music: boolean;
}

/** An ordinary floor: full color, its music on. */
export const NO_DESCENT_SILENCE: DescentSilence = Object.freeze({ wash: 0, music: true });

/**
 * The silence on `floor` of `dungeonId`. Nothing off a story descent (free
 * play walks the same floors in color), on a dungeon with no row, or on the
 * Keeper's floor and below it.
 */
export function descentSilence(
    dungeonId: string | null | undefined,
    floor: number,
    storyDescent: boolean,
    rows: readonly DescentSilenceRow[] = DESCENT_SILENCE,
): DescentSilence {
    if (!storyDescent || !dungeonId) return NO_DESCENT_SILENCE;
    const row = rows.find(candidate => candidate.dungeonId === dungeonId);
    if (!row || !Number.isFinite(floor) || floor >= row.keeperFloor) return NO_DESCENT_SILENCE;
    return { wash: washOn(row, floor), music: floor < row.musicOffFrom };
}

function washOn(row: DescentSilenceRow, floor: number): number {
    if (floor < row.washFrom) return 0;
    if (floor >= row.washFull) return 1;
    const span = row.washFull - row.washFrom;
    return row.washAtFrom + ((1 - row.washAtFrom) * (floor - row.washFrom)) / span;
}
