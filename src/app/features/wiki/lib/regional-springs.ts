/**
 * The regional Luminous Springs for the wiki (Discord, 2026-12-10, epic
 * #84): which region's Spring evolves which Pokémon into a regional form,
 * read off the game's own `REGIONAL_SPRINGS` and
 * `regionalEvolutionTargets`, never a second list.
 */
import { EVOLUTION_EDGES } from '@singularity/pmd-contracts';
import { REGIONAL_SPRINGS, type FormRegion } from '../../dungeon/lib/progression/regional-evolution';
import { regionalEvolutionTargets } from '../../dungeon/lib/progression/evolution';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';
import { REGION_NAMES } from './region-names';
import { REGION_ADJECTIVES, regionalForm } from './regional-forms';

/** The town on each region's map where its Spring stands (`region-maps.ts`'s `spring`). */
export const REGIONAL_SPRING_PLACES: Readonly<Record<string, string>> = {
    'the-sealed-coast': 'Saltlight',
    'the-spine-of-the-sky': 'Skyreach Steps',
    'the-hollow-crown': 'Harrowfield',
};

/** The town where `regionId`'s Spring stands (`Saltlight`), or the id for a region with none. */
export function springPlaceOf(regionId: string): string {
    return REGIONAL_SPRING_PLACES[regionId] ?? regionId;
}

/** One regional Spring, in words. */
export interface RegionalSpringRow {
    form: FormRegion;
    /** `Alolan`. */
    adjective: string;
    /** `Saltlight`. */
    place: string;
    /** `The Sealed Coast`. */
    region: string;
    /** `Pikachu into Alolan Raichu`, in dex order. */
    evolutions: string[];
}

/** Every regional evolution the game has: from, to and the region whose Spring offers it. */
export function regionalEvolutions(): { from: string; to: string; regionId: string }[] {
    return [...pmdGenerations.get(9).species].flatMap(species =>
        regionalEvolutionTargets(species.name).map(target => ({
            from: species.name,
            to: target.toSpecies,
            regionId: target.regionId,
        })),
    );
}

/** Every regional Spring, with the evolutions it offers. */
export function regionalSpringRows(): RegionalSpringRow[] {
    const all = regionalEvolutions();
    return REGIONAL_SPRINGS.map(spring => ({
        form: spring.form,
        adjective: REGION_ADJECTIVES[spring.form],
        place: springPlaceOf(spring.regionId),
        region: REGION_NAMES[spring.regionId] ?? spring.regionId,
        evolutions: all
            .filter(evo => evo.regionId === spring.regionId)
            .map(evo => `${regionalForm(evo.from)?.label ?? evo.from} into ${regionalForm(evo.to)?.label ?? evo.to}`),
    }));
}

/**
 * Does the Guild Register accept every regional evolution? Its table
 * (`EVOLUTION_EDGES`, pmd-contracts) carries them since #6996. Kept as a
 * guard: should a new regional edge reach the Spring before the table, the
 * Spring holds that form back from a registered Pokémon, and the wiki says so.
 */
export function registerTakesRegionalForms(): boolean {
    return regionalEvolutions().every(
        evo => Object.hasOwn(EVOLUTION_EDGES, evo.to) && EVOLUTION_EDGES[evo.to].from.includes(evo.from),
    );
}
