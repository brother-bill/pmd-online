import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../zones/friend-areas.config';
import { nearestCamp } from '../terrain-registry';
import type { BaseTerrainId } from '../terrain-registry';
import { pmdGenerations } from '../../lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';

/**
 * The GROUND the starter home stands on (owner 2026-10-13): the camp nearest
 * the partner's own friend area. The ground follows the PARTNER, so a
 * Charmander hero with a Pikachu partner pitches their tent in the Forest
 * Clearing, the camp nearest Energetic Forest.
 *
 * The partner's own Rescue Team row first, then its own primary type's
 * fallback zone. Deliberately NOT `friendAreaFor()`: there is no ancestor
 * walk, because the partner the player picked is the species whose home
 * this is, not the one its line started from.
 *
 * A camp, not the friend area itself (owner 2026-11-05): a base stands only
 * on the four camps, the ground the 3D camp view is built for. The friend
 * area is still the partner's, as a Friend Area (doc 65); this picks the camp
 * of the same kind (`nearestCamp`, by the zone's habitat).
 *
 * Undefined for no partner, a name the dex does not know, or a zone the
 * registry does not hold. Never a stand-in ground: the caller then writes no
 * terrain at all, and Persian's free deed pick still asks, as it did before.
 */
export function starterTerrainFor(partnerSpecies: string | undefined): BaseTerrainId | undefined {
    if (!partnerSpecies) return undefined;
    const found = pmdGenerations.get(9).species.get(partnerSpecies);
    if (!found || found.num <= 0) return undefined;
    const primaryType = getPMDSpecies(found.name)?.types[0];
    const zone = RT_FRIEND_AREA_BY_SPECIES[found.name] ?? (primaryType && TYPE_FALLBACK_ZONE[primaryType]);
    return zone ? nearestCamp(zone) : undefined;
}
