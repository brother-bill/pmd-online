import { rollGender, speciesGenders } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { QUIZ_NEWCOMERS, QUIZ_STARTERS } from './quiz-sitting';
import type { QuizNewcomer } from './quiz-sitting';

/**
 * A starter's gender comes from the nature (owner 2026-12-02: "can we make it
 * so that the gender assigned to the pokemon is based on their nature too? I
 * got bold for example, which should be male for turtwig, and female for
 * squirtle"). `nature_to_pokemon` is Explorers of Sky's table, male column
 * first, so the quiz never asks for a gender:
 *
 * - The nature's own pair: the first is male, the second female.
 * - The nature's own newcomer (owner 2026-12-22): the gender its row gives.
 * - Any other starter (after "None of these, let me choose") takes the column it
 *   sits in most often across the table. On a tie, which is most of the
 *   nineteen, it is rolled once from the species' ratio (`rollGender`), the
 *   way every other recruit's is, and that roll is what the dialog shows.
 *   A newcomer leans the way its rows do; Grookey, with one of each, is the
 *   one that rolls.
 * - A species with one gender, or none, always has exactly that, whatever
 *   the column says (none of the nineteen or the newcomers, but the rule
 *   never offers a gender the species cannot have).
 *
 * The dialog shows the result as an icon on every card and tile before the
 * player confirms, and it is only what is preselected: the confirm step
 * offers Male and Female for a species that can be either, in the full list
 * (owner 2026-12-23) and on the nature's three cards (2026-12-27), and
 * `keptStarterGender` keeps the player's answer over this rule.
 */

/** A starter's gender: the save's own spelling. */
export type StarterGender = 'M' | 'F';

/** The table's columns, in order: male first, female second. */
export const QUIZ_COLUMN_GENDERS: readonly [StarterGender, StarterGender] = ['M', 'F'];

/** How many rows give `species` each gender: its columns in the pairs, and its newcomer rows. */
export function columnCounts(species: string): Readonly<Record<StarterGender, number>> {
    const counts: Record<StarterGender, number> = { M: 0, F: 0 };
    for (const pair of Object.values(QUIZ_STARTERS)) {
        pair.forEach((name, column) => {
            if (name === species) counts[QUIZ_COLUMN_GENDERS[column]]++;
        });
    }
    for (const newcomer of Object.values(QUIZ_NEWCOMERS)) {
        if (newcomer.species === species) counts[newcomer.gender]++;
    }
    return counts;
}

/** The gender most of `species`' rows give it, or null on a tie (a species the tables never name included). */
export function tableLeaning(species: string): StarterGender | null {
    const { M, F } = columnCounts(species);
    if (M === F) return null;
    return M > F ? 'M' : 'F';
}

/**
 * The gender the quiz gives `species` when the verdict's pair is `pair` and
 * its newcomer `newcomer`.
 * `roll` is asked only when the rule leaves it open (a tie for a species
 * that can be either): the dialog's one roll, or the gender a result already
 * carries; a roll that answers nothing is `rollGender`'s. The result is
 * undefined only for a genderless species.
 */
export function starterGender(
    species: string,
    pair: readonly [string, string] | null,
    roll: () => StarterGender | undefined = () => rollGender(species),
    newcomer: QuizNewcomer | null = null,
): StarterGender | undefined {
    const options = speciesGenders(species);
    if (options.length === 0) return undefined;
    if (options.length === 1) return options[0];
    const column = pair ? pair.indexOf(species) : -1;
    if (column >= 0) return QUIZ_COLUMN_GENDERS[column];
    if (newcomer?.species === species) return newcomer.gender;
    const wanted = tableLeaning(species) ?? roll() ?? rollGender(species);
    return wanted && options.includes(wanted) ? wanted : options[0];
}

/**
 * The gender the player chose for `species` on the confirm step, or null when
 * there is none to keep: the dialog offered no choice (`genderChosen` absent),
 * or the species cannot have it. Null leaves the gender to `starterGender`.
 */
export function keptStarterGender(
    species: string,
    answer: { readonly gender?: StarterGender; readonly genderChosen?: true },
): StarterGender | null {
    if (!answer.genderChosen || !answer.gender) return null;
    return speciesGenders(species).includes(answer.gender) ? answer.gender : null;
}
