import { levelForXp, xpForLevel } from '../../../../../shared/lib/xp-engine/xp-engine';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';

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
}

/**
 * EXP toward the next level, from the Pokémon's REAL total.
 *
 * A first-clear-capped body fights at `level` (the cap) while `xp` keeps
 * banking its real total (`EntityStats.levelCap`), so the bar reads the real
 * level off the XP, not the capped one: it is the bar the Pokémon will level
 * on once the cap lifts. `xp` is lazily seeded, so a body without one sits at
 * the start of its level.
 */
export function expProgress(stats: ExpStats): ExpProgress {
    const level = stats.xp === undefined ? stats.level : Math.max(stats.level, levelForXp(stats.xp));
    if (level >= MAX_LEVEL) return { percent: 100, next: null };
    const floor = xpForLevel(level);
    const ceil = xpForLevel(level + 1);
    const xp = stats.xp ?? floor;
    const span = ceil - floor;
    const percent = span > 0 ? Math.floor(((xp - floor) / span) * 100) : 0;
    return { percent: Math.min(100, Math.max(0, percent)), next: level + 1 };
}
