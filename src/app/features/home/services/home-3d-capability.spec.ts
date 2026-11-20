import { afterEach, describe, expect, it, vi } from 'vitest';

import { threeViewAvailable } from '../../../shared/lib/three/three-view-capability';
import { home3dDeviceBlock } from './home-3d-capability';

/**
 * The home room's and the camp's 3D gate (ticket #1583). 3D is the primary
 * view of both (owner, 2026-11-19), so only a device that cannot draw it is
 * sent to 2D; data saver is not one of those, unlike the optional views'
 * gate (`threeViewAvailable`), which still says no to it.
 */
describe('home 3D device gate', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function stubWebgl2(): void {
        const gl = { MAX_TEXTURE_SIZE: 0x0d33, getParameter: () => 4096, getExtension: () => null };
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
    }

    function stubSaveData(): void {
        vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
    }

    it('blocks a device without WebGL2', () => {
        expect(home3dDeviceBlock()).toBe('no-webgl');
    });

    it('passes a capable device', () => {
        stubWebgl2();
        expect(home3dDeviceBlock()).toBeNull();
    });

    it('passes a capable device whose browser asks to save data, where the optional views stay off', () => {
        stubWebgl2();
        stubSaveData();
        expect(home3dDeviceBlock()).toBeNull();
        expect(threeViewAvailable(true)).toBe(false);
    });

    it('still blocks a device without WebGL2 under save-data', () => {
        stubSaveData();
        expect(home3dDeviceBlock()).toBe('no-webgl');
    });
});
