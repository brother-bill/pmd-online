/**
 * A move's address in the reader, `/wiki#moves?move=flamethrower`, with no
 * imports: the reader's own chunk reads this file, and must not pull the
 * move list in with it (`damage-calculator/calculator-link.ts` does the same).
 */

/** The wiki section the list sits in. */
export const MOVES_SECTION_ID = 'moves';

/** The reader fragment that opens a move, by its `MoveFacts.id`. */
export function moveFragment(id: string): string {
    return `${MOVES_SECTION_ID}?move=${id}`;
}

/** The move a reader fragment asks for, as it is written there; null for any other fragment. */
export function linkedMove(fragment: string): string | null {
    const [section, query] = fragment.split('?', 2);
    if (section !== MOVES_SECTION_ID || !query) return null;
    return new URLSearchParams(query).get('move') || null;
}
