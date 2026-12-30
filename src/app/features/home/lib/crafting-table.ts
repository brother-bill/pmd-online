import { CRAFTING_TABLE_PIECE, CRAFTING_TABLE_WARE, isCraftingTable } from '../../../shared/config/crafting-table-piece';
import { CRAFTING_TABLE_ID, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { sanitizeBaseTerrain } from '../../../shared/config/terrain-registry';
import { campYardLimit } from '../../../shared/config/home/yard-plots.config';
import { yardWithinLimit } from '../../../shared/lib/home-layout/camp-yard-limit';
import { EXTERIOR_ID, footprintBox, poseHeading, type PlacedItem } from '../../../shared/lib/home-layout/placement';
import { mostPieces, type PackHome } from '../view-3d/rooms/pack-home';
import { freshId, normalTurn, type DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { BIG_HOME } from '../view-3d/rooms/pack-room';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import { convert, type Counts } from './furniture-conversion';

type SavedRoom = Readonly<Record<string, unknown>>;

/** The old tables that stand in the saved yard and are seen on its camp, as the packs' piece in the same places: meters from the yard's middle, a cell a meter. */
function tablesInYard(rooms: readonly SavedRoom[] | undefined, terrain: string | undefined): readonly Omit<DecorPiece, 'id'>[] {
    const yard = rooms?.find(({ id }) => id === EXTERIOR_ID);
    const def = getFurnitureDef(CRAFTING_TABLE_ID);
    const { w, h, placed } = yard ?? {};
    if (!def || typeof w !== 'number' || typeof h !== 'number' || !Array.isArray(placed)) return [];
    const tables = (placed as PlacedItem[]).filter(piece => piece?.furnitureId === CRAFTING_TABLE_ID && Number.isFinite(piece.x) && Number.isFinite(piece.y));
    return yardWithinLimit({ w, h, placed: tables }, campYardLimit(sanitizeBaseTerrain(terrain))).placed.map(piece => {
        const box = footprintBox(def, piece);
        // The save turns a piece clockwise seen from above, the packs' rooms the other way.
        return { ...CRAFTING_TABLE_PIECE, x: box.x + (box.w - w) / 2, y: 0, z: box.y + (box.h - h) / 2, turn: normalTurn(-poseHeading(piece)), on: null };
    });
}

/**
 * The home after its first Crafting Tables were converted, with those that
 * stood in the yard standing there still. `before` is the same home before
 * that. One in the bag, in storage or in the old house is in the home's list.
 */
export function standTables(before: PackHome, after: PackHome, saved: { readonly rooms?: readonly SavedRoom[]; readonly terrain?: string }): PackHome {
    const more = (after.owned[CRAFTING_TABLE_WARE] ?? 0) - (before.owned[CRAFTING_TABLE_WARE] ?? 0);
    if (more <= 0 || before.converted.done[CRAFTING_TABLE_ID]) return after;
    const pieces = [...(after.rooms[YARD_ID]?.pieces ?? [])];
    for (const table of tablesInYard(saved.rooms, saved.terrain).slice(0, more)) {
        if (pieces.length < mostPieces(YARD_ID)) pieces.push({ ...table, id: freshId(pieces, table.name) });
    }
    return { ...after, rooms: { ...after.rooms, [YARD_ID]: { ...after.rooms[YARD_ID], pieces } } };
}

/** Whether the player has a Crafting Table, or will once what they `have` of old is converted. */
export function hasTable(home: Pick<PackHome, 'owned' | 'converted'>, have: Counts): boolean {
    return (convert(home, have).owned[CRAFTING_TABLE_WARE] ?? 0) > 0;
}

/** Whether a Crafting Table stands where its owner walks up to it: in the house or in the yard. */
export function tableStands({ rooms }: Pick<PackHome, 'rooms'>): boolean {
    return [BIG_HOME.id, YARD_ID].some(id => rooms[id]?.pieces?.some(({ name }) => isCraftingTable(name)));
}
