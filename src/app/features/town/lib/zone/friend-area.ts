import type { Specie } from '@pkmn/data';
import type { ZoneSlug } from '../../config/zone-registry.generated';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../../config/friend-areas.config';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';

/**
 * A species' home: its original RT assignment, then its evolution ancestors,
 * then the base ancestor's primary type. Reading the ancestor's type keeps
 * later families in one home even when evolution changes their primary type.
 * Later babies (e.g. Munchlax) use type fallback, not a descendant's RT row.
 * Unknown names get the Normal home. No scene, storage or RNG participates.
 */
export function friendAreaFor(species: string): ZoneSlug {
    const dex = pmdGenerations.get(9).species;
    const found = dex.get(species);
    if (!found || found.num <= 0) return TYPE_FALLBACK_ZONE.Normal;

    // Forms share their base species' family (mega, regional, etc.). Unown's
    // chambers are the one original form-specific assignment in the table.
    const namedArea = RT_FRIEND_AREA_BY_SPECIES[found.name];
    if (namedArea) return namedArea;
    let current: Specie = found;

    while (true) {
        current = dex.get(current.baseSpecies) ?? current;
        const area = RT_FRIEND_AREA_BY_SPECIES[current.name];
        if (area) return area;
        const parent: Specie | undefined = current.prevo ? dex.get(current.prevo) : undefined;
        if (!parent) break;
        current = parent;
    }

    const primaryType = getPMDSpecies(current.name)?.types[0] ?? 'Normal';
    return TYPE_FALLBACK_ZONE[primaryType];
}
