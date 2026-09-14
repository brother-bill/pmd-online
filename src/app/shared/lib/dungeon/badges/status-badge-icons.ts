import type { PMDStatStages } from '../../pokemon-data';

/**
 * Which `icon/` sheet each non-status indicator draws (design doc 30 §3.1).
 *
 * The status badges themselves are keyed off `STATUS_META[type].icon` — one
 * row per status, next to that status's messages and durations. What lives
 * here is everything the status table has no row for: the stat-stage arrows
 * and the three aggro markers.
 *
 * Every key is `<Family>_<Color>.None`, the manifest's own key shape, and is
 * held against the shipped manifest by `status-badge-icons.spec.ts`.
 */

/** The category all of these come from. */
export const BADGE_CATEGORY = 'icon' as const;

/**
 * Arrow colour per stat, verbatim from doc 30 §3.1 (Atk red, Def blue, SpA
 * purple, SpD green, Spe yellow, Acc/Eva white).
 *
 * Keyed by `PMDStatStages` so a new stage stat cannot be added without
 * giving it a colour — including `speed`, which is not a 0–20 stage at all
 * but the travel LEVEL (combat-resolver `stepTravelSpeed`). A slow still
 * costs the target actions, so it still gets an arrow.
 */
export const STAT_ARROW_COLOR: Record<keyof PMDStatStages, string> = {
    atk: 'Red',
    def: 'Blue',
    spAtk: 'Purple',
    spDef: 'Green',
    speed: 'Yellow',
    accuracy: 'White',
    evasion: 'White',
};

/** The `icon/` key for one stat's rise/fall arrow, or null for a stat we don't draw. */
export function statArrowIcon(stat: string, delta: number): string | null {
    const color = STAT_ARROW_COLOR[stat as keyof PMDStatStages];
    if (!color || delta === 0) return null;
    return `Arrow_${delta > 0 ? 'Up' : 'Down'}_${color}.None`;
}

/**
 * The three AI moods the dungeon can already tell us about (doc 30 §3.1).
 * These are READ from state the enemy AI keeps for its own reasons — the
 * marker never decides anything.
 */
export type AggroMarker = 'notice' | 'lost' | 'confused';

export const AGGRO_MARKER_ICONS: Record<AggroMarker, string> = {
    /** It just picked the leader up: the PMD "!". */
    notice: 'Exclaim_Red.None',
    /** Its memory of where you were has run out (BALANCE.aiMemoryTurns). */
    lost: 'Question_Blue.None',
    /** Confused: it is about to walk somewhere it did not choose. */
    confused: 'Cycle_Purple.None',
};
