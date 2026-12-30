import { describe, expect, it, vi } from 'vitest';
import { GATE_BANNER_SPOTS } from '../config/gate-banner.config';
import type { GateBanner } from '../services/gate-banner';
import { PlotScene } from './plot.scene';

/** The Guild's banner on the 2D camp (doc 102 §4 idea 6). Whose home has it is `guild-gate-banner.spec.ts`'s. */

type Methods = Record<string, (...args: unknown[]) => unknown>;
const call = (subject: object, name: string, ...args: unknown[]) => (PlotScene.prototype as unknown as Methods)[name].call(subject, ...args);
const BANNER = { key: 'guild-banner:moon:gate', picture: {} } as GateBanner;

function subject(fields: Record<string, unknown> = {}) {
    const images: { x: number; y: number; key: string; depth: number; origin: number[]; destroy: ReturnType<typeof vi.fn> }[] = [];
    const textures = new Set<string>();
    const effects: (() => void)[] = [];
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        terrain: { id: 'forest' },
        viewTerrain: () => ({ id: 'forest' }),
        yardOrigin: { x: 140, y: 116 },
        mapPreview: { active: () => false },
        gateBanner: { load: vi.fn(), shown: vi.fn((): GateBanner | null => BANNER) },
        sceneEffect: (body: () => void) => {
            effects.push(body);
            body();
            return { destroy: vi.fn() };
        },
        textures: { exists: (key: string) => textures.has(key), addCanvas: vi.fn((key: string) => void textures.add(key)) },
        add: {
            image: (x: number, y: number, key: string) => {
                const image = {
                    x, y, key, depth: 0, origin: [] as number[], destroy: vi.fn(),
                    setOrigin(...origin: number[]) { image.origin = origin; return image; },
                    setDepth(depth: number) { image.depth = depth; return image; },
                };
                images.push(image);
                return image;
            },
        },
        registerLightingArt: vi.fn(),
    }, fields);
    return { scene, images, effects };
}

describe('the Guild\'s banner on the plot scene', () => {
    it('stands on the camp\'s spot by its foot, dimmed with the evening, and comes down when the week passes', () => {
        const { scene, images, effects } = subject();
        call(scene, 'watchGateBanner');
        expect(scene.gateBanner.load).toHaveBeenCalledOnce();
        expect(images).toMatchObject([{ ...GATE_BANNER_SPOTS.forest, key: BANNER.key, origin: [0.5, 1] }]);
        expect(scene.registerLightingArt).toHaveBeenCalledWith({ sprite: images[0], kind: 'surface' });
        scene.gateBanner.shown.mockReturnValue(null);
        effects[0]();
        expect(images[0].destroy).toHaveBeenCalledOnce();
        expect(images).toHaveLength(1);
        // Back again: the same texture.
        scene.gateBanner.shown.mockReturnValue(BANNER);
        effects[0]();
        expect(images).toHaveLength(2);
        expect(scene.textures.addCanvas).toHaveBeenCalledOnce();
    });

    it('keeps its place among the walkers when the yard is laid again', () => {
        const { scene, images } = subject();
        call(scene, 'hangGateBanner', BANNER);
        const before = images[0].depth;
        scene.yardOrigin = { x: 140, y: 52 };
        call(scene, 'layGateBanner');
        expect(images[0].depth).toBeGreaterThan(before);
    });

    it('waits for the camp of the home being visited', () => {
        const { scene, images } = subject({ viewTerrain: () => ({ id: 'cliff' }) });
        call(scene, 'hangGateBanner', BANNER);
        expect(images).toEqual([]);
    });

    it('asks nothing on the way out of the house, and stands on no map preview', () => {
        const back = subject({ arrivedFrom: 'room' });
        call(back.scene, 'watchGateBanner');
        expect(back.scene.gateBanner.load).not.toHaveBeenCalled();
        expect(back.images).toHaveLength(1);
        const preview = subject({ mapPreview: { active: () => true } });
        call(preview.scene, 'watchGateBanner');
        expect(preview.scene.gateBanner.load).not.toHaveBeenCalled();
        expect(preview.images).toEqual([]);
    });
});
