import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';

import { FLOWER_COLOUR_TINT, FLOWER_SPECIES, FLOWER_SPECIES_DEFS } from '../../../shared/config/flower-genetics';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { flowerLook } from '../../../shared/lib/garden/garden';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import {
    FLOWER_STRIP_FEET_PX,
    flowerEditorThumb,
    flowerStripBox,
    flowerStripFrame,
    flowerStripFrameName,
    flowerStripKeys,
    flowerStripLoads,
} from '../lib/flower-strip';
import { drawPlacedItem } from './placed-props';
import type { PlacedPropOptions } from './placed-props';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A flower on its species' stage strips (v2, the art order's §2): the
 * stage's frame of the untinted base, the same frame of the white petals
 * tinted over it, feet on the strip's own row 28, and the radiant sparkle.
 */

const DAY = '2026-11-18';

interface Drawn {
    kind: 'image' | 'star' | 'ellipse' | 'sprite';
    args: unknown[];
    size?: number[];
    origin?: number[];
    tint?: number;
    depth?: number;
    name?: string;
}

function fakeScene(loaded: (key: string) => boolean) {
    const drawn: Drawn[] = [];
    const object = (kind: Drawn['kind']) => (...args: unknown[]) => {
        const record: Drawn = { kind, args };
        drawn.push(record);
        const self: Record<string, unknown> = {};
        Object.assign(self, {
            setOrigin: (...origin: number[]) => { record.origin = origin; return self; },
            setDisplaySize: (...size: number[]) => { record.size = size; return self; },
            setDepth: (depth: number) => { record.depth = depth; return self; },
            setTint: (tint: number) => { record.tint = tint; return self; },
            setAlpha: () => self,
            setName: (name: string) => { record.name = name; return self; },
            setStrokeStyle: () => self,
            setBlendMode: () => self,
            setFlipX: () => self,
        });
        return self;
    };
    const frames = new Map<string, Set<string>>();
    const texture = (key: string) => {
        const names = frames.get(key) ?? new Set<string>();
        frames.set(key, names);
        return {
            get: () => ({ cutX: 0, cutY: 0, sourceIndex: 0, cutWidth: 160, cutHeight: 32 }),
            has: (name: string) => names.has(name),
            add: (name: string, _source: number, x: number, _y: number, w: number) => {
                names.add(name);
                expect(w).toBe(32);
                expect(x % 32).toBe(0);
            },
        };
    };
    const scene = {
        textures: { exists: loaded, get: texture },
        add: { image: object('image'), star: object('star'), ellipse: object('ellipse'), sprite: object('sprite') },
    } as unknown as Phaser.Scene;
    return { scene, drawn, frames };
}

function options(scene: Phaser.Scene): PlacedPropOptions {
    return {
        scene, origin: { x: 100, y: 200 }, depthFor: () => 5,
        debug: false, reducedMotion: true, propKey: def => `furniture-${def.id}`,
        text: vi.fn(), nameOf: () => 'Bed', labelDepth: 6, gardenDay: DAY,
    };
}

function flower(furnitureId: string, state: Partial<FlowerState>, x = 2, y = 3): PlacedItem {
    return {
        furnitureId, instanceId: `${furnitureId}-1`, layer: 'floor', x, y, rot: 0,
        state: { genes: '111', stage: 'bloom', birthDay: DAY, ...state },
    };
}

describe('the flower stage strips in 2D', () => {
    it('loads every species\' two strips once, under the furniture prefix', () => {
        const loads = flowerStripLoads();
        expect(loads).toHaveLength(FLOWER_SPECIES.length * 2);
        expect(new Set(loads.map(load => load.key)).size).toBe(loads.length);
        for (const load of loads) {
            expect(load.key).toMatch(/^furniture-/);
            expect(load.sheet).toMatch(/^Flower_[A-Z][a-z]+_(Base|Petals)\.None$/);
        }
    });

    it('reads frame i as stage i, in the art order\'s order', () => {
        expect(['seed', 'sprout', 'bud', 'bloom', 'wilted'].map(stage => flowerStripFrame(stage as never))).toEqual([0, 1, 2, 3, 4]);
    });

    it('stands a 2×2 bed\'s frame at 1:1 and a 1×1 bed\'s at half, feet on the strip\'s row 28', () => {
        const big = flowerStripBox(getFurnitureDef('flowers_rose_1')!, { x: 2, y: 3, rot: 0 }, { x: 100, y: 200 });
        expect(big).toEqual({ x: 100 + 3 * 16, y: 200 + 5 * 16 + FLOWER_STRIP_FEET_PX, size: 32, feet: FLOWER_STRIP_FEET_PX, bottomRow: 4 });
        // The tulip's bed is 1×1, and its row's own `feet` (tuned for the old sway art) is NOT used.
        const small = flowerStripBox(getFurnitureDef('flowers_town_3')!, { x: 2, y: 3, rot: 0 }, { x: 100, y: 200 });
        expect(small).toMatchObject({ size: 16, feet: FLOWER_STRIP_FEET_PX / 2, y: 200 + 4 * 16 + FLOWER_STRIP_FEET_PX / 2 });
    });

    it('draws a bloom as the untinted base frame, then the tinted petals frame over it', () => {
        const { scene, drawn } = fakeScene(() => true);
        const item = flower('flowers_rose_1', { genes: '101', stage: 'bloom' });
        drawPlacedItem(item, options(scene));
        const keys = flowerStripKeys('rose')!;
        const images = drawn.filter(entry => entry.kind === 'image');
        expect(images.map(entry => entry.args[2])).toEqual([keys.base, keys.petals]);
        expect(images.map(entry => entry.args[3])).toEqual([flowerStripFrameName(3), flowerStripFrameName(3)]);
        expect(images[0].tint).toBeUndefined();
        expect(images[1].tint).toBe(flowerLook(item, DAY)!.tint);
        for (const image of images) {
            expect(image.origin).toEqual([0.5, 1]);
            expect(image.size).toEqual([32, 32]);
        }
        expect(images[1].depth!).toBeGreaterThan(images[0].depth!);
        // No sway sprite and no sparkle on a plain bloom.
        expect(drawn.some(entry => entry.kind === 'sprite' || entry.kind === 'star')).toBe(false);
    });

    it('draws a seed and a sprout with the base alone (their petals frames are empty)', () => {
        for (const stage of ['seed', 'sprout'] as const) {
            const { scene, drawn } = fakeScene(() => true);
            drawPlacedItem(flower('flowers_lily_wild', { stage }), options(scene));
            const images = drawn.filter(entry => entry.kind === 'image');
            expect(images).toHaveLength(1);
            expect(images[0].args[3]).toBe(flowerStripFrameName(flowerStripFrame(stage)));
        }
    });

    it('draws every species at every stage from its own strips', () => {
        for (const species of FLOWER_SPECIES) {
            const bed = Object.keys(FLOWER_SPECIES_DEFS[species].beds)[0];
            for (const stage of ['seed', 'sprout', 'bud', 'bloom', 'wilted'] as const) {
                const { scene, drawn } = fakeScene(() => true);
                drawPlacedItem(flower(bed, { stage }), options(scene));
                const images = drawn.filter(entry => entry.kind === 'image');
                expect(images[0].args[2], `${species} ${stage}`).toBe(flowerStripKeys(species)!.base);
                expect(images.every(image => image.args[3] === flowerStripFrameName(flowerStripFrame(stage)))).toBe(true);
            }
        }
    });

    it('marks a radiant flower with a named sparkle, a shape and not a colour', () => {
        const { scene, drawn } = fakeScene(() => true);
        drawPlacedItem(flower('flowers_daisy_wild', { genes: '222+', stage: 'bloom' }), options(scene));
        const star = drawn.find(entry => entry.kind === 'star');
        expect(star?.name).toBe('garden-radiant');
    });

    it('keeps the old row art until the base strip has loaded', () => {
        const { scene, drawn } = fakeScene(key => !key.startsWith('furniture-strip-'));
        drawPlacedItem(flower('flowers_rose_1', { stage: 'bloom' }), options(scene));
        expect(drawn.filter(entry => entry.kind === 'image').map(entry => entry.args[2])).toEqual(['furniture-flowers_rose_1']);
    });

    it('gives the editor palette the bloom of the bed\'s own stock colour', () => {
        // flowers_rose_2 carries 101: pink on the rose table.
        expect(flowerEditorThumb('flowers_rose_2')).toEqual({
            base: 'Flower_Rose_Base.None', petals: 'Flower_Rose_Petals.None', tint: FLOWER_COLOUR_TINT.pink,
        });
        expect(flowerEditorThumb('chest')).toBeNull();
    });
});
