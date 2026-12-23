import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { RUN_DAYS } from '../../config/restaurant/days.config';
import { cafeLevel, starsToNextLevel, weeklyBestOf } from '../../lib/economy/restaurant-records';
import type { PmdRestaurantRecord, RestaurantWeeklyBest } from '../../lib/economy/restaurant-records';

/**
 * Spinda's records board (doc 45 §16.5), as numbers: the café's level, the
 * best run, this week's Weekly Shift, the best day on each layout, runs
 * completed and the milestones as a trophy grid. Pure over the save record, so what the board says is
 * exactly what the record holds.
 */

export interface RecordsBoardLayoutRow {
    blueprintId: string;
    nameKey: string;
    /** null: never cooked on it. */
    best: { score: number; stars: number } | null;
}

export interface RecordsBoardView {
    level: number;
    xp: number;
    /** Stars to the next level, or null at the top. */
    next: number | null;
    bestRun: { days: number; of: number; takings: number } | null;
    runsCompleted: number;
    /** Your best at this week's Weekly Shift, or null before you finish one (doc 45 §20.3). */
    weekly: RestaurantWeeklyBest | null;
    /** Every launch layout, in catalogue order — an uncooked one says so. */
    layouts: RecordsBoardLayoutRow[];
    /** Milestone ids earned, in the order earned. */
    milestones: string[];
    /** Nothing on the board yet. */
    empty: boolean;
}

/** `week` is the game week now (`ServerClock.gameWeek()`): an older week's best is not this week's. */
export function recordsBoardOf(record: PmdRestaurantRecord, week: string): RecordsBoardView {
    const layouts = BLUEPRINTS.map(blueprint => ({
        blueprintId: blueprint.id,
        nameKey: blueprint.nameKey,
        best: record.best[blueprint.id] ? { ...record.best[blueprint.id] } : null,
    }));
    const bestRun = record.bestRun
        ? { days: record.bestRun.days, of: RUN_DAYS, takings: record.bestRun.takings }
        : null;
    const milestones = [...(record.milestones ?? [])];
    const runsCompleted = record.runsCompleted ?? 0;
    const weekly = weeklyBestOf(record, week);
    return {
        level: cafeLevel(record.xp),
        xp: record.xp,
        next: starsToNextLevel(record.xp),
        bestRun,
        runsCompleted,
        weekly,
        layouts,
        milestones,
        empty: !bestRun && !weekly && milestones.length === 0 && runsCompleted === 0 && layouts.every(row => !row.best),
    };
}
