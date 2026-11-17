import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { drawPlacedItem } from './placed-props';
import type { PlacedPropOptions } from './placed-props';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';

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
