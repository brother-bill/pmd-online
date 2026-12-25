import { describe, expect, it, vi } from 'vitest';

import { usePacks } from '../../../shared/config/pack-switch';
import { terrainFor, type TerrainId } from '../../../shared/config/terrain-registry';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { CAMP_LAID_SOLIDS, CAMP_WALK_SOLIDS } from '../config/camp-walk-ground.generated';
import { campWalls } from './camp-walls';
import { PlotScene } from './plot.scene';

/** The plot stands the camp's walls as its 3D view draws them, and the painting's in 2D-only mode (`standCampWalls`). */
describe('PlotScene.standCampWalls', () => {
    function fixture(terrain: TerrainId = 'forest') {
        const groups: { size: number; destroy: ReturnType<typeof vi.fn> }[] = [];
        const twoD = { only: false };
        const first = { destroy: vi.fn() };
        const door = { x: 100, y: 200 };
        const placeLeader = vi.fn();
        const overlap = vi.fn(() => true);
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, {
            view2d: { camp: () => twoD.only },
            terrain: terrainFor(terrain),
            map: { colliders: terrainObstacles(terrain).colliders },
            obstacles: first,
            player: { sprite: {} },
            add: { rectangle: () => ({}) },
            physics: {
                overlap,
                add: {
                    existing: () => {},
                    staticGroup: () => {
                        const group = { size: 0, destroy: vi.fn(), add: () => { group.size += 1; } };
                        groups.push(group);
                        return group;
                    },
                },
            },
            attachPlayerCollider: vi.fn(),
            doorPoint: () => door,
            placeLeader,
        });
        const stand = () => (Reflect.get(PlotScene.prototype, 'standCampWalls') as () => void).call(scene);
        return { scene, groups, twoD, first, stand, placeLeader };
    }

    it('swaps the map\'s walls for the drawn ones once, and collides the walker with them', () => {
        const f = fixture();
        f.stand();
        f.stand();
        expect(f.first.destroy).toHaveBeenCalledExactlyOnceWith(true, true);
        expect(f.groups.map(group => group.size)).toEqual([CAMP_WALK_SOLIDS.forest.length]);
        expect(Reflect.get(f.scene, 'obstacles')).toBe(f.groups[0]);
        expect(Reflect.get(f.scene, 'attachPlayerCollider')).toHaveBeenCalledOnce();
        expect(f.placeLeader).not.toHaveBeenCalled();
    });

    it('a 2D-only plot keeps the map\'s own', () => {
        const f = fixture();
        f.twoD.only = true;
        f.stand();
        expect(f.first.destroy).not.toHaveBeenCalled();
        expect(f.groups).toEqual([]);
    });

    it('a camp that falls back to 2D stands the map\'s again, a walker caught in them out at the door', () => {
        const f = fixture();
        f.stand();
        f.twoD.only = true;
        f.stand();
        expect(f.groups[1].size).toBe(terrainObstacles('forest').colliders.length);
        expect(f.placeLeader).toHaveBeenCalledExactlyOnceWith(100, 216);
    });

    it('a camp laid out by hand has its own boxes wherever the packs are drawn', () => {
        for (const [camp, solids] of Object.entries(CAMP_LAID_SOLIDS)) {
            expect(campWalls(camp as TerrainId)).toHaveLength(CAMP_WALK_SOLIDS[camp as keyof typeof CAMP_WALK_SOLIDS].length);
            usePacks();
            expect(campWalls(camp as TerrainId)).toHaveLength(solids.length);
            usePacks(false);
        }
    });

    it('reads every camp\'s boxes as map colliders', () => {
        for (const [camp, solids] of Object.entries(CAMP_WALK_SOLIDS)) {
            const walls = campWalls(camp as TerrainId)!;
            expect(walls).toHaveLength(solids.length);
            expect(walls.every(wall => wall.kind === 'rect' && wall.w > 0 && wall.h > 0)).toBe(true);
        }
    });
});
