import { pmdGenerations as gens } from './pmd-generations';

/**
 * Mega evolution data (2026-07-16). Mega formes still live in the @pkmn
 * dex as `isNonstandard: 'Past'` species (kept by our pmdExists filter),
 * each carrying its own base stats / types / ability and a `requiredItem`
 * — the mega stone. We surface them as a held-item "mode switch": a party
 * Pokémon holding its stone enters dungeons in mega form, reversibly.
 *
 * Nothing here has a runtime cost beyond one dex sweep at module load.
 */

export interface MegaForme {
    /** Dex species name, e.g. "Charizard-Mega-X". */
    megaSpecies: string;
    /** Base species, e.g. "Charizard". */
    baseSpecies: string;
    /** Forme suffix from the dex: "Mega" | "Mega-X" | "Mega-Y". */
    forme: string;
    /** Human stone name, e.g. "Charizardite X". */
    stoneName: string;
    /** Item id we register the stone under, e.g. "charizardite_x". */
    stoneId: string;
    /** Pretty display, e.g. "Mega Charizard X". */
    displayName: string;
    types: string[];
    ability: string;
    /** Base-stat total (flavor for the shop tooltip). */
    bst: number;
}

/** Item id for a mega stone (slug of the dex stone name). */
export function megaStoneId(stoneName: string): string {
    return stoneName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/** "Charizard" + "Mega-X" → "Mega Charizard X" (plain "Mega" drops the suffix). */
function formeDisplayName(baseSpecies: string, forme: string): string {
    const suffix = forme === 'Mega' ? '' : ` ${forme.slice('Mega-'.length)}`;
    return `Mega ${baseSpecies}${suffix}`;
}

function buildMegaFormes(): MegaForme[] {
    const gen = gens.get(9);
    const out: MegaForme[] = [];
    for (const sp of gen.species) {
        const forme = sp.forme ?? '';
        const stoneName = (sp as { requiredItem?: string }).requiredItem;
        if (!/^Mega/.test(forme) || !stoneName || !sp.baseSpecies) continue;
        const bst = Object.values(sp.baseStats).reduce((a, b) => a + (b as number), 0);
        out.push({
            megaSpecies: sp.name,
            baseSpecies: sp.baseSpecies,
            forme,
            stoneName,
            stoneId: megaStoneId(stoneName),
            displayName: formeDisplayName(sp.baseSpecies, forme),
            types: [...sp.types],
            ability: Object.values(sp.abilities)[0] as string,
            bst,
        });
    }
    return out;
}

/** All mega formes, evaluated once. */
export const MEGA_FORMES: readonly MegaForme[] = buildMegaFormes();

const BY_STONE_ID = new Map(MEGA_FORMES.map(m => [m.stoneId, m]));

/** The mega forme a stone item grants, if any. */
export function megaFormeForStone(stoneId: string): MegaForme | undefined {
    return BY_STONE_ID.get(stoneId);
}

/** Is this item a mega stone? */
export function isMegaStone(itemId: string | null | undefined): boolean {
    return !!itemId && BY_STONE_ID.has(itemId);
}

/**
 * The mega forme a Pokémon actually gets from a held item: the item must be
 * a stone AND it must match the holder's base species (a Charizard can't
 * mega off Blastoisinite). Returns undefined otherwise — the caller falls
 * back to the base species.
 */
export function resolveMega(
    baseSpecies: string,
    heldItemId: string | null | undefined,
): MegaForme | undefined {
    if (!heldItemId) return undefined;
    const forme = BY_STONE_ID.get(heldItemId);
    if (!forme) return undefined;
    return sameSpecies(forme.baseSpecies, baseSpecies) ? forme : undefined;
}

/** Loose species match — dex base names vs roster species (case/spacing). */
function sameSpecies(a: string, b: string): boolean {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    return norm(a) === norm(b);
}

/**
 * Pretty a possibly-mega species name for the HUD / messages:
 * "Charizard-Mega-X" → "Mega Charizard X"; normal names pass through.
 */
export function speciesDisplayName(speciesName: string): string {
    const byMega = MEGA_FORMES.find(m => m.megaSpecies === speciesName);
    return byMega ? byMega.displayName : speciesName;
}
