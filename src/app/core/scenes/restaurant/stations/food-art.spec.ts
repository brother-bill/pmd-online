import type Phaser from 'phaser';
import { CAFE_ATLAS, CAFE_FOOD_FRAMES } from '../../../../shared/config/restaurant/cafe-furniture';
import { foodTexture } from './food-art';

/**
 * `foodTexture` picks the café atlas's food frame when the loaded atlas
 * carries it, and paints the food otherwise: before the atlas is in, and
 * for an atlas version without the food frames (v1, until the PixelLab
 * frames land). The pan, the plate, the crate and the gauge's chip all draw
 * what it returns.
 */
function sceneWith(atlasFrames: readonly string[] | null): { scene: Phaser.Scene; painted: string[] } {
    const generated = new Set<string>();
    const painted: string[] = [];
    const graphics = {
        fillStyle: () => graphics,
        fillEllipse: () => graphics,
        fillCircle: () => graphics,
        lineStyle: () => graphics,
        lineBetween: () => graphics,
        generateTexture: (key: string) => {
            generated.add(key);
            painted.push(key);
        },
        destroy: () => undefined,
    };
    const scene = {
        textures: {
            exists: (key: string) => generated.has(key) || (key === CAFE_ATLAS.key && atlasFrames !== null),
            get: (key: string) => ({ has: (frame: string) => key === CAFE_ATLAS.key && (atlasFrames ?? []).includes(frame) }),
        },
        make: { graphics: () => graphics },
    };
    return { scene: scene as unknown as Phaser.Scene, painted };
}

describe('foodTexture (the timed dishes on the pan, the plate and the gauge chip)', () => {
    it('paints the food while the café atlas is not in, once per dish and band', () => {
        const { scene, painted } = sceneWith(null);
        expect(foodTexture(scene, 'steak', -1)).toEqual({ key: 'cafe-food-steak--1' });
        expect(foodTexture(scene, 'steak', -1)).toEqual({ key: 'cafe-food-steak--1' });
        expect(foodTexture(scene, 'hotcakes', 3)).toEqual({ key: 'cafe-food-hotcakes-3' });
        expect(painted).toEqual(['cafe-food-steak--1', 'cafe-food-hotcakes-3']);
    });

    it('keeps painting when the loaded atlas has no food frames (a v1 atlas)', () => {
        const { scene, painted } = sceneWith(['vessel_pan', 'plate_clean']);
        expect(foodTexture(scene, 'steak', 1)).toEqual({ key: 'cafe-food-steak-1' });
        expect(painted).toEqual(['cafe-food-steak-1']);
    });

    it('draws the atlas frame for every stage once the atlas carries the food, painting nothing', () => {
        const { scene, painted } = sceneWith(Object.values(CAFE_FOOD_FRAMES).flat());
        const stages = [-1, 0, 1, 2, 3];
        expect(stages.map(band => foodTexture(scene, 'steak', band)?.frame)).toEqual([
            'food_steak_raw',
            'food_steak_rare',
            'food_steak_medium',
            'food_steak_well',
            'food_steak_burnt',
        ]);
        expect(stages.map(band => foodTexture(scene, 'hotcakes', band)?.frame)).toEqual([
            'food_hotcakes_batter',
            'food_hotcakes_fluffy',
            'food_hotcakes_golden',
            'food_hotcakes_crispy',
            'food_hotcakes_burnt',
        ]);
        expect(foodTexture(scene, 'steak', 0)?.key).toBe(CAFE_ATLAS.key);
        expect(painted).toEqual([]);
    });

    it('has no picture for a dish without a doneness look', () => {
        const { scene } = sceneWith(Object.values(CAFE_FOOD_FRAMES).flat());
        expect(foodTexture(scene, 'salad', 0)).toBeNull();
    });
});
