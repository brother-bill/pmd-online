import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import type { GroundCollider } from '../../../shared/lib/cutscene-stage/stage-ground';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { campSolidBoxes } from '../../../../testing/station-reach';
import { campDressingItems } from '../config/camp-dressing.config';
import { yardOrigin } from './base-ground';
import { yardPieceBox } from './plot-prop-colliders';
import { yardCellsWalkable } from './yard-walkable';
import type { YardCell } from './yard-walkable';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

const origin = { x: 100, y: 100 };
const base = { origin, width: 400, height: 400, home: { x: 60, y: 60 } };

/** The eight cells round a 2×2 piece at (x, y), and the four ring corners. */
function ringOf(x: number, y: number): YardCell[] {
    const ring: YardCell[] = [];
    for (let dy = -1; dy <= 2; dy++) {
        for (let dx = -1; dx <= 2; dx++) {
            if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
            ring.push({ x: x + dx, y: y + dy });
        }
    }
    return ring;
}

describe('yardCellsWalkable', () => {
    it('opens the ring round a standing 2×2 piece and closes its own cells', () => {
        // The well's box as the plot stands it: its footprint, inset a side.
        const box = yardPieceBox({ furnitureId: 'well', x: 2, y: 2, rot: 0 }, origin)!;
        expect(box.w).toBe(32 - 2 * BALANCE.plotPropColliders.pieceInsetPx);
        const colliders: GroundCollider[] = [{ kind: 'rect', ...box }];
        const ring = ringOf(2, 2);
        expect(ring).toHaveLength(12);
        expect(yardCellsWalkable(ring, { ...base, colliders })).toEqual(ring.map(() => true));
        expect(yardCellsWalkable([{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], { ...base, colliders }))
            .toEqual([false, false, false, false]);
    });

    it('closes a cell the walker could stand on but never reach from where it is', () => {
        // A sealed pen round cell (6, 6): clear inside, walled on every side.
        const pen = { x: origin.x + 5 * 16, y: origin.y + 5 * 16, w: 48, h: 48 };
        const wall = 4;
        const colliders: GroundCollider[] = [
            { kind: 'rect', x: pen.x, y: pen.y, w: pen.w, h: wall },
            { kind: 'rect', x: pen.x, y: pen.y + pen.h - wall, w: pen.w, h: wall },
            { kind: 'rect', x: pen.x, y: pen.y, w: wall, h: pen.h },
            { kind: 'rect', x: pen.x + pen.w - wall, y: pen.y, w: wall, h: pen.h },
        ];
        expect(yardCellsWalkable([{ x: 6, y: 6 }, { x: 0, y: 0 }], { ...base, colliders })).toEqual([false, true]);
        // …and the same cell from a walker standing inside the pen is open.
        const inside = { x: origin.x + 6.5 * 16, y: origin.y + 6.5 * 16 - 8 };
        expect(yardCellsWalkable([{ x: 6, y: 6 }, { x: 0, y: 0 }], { ...base, colliders, home: inside })).toEqual([true, false]);
    });

    it('closes a cell off the map: its edges are walls', () => {
        expect(yardCellsWalkable([{ x: -7, y: 0 }, { x: 18, y: 0 }], { ...base, colliders: [] })).toEqual([false, false]);
    });
});

describe('the e2e\'s well on the Forest (home-3d.spec.ts, #4606)', () => {
    // The e2e stands a well at (0, 5) on the Forest's 7×7 default yard, buys
    // the 9×9 Ring yard, and asks the live plot about the ring both times.
    // This is the same question asked of the camp's frozen map, so a re-cut
    // camp fails here, in the unit suite, rather than in the nightly. Every
    // structure's box stands (`campSolidBoxes`, a superset of the one the
    // plot stands) and the camp's dressing stands as the plot stands it.
    const fixture = terrainObstacles('forest');
    const marker = (name: string) => {
        const point = fixture.stations?.find(station => station.name === name);
        if (!point) throw new Error(`forest.json has no '${name}' point`);
        return { x: point.x, y: point.y };
    };
    const door = marker('house');

    it.each([
        { size: { w: 7, h: 7 }, well: { x: 0, y: 5 } },
        { size: { w: 9, h: 9 }, well: { x: 1, y: 6 } },
    ])('$size.w×$size.h: the well at ($well.x, $well.y) is solid and its ring is walkable from the arrival', ({ size, well }) => {
        const origin = yardOrigin(door, 1, size);
        const pieces = [
            ...campDressingItems('forest', size),
            { instanceId: 'well-0', furnitureId: 'well', x: well.x, y: well.y, rot: 0 as const },
        ];
        const colliders: GroundCollider[] = [
            ...fixture.colliders,
            ...campSolidBoxes('forest', door).map(box => ({ kind: 'rect' as const, ...box })),
            ...pieces.flatMap(piece => {
                const box = yardPieceBox(piece, origin);
                return box ? [{ kind: 'rect' as const, ...box }] : [];
            }),
        ];
        const input = { origin, colliders, width: fixture.mapWidth, height: fixture.mapHeight, home: marker('spawn') };
        const ring = ringOf(well.x, well.y);
        expect(yardCellsWalkable(ring, input)).toEqual(ring.map(() => true));
        expect(yardCellsWalkable(
            [{ x: well.x, y: well.y }, { x: well.x + 1, y: well.y }, { x: well.x, y: well.y + 1 }, { x: well.x + 1, y: well.y + 1 }],
            input,
        )).toEqual([false, false, false, false]);
    });
});
