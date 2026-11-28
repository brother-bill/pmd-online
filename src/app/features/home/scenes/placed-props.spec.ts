import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { drawPlacedItem } from './placed-props';
import type { PlacedPropOptions, SparkleArt } from './placed-props';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import { WATERED_SPARKLE_PERIOD_MS, WATERING, wateredSparkleAt, wateredSparklePhaseMs } from '../lib/watering';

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

describe('a watered bed (owner #4607): wet soil always, a twinkling sparkle unless motion is reduced', () => {
    const DAY = '2026-11-22';
    const SPARKLE: SparkleArt = {
        texture: 'Screen_Sparkle_RSE.None',
        frames: [0, 1, 2, 3].map(frame => `Screen_Sparkle_RSE.None_000_00${frame}.png`),
    };
    interface Drawn {
        kind: string; args: unknown[]; name?: string; depth?: number; size?: number[]; play?: unknown;
        alpha?: number; frame?: string; destroy?: () => void;
    }
    interface Counter { config: { duration: number; repeat: number; to: number; onUpdate: (tween: { getValue: () => number }) => void }; removed: boolean }
    function fakeScene(): { scene: Phaser.Scene; drawn: Drawn[]; counters: Counter[] } {
        const drawn: Drawn[] = [];
        const counters: Counter[] = [];
        const object = (kind: string) => (...args: unknown[]) => {
            const record: Drawn = { kind, args };
            drawn.push(record);
            const self: Record<string, unknown> = { active: true };
            const gone: (() => void)[] = [];
            record.destroy = () => { self['active'] = false; for (const listener of gone.splice(0)) listener(); };
            Object.assign(self, {
                setOrigin: () => self, setTint: () => self, setStrokeStyle: () => self,
                setBlendMode: () => self, setFlipX: () => self,
                setAlpha: (alpha: number) => { record.alpha = alpha; return self; },
                setFrame: (frame: string) => { record.frame = frame; return self; },
                once: (event: string, listener: () => void) => { if (event === 'destroy') gone.push(listener); return self; },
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
            tweens: {
                addCounter: (config: Counter['config']) => {
                    const counter: Counter = { config, removed: false };
                    counters.push(counter);
                    return { remove: () => { counter.removed = true; } };
                },
            },
        } as unknown as Phaser.Scene;
        return { scene, drawn, counters };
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

    it.each(['seed', 'sprout', 'bloom'] as const)('a watered %s draws garden-damp under the plant and a twinkling garden-sparkle over it', stage => {
        const { scene, drawn, counters } = fakeScene();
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
        // Never the sheet's own combat loop: one endless counter over the twinkle's period drives it.
        expect(sparkle[0].play).toBeUndefined();
        expect(counters).toHaveLength(1);
        expect(counters[0].config).toMatchObject({ to: WATERED_SPARKLE_PERIOD_MS, duration: WATERED_SPARKLE_PERIOD_MS, repeat: -1 });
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

    it('draws the shared envelope every frame: it eases in, fades, rests at alpha 0, and never cuts or passes the peak', () => {
        const { scene, drawn, counters } = fakeScene();
        const item = bed('bloom', DAY);
        drawPlacedItem(item, options(scene, false));
        const sparkle = drawn.find(entry => entry.name === 'garden-sparkle')!;
        const phase = wateredSparklePhaseMs(item.instanceId);
        expect(sparkle.alpha).toBe(wateredSparkleAt(phase).alpha);
        expect(sparkle.args[3]).toBe(SPARKLE.frames[wateredSparkleAt(phase).frame]);
        let last = sparkle.alpha!;
        let peak = 0;
        let rested = 0;
        // A 60 fps walk through two periods.
        for (let ms = 0; ms <= WATERED_SPARKLE_PERIOD_MS * 2; ms += 1000 / 60) {
            counters[0].config.onUpdate({ getValue: () => ms % WATERED_SPARKLE_PERIOD_MS });
            const look = wateredSparkleAt(phase + (ms % WATERED_SPARKLE_PERIOD_MS));
            expect(sparkle.alpha).toBe(look.alpha);
            if (look.alpha > 0) expect(sparkle.frame ?? sparkle.args[3]).toBe(SPARKLE.frames[look.frame]);
            // No frame of it is a cut: a 60 fps step moves the opacity by a few hundredths at most.
            expect(Math.abs(sparkle.alpha! - last)).toBeLessThan(0.06);
            last = sparkle.alpha!;
            peak = Math.max(peak, last);
            if (last === 0) rested++;
        }
        expect(peak).toBeLessThanOrEqual(WATERING.sparklePeakAlpha);
        expect(peak).toBeGreaterThan(WATERING.sparklePeakAlpha * 0.95);
        expect(rested).toBeGreaterThan(60);
    });

    it('stops its counter with the sprite, and a destroyed sprite is never written', () => {
        const { scene, drawn, counters } = fakeScene();
        drawPlacedItem(bed('bloom', DAY), options(scene, false));
        const sparkle = drawn.find(entry => entry.name === 'garden-sparkle')!;
        sparkle.destroy!();
        expect(counters[0].removed).toBe(true);
        const before = sparkle.alpha;
        counters[0].config.onUpdate({ getValue: () => 400 });
        expect(sparkle.alpha).toBe(before);
    });

    it('starts each bed\'s sparkle out of step by its id', () => {
        const phases = new Set<number>();
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
            const { scene, drawn, counters } = fakeScene();
            drawPlacedItem({ ...bed('bloom', DAY), instanceId: id }, options(scene, false));
            const sparkle = drawn.find(entry => entry.name === 'garden-sparkle')!;
            const phase = wateredSparklePhaseMs(id);
            // The same moment of the scene's clock is a different moment of each bed's twinkle.
            counters[0].config.onUpdate({ getValue: () => 0 });
            expect(sparkle.alpha).toBe(wateredSparkleAt(phase).alpha);
            phases.add(phase);
        }
        expect(phases.size).toBeGreaterThan(4);
    });
});
