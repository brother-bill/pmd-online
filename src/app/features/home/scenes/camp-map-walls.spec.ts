import { describe, expect, it } from 'vitest';

import { campHouseBoxes, campSolidBoxes, reachGrid, type ObstacleFixture } from '../../../../testing/station-reach';
import { terrainMapJson, terrainObstacles } from '../../../../testing/home-zone-maps';
import { PLOT_PROP_COLLIDER_TERRAINS } from '../../../shared/config/camp-3d-pilot.config';
import { campSceneryFor } from '../config/camp-scenery.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';

/**
 * No invisible walls on a solid-prop camp (owner playtest 2026-11-04: on
 * the Forest, "hitboxes with the grass/flowers in the bottom left of the
 * tent").
 *
 * The Forest's map came from PMDO's ForestCamp ground, whose collision layer
 * also carried the boxes of that game's own tents and campfire (a tent's
 * body at 136..200 × 288..336 px, a second at 304..384 × 208..256, the fire
 * at 304..336 × 360..384). Our camp draws none of them: the painting is
 * open grass there, in 2D and in 3D. So they were walls a player walked
 * into on bare grass and flowers, the bottom-left one right below the
 * tent. They are gone from the map, and this keeps any like them out.
 *
 * The rule: every collider on the map is part of the tree wall, joined
 * (overlapping or touching) through other colliders to the map's border.
 * Anything drawn and solid inside the clearing (the house, a yard piece,
 * the campfire dressing) is the plot's own box (`plotPropColliders`), never
 * the map's. Asked of every camp whose props are solid
 * (`PLOT_PROP_COLLIDER_TERRAINS`): the camps in 3D, where nothing of the
 * painting hides a wall.
 */

interface Rect { x: number; y: number; w: number; h: number }

/** The map's rect colliders not joined to its border, through touching or overlapping ones. */
function freeStanding(fixture: ObstacleFixture): Rect[] {
    const rects: Rect[] = fixture.colliders.flatMap(c => (c.kind === 'rect' ? [{ x: c.x, y: c.y, w: c.w, h: c.h }] : []));
    const touches = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
    const onBorder = (r: Rect) => r.x <= 0 || r.y <= 0 || r.x + r.w >= fixture.mapWidth || r.y + r.h >= fixture.mapHeight;
    const joined = new Set(rects.filter(onBorder));
    let grew = true;
    while (grew) {
        grew = false;
        for (const r of rects) {
            if (joined.has(r) || ![...joined].some(j => touches(r, j))) continue;
            joined.add(r);
            grew = true;
        }
    }
    return rects.filter(r => !joined.has(r));
}

/** The free boxes a camp's scenery stands a painted solid prop on (`CampSceneryPiece.solid`): the Snow's snow lumps. */
function paintedSolids(terrain: TerrainId): Rect[] {
    return campSceneryFor(terrain).flatMap(piece => (piece.solid ? [{ ...piece.solid }] : []));
}

describe('a solid-prop camp\'s map has no wall inside its clearing', () => {
    it.each(PLOT_PROP_COLLIDER_TERRAINS)('%s: every collider is part of the tree wall, or a painted solid prop with a piece on it', terrain => {
        const named = paintedSolids(terrain);
        const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
        expect(freeStanding(terrainObstacles(terrain)).filter(box => !named.some(solid => same(solid, box)))).toEqual([]);
    });

    it('snow: its seven painted snow lumps are the only free boxes, each with a rock on it', () => {
        const order = (boxes: Rect[]) => [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
        expect(order(freeStanding(terrainObstacles('snow')))).toEqual(order(paintedSolids('snow')));
        expect(paintedSolids('snow')).toHaveLength(7);
        expect(paintedSolids('forest')).toEqual([]);
    });

    it('snow: the field where PMDO\'s Assembly and Storage boxes stood is walked on, the house in', () => {
        // Two 24 px boxes on open snow under the north-east ice front, each
        // touching the wall, so the rule above did not see them: removed from
        // snow.json by hand (2026-11-05, checked against the painting) and held here.
        const map = readDistrictMap(terrainMapJson('snow'));
        const door = map.anchors.get('house')!;
        // The house in, Sudowoodo's stall out: it stands on this very field now
        // (`wares-stall.ts`), and this is about the map's own ground under it.
        const grid = reachGrid(terrainObstacles('snow'), map.anchors.get('spawn')!, undefined, campHouseBoxes('snow', door));
        for (const spot of [{ x: 436, y: 136 }, { x: 492, y: 152 }]) {
            expect(grid.open[grid.cellAt(spot)], `(${spot.x},${spot.y})`).toBe(1);
        }
    });

    it('finds a free-standing box (the check is not vacuous)', () => {
        const fixture = terrainObstacles('forest');
        const phantom = { kind: 'rect' as const, x: 136, y: 288, w: 48, h: 40 };
        expect(freeStanding({ ...fixture, colliders: [...fixture.colliders, phantom] })).toEqual([{ x: 136, y: 288, w: 48, h: 40 }]);
    });

    it('forest: the grass where PMDO\'s tents and fire stood is walked on, from the arrival point, the house in', () => {
        const map = readDistrictMap(terrainMapJson('forest'));
        const door = map.anchors.get('house')!;
        const grid = reachGrid(terrainObstacles('forest'), map.anchors.get('spawn')!, undefined, campSolidBoxes('forest', door));
        // The middle of each old box, and the bottom-left one's corners: the owner's spot below the tent.
        const spots = [
            { x: 160, y: 308 }, { x: 128, y: 300 }, { x: 196, y: 330 }, { x: 156, y: 334 },
            { x: 344, y: 228 }, { x: 320, y: 372 },
        ];
        for (const spot of spots) expect(grid.open[grid.cellAt(spot)], `(${spot.x},${spot.y})`).toBe(1);
    });

    it('spring: the grass where PMDO\'s Assembly and Storage boxes stood is walked on, the house in', () => {
        // Two 24 px boxes on the strip's painted grass, each touching the
        // east wall's 8 px edge, so the rule above did not see them: removed
        // from spring.json by hand (2026-11-04) and held here.
        const map = readDistrictMap(terrainMapJson('spring'));
        const door = map.anchors.get('house')!;
        // The house in, Sudowoodo's stall out, as on the Snow above.
        const grid = reachGrid(terrainObstacles('spring'), map.anchors.get('spawn')!, undefined, campHouseBoxes('spring', door));
        for (const spot of [{ x: 392, y: 396 }, { x: 388, y: 484 }]) {
            expect(grid.open[grid.cellAt(spot)], `(${spot.x},${spot.y})`).toBe(1);
        }
    });
});
