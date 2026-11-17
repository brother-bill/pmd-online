import { describe, expect, it } from 'vitest';
import type { Scene } from 'phaser';
import { tileToWorld } from '../../config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../floor-generator/tile-config';
import { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER } from '../../../features/dungeon/lib/particle/particle-loader.service';
import {
    DUNGEON_ACTOR_DEPTH,
    DUNGEON_SORT_MAX_Y,
    dungeonActorDepth,
    dungeonPropDepth,
    enableDungeonYSort,
    isDungeonYSorted,
} from './dungeon-depth';
import { accessoryDepth } from './pokemon-accessory-rig';

/** The flat depth `PMDAnimationDriver` draws every shadow at. */
const SHADOW_DEPTH = 9;
const ROW_STEP = dungeonActorDepth(tileToWorld(1)) - dungeonActorDepth(tileToWorld(0));

describe('dungeon depth: south draws in front', () => {
    it('sorts a body one row SOUTH of a chest in front of it, and one row NORTH behind it', () => {
        // The guardian's chest and the tile the cutscene walks the hero to
        for (const chestRow of [1, 5, 31, 76]) {
            const below = dungeonActorDepth(tileToWorld(chestRow + 1));
            const above = dungeonActorDepth(tileToWorld(chestRow - 1));
            expect(below, `row ${chestRow}`).toBeGreaterThan(dungeonPropDepth(chestRow));
            expect(above, `row ${chestRow}`).toBeLessThan(dungeonPropDepth(chestRow));
        }
    });

    it('sorts a body standing ON the chest tile in front of it, even with a hat worn behind', () => {
        const onTile = dungeonActorDepth(tileToWorld(5));
        expect(accessoryDepth(onTile, 'behind')).toBeGreaterThan(dungeonPropDepth(5));
    });

    it('is monotonic in feet y, so two bodies trade places as one walks past the other', () => {
        let last = -Infinity;
        for (let y = 0; y <= DUNGEON_SORT_MAX_Y; y += 3) {
            const depth = dungeonActorDepth(y);
            expect(depth).toBeGreaterThan(last);
            last = depth;
        }
    });

    it('never lets the prop tie-break reach the next row', () => {
        expect(dungeonActorDepth(tileToWorld(4)) - dungeonPropDepth(4)).toBeLessThan(ROW_STEP);
    });

    it('stays between the effect layers and over the shadows, on the tallest floor and off it', () => {
        const tallest = DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y;
        const lowest = accessoryDepth(Math.min(dungeonPropDepth(0), dungeonActorDepth(-500)), 'behind');
        const highest = accessoryDepth(Math.max(dungeonActorDepth(tileToWorld(tallest)), dungeonActorDepth(1e6)), 'front');
        expect(lowest).toBeGreaterThan(EFFECT_DEPTH_UNDER);
        expect(lowest).toBeGreaterThan(SHADOW_DEPTH);
        expect(highest).toBeLessThan(EFFECT_DEPTH_OVER);
        expect(dungeonActorDepth(0)).toBe(DUNGEON_ACTOR_DEPTH);
    });
});

describe('dungeon depth: the opt-in', () => {
    it('is per scene, not per worker', () => {
        const dungeon = {} as Scene;
        const town = {} as Scene;
        enableDungeonYSort(dungeon);
        expect(isDungeonYSorted(dungeon)).toBe(true);
        expect(isDungeonYSorted(town)).toBe(false);
    });
});
