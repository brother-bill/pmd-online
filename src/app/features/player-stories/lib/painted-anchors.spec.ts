import { describe, expect, it } from 'vitest';
import { BLANK_STAGE_SIZE } from '../../story/scenes/story-staging';
import { SCENE_PACK_PAINTED_ANCHORS } from './validate-pack';
import {
    PAINTED_ANCHORS,
    PAINTED_DEFAULT_PLACE,
    PAINTED_LEAD_PLACES,
    PAINTED_STAGE_SIZE,
    paintedPoint,
    paintedTile,
    paintedTilePx,
    spriteScaleOn,
    tilePoint,
    toFrame,
} from './painted-anchors';

/**
 * Where a body stands on a painted stage (doc 90 §1.4): the anchors the
 * validator lets a pack name are exactly the ones this stage publishes, a
 * step is whole tiles, and nothing is ever placed off the art.
 */

describe('painted anchors', () => {
    it('publishes exactly the anchors the validator accepts on a painted stage', () => {
        expect(Object.keys(PAINTED_ANCHORS).sort()).toEqual([...new Set(SCENE_PACK_PAINTED_ANCHORS)].sort());
    });

    it('reads on the frame a story painting has', () => {
        expect(PAINTED_STAGE_SIZE).toEqual(BLANK_STAGE_SIZE);
        for (const [name, point] of Object.entries(PAINTED_ANCHORS)) {
            expect(point.x, name).toBeGreaterThanOrEqual(0);
            expect(point.x, name).toBeLessThanOrEqual(PAINTED_STAGE_SIZE.width);
            expect(point.y, name).toBeGreaterThanOrEqual(0);
            expect(point.y, name).toBeLessThanOrEqual(PAINTED_STAGE_SIZE.height);
        }
    });

    it('moves a place by its step in whole tiles, and holds it to the art', () => {
        const tile = paintedTilePx();
        expect(paintedPoint({ at: 'keeper', step: { x: 2, y: 1 } })).toEqual({ x: PAINTED_ANCHORS['keeper']!.x + 2 * tile, y: PAINTED_ANCHORS['keeper']!.y + tile });
        expect(paintedPoint({ at: 'down-right', step: { x: 32, y: 32 } })).toEqual({ x: PAINTED_STAGE_SIZE.width, y: PAINTED_STAGE_SIZE.height });
        expect(paintedPoint({ at: 'up-left', step: { x: -32, y: -32 } })).toEqual({ x: 0, y: 0 });
    });

    it('answers null for an anchor it does not publish, an inherited name included', () => {
        expect(paintedPoint({ at: 'well' })).toBeNull();
        expect(paintedPoint({ at: 'constructor' })).toBeNull();
        expect(paintedPoint({ at: '__proto__' })).toBeNull();
    });

    it('stands the leads in front of the Keeper\'s spot, apart, and an unplaced member at the Keeper\'s', () => {
        const hero = paintedPoint(PAINTED_LEAD_PLACES.hero)!;
        const partner = paintedPoint(PAINTED_LEAD_PLACES.partner)!;
        const keeper = paintedPoint(PAINTED_DEFAULT_PLACE)!;
        expect(hero.y).toBeGreaterThan(keeper.y);
        expect(partner.y).toBe(hero.y);
        expect(partner.x).toBeGreaterThan(hero.x);
        expect(hero.y).toBeLessThanOrEqual(PAINTED_STAGE_SIZE.height);
    });

    it('turns a point into the executor\'s tile and back', () => {
        const point = paintedPoint({ at: 'left', step: { x: 1, y: -1 } })!;
        expect(tilePoint(paintedTile(point))).toEqual(point);
    });

    it('scales points and sprites onto a picture of another size', () => {
        expect(toFrame({ x: 160, y: 90 }, { width: 640, height: 360 })).toEqual({ x: 320, y: 180 });
        expect(spriteScaleOn({ width: 640 })).toBe(2);
        expect(spriteScaleOn(PAINTED_STAGE_SIZE)).toBe(1);
    });
});
