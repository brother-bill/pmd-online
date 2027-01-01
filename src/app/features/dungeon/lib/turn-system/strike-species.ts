import { pmdGenerations, primalSpeciesOf } from '../../../../shared/lib/pokemon-data';
import { abilityWeightScalar } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { activeAbilities } from './ability-engine';
import type { DungeonEntity } from './entity-types';

/**
 * The species the damage roll reads for a body: the forme it fights in
 * (`DungeonEntity.formeSpecies`: Relic Song's Pirouette, Schooling's School
 * Form, Stance Change's Blade Forme), else its own. The roll takes the
 * same-type bonus and a weight-keyed move's weight off it, and the body's
 * live stats beside it are already the forme's (`reformStats`).
 *
 * A Primal rolls as its Primal (doc 109), so Primal Groudon is Ground and Fire
 * in the roll too. A Mega's species is not read here yet: Mega Charizard X
 * still rolls as a Fire/Flying Charizard.
 */
export function strikeSpeciesOf(entity: DungeonEntity): string {
    return entity.formeSpecies ?? primalSpeciesOf(entity.speciesName, entity.megaForme) ?? entity.speciesName;
}

/** The body's weight in kg, as the damage roll reads it: its forme's, under Heavy Metal and Light Metal. */
export function weightOf(entity: DungeonEntity): number {
    const kg = pmdGenerations.get(9).species.get(strikeSpeciesOf(entity))?.weightkg ?? 0;
    return kg * abilityWeightScalar(activeAbilities(entity));
}
