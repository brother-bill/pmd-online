import { selectAccessories, type AccessoryLook } from '../../../../shared/config/accessories.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenPhase, KitchenState } from '../../lib/kitchen/kitchen-machine';

/**
 * What a chef wears, and what a day earns them (doc 45 §16.4, §16.7).
 *
 * Every chef wears a toque DURING SERVICE — the countdown through last
 * orders — automatically: the toque takes the hat slot and the chef's own
 * face and neck pieces stay. In the lobby and planning, and from `ended`
 * on, a chef shows exactly what they wear in the wardrobe.
 */

export const CHEF_TOQUE = 'chef-toque';
export const GOLDEN_TOQUE = 'golden-toque';

const SERVICE_PHASES: ReadonlySet<KitchenPhase> = new Set<KitchenPhase>(['countdown', 'service', 'lastOrders']);

/**
 * The chef's look in `phase`. `worn` is their wardrobe with its nudges
 * (their presence, for a peer); `golden` — they own the golden toque, which
 * they then wear instead of the white one. The nudges stay with their slots
 * (nudges are per slot, never per piece), so a toque in the hat slot sits
 * where the chef nudged their own hat.
 */
export function chefLook(phase: KitchenPhase, worn: AccessoryLook, golden: boolean): AccessoryLook {
    const own = selectAccessories(worn.ids);
    const fit = { ...worn.fit };
    if (!SERVICE_PHASES.has(phase)) return { ids: own.map(def => def.id), fit };
    return {
        ids: [...own.filter(def => def.slot !== 'hat').map(def => def.id), golden ? GOLDEN_TOQUE : CHEF_TOQUE],
        fit,
    };
}

/**
 * The café milestones that give a hat (§16.4's table), reached by the day
 * `state` just closed — read at `ended`, from this client's own replicated
 * state, exactly as pay is. Granting is idempotent, so a day that re-reaches
 * one (every day 5 of every run) is a no-op, not a second hat.
 */
export function hatMilestonesReached(state: KitchenState): string[] {
    const run = state.run;
    if (!run || state.phase !== 'ended') return [];
    const R = BALANCE.restaurant;
    const out: string[] = [];
    if (run.status !== 'lost' && run.day >= R.surviveDayForBowTie) out.push('cafe-day-5');
    if (state.score.tally.critic > 0) out.push('cafe-critic');
    if (run.ledger.filter(row => row.stars >= 3).length >= R.threeStarDaysForPartyHat) out.push('cafe-three-stars');
    if (run.status === 'complete') {
        out.push('cafe-day-10');
        if (run.remix) out.push('cafe-remix');
    }
    return out;
}
