/**
 * The capability gate for an optional three.js view (doc 44 §8.4) — the
 * lake's tab, and any view after it. THREE-FREE, and it must stay so: it is
 * read in the main chunk (the pond overlay, through `LAKESIDE_AVAILABLE`) to
 * decide whether a lazy 3D chunk is ever offered at all. It imports nothing.
 *
 * A view is offered only when all of these hold:
 * - its own balance switch is on;
 * - `WebGL2RenderingContext` exists (three r185 needs WebGL2);
 * - a trial context can be created;
 * - `MAX_TEXTURE_SIZE >= 2048`;
 * - the player has not asked the browser to save data — a 3D chunk is
 *   ~150 KB gzip of optional scenery, which is exactly what reduced-data is
 *   for.
 *
 * The trial context is released straight away (`WEBGL_lose_context`): iOS
 * Safari caps live contexts at a small number and reclaims abandoned ones
 * late, and the view will want one of its own a moment later.
 */

const MIN_TEXTURE_SIZE = 2048;

interface NavigatorWithConnection {
    connection?: { saveData?: boolean };
}

/** Whether the player's browser asks for less data. Unknown means no. */
export function prefersReducedData(): boolean {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-data: reduce)').matches) {
        return true;
    }
    return (navigator as Navigator & NavigatorWithConnection).connection?.saveData === true;
}

/** WebGL2, a real context and big-enough textures. Unknown means no. */
export function webgl2Capable(): boolean {
    if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return false;
    try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2');
        if (!gl) return false;
        const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return maxTexture >= MIN_TEXTURE_SIZE;
    } catch {
        return false;
    }
}

/**
 * The whole gate: the view's balance switch (`BALANCE.fish3dEnabled`, …),
 * then the device. Cheap enough to run once per dialog, not per frame.
 */
export function threeViewAvailable(enabled: boolean): boolean {
    return enabled && !prefersReducedData() && webgl2Capable();
}
