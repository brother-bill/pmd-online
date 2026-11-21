import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { cellToWorld, worldToCell } from '../../../shared/lib/home-draw/furniture-draw';
import { footprintBox, footprintCells, type Cell, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { interactCells } from '../lib/home-interact';

/*
 * Click to walk in the plot's 3D views (owner 2026-11-21: "Using left/right
 * mouse click in 3D mode should also move my character in 3D space"). The
 * views turn a click into a point on this scene's map (`PlotTap`,
 * `RoomTap`); the walk itself is the outdoor maps' `ClickWalk` over the
 * scene's own collision (`StageGround.route`), so a 3D click walks where a
 * 2D one would. This file is the part only the plot needs: walking up to a
 * placed piece and knowing when it is in reach, three-free and Phaser-free.
 */

/** A placed piece walked up to: where the walk aims, and the cells its footprint covers. */
export interface PieceWalkTarget {
    readonly instanceId: string;
    /** Its footprint box's centre, scene px: the walk ends beside it, as near as the ground allows. */
    readonly point: MapPoint;
    readonly cells: readonly Cell[];
}

/** The piece `instanceId` in `room` (laid out from `origin`) as a walk target, or null for one the room no longer holds. */
export function pieceWalkTarget(room: Pick<RoomLayout, 'placed'>, origin: MapPoint, instanceId: string): PieceWalkTarget | null {
    const item = room.placed.find(placed => placed.instanceId === instanceId);
    const def = item ? getFurnitureDef(item.furnitureId) : undefined;
    if (!item || !def) return null;
    const box = footprintBox(def, item);
    return {
        instanceId,
        point: cellToWorld(origin, box.x + box.w / 2, box.y + box.h / 2),
        cells: footprintCells(def, item),
    };
}

/**
 * The piece's cell a walker standing at `walker` (scene px) reaches with the
 * interact key: its own cell or one of the four beside it, in
 * `interactCells`' order, which is the reach `resolveHomeInteract` searches.
 * Null when the piece is out of that reach.
 */
export function pieceCellInReach(target: Pick<PieceWalkTarget, 'cells'>, origin: MapPoint, walker: MapPoint): Cell | null {
    const at = worldToCell(origin, walker.x, walker.y);
    for (const probe of interactCells(at)) {
        if (target.cells.some(cell => cell.x === probe.x && cell.y === probe.y)) return probe;
    }
    return null;
}

/** A point in room tiles (fractional, cell (0, 0)'s top-left at 0) as scene px. */
export function roomTileToWorld(origin: MapPoint, point: Cell): MapPoint {
    return cellToWorld(origin, point.x, point.y);
}

/** The centre of room cell `cell`, scene px. */
export function roomCellCentre(origin: MapPoint, cell: Cell): MapPoint {
    return cellToWorld(origin, cell.x + 0.5, cell.y + 0.5);
}
