import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { pieceCellInReach, pieceWalkTarget, roomCellCentre, roomTileToWorld } from './walk-3d-click';

/**
 * Click to walk in the plot's 3D views (owner 2026-11-21): the piece a click
 * landed on as a walk target, and the reach `[E]` uses once the walk ends.
 * A chair is one tile; a hammock two tiles wide.
 */
const ORIGIN = { x: 100, y: 200 };

function placed(instanceId: string, furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)?.layer ?? 'object' };
}

const ROOM = {
    placed: [placed('chair-1', 'chair_wood', 3, 2), placed('hammock-1', 'hammock', 5, 4)],
};

describe('pieceWalkTarget', () => {
    it("aims at the middle of the piece's footprint and lists every cell it covers", () => {
        expect(pieceWalkTarget(ROOM, ORIGIN, 'chair-1')).toEqual({
            instanceId: 'chair-1',
            point: { x: ORIGIN.x + 3.5 * CELL_PX, y: ORIGIN.y + 2.5 * CELL_PX },
            cells: [{ x: 3, y: 2 }],
        });
        expect(pieceWalkTarget(ROOM, ORIGIN, 'hammock-1')).toEqual({
            instanceId: 'hammock-1',
            point: { x: ORIGIN.x + 6 * CELL_PX, y: ORIGIN.y + 4.5 * CELL_PX },
            cells: [{ x: 5, y: 4 }, { x: 6, y: 4 }],
        });
    });

    it('is null for a piece the room no longer holds, or a row the catalogue does not know', () => {
        expect(pieceWalkTarget(ROOM, ORIGIN, 'gone-1')).toBeNull();
        expect(pieceWalkTarget({ placed: [placed('odd-1', 'no_such_piece', 0, 0)] }, ORIGIN, 'odd-1')).toBeNull();
    });
});

describe('pieceCellInReach', () => {
    const chair = pieceWalkTarget(ROOM, ORIGIN, 'chair-1')!;
    const hammock = pieceWalkTarget(ROOM, ORIGIN, 'hammock-1')!;
    const standOn = (x: number, y: number) => roomCellCentre(ORIGIN, { x, y });

    it('reaches a piece from the four cells beside it, as the interact key does', () => {
        expect(pieceCellInReach(chair, ORIGIN, standOn(3, 3))).toEqual({ x: 3, y: 2 });
        expect(pieceCellInReach(chair, ORIGIN, standOn(3, 1))).toEqual({ x: 3, y: 2 });
        expect(pieceCellInReach(chair, ORIGIN, standOn(2, 2))).toEqual({ x: 3, y: 2 });
        expect(pieceCellInReach(chair, ORIGIN, standOn(4, 2))).toEqual({ x: 3, y: 2 });
    });

    it('never from a corner or further off: those cells are not in the key\'s reach', () => {
        expect(pieceCellInReach(chair, ORIGIN, standOn(4, 3))).toBeNull();
        expect(pieceCellInReach(chair, ORIGIN, standOn(3, 4))).toBeNull();
    });

    it("reaches a wide piece from beside any of its cells, answering the one beside the walker", () => {
        expect(pieceCellInReach(hammock, ORIGIN, standOn(6, 5))).toEqual({ x: 6, y: 4 });
        expect(pieceCellInReach(hammock, ORIGIN, standOn(4, 4))).toEqual({ x: 5, y: 4 });
        expect(pieceCellInReach(hammock, ORIGIN, standOn(7, 4))).toEqual({ x: 6, y: 4 });
    });
});

describe('room points', () => {
    it('puts a fractional room tile and a cell centre into scene px off the room origin', () => {
        expect(roomTileToWorld(ORIGIN, { x: 2.25, y: 4.5 })).toEqual({ x: ORIGIN.x + 2.25 * CELL_PX, y: ORIGIN.y + 4.5 * CELL_PX });
        expect(roomCellCentre(ORIGIN, { x: 2, y: 4 })).toEqual({ x: ORIGIN.x + 2.5 * CELL_PX, y: ORIGIN.y + 4.5 * CELL_PX });
    });
});
