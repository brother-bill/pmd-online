import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { CustomerState, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * What a customer wears (doc 45 §16.7) — DERIVED, not rolled.
 *
 * A pure function of the machine state: the group's id, the member's index
 * and species, the run's seed and the day, hashed (`hashString`) into a
 * private stream that is thrown away after the call. It never reads or
 * advances `state.rng`, on purpose: a draw from the state's stream would
 * shift every customer after it, moving the schedule and the golden for a
 * purely cosmetic change. Derived from replicated state, it is identical on
 * every client, costs nothing on the wire, and a snapshot carries it free.
 */

/** Every day's pool — at most one hat and one face-or-neck piece each. Chefs never draw from it. */
export const CUSTOMER_HAT_POOL: readonly string[] = ['top-hat', 'party-hat', 'daisy-pin'];
export const CUSTOMER_PIECE_POOL: readonly string[] = ['monocle', 'sunglasses', 'bow-tie'];
/** Chatot the critic (§14, day 4) always comes dressed for it. */
export const CRITIC_LOOK: readonly string[] = ['critic-beret', 'monocle'];

export function customerLooks(
    // Structural, so the idle café's guests (`ambience/cafe-crowd.ts`) dress by the same rule.
    group: Pick<CustomerState, 'id' | 'critic'> & { members: readonly { species: string }[] },
    member: number,
    state: Pick<KitchenState, 'run'>,
): string[] {
    if (group.critic) return [...CRITIC_LOOK];
    const species = group.members[member]?.species ?? '';
    const run = state.run;
    const draw = mulberry32(hashString(`look:${run?.seed ?? 0}:${run?.day ?? 0}:${group.id}:${member}:${species}`));
    const chance = BALANCE.restaurant.customerLookChance;
    const ids: string[] = [];
    // Four draws, always all four, so one pool's size never shifts the other's pick.
    const hatRoll = draw();
    const hatPick = draw();
    const pieceRoll = draw();
    const piecePick = draw();
    if (hatRoll < chance) ids.push(CUSTOMER_HAT_POOL[Math.floor(hatPick * CUSTOMER_HAT_POOL.length)]);
    if (pieceRoll < chance) ids.push(CUSTOMER_PIECE_POOL[Math.floor(piecePick * CUSTOMER_PIECE_POOL.length)]);
    return ids;
}
