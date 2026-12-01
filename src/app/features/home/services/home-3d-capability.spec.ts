import { afterEach, describe, expect, it, vi } from 'vitest';

import { threeViewAvailable } from '../../../shared/lib/three/three-view-capability';
import { home3dDeviceBlock, home3dDeviceGpu } from './home-3d-capability';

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

    describe('home3dDeviceGpu, the device report\'s probe', () => {
        /** A WebGL2 context that tells its unmasked renderer, and counts its release. */
        function stubRenderer(renderer: string | null, maxTexture = 4096) {
            const loseContext = vi.fn();
            const UNMASKED = 0x9246;
            const gl = {
                MAX_TEXTURE_SIZE: 0x0d33,
                getParameter: (name: number) => (name === UNMASKED ? renderer : maxTexture),
                getExtension: (name: string) =>
                    name === 'WEBGL_debug_renderer_info' ? (renderer === null ? null : { UNMASKED_RENDERER_WEBGL: UNMASKED }) : { loseContext },
            };
            vi.stubGlobal('WebGL2RenderingContext', class {});
            const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
            return { loseContext, getContext };
        }

        it('reads the renderer off the one trial context, then releases it', () => {
            const { loseContext, getContext } = stubRenderer('ANGLE (Apple, Apple M2, OpenGL 4.1)');
            expect(home3dDeviceGpu()).toEqual({ webgl2: true, renderer: 'ANGLE (Apple, Apple M2, OpenGL 4.1)' });
            expect(getContext).toHaveBeenCalledOnce();
            expect(loseContext).toHaveBeenCalledOnce();
        });

        it('says the renderer is hidden where the browser masks it', () => {
            stubRenderer(null);
            expect(home3dDeviceGpu()).toEqual({ webgl2: true, renderer: '' });
        });

        it('says no WebGL2, and no renderer, on a device without it', () => {
            expect(home3dDeviceGpu()).toEqual({ webgl2: false, renderer: '' });
        });

        it('keeps the renderer of a device whose textures are too small for 3D', () => {
            stubRenderer('Mali-400 MP', 1024);
            expect(home3dDeviceGpu()).toEqual({ webgl2: false, renderer: 'Mali-400 MP' });
        });
    });
});
