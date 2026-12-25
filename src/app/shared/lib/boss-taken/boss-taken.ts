import { hashString } from '@singularity/pmd-contracts';
import { isRecord } from '../util/is-record';
import type { ShinyCoat } from '../recruit-ask/recruit-ask';

/**
 * The bosses this save was already given, kept apart from the parked run
 * (`PmdTownRecords.bossesTaken`). The parked row names the boss it took
 * (`PmdRunState.bossTakenFloor`), and the mark went with the row: a guest who
 * recruited a boss, reloaded, gave its parked run up and followed the host's
 * resume of that run was asked by the same boss again (owner 2026-12-23:
 * "need to make sure people can't duplicate"). A wild shiny that joined is
 * marked here too, by its coat draw (`ShinyMet`).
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

/** One run, as the marks name it: a parked run's id, its seed and its coat salt (`BossMet`). */
export type RunMet = Pick<BossMet, 'dungeonId' | 'runSeed' | 'coatSalt'>;

/** A wild shiny met on one run: which floor, and which coat draw there. */
export type ShinyMet = RunMet & ShinyCoat;

/** The most marks kept. A Pit run leaves one a trial and one a mini boss; a mark only matters while its run can be resumed. */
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

/** Apart from a boss's mark: a slot is a bare number, a coat draw never is. */
function shinyMarkOf({ draw, ...floor }: ShinyMet): string {
    return `${markOf(floor)}:coat-${draw}`;
}

export function bossWasTaken(stored: unknown, boss: BossMet): boolean {
    return marksOf(stored).includes(markOf(boss));
}

export function shinyWasTaken(stored: unknown, shiny: ShinyMet): boolean {
    return marksOf(stored).includes(shinyMarkOf(shiny));
}

/** The shinies of `run` that already joined, on any of its floors. */
export function shiniesTakenOn(stored: unknown, { dungeonId, runSeed, coatSalt }: RunMet): ShinyCoat[] {
    const run = `${dungeonId}:${runSeed}:${coatSalt}:`;
    return marksOf(stored).flatMap(mark => {
        const coat = mark.startsWith(run) ? /^(\d+):coat-(\d+)$/.exec(mark.slice(run.length)) : null;
        return coat ? [{ floor: Number(coat[1]), draw: Number(coat[2]) }] : [];
    });
}

/**
 * The roster id a shiny joins under: the same one however often it is asked
 * about and on whichever page, so the roster can hold it only once.
 */
export function shinyRosterId(shiny: ShinyMet, species: string): string {
    const mark = shinyMarkOf(shiny);
    const slug = species.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    return `${slug}-${hashString(mark).toString(36)}${hashString(`${mark}:${species}`).toString(36)}`;
}

/** The record with `boss` marked as the newest, or unmarked; the oldest go past the bound. */
export function withBossTaken(stored: unknown, boss: BossMet, taken: boolean): PmdBossesTakenRecord {
    return withMark(stored, markOf(boss), taken);
}

/** The record with `shiny` marked as the newest. */
export function withShinyTaken(stored: unknown, shiny: ShinyMet): PmdBossesTakenRecord {
    return withMark(stored, shinyMarkOf(shiny), true);
}

function withMark(stored: unknown, mark: string, taken: boolean): PmdBossesTakenRecord {
    const rest = marksOf(stored).filter(other => other !== mark);
    return { v: 1, marks: (taken ? [...rest, mark] : rest).slice(-BOSS_MARKS_MAX) };
}
