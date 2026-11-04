import type { EntityStats } from '../turn-system/entity-types';
import { applyLevelUps, type LevelUpResult } from './level-up';

/**
 * What the level-up panel shows (owner brief 2026-11-04): who grew, from
 * which level to which, and every stat before and after.
 *
 * The "before" is a snapshot taken just ahead of `applyLevelUps`, and the
 * "after" what that same call left behind, so the panel reads the ONE stat
 * function the engine levels with. Nothing here restates a growth formula,
 * and a vitamin or band already on the body shows up as part of both ends
 * rather than being lost to a recompute from base stats.
 */

/** The six rows, in the order the panel lists them (top to bottom). */
export const LEVEL_UP_STAT_KEYS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const;
export type LevelUpStatKey = (typeof LEVEL_UP_STAT_KEYS)[number];

/** A level and the six stats at it (`hp` is MAX HP: leveling never heals). */
export type LevelStats = { readonly level: number } & Readonly<Record<LevelUpStatKey, number>>;

export interface LevelUpStatLine {
    readonly from: number;
    readonly to: number;
}

export interface LevelUpSummary {
    /** The entity's id: two level-ups of one body collapse into one panel. */
    readonly id: string;
    /** Display name (the species name, as the log and the HUD print it). */
    readonly name: string;
    /** Species for the portrait. */
    readonly species: string;
    readonly shiny: boolean;
    readonly fromLevel: number;
    readonly toLevel: number;
    readonly stats: Readonly<Record<LevelUpStatKey, LevelUpStatLine>>;
}

/** Who leveled: the slice of a dungeon entity the summary needs. */
export interface LevelUpSubject {
    readonly id: string;
    readonly speciesName: string;
    readonly isShiny?: boolean;
}

/** The level and the six stats, copied out of a live (mutable) stat block. */
export function levelStatsOf(stats: EntityStats): LevelStats {
    return {
        level: stats.level,
        hp: stats.maxHp,
        atk: stats.atk,
        def: stats.def,
        spAtk: stats.spAtk,
        spDef: stats.spDef,
        speed: stats.speed,
    };
}

/** The panel's data from the two ends of a level-up. */
export function levelUpSummary(subject: LevelUpSubject, before: LevelStats, after: LevelStats): LevelUpSummary {
    const stats = {} as Record<LevelUpStatKey, LevelUpStatLine>;
    for (const key of LEVEL_UP_STAT_KEYS) stats[key] = { from: before[key], to: after[key] };
    return {
        id: subject.id,
        name: subject.speciesName,
        species: subject.speciesName,
        shiny: subject.isShiny === true,
        fromLevel: before.level,
        toLevel: after.level,
        stats,
    };
}

/**
 * `applyLevelUps`, plus the panel's summary of what it did. Null summary
 * when nothing changed (the target level was not above the current one).
 */
export function applyLevelUpsWithSummary(
    subject: LevelUpSubject & { readonly stats: EntityStats },
    newLevel: number,
    genNum?: number,
): { result: LevelUpResult; summary: LevelUpSummary | null } {
    const before = levelStatsOf(subject.stats);
    const result = applyLevelUps(subject.stats, subject.speciesName, newLevel, genNum);
    if (result.levelsGained <= 0) return { result, summary: null };
    return { result, summary: levelUpSummary(subject, before, levelStatsOf(subject.stats)) };
}

/** Two level-ups of one body as one: the earlier start, the later end. */
export function mergeLevelUps(earlier: LevelUpSummary, later: LevelUpSummary): LevelUpSummary {
    const stats = {} as Record<LevelUpStatKey, LevelUpStatLine>;
    for (const key of LEVEL_UP_STAT_KEYS) {
        stats[key] = { from: earlier.stats[key].from, to: later.stats[key].to };
    }
    return {
        ...later,
        fromLevel: Math.min(earlier.fromLevel, later.fromLevel),
        toLevel: Math.max(earlier.toLevel, later.toLevel),
        stats,
    };
}

/**
 * Add a level-up to the waiting panels. A body that already has a panel
 * waiting gets that one widened (5 → 6 then 6 → 7 shows once, as 5 → 7);
 * anyone else joins the back of the queue.
 */
export function queueLevelUp(
    queue: readonly LevelUpSummary[],
    next: LevelUpSummary,
): LevelUpSummary[] {
    const at = queue.findIndex(waiting => waiting.id === next.id);
    if (at < 0) return [...queue, next];
    const out = [...queue];
    out[at] = mergeLevelUps(queue[at], next);
    return out;
}

/** `+N` for a row (a stat can only grow on a level-up; 0 shows as +0). */
export function statDelta(line: LevelUpStatLine): number {
    return line.to - line.from;
}
