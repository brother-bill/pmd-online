import { baseStatTotal, megaFormeByName } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity } from './entity-types';

type Body = Pick<DungeonEntity, 'speciesName' | 'formeSpecies' | 'megaForme'>;

/** The species a body's numbers are built from: its Mega's, its move forme's, or its own. */
export function statsSpeciesOf(body: Body): string {
    const mega = body.megaForme ? megaFormeByName(body.speciesName, body.megaForme) : undefined;
    return mega?.megaSpecies ?? body.formeSpecies ?? body.speciesName;
}

/** Is `foe` of a stronger species than `own`: higher base stats added up (doc 112 §1)? Level, vitamins and items do not count. */
export function isStrongerSpecies(foe: Body, own: Body): boolean {
    return baseStatTotal(statsSpeciesOf(foe)) > baseStatTotal(statsSpeciesOf(own));
}
