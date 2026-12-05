import { xpToNextLevel } from '../../../../../shared/lib/xp-engine/xp-engine';

/** The slice of `EntityStats` the EXP bar reads. */
export interface ExpStats {
    readonly level: number;
    readonly xp?: number;
}

/** How far along the leader is toward the next level (doc 69 §3 [G]). */
export interface ExpProgress {
    /** 0-100, whole numbers; 100 at the top level. */
    readonly percent: number;
    /** The level the bar fills toward, or null at the top level. */
    readonly next: number | null;
    /** EXP still to earn before `next`, or null at the top level. */
    readonly remaining: number | null;
}

/**
 * EXP toward the next level, from the Pokémon's REAL total (`xpToNextLevel`).
 *
 * A first-clear-capped body fights at `level` (the cap) while `xp` keeps
 * banking its real total (`EntityStats.levelCap`), so the bar reads the real
 * level off the XP, not the capped one: it is the bar the Pokémon will level
 * on once the cap lifts.
 */
export function expProgress(stats: ExpStats): ExpProgress {
    const toNext = xpToNextLevel(stats.level, stats.xp);
    if (!toNext) return { percent: 100, next: null, remaining: null };
    const percent = toNext.span > 0 ? Math.floor((toNext.into / toNext.span) * 100) : 0;
    return { percent: Math.min(100, Math.max(0, percent)), next: toNext.next, remaining: toNext.remaining };
}
