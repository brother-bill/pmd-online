import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { ensureFloorTopTexture } from './box-view-textures';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('extended bed texture', () => {
    it('reads the original frame and caches the composed pixels per scene registry', () => {
        vi.stubGlobal('ImageData', class {
            constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
        });
        const pixels = new Uint8ClampedArray(48 * 54 * 4).fill(255);
        const drawImage = vi.fn();
        const putImageData = vi.fn();
        const context = { imageSmoothingEnabled: true, drawImage, putImageData, getImageData: () => ({ data: pixels }) };
        const canvas = { width: 0, height: 0, getContext: () => context };
        vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
        const makeScene = () => {
            const keys = new Set<string>();
            const setFilter = vi.fn();
            const addCanvas = vi.fn((key: string) => { keys.add(key); return { setFilter }; });
            const getFrame = vi.fn(() => ({ cutWidth: 48, cutHeight: 54, cutX: 7, cutY: 9, source: { image: 'original', scaleMode: 0 } }));
            const scene = { textures: { exists: (key: string) => keys.has(key), getFrame, addCanvas } } as unknown as Phaser.Scene;
            return { scene, addCanvas, getFrame, setFilter };
        };
        const first = makeScene();
        const bed = getFurnitureDef('bed')!;
        expect(ensureFloorTopTexture(first.scene, bed, 'bed')).toBe('bed-floor-top');
        expect(drawImage).toHaveBeenCalledWith('original', 7, 9, 48, 54, 0, 0, 48, 54);
        expect(context.imageSmoothingEnabled).toBe(false);
        expect([canvas.width, canvas.height]).toEqual([48, 90]);
        expect(putImageData).toHaveBeenCalledWith(expect.objectContaining({ width: 48, height: 90 }), 0, 0);
        expect(first.addCanvas).toHaveBeenCalledWith('bed-floor-top', canvas);
        expect(first.setFilter).toHaveBeenCalledExactlyOnceWith(0);
        ensureFloorTopTexture(first.scene, bed, 'bed');
        expect(first.getFrame).toHaveBeenCalledOnce();
        const second = makeScene();
        ensureFloorTopTexture(second.scene, bed, 'bed');
        expect(second.addCanvas).toHaveBeenCalledOnce();
    });
});
