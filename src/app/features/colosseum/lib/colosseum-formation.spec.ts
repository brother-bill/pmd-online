import { BALANCE } from '../../../shared/config/balance.config';
import {
    activate,
    clickTile,
    dropHeld,
    fighterAt,
    isDefaultFormation,
    moveCursor,
    openFormation,
    resetFormation,
} from './colosseum-formation';
import { formationArea, frontColumn, spawnTiles, validFormation } from './colosseum-sim';

const pit = { w: 18, h: 12 };

describe('the placement phase (doc 64 §1.6)', () => {
    it('opens on the default layout with the cursor on the first fighter', () => {
        const e = openFormation('red', 5, pit);
        expect(e.tiles).toEqual(spawnTiles(5, pit, 'red'));
        expect(e.cursor).toEqual(e.tiles[0]);
        expect(e.held).toBeNull();
        expect(isDefaultFormation(e)).toBe(true);
    });

    it('keeps the cursor inside the area, at most formationDepth columns from the front', () => {
        for (const side of ['red', 'blue'] as const) {
            let e = openFormation(side, 3, pit);
            for (let i = 0; i < 40; i++) e = moveCursor(e, -1, -1);
            const area = formationArea(pit, side);
            expect(e.cursor).toEqual({ x: area.x0, y: 0 });
            for (let i = 0; i < 40; i++) e = moveCursor(e, 1, 1);
            expect(e.cursor).toEqual({ x: area.x1, y: pit.h - 1 });
            expect(area.x1 - area.x0 + 1).toBe(BALANCE.colosseum.formationDepth);
            expect(side === 'red' ? area.x1 : area.x0).toBe(frontColumn(pit, side));
        }
    });

    it('picks a fighter up and puts it down on an empty tile', () => {
        let e = openFormation('red', 3, pit);
        e = activate(e);
        expect(e.held).toBe(0);
        const back = frontColumn(pit, 'red') - 2;
        e = clickTile(e, { x: back, y: 0 });
        expect(e.held).toBeNull();
        expect(e.tiles[0]).toEqual({ x: back, y: 0 });
        expect(validFormation(e.tiles, 3, pit, 'red')).toBe(true);
        expect(isDefaultFormation(e)).toBe(false);
    });

    it('swaps two fighters when one is put down on the other', () => {
        const start = openFormation('blue', 4, pit);
        let e = clickTile(start, start.tiles[0]!);
        e = clickTile(e, start.tiles[3]!);
        expect(e.tiles[0]).toEqual(start.tiles[3]);
        expect(e.tiles[3]).toEqual(start.tiles[0]);
        expect(validFormation(e.tiles, 4, pit, 'blue')).toBe(true);
    });

    it('ignores a click outside the area and a confirm on an empty tile', () => {
        const e = openFormation('red', 2, pit);
        expect(clickTile(e, { x: pit.w - 1, y: 0 })).toBe(e);
        const empty = { ...e, cursor: { x: frontColumn(pit, 'red') - 2, y: 0 } };
        expect(fighterAt(empty, empty.cursor)).toBeNull();
        expect(activate(empty)).toBe(empty);
    });

    it('drops a held fighter where it was, and resets to the default', () => {
        let e = activate(openFormation('red', 3, pit));
        e = dropHeld(moveCursor(e, -1, 0));
        expect(e.held).toBeNull();
        expect(isDefaultFormation(e)).toBe(true);
        e = clickTile(clickTile(e, e.tiles[1]!), { x: frontColumn(pit, 'red') - 2, y: 0 });
        expect(isDefaultFormation(e)).toBe(false);
        expect(isDefaultFormation(resetFormation(e))).toBe(true);
    });

    it('reopens on a valid earlier placement, and on the default for a bad one', () => {
        const placed = [
            { x: frontColumn(pit, 'red') - 2, y: 0 },
            { x: frontColumn(pit, 'red'), y: 11 },
        ];
        expect(openFormation('red', 2, pit, placed).tiles).toEqual(placed);
        expect(openFormation('red', 2, pit, [{ x: 0, y: 0 }, { x: 0, y: 1 }]).tiles).toEqual(spawnTiles(2, pit, 'red'));
    });
});
