import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { storyDescentDungeon, storyDescentFor } from '../../../../shared/config/story-descents.config';

/**
 * The story descent (doc 68 §3.9) a parked expedition resumes as: the boss
 * beat it was a descent for, or null for the dungeon's full depth.
 *
 * A parked run resumes as what it WAS. The director's beat can change while
 * the run waits on the board (owner 2026-11-04: a full-depth Side Path run
 * parked at B77F, the Keeper's beat fell due, and the resume capped it to a
 * 15-floor descent and clamped it to B14F with a different boss), so the
 * quicksave records the descent (`PmdRunState.storyDescentBeat`) and the
 * resume reads it back rather than asking the director again.
 *
 * A row parked before the field existed has no record. Its floor still says
 * something: a run deeper than today's descent's whole length (its Keeper's
 * floor) cannot have been that descent, so it was full depth. Anything else
 * keeps the old behaviour, the beat due now (`dueBeat`), because a legacy
 * row that fits inside the descent is as likely one as not.
 */
export function parkedDescentBeat(state: Pick<PmdRunState, 'dungeonId' | 'floorNumber' | 'storyDescentBeat'>, dueBeat: string | null): string | null {
    if (state.storyDescentBeat !== undefined) return state.storyDescentBeat;
    const def = getDungeonById(state.dungeonId);
    const descent = storyDescentFor(state.dungeonId, dueBeat);
    if (!def || !descent) return dueBeat;
    // The descent copy's regular floors, then its Keeper one below.
    const keeperFloor = storyDescentDungeon(def, descent).floors + 1;
    return state.floorNumber > keeperFloor ? null : dueBeat;
}
