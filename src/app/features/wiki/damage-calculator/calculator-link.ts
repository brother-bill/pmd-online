/**
 * The calculator's place in the reader, with no imports: the reader's own
 * chunk reads this file, and must not pull the calculator (and the damage
 * code behind it) in with it. Everything else is `@defer`-loaded.
 */

/** The wiki section the calculator sits in, and the first part of its share link. */
export const CALCULATOR_SECTION_ID = 'damage-calculator';

/**
 * The section id a reader fragment points at. A calculator link carries its
 * matchup after a `?` (`damage-calculator?a=pikachu&…`); every other
 * fragment is a plain id and comes back as it is.
 */
export function fragmentSectionId(fragment: string): string {
    return fragment.split('?', 1)[0];
}
