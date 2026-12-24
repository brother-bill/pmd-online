import { isRecord } from '../util/is-record';

/**
 * The bosses this save was already given, kept apart from the parked run
 * (`PmdTownRecords.bossesTaken`). The parked row names the boss it took
 * (`PmdRunState.bossTakenFloor`), and the mark went with the row: a guest who
 * recruited a boss, reloaded, gave its parked run up and followed the host's
 * resume of that run was asked by the same boss again (owner 2026-12-23:
 * "need to make sure people can't duplicate").
 */
export interface PmdBossesTakenRecord {
    v: 1;
    /** Oldest first, at most `BOSS_MARKS_MAX`. */
    marks: string[];
}

/** A boss met on one run. */
export interface BossMet {
    /** The id the run parks under (a dungeon's, or the Pit's). */
    dungeonId: string;
    runSeed: number;
    /**
     * The run's coat salt (`DungeonRunService.coatSalt`). A seed can be played
     * again (a shared one), and that is a fresh run with its own boss; a
     * resume keeps the salt, and the party is told it.
     */
    coatSalt: number;
    floor: number;
    /**
     * The spawn slot, for one member of a boss that fights as a group (Tiny
     * Woods' Bidoof): each shiny one asks, so each is marked on its own.
     * Absent for a single boss.
     */
    slot?: number;
}

/** The most marks kept. A Pit run leaves one a trial; a mark only matters while its run can be resumed. */
export const BOSS_MARKS_MAX = 64;

function markOf({ dungeonId, runSeed, coatSalt, floor, slot }: BossMet): string {
    const mark = `${dungeonId}:${runSeed}:${coatSalt}:${floor}`;
    return slot === undefined ? mark : `${mark}:${slot}`;
}

/** The stored marks, whatever the save holds. */
function marksOf(stored: unknown): string[] {
    const marks = isRecord(stored) ? stored['marks'] : undefined;
    return Array.isArray(marks) ? marks.filter((mark): mark is string => typeof mark === 'string') : [];
}

export function bossWasTaken(stored: unknown, boss: BossMet): boolean {
    return marksOf(stored).includes(markOf(boss));
}

/** The record with `boss` marked as the newest, or unmarked; the oldest go past the bound. */
export function withBossTaken(stored: unknown, boss: BossMet, taken: boolean): PmdBossesTakenRecord {
    const mark = markOf(boss);
    const rest = marksOf(stored).filter(other => other !== mark);
    return { v: 1, marks: (taken ? [...rest, mark] : rest).slice(-BOSS_MARKS_MAX) };
}
