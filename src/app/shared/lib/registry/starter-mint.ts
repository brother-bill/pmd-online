/**
 * What the register can mint a quiz starter or the Partner AS (#5850's
 * "Registered fairness" split, 2026-12-07).
 *
 * The starter route checks one thing about a quiz starter: that `species` is
 * one of the two `NATURE_STARTERS` gives `nature`, or its `NATURE_NEWCOMERS`
 * newcomer (`isStarterForNature`). It keeps one row per nature per save slot
 * and answers a second ask for a nature with the row it already has
 * (`alreadyMinted`). Two kinds of hero fell through that:
 *
 * - A free pick outside the verdict's pair (#2171) has no nature of its own
 *   (`quizNatureFor`), so it was never filed at all, while the Partner beside
 *   it was. Every one of the nineteen quiz starters is in at least one
 *   nature's pair, so the register can still file it, under a nature that
 *   suits it. That nature is only the register's uniqueness key: what the
 *   game SHOWS as the Pokémon's nature (`natureOf`) is untouched.
 * - A starter whose nature's row the register already holds for ANOTHER
 *   Pokémon (a retake that scored the hero's nature again, a starter chosen
 *   again after the save lost its first) was refused as an invalid response
 *   on every sync, forever. It is now filed under the next nature that suits
 *   it, until none is left.
 *
 * The fifteen newcomers (owner 2026-12-22) follow the same rules: each has one
 * nature to be filed under, and Grookey two.
 *
 * Evolution keeps the roster id (doc 13 §13), so a hero filed after the fact
 * may be a Raichu: the register is asked for the line's quiz starter.
 */
import { QUIZ_NATURES, isPartnerCandidate, isStarterForNature, registerDexNo } from '@singularity/pmd-contracts';
import { pmdGenerations } from '../pokemon-data';

/** `species`, then each Pokémon it evolved from, nearest first. */
export function evolutionLine(species: string): string[] {
    const dex = pmdGenerations.get(9);
    const line: string[] = [];
    for (let name: string | undefined = species; name && !line.includes(name); name = dex.species.get(name)?.prevo) {
        line.push(name);
    }
    return line;
}

/** True when some quiz nature offers `species`, in its pair or as its newcomer. */
function isQuizStarterSpecies(species: string): boolean {
    return QUIZ_NATURES.some(nature => isStarterForNature(nature, species));
}

/**
 * The species and dex number the register is asked to mint for a Pokémon
 * that is now `species`: the first on its line the route accepts (a quiz
 * starter, or a partner candidate), or null when nothing on the line is.
 * Klefki, the one choosable starter no nature offers (owner 2026-12-06),
 * is null for the starter route.
 */
export function mintSpecies(
    species: string,
    route: 'starter' | 'partner',
): { species: string; dexNo: number } | null {
    const accepts = route === 'starter' ? isQuizStarterSpecies : isPartnerCandidate;
    for (const name of evolutionLine(species)) {
        const dexNo = registerDexNo(name);
        if (accepts(name) && dexNo !== null) return { species: name, dexNo };
    }
    return null;
}

/**
 * The natures `species` may be minted under, best first: each of `preferred`
 * that suits it (its own nature, then the hero's), then every other nature
 * that offers it in table order, less the ones the register has already
 * answered with another Pokémon (`taken`). Empty when none is left.
 */
export function starterMintNatures(
    species: string,
    preferred: readonly (string | null | undefined)[],
    taken: readonly string[] = [],
): string[] {
    const natures: string[] = [];
    for (const nature of [...preferred, ...QUIZ_NATURES]) {
        if (!nature || natures.includes(nature) || taken.includes(nature)) continue;
        if (isStarterForNature(nature, species)) natures.push(nature);
    }
    return natures;
}
