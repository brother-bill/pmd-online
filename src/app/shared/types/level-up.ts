import type { PortraitLooks } from '../lib/portraits/species-portrait';

/** The six rows, in the order the panel lists them (top to bottom). */
export const LEVEL_UP_STAT_KEYS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const;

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

export type LevelUpStatKey = (typeof LEVEL_UP_STAT_KEYS)[number];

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
    /** The form it arrived as, its look and its spots, for the portrait. */
    readonly looks?: PortraitLooks;
    readonly fromLevel: number;
    readonly toLevel: number;
    readonly stats: Readonly<Record<LevelUpStatKey, LevelUpStatLine>>;
}
