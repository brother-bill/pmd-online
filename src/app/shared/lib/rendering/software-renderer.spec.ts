import { isSoftwareRenderer, phaserRendererInfo, webglRendererName } from './software-renderer';

describe('software renderer detection', () => {
    it.each([
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
        'Google SwiftShader',
        'llvmpipe (LLVM 15.0.7, 256 bits)',
        'Mesa softpipe',
        'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
        'Software Rasterizer',
    ])('reads %s as CPU-drawn', name => {
        expect(isSoftwareRenderer({ canvasFallback: false, rendererName: name })).toBe(true);
    });

    it.each([
        'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
        'Apple M2',
        'Mali-G78',
    ])('reads %s as a graphics card', name => {
        expect(isSoftwareRenderer({ canvasFallback: false, rendererName: name })).toBe(false);
    });

    it('treats a Canvas fallback as CPU-drawn and an unreadable name as unknown', () => {
        expect(isSoftwareRenderer({ canvasFallback: true, rendererName: null })).toBe(true);
        expect(isSoftwareRenderer({ canvasFallback: false, rendererName: null })).toBe(false);
    });

    it('prefers the unmasked renderer string and survives a context that throws', () => {
        const UNMASKED = 0x9246;
        const gl = {
            RENDERER: 0x1f01,
            getExtension: () => ({ UNMASKED_RENDERER_WEBGL: UNMASKED }),
            getParameter: (p: number) => (p === UNMASKED ? 'llvmpipe' : 'WebKit WebGL'),
        } as unknown as WebGLRenderingContext;
        expect(webglRendererName(gl)).toBe('llvmpipe');
        const masked = { ...gl, getExtension: () => null } as unknown as WebGLRenderingContext;
        expect(webglRendererName(masked)).toBe('WebKit WebGL');
        const lost = { getExtension: () => { throw new Error('lost'); } } as unknown as WebGLRenderingContext;
        expect(webglRendererName(lost)).toBeNull();
        expect(webglRendererName(null)).toBeNull();
    });

    it('reads Phaser renderers by type', () => {
        expect(phaserRendererInfo({ type: 1 })).toEqual({ canvasFallback: true, rendererName: null });
        expect(phaserRendererInfo(undefined)).toEqual({ canvasFallback: false, rendererName: null });
        const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => 'Apple M2' } as unknown as WebGLRenderingContext;
        expect(phaserRendererInfo({ type: 2, gl })).toEqual({ canvasFallback: false, rendererName: 'Apple M2' });
    });
});
