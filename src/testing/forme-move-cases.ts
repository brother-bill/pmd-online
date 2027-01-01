import { HELD_FORMES, getPMDMove } from '../app/shared/lib/pokemon-data';

/** A move whose type a held item's form changes, and who uses it so. */
export interface FormeMoveCase {
    readonly species: string;
    readonly forme: string;
    readonly itemId: string;
    readonly move: string;
    /** The type in the form, which every screen about this Pokémon shows. */
    readonly type: string;
    /** The move's own type, which the same Pokémon shows without the item. */
    readonly plain: string;
}

/** Every row of `HELD_FORMES` with `moveTypes`, so a later form is on every screen's list by itself. */
export const FORME_MOVES: readonly FormeMoveCase[] = HELD_FORMES.flatMap(row =>
    Object.entries(row.moveTypes ?? {}).map(([id, type]) => {
        const { name, type: plain } = getPMDMove(id);
        return { species: row.species, forme: row.forme, itemId: row.itemId, move: name, type, plain };
    }),
);
