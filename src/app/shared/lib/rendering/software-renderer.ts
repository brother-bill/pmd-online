/**
 * Is the game being drawn without a graphics card?
 *
 * With hardware acceleration off, a browser either refuses WebGL (the
 * render-failure page then offers Phaser's Canvas renderer, the player's
 * choice since 2026-12-02, `shell/phaser-game/webgl-support.ts`) or hands out a CPU
 * rasteriser behind the WebGL API: Chrome and Edge's SwiftShader, Mesa's
 * llvmpipe/softpipe on Linux, Windows' Basic Render Driver. Either way every
 * frame is painted on the CPU and the game stutters. The renderer string is
 * the only tell a page has, so this is a best guess. `graphics-advice.ts`
 * turns it, with the browser, into whether the notice shows at all.
 */

/** What a page can learn about its renderer; `rendererName` is null when it cannot read one. */
export interface RendererInfo {
    readonly canvasFallback: boolean;
    readonly rendererName: string | null;
}

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render driver/i;

export function isSoftwareRenderer(info: RendererInfo): boolean {
    if (info.canvasFallback) return true;
    return info.rendererName !== null && SOFTWARE_RENDERER.test(info.rendererName);
}

/**
 * The unmasked renderer string where the browser offers it (Chromium and
 * Firefox both do), else the masked one; null if the context throws or is
 * lost.
 */
export function webglRendererName(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): string | null {
    if (!gl) return null;
    try {
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        const name: unknown = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
        return typeof name === 'string' && name ? name : null;
    } catch {
        return null;
    }
}

/** Phaser.CANVAS — not imported, so this file stays loadable in a spec. */
const CANVAS = 1;

/** Phaser's live renderer, read as `RendererInfo`; an unknown renderer reads as unknown, not software. */
export function phaserRendererInfo(
    renderer: { readonly type: number; readonly gl?: WebGLRenderingContext | null } | null | undefined,
): RendererInfo {
    if (!renderer) return { canvasFallback: false, rendererName: null };
    if (renderer.type === CANVAS) return { canvasFallback: true, rendererName: null };
    return { canvasFallback: false, rendererName: webglRendererName(renderer.gl) };
}
