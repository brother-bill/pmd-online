/**
 * Regional evolutions at the Luminous Springs of other regions (Discord,
 * 2026-12-10, owner approved under epic #84): a Pikachu becomes an Alolan
 * Raichu, a Cubone an Alolan Marowak, a Quilava a Hisuian Typhlosion, but
 * only at the Spring in the region that form belongs to. The town's own
 * Spring (the Landing) still offers the usual forms and never a regional one.
 *
 * A main-series region is matched to the game region (`REGIONS`) whose map
 * holds its Spring:
 *
 *  - **Alola → the Sealed Coast** (the owner's call): Saltlight's beach.
 *  - **Hisui → the Spine of the Sky**: Skyreach Steps, the mountain
 *    waystation with its torii and stone lanterns, the old country Hisui's
 *    forms come from. (The Northern Reach's snow would suit Avalugg too,
 *    but the Observatory's map cannot be shown walkable past its west path
 *    by `station-reach.ts`, so a Spring there could not be proved
 *    reachable.)
 *  - **Galar → the Hollow Crown**: Harrowfield's field, where Applin and
 *    Skwovet (both Galar natives) already live.
 *
 * Where each Spring stands on its map is `region-maps.ts` (`spring`).
 *
 * Paldea has no row: no Paldean regional form is evolved into (Wooper-Paldea
 * becomes Clodsire, its own species, which the Spring already offers).
 * `regional-evolution.spec.ts` fails a regional evolution in the dex whose
 * form has no Spring, and a Spring whose region has no map.
 *
 * Kept free of Angular and Phaser, like `evolution.ts`, so the wiki and the
 * node scripts read it as data.
 */

/** A main-series region a regional form is named for (`Linoone-Galar`, `Tauros-Paldea-Combat`). */
export type FormRegion = 'Alola' | 'Galar' | 'Hisui' | 'Paldea';

const FORM_REGIONS: readonly FormRegion[] = ['Alola', 'Galar', 'Hisui', 'Paldea'];

/** One region's Luminous Spring and the forms it evolves into. */
export interface RegionalSpring {
    /** The forms this Spring offers (`Raichu-Alola`). */
    readonly form: FormRegion;
    /** The game region (`REGIONS` id) whose map holds this Spring. */
    readonly regionId: string;
    /** The line the Spring's dialog adds under its hint there (`story.spring.regional.*`). */
    readonly hintKey: string;
}

/** Every regional Spring, one per form region that has an evolution. */
export const REGIONAL_SPRINGS: readonly RegionalSpring[] = [
    { form: 'Alola', regionId: 'the-sealed-coast', hintKey: 'story.spring.regional.alola' },
    { form: 'Hisui', regionId: 'the-spine-of-the-sky', hintKey: 'story.spring.regional.hisui' },
    { form: 'Galar', regionId: 'the-hollow-crown', hintKey: 'story.spring.regional.galar' },
];

/** The dex fields a regional form is read from. */
interface FormeFields {
    readonly forme?: string;
    readonly battleOnly?: unknown;
    readonly num: number;
}

/**
 * The main-series region `species` is a regional form of, or null: a dex
 * forme named for a region (`Galar`, `Paldea-Combat`), never a battle state
 * (Darmanitan-Galar-Zen) or a Totem (Raticate-Alola-Totem). The wiki's
 * `regionalForm` reads the same rule.
 */
export function formRegionOf(species: FormeFields): FormRegion | null {
    if (!species.forme || species.battleOnly || species.num <= 0) return null;
    const [region, ...rest] = species.forme.split('-');
    if (!FORM_REGIONS.includes(region as FormRegion) || rest.includes('Totem')) return null;
    return region as FormRegion;
}

/** The Spring that evolves a Pokémon into `species`, or null when it is not a regional form any Spring offers. */
export function regionalSpringFor(species: FormeFields): RegionalSpring | null {
    const form = formRegionOf(species);
    return form ? (REGIONAL_SPRINGS.find(spring => spring.form === form) ?? null) : null;
}

/** The regional Spring in the game region `regionId`, or null (the town's Spring, or a region with none). */
export function regionalSpringAt(regionId: string | null | undefined): RegionalSpring | null {
    return regionId ? (REGIONAL_SPRINGS.find(spring => spring.regionId === regionId) ?? null) : null;
}
