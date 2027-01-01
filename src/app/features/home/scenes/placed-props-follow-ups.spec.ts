import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { flowerStripKeys, flowerStripFrame, flowerStripFrameName } from '../lib/flower-strip';
import { flowerStripSwayFrameName, flowerStripSwayKey, flowerStripSwayWidth } from '../lib/flower-strip-sway';
import { furnitureBloom } from '../lib/furniture-glow';
import { drawPlacedItem, placedPropLighting, placedPropName } from './placed-props';
import type { PlacedPropOptions } from './placed-props';
import type { FlowerStripSway } from './flower-strip-sway';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * What the furniture follow-ups (2026-11-18) changed in a piece's draw: a
 * lit piece hands the outdoor lighting its bloom, every piece's sprite is
 * named so the scene can find a rung bell, and a strip bed swaying draws
 * from its baked sway sheet and joins the driver as one plant.
 */

const DAY = '2026-11-18';

interface Drawn { args: unknown[]; size?: number[]; tint?: number; name?: string }

function fakeScene(loaded: (key: string) => boolean) {
    const drawn: Drawn[] = [];
    const image = (...args: unknown[]) => {
        const record: Drawn = { args };
        drawn.push(record);
        const self = {
            setOrigin: () => self,
            setDisplaySize: (...size: number[]) => { record.size = size; return self; },
            setDepth: () => self,
            setTint: (tint: number) => { record.tint = tint; return self; },
            setAlpha: () => self,
            setStrokeStyle: () => self,
            setBlendMode: () => self,
            setName: () => self,
            setFlipX: () => self,
            set name(value: string) { record.name = value; },
        };
        return self;
    };
    const texture = {
        get: () => ({ cutX: 0, cutY: 0, sourceIndex: 0, cutWidth: 160, cutHeight: 32 }),
        has: () => true,
        add: () => undefined,
    };
    const scene = {
        textures: { exists: loaded, get: () => texture, getFrame: () => ({ cutHeight: 32 }) },
        add: { image, ellipse: image, star: image, sprite: image },
    } as unknown as Phaser.Scene;
    return { scene, drawn };
}

function options(scene: Phaser.Scene, extra: Partial<PlacedPropOptions> = {}): PlacedPropOptions {
    return {
        scene, origin: { x: 0, y: 0 }, depthFor: () => 5,
        debug: false, reducedMotion: true, propKey: def => `furniture-${def.id}`,
        text: vi.fn(), nameOf: () => 'Piece', labelDepth: 6, gardenDay: DAY, ...extra,
    };
}

function piece(furnitureId: string, extra: Partial<PlacedItem> = {}): PlacedItem {
    return { furnitureId, instanceId: `${furnitureId}-1`, layer: 'object', x: 2, y: 3, rot: 0, ...extra };
}

describe('a placed piece after the furniture follow-ups', () => {
    it('hands a lit piece\'s sprite to the lighting with its bloom, on the ground light band', () => {
        const def = getFurnitureDef('guild_lantern')!;
        const sprite = {} as Phaser.GameObjects.Image;
        const box = { h: 25, feet: 1 };
        expect(placedPropLighting(def, sprite, box)).toEqual({
            sprite, kind: 'actor', emissive: true,
            lightDepth: DISTRICT_LIGHTING_DEPTHS.groundLight,
            bloom: furnitureBloom(def, box),
        });
        expect(placedPropLighting(def, sprite, box).bloom).toMatchObject({ color: def.emissive!.color });
    });

    it('registers an unlit piece as plain art', () => {
        const sprite = {} as Phaser.GameObjects.Image;
        expect(placedPropLighting(getFurnitureDef('kangaskhan_rock')!, sprite, { h: 23, feet: 0 }))
            .toEqual({ sprite, kind: 'actor' });
    });

    it('names the piece\'s own sprite, so a rung bell can be found', () => {
        const { scene, drawn } = fakeScene(() => true);
        const bell = piece('chimecho_bell_stand');
        drawPlacedItem(bell, options(scene));
        expect(drawn.filter(entry => entry.name === placedPropName(bell))).toHaveLength(1);
    });
});

describe('a strip bed with a sway driver', () => {
    function driver(bakes = true) {
        const added: { images: unknown[]; stage: number; x: number }[] = [];
        const sway = {
            texture: vi.fn((key: string) => bakes ? flowerStripSwayKey(key) : null),
            add: vi.fn((images: unknown[], stage: number, _motion: unknown, x: number) => { added.push({ images, stage, x }); }),
        } as unknown as FlowerStripSway;
        return { sway, added };
    }

    function flower(stage: 'seed' | 'sprout' | 'bud' | 'bloom' | 'wilted'): PlacedItem {
        return {
            furnitureId: 'flowers_rose_1', instanceId: 'rose-1', layer: 'floor', x: 2, y: 3, rot: 0,
            state: { genes: '101', stage, birthDay: DAY },
        };
    }

    it('draws a bloom\'s base and petals from their sway sheets at rest, as one plant', () => {
        const { scene, drawn } = fakeScene(() => true);
        const { sway, added } = driver();
        drawPlacedItem(flower('bloom'), options(scene, { flowerSway: sway }));
        const keys = flowerStripKeys('rose')!;
        const stage = flowerStripFrame('bloom');
        expect(drawn.slice(0, 2).map(entry => entry.args[2])).toEqual([flowerStripSwayKey(keys.base), flowerStripSwayKey(keys.petals)]);
        expect(drawn.slice(0, 2).map(entry => entry.args[3])).toEqual([flowerStripSwayFrameName(stage, 0), flowerStripSwayFrameName(stage, 0)]);
        for (const entry of drawn.slice(0, 2)) expect(entry.size).toEqual([flowerStripSwayWidth(32), 32]);
        // The petals keep their color; the base stays untinted.
        expect(drawn[0].tint).toBeUndefined();
        expect(drawn[1].tint).toBeDefined();
        expect(added).toHaveLength(1);
        expect(added[0].images).toHaveLength(2);
        expect(added[0].stage).toBe(stage);
    });

    it('holds a seed and a wilt still, on the plain strip', () => {
        for (const stage of ['seed', 'wilted'] as const) {
            const { scene, drawn } = fakeScene(() => true);
            const { sway, added } = driver();
            drawPlacedItem(flower(stage), options(scene, { flowerSway: sway }));
            expect(added, stage).toHaveLength(0);
            expect(drawn[0].args[3], stage).toBe(flowerStripFrameName(flowerStripFrame(stage)));
        }
    });

    it('sways a sprout on its base alone', () => {
        const { scene } = fakeScene(() => true);
        const { sway, added } = driver();
        drawPlacedItem(flower('sprout'), options(scene, { flowerSway: sway }));
        expect(added).toHaveLength(1);
        expect(added[0].images).toHaveLength(1);
    });

    it('draws still from the strip when the bake cannot be made', () => {
        const { scene, drawn } = fakeScene(() => true);
        const { sway, added } = driver(false);
        drawPlacedItem(flower('bloom'), options(scene, { flowerSway: sway }));
        expect(added).toHaveLength(0);
        expect(drawn[0].args[2]).toBe(flowerStripKeys('rose')!.base);
    });
});
