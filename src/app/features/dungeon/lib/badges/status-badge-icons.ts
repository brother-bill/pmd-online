import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_PMD_STAT_STAGES, type PMDStatStages } from '../../../../shared/lib/pokemon-data';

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

/** A persistent arrow: which way, and the sheet that draws it. */
export interface PersistentStatArrow {
    direction: 'up' | 'down';
    icon: string;
}

/**
 * The live numbers the persistent arrows read — an entity's `stats`, narrowed
 * to the two places a stat change can actually land. Both are optional and
 * nullable so a half-built entity, a peer mirror or a spec double reads as
 * "neutral" rather than throwing on the turn loop's path.
 */
export interface StatStageReading {
    statStages?: Readonly<Partial<Record<keyof PMDStatStages, number>>> | null;
    /** PMD travel LEVEL (0.5 / 1 / 2-4), NOT a 0–20 stage. Neutral is 1. */
    travelSpeed?: number | null;
}

/**
 * Every stat away from neutral, worst first, measured in MAINLINE stages so a
 * 0–20 table entry and a travel level are comparable numbers.
 *
 * "Neutral" is `DEFAULT_PMD_STAT_STAGES` itself rather than a literal 10:
 * that table IS the definition — it is what a fresh entity starts at and what
 * a Wonder Tile restores — and it is also why `speed` is skipped here. That
 * key defaults to 1, not 10; it is a vestige, and the real speed change is a
 * travel LEVEL (`stepTravelSpeed`), handled below on its own scale.
 */
function offNeutral(reading: StatStageReading): { stat: string; delta: number }[] {
    const off: { stat: string; delta: number }[] = [];
    for (const stat of Object.keys(STAT_ARROW_COLOR) as (keyof PMDStatStages)[]) {
        if (stat === 'speed') continue;
        const value = reading.statStages?.[stat];
        if (typeof value !== 'number') continue;
        const delta = (value - DEFAULT_PMD_STAT_STAGES[stat]) / BALANCE.pmdStagesPerMainlineStage;
        if (delta !== 0) off.push({ stat, delta });
    }
    const speed = reading.travelSpeed ?? 1;
    // Half speed is one level down however it is spelled; 2–4 are levels up.
    if (speed !== 1) off.push({ stat: 'speed', delta: speed < 1 ? -1 : speed - 1 });
    return off;
}

/**
 * The PERSISTENT arrows for everything currently away from neutral: at most
 * one per direction, down first.
 *
 * The one-shot `showStatStageChange` arrows say "this just changed"; these say
 * "this is still true", and they stay in the row until the stat comes home —
 * turns expiring, a Wonder Tile, the stairs, anything. Both are drawn, because
 * they answer different questions and PMD shows both.
 *
 * **Why one arrow per direction and not one per stat.** The row holds four
 * badges before it is wider than three tiles and reads as a smear
 * (`statusBadgeMaxInRow`), and Screech + String Shot + Sand-Attack is already
 * three of them on top of whatever statuses are riding along. So the arrows
 * AGGREGATE: everything below neutral collapses into one down arrow,
 * everything above into one up arrow. The SHAPE carries the whole signal —
 * WCAG 1.4.1, and the reason direction is never left to colour — and the
 * colour is then free to name the stat that has moved furthest that way, which
 * is the one the player most wants to know about. Ties go to the first stat in
 * `STAT_ARROW_COLOR`, so two clients watching the same Pokémon pick the same
 * colour. The exact per-stat numbers were never on the sprite anyway; they are
 * in the log and the HUD.
 */
export function persistentStatArrows(
    reading: StatStageReading | null | undefined,
): PersistentStatArrow[] {
    if (!reading) return [];
    let worst: { stat: string; delta: number } | null = null;
    let best: { stat: string; delta: number } | null = null;
    for (const entry of offNeutral(reading)) {
        if (entry.delta < 0 && (!worst || entry.delta < worst.delta)) worst = entry;
        if (entry.delta > 0 && (!best || entry.delta > best.delta)) best = entry;
    }
    const arrows: PersistentStatArrow[] = [];
    // Down first: the debuff is the one the player is asking about.
    for (const [direction, entry] of [
        ['down', worst],
        ['up', best],
    ] as const) {
        const icon = entry && statArrowIcon(entry.stat, entry.delta);
        if (icon) arrows.push({ direction, icon });
    }
    return arrows;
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
