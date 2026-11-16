import type { GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import { formationArea, startTiles } from './colosseum-sim';
import type { ColosseumSide } from './colosseum-types';

/**
 * The placement phase's state (doc 64 §1.6): the player arranges the side
 * they backed, inside its formation area, before the bout is sealed. Pure
 * and immutable so the store, the scene's highlight and the specs all read
 * the same thing; every edit returns a new value.
 *
 * Fighter `i` stands on `tiles[i]`, in the same order as the matchup's
 * side, which is the order the sim builds the side in. The cursor never
 * leaves the area. Picking a fighter up and putting it down on another
 * fighter swaps the two, so the formation is always complete and legal:
 * there is no half-placed state to confirm by accident.
 */
export interface FormationEdit {
    side: ColosseumSide;
    pit: { w: number; h: number };
    area: { x0: number; x1: number; y0: number; y1: number };
    tiles: readonly GridPosition[];
    cursor: GridPosition;
    /** The fighter picked up and following the cursor, if any. */
    held: number | null;
}

export function openFormation(
    side: ColosseumSide,
    count: number,
    pit: { w: number; h: number },
    placed?: readonly GridPosition[],
): FormationEdit {
    const tiles = startTiles(count, pit, side, placed);
    return { side, pit, area: formationArea(pit, side), tiles, cursor: { ...tiles[0]! }, held: null };
}

export function fighterAt(e: FormationEdit, tile: GridPosition): number | null {
    const i = e.tiles.findIndex(t => t.x === tile.x && t.y === tile.y);
    return i < 0 ? null : i;
}

export function inArea(e: FormationEdit, tile: GridPosition): boolean {
    return tile.x >= e.area.x0 && tile.x <= e.area.x1 && tile.y >= e.area.y0 && tile.y <= e.area.y1;
}

/** Step the cursor; it stops at the area's edge. */
export function moveCursor(e: FormationEdit, dx: number, dy: number): FormationEdit {
    const x = Math.min(e.area.x1, Math.max(e.area.x0, e.cursor.x + Math.sign(dx)));
    const y = Math.min(e.area.y1, Math.max(e.area.y0, e.cursor.y + Math.sign(dy)));
    if (x === e.cursor.x && y === e.cursor.y) return e;
    return { ...e, cursor: { x, y } };
}

/**
 * Confirm on the cursor's tile: pick up the fighter there, or put the held
 * one down (swapping with whoever stands there). Confirm on an empty tile
 * with nothing held does nothing.
 */
export function activate(e: FormationEdit): FormationEdit {
    const here = fighterAt(e, e.cursor);
    if (e.held === null) return here === null ? e : { ...e, held: here };
    const tiles = e.tiles.map(t => ({ ...t }));
    const from = tiles[e.held]!;
    if (here !== null) tiles[here] = { ...from };
    tiles[e.held] = { ...e.cursor };
    return { ...e, tiles, held: null };
}

/** A click or tap: move the cursor there, then confirm. Outside the area it is ignored. */
export function clickTile(e: FormationEdit, tile: GridPosition): FormationEdit {
    if (!inArea(e, tile)) return e;
    return activate({ ...e, cursor: { x: tile.x, y: tile.y } });
}

/** Put a held fighter back where it was. */
export function dropHeld(e: FormationEdit): FormationEdit {
    return e.held === null ? e : { ...e, held: null };
}

/** Back to the default layout. */
export function resetFormation(e: FormationEdit): FormationEdit {
    const tiles = startTiles(e.tiles.length, e.pit, e.side);
    return { ...e, tiles, cursor: { ...tiles[0]! }, held: null };
}

/** Is this the default layout (so the bet need not carry it)? */
export function isDefaultFormation(e: FormationEdit): boolean {
    const d = startTiles(e.tiles.length, e.pit, e.side);
    return e.tiles.every((t, i) => t.x === d[i]!.x && t.y === d[i]!.y);
}
