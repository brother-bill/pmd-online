import type { ColosseumSide } from '../lib/colosseum-types';
import type { ColosseumBoutPlan } from '../services/colosseum-run.service';
import { logRoster } from './colosseum-log.model';

/** The fighter that did the most damage in a bout, as the result box names it. */
export interface TopDamage {
    /** The battle log's label: the species, plus "#n" when the side fields several. */
    label: string;
    amount: number;
}

/**
 * Who on `side` did the most damage (doc 64 polish, finding 3): each
 * fighter's strike hits on the other side, summed from the bout's own
 * events, the same numbers the log and the field show. A hit on itself or on
 * a teammate does not count. A tie goes to the first in the army; null when
 * nobody on the side did any damage.
 */
export function topDamage(bout: Pick<ColosseumBoutPlan, 'opening' | 'sides' | 'turns'>, side: ColosseumSide): TopDamage | null {
    const dealt = new Map<string, number>();
    for (const e of bout.turns.flat()) {
        if (e.k !== 'strike' || bout.sides.get(e.id) !== side) continue;
        for (const h of e.hits) {
            if (!h.miss && bout.sides.get(h.id) !== side) dealt.set(e.id, (dealt.get(e.id) ?? 0) + h.dmg);
        }
    }
    let best: { id: string; amount: number } | null = null;
    // In army order, and only a higher sum takes the place: a tie keeps the first.
    for (const { id } of bout.opening) {
        const amount = dealt.get(id) ?? 0;
        if (amount > (best?.amount ?? 0)) best = { id, amount };
    }
    return best && { label: logRoster(bout.opening, bout.sides).get(best.id)!.label, amount: best.amount };
}
