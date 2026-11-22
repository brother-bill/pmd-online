import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { drawPlacedItem } from './placed-props';
import type { PlacedPropOptions, SparkleArt } from './placed-props';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import { WATERING, wateredSparkleFrame } from '../lib/watering';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
describe('bed floor and front composition', () => {
    it('extends the top inside the original bed while keeping its footboard anchor and turned views', () => {
        const images: { args: unknown[]; size?: number[]; origin?: number[]; depth?: number }[] = [];
        const make = (...args: unknown[]) => {
            const record = { args } as (typeof images)[number];
            images.push(record);
            const sprite = {
                setOrigin: (...origin: number[]) => { record.origin = origin; return sprite; },
                setDisplaySize: (...size: number[]) => { record.size = size; return sprite; },
                setDepth: (depth: number) => { record.depth = depth; return sprite; },
                setFlipX: vi.fn(),
            };
            return sprite;
        };
        const frames = new Set<string>();
        const add = vi.fn((name: string) => { frames.add(name); });
        for (let i = 0; i < 4; i++) frames.add(`turnaround-${i}`);
        const texture = {
            get: () => ({ cutX: 0, cutY: 0, sourceIndex: 0, cutWidth: 48, cutHeight: 54 }),
            has: (name: string) => frames.has(name), add,
        };
        const scene = {
            textures: { exists: () => true, get: () => texture, getFrame: () => ({ cutHeight: 54 }) },
            add: { image: make, ellipse: () => ({ setDepth: vi.fn() }) },
        } as unknown as Phaser.Scene;
        const options: PlacedPropOptions = {
            scene, origin: { x: 100, y: 200 }, depthFor: () => 5,
            debug: false, reducedMotion: true, propKey: () => 'bed-original',
            text: vi.fn(), nameOf: () => 'Bed', labelDepth: 6,
        };
        const item: PlacedItem = { furnitureId: 'bed', instanceId: 'one', layer: 'object', x: 2, y: 3, rot: 0 };
        drawPlacedItem(item, options);

        expect(images).toEqual([
            { args: [148, 296, 'bed-original-floor-top', undefined], origin: [0.5, 1], size: [32, 60], depth: 5 },
        ]);
        drawPlacedItem(item, options);
        expect(add).not.toHaveBeenCalled();
        images.length = 0;
        drawPlacedItem({ ...item, rot: 1 }, options);
        expect(images).toHaveLength(1);
        expect(images[0].args[3]).toBe('turnaround-1');
        expect(images[0].size).toEqual([48, 48]);
    });
});

describe('a watered bed (owner #4607): wet soil always, a sparkle unless motion is reduced', () => {
    const DAY = '2026-11-22';
    const SPARKLE: SparkleArt = { texture: 'Screen_Sparkle_RSE.None', frame: 'Screen_Sparkle_RSE.None_000_000.png', anim: 'particle:Screen_Sparkle_RSE.None:down', frames: 4 };
    interface Drawn { kind: string; args: unknown[]; name?: string; depth?: number; size?: number[]; play?: unknown }
    function fakeScene(): { scene: Phaser.Scene; drawn: Drawn[] } {
        const drawn: Drawn[] = [];
        const object = (kind: string) => (...args: unknown[]) => {
            const record: Drawn = { kind, args };
            drawn.push(record);
            const self: Record<string, unknown> = {};
            Object.assign(self, {
                setOrigin: () => self, setTint: () => self, setAlpha: () => self, setStrokeStyle: () => self,
                setBlendMode: () => self, setFlipX: () => self,
                setDisplaySize: (...size: number[]) => { record.size = size; return self; },
                setDepth: (depth: number) => { record.depth = depth; return self; },
                setName: (name: string) => { record.name = name; return self; },
                play: (config: unknown) => { record.play = config; return self; },
            });
            return self;
        };
        const texture = { get: () => ({ cutX: 0, cutY: 0, sourceIndex: 0, cutWidth: 160, cutHeight: 32 }), has: () => true, add: vi.fn() };
        const scene = {
            textures: { exists: () => true, get: () => texture },
            add: { image: object('image'), star: object('star'), ellipse: object('ellipse'), sprite: object('sprite') },
        } as unknown as Phaser.Scene;
        return { scene, drawn };
    }
    function options(scene: Phaser.Scene, reducedMotion: boolean): PlacedPropOptions {
        return {
            scene, origin: { x: 100, y: 200 }, depthFor: () => 5, debug: false, reducedMotion,
            propKey: def => `furniture-${def.id}`, text: vi.fn(), nameOf: () => 'Bed', labelDepth: 6,
            gardenDay: DAY, sparkleArt: SPARKLE,
        };
    }
    const bed = (stage: FlowerState['stage'], wateredDay: string): PlacedItem => ({
        furnitureId: 'flowers_rose_1', instanceId: `rose-${stage}`, layer: 'floor', x: 2, y: 3, rot: 0,
        state: { genes: '111', stage, birthDay: DAY, wateredDay },
    });

    it.each(['seed', 'sprout', 'bloom'] as const)('a watered %s draws garden-damp under the plant and a looping garden-sparkle over it', stage => {
        const { scene, drawn } = fakeScene();
        drawPlacedItem(bed(stage, DAY), options(scene, false));
        const plant = drawn.find(entry => entry.kind === 'image')!;
        const soil = drawn.filter(entry => entry.name === 'garden-damp');
        const sparkle = drawn.filter(entry => entry.name === 'garden-sparkle');
        expect(soil).toHaveLength(1);
        expect(soil[0].kind).toBe('ellipse');
        expect(soil[0].args[4]).toBe(WATERING.wetSoilColour);
        expect(soil[0].depth!).toBeLessThan(plant.depth!);
        expect(sparkle).toHaveLength(1);
        expect(sparkle[0].kind).toBe('sprite');
        expect(sparkle[0].args[2]).toBe(SPARKLE.texture);
        expect(sparkle[0].depth!).toBeGreaterThan(plant.depth!);
        expect(sparkle[0].play).toMatchObject({ key: SPARKLE.anim, repeat: -1, frameRate: WATERING.sparkleFps });
        // The radiant star is a different, still shape, and only on a radiant flower.
        expect(drawn.some(entry => entry.name === 'garden-radiant')).toBe(false);
    });

    it.each(['seed', 'sprout', 'bloom'] as const)('a watered %s under reduced motion keeps garden-damp and draws no sparkle', stage => {
        const { scene, drawn } = fakeScene();
        drawPlacedItem(bed(stage, DAY), options(scene, true));
        expect(drawn.filter(entry => entry.name === 'garden-damp')).toHaveLength(1);
        expect(drawn.some(entry => entry.name === 'garden-sparkle' || entry.kind === 'sprite')).toBe(false);
    });

    it('a dry bed draws neither, and a watered bed with no sparkle art still draws its wet soil', () => {
        const dry = fakeScene();
        drawPlacedItem(bed('bloom', '2026-11-21'), options(dry.scene, false));
        expect(dry.drawn.some(entry => entry.name === 'garden-damp' || entry.name === 'garden-sparkle')).toBe(false);
        const noArt = fakeScene();
        drawPlacedItem(bed('sprout', DAY), { ...options(noArt.scene, false), sparkleArt: null });
        expect(noArt.drawn.filter(entry => entry.name === 'garden-damp')).toHaveLength(1);
        expect(noArt.drawn.some(entry => entry.name === 'garden-sparkle')).toBe(false);
    });

    it('starts each bed\'s sparkle out of step by its id', () => {
        const frames = new Set<number>();
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
            const { scene, drawn } = fakeScene();
            drawPlacedItem({ ...bed('bloom', DAY), instanceId: id }, options(scene, false));
            const play = drawn.find(entry => entry.name === 'garden-sparkle')!.play as { startFrame: number };
            expect(play.startFrame).toBe(wateredSparkleFrame(id, SPARKLE.frames));
            frames.add(play.startFrame);
        }
        expect(frames.size).toBeGreaterThan(1);
    });
});
