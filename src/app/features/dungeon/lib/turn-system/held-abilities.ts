import type { StatusType } from '../../../../shared/types/status';
import { getPMDAbilityMechanics } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';

/**
 * What a body holds, and whether another body's Neutralizing Gas turns it
 * off (pmd-ability-effects.ts, "Neutralizing Gas"). A leaf of the import
 * graph, so `floor-conditions.ts` can read Levitate through it as
 * ability-engine.ts does. Reads no RNG.
 */

/** The part of a body these rules read: its abilities, HP, statuses and its floor's cloud. */
export interface AbilityBody {
    stats?: {
        hp?: number;
        ability?: string | null;
        secondAbility?: string | null;
        abilityOverride?: string;
    };
    statuses?: readonly { type: StatusType }[];
    neutralizingGas?: NeutralizingGasCloud;
}

/**
 * The bodies on one floor that hold Neutralizing Gas, whether their gas is
 * on right now or not. The turn engine owns one per floor and hands the
 * same object to every body on it (`TurnEngine.settleNeutralizingGas`), so
 * the state is the floor's, never the process's. Whether each holder's gas
 * is on is read when asked (`emitsNeutralizingGas`), so a holder that
 * faints, or takes Gastro Acid, lets the other bodies' abilities back at
 * once.
 */
export interface NeutralizingGasCloud {
    readonly holders: readonly AbilityBody[];
}

/**
 * The abilities this body holds, working or not: the one an ability swap
 * gave it for the floor (`EntityStats.abilityOverride`, #6486 part 17) in
 * place of both of its own, else its own in slot order. `activeAbilities`
 * (ability-engine.ts) is this less Gastro Acid, a Mold Breaker and another
 * body's Neutralizing Gas; the swaps read this one to ask what a body has to
 * give or to lose.
 */
export function heldAbilities(entity: AbilityBody): string[] {
    const stats = entity.stats;
    if (!stats) return [];
    if (stats.abilityOverride) return [stats.abilityOverride];
    const out: string[] = [];
    if (stats.ability) out.push(stats.ability);
    if (stats.secondAbility && stats.secondAbility !== stats.ability) out.push(stats.secondAbility);
    return out;
}

/** Does this body hold Neutralizing Gas (`suppressOtherAbilities`), working or not? */
export function holdsNeutralizingGas(entity: AbilityBody): boolean {
    return heldAbilities(entity).some(name =>
        getPMDAbilityMechanics(name).some(mechanic => mechanic.kind === 'suppressOtherAbilities'),
    );
}

/** Is this body's Neutralizing Gas on: it holds it, stands, and is not under Gastro Acid? */
export function emitsNeutralizingGas(entity: AbilityBody): boolean {
    return (
        (entity.stats?.hp ?? 0) > 0 &&
        !entity.statuses?.some(status => status.type === 'gastroAcid') &&
        holdsNeutralizingGas(entity)
    );
}

/**
 * Are this body's abilities off because another body on its floor gives
 * off Neutralizing Gas? Never for a holder itself, whose own abilities all
 * work. `activeAbilities` still lets through an ability bound to the body's
 * species or form (`UNSWAPPABLE_ABILITIES`).
 */
export function abilitiesNeutralized(entity: AbilityBody): boolean {
    const holders = entity.neutralizingGas?.holders;
    if (!holders || holders.length === 0) return false;
    return !holdsNeutralizingGas(entity) && holders.some(holder => holder !== entity && emitsNeutralizingGas(holder));
}
