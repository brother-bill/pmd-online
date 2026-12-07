import { extendLeaderRoute } from './leader-route';
import type { GridPosition } from '../../../../shared/types/grid';

/** The leader's walked route, the partner leash's path back (owner 2026-12-06). */
describe('extendLeaderRoute', () => {
    const walk = (tiles: GridPosition[], cap?: number): GridPosition[] => {
        const route: GridPosition[] = [];
        for (const t of tiles) extendLeaderRoute(route, t, cap);
        return route;
    };

    it('records each tile he walks off, oldest first, diagonals included', () => {
        expect(walk([{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 2 }])).toEqual([
            { x: 1, y: 1 },
            { x: 2, y: 1 },
            { x: 3, y: 2 },
        ]);
    });

    it('starts over after a jump: the old route no longer leads to him', () => {
        expect(walk([{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 9, y: 9 }, { x: 9, y: 8 }])).toEqual([
            { x: 9, y: 9 },
            { x: 9, y: 8 },
        ]);
    });

    it('keeps only the newest tiles', () => {
        const tiles = Array.from({ length: 6 }, (_, x) => ({ x, y: 0 }));
        expect(walk(tiles, 3)).toEqual([{ x: 3, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 }]);
    });

    it('records the same tile once, and keeps its own copy', () => {
        const tile = { x: 1, y: 1 };
        const route = walk([tile, { x: 1, y: 1 }]);
        expect(route).toEqual([{ x: 1, y: 1 }]);
        tile.x = 5;
        expect(route[0]).toEqual({ x: 1, y: 1 });
    });
});
