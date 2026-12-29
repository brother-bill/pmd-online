import { moveDetails, moveRangeShortKey } from '../../lib/pokemon-data';
import { moveCategoryKey } from '../move-details/move-details.component';
import type { MoveRowPp, MoveRowTranslate } from '../move-row/move-row-label';

/** What the move box prints for one move, in the player's language. */
export interface MoveBoxValues {
    readonly category: string;
    /** The power, or "None" for a Status move or one with no power of its own. */
    readonly power: string;
    /** "95%", or "Never misses" for a move with no accuracy roll (the details panel's words). */
    readonly accuracy: string;
    /** The move card's own short word ("Line 10 tiles"). */
    readonly range: string;
    /** "22/25", or the move's own max where the list carries no PP. */
    readonly pp: string;
}

/** The box's words and figures: what `app-move-box` draws, and what its list's columns are sized to. */
export function moveBoxValues(move: string, pp: MoveRowPp | null, t: MoveRowTranslate): MoveBoxValues {
    const m = moveDetails(move);
    return {
        category: t(moveCategoryKey(m.category)),
        power: m.category === 'Status' || !(m.basePower > 0) ? t('story.moveDetails.power.none') : String(m.basePower),
        accuracy:
            m.accuracy === 0
                ? t('story.moveDetails.accuracy.sure')
                : t('story.moveDetails.accuracy.value', { value: m.accuracy }),
        range: t(moveRangeShortKey(m.range)),
        pp: pp ? `${pp.now}/${pp.max}` : String(m.maxPp),
    };
}
