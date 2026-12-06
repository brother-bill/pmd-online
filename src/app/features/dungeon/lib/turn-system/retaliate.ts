import { BALANCE } from '../../../../shared/config/balance.config';
import { isEnemy, type PartyFlags } from './entity-queries';

/** The move, as a moveset names it. */
export const RETALIATE = 'Retaliate';

/** What the rule reads off a body. A leaf on purpose: no resolver, no engine. */
export interface RetaliateBody extends PartyFlags {
    readonly id: string;
    readonly moves: readonly string[];
    readonly stats: { readonly hp: number };
}

/**
 * Retaliate's Mystery Dungeon rule (Gates to Infinity and Super Mystery
 * Dungeon, Bulbapedia's Retaliate page): "The Pokémon's Attack will sharply
 * go up when a teammate faints for Pokémon who know this move." The blow
 * itself stays plain damage; what the move adds is this rise, which comes
 * whether or not the move is ever used.
 *
 * `fallen` has just fainted. Returns, in `team`'s order, every Pokémon on
 * its side that is still standing and knows Retaliate; each gets
 * `RETALIATE_ATTACK_DELTA` (the caller applies it through
 * `CombatResolver.applyStatStageDeltas`). The fallen one is skipped by
 * identity, a decoy is no teammate (and its fall raises nobody), and a
 * peer's mirror is its owner's to raise. Draws no RNG.
 */
export function retaliators<T extends RetaliateBody>(fallen: RetaliateBody, team: readonly T[]): T[] {
    if (fallen.isDecoy) return [];
    const side = isEnemy(fallen);
    return team.filter(
        mate =>
            mate !== fallen &&
            mate.id !== fallen.id &&
            mate.stats.hp > 0 &&
            !mate.isDecoy &&
            !mate.isRemotePeer &&
            isEnemy(mate) === side &&
            mate.moves.includes(RETALIATE),
    );
}

/** The stage change one Retaliate holder takes: Attack, sharply. */
export const RETALIATE_ATTACK_DELTA: Readonly<Record<string, number>> = {
    atk: BALANCE.retaliateAttackStages,
};
