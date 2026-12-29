import type { FurnitureDef } from './furniture-registry';

/**
 * The Crafting Table as a piece of the art packs: the one that stands in the
 * rooms and in the yard (owner 2026-12-27). Whoever had the old
 * `crafting_table` has this one for it (`furniture-swaps.config.ts`), and the
 * Workshop shelf hands it over. Another model is another file and name here,
 * and in its row of the swaps.
 */
export const CRAFTING_TABLE_PIECE = { file: 1606, name: 'R1606_Crafting_Table_1' } as const;

/** The same as a ware: what the home's list and the save call it. */
export const CRAFTING_TABLE_WARE = `${CRAFTING_TABLE_PIECE.file}/${CRAFTING_TABLE_PIECE.name}`;

/** Which tab of the Crafting window it opens on. */
export const CRAFTING_TABLE_STATION: NonNullable<FurnitureDef['station']> = 'table';

/** Whether a piece of the packs is the table to craft at, by its name in its file. */
export function isCraftingTable(name: string): boolean {
    return name === CRAFTING_TABLE_PIECE.name;
}
