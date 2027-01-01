import type { EntityStats } from '../turn-system/entity-types';
import { entityName } from '../turn-system/log-ref';
import { megaFormeByName } from '../../../../shared/lib/pokemon-data';
import type { PortraitLooks } from '../../../../shared/lib/portraits/species-portrait';
import { applyLevelUps, type LevelUpResult } from './level-up';
import { LEVEL_UP_STAT_KEYS, type LevelUpStatKey, type LevelUpStatLine, type LevelUpSummary } from '../../../../shared/types/level-up';

/** A level and the six stats at it (`hp` is MAX HP: leveling never heals). */
export type LevelStats = { readonly level: number } & Readonly<Record<LevelUpStatKey, number>>;

/** Who leveled: the slice of a dungeon entity the summary needs. */
export interface LevelUpSubject {
    readonly id: string;
    readonly speciesName: string;
    /** The forme it stands in (`DungeonEntity.formeSpecies`): it grows as that one. */
    readonly formeSpecies?: string;
    /** Its Mega's suffix (`DungeonEntity.megaForme`), read for Mega Zygarde alone (`growsAs`). */
    readonly megaForme?: string;
    /** The player's own name for it (`DungeonEntity.nickname`). */
    readonly nickname?: string;
    readonly isShiny?: boolean;
    /** What its face shows beyond that (`DungeonEntity.looks`). */
    readonly looks?: PortraitLooks;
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
        name: entityName(subject),
        species: subject.speciesName,
        shiny: subject.isShiny === true,
        ...(subject.looks ? { looks: subject.looks } : {}),
        fromLevel: before.level,
        toLevel: after.level,
        stats,
    };
}

/**
 * The species whose growth a level adds: the forme it stands in. Mega Zygarde
 * grows as itself, because it has twice its species' base HP: with Zygarde's
 * growth, taking the stone off would leave it with less HP than it came with.
 * Every other Mega still grows as its own species.
 */
function growsAs({ speciesName, formeSpecies, megaForme }: LevelUpSubject): string {
    const mega = megaForme ? megaFormeByName(speciesName, megaForme) : undefined;
    return mega?.from ? mega.megaSpecies : (formeSpecies ?? speciesName);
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
    const result = applyLevelUps(subject.stats, growsAs(subject), newLevel, genNum);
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
