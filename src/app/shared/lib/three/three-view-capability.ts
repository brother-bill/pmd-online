/**
 * The capability gates for the three.js views (doc 44 §8.4). THREE-FREE, and
 * it must stay so: it is read in the main chunk (the pond overlay through
 * `LAKESIDE_AVAILABLE`, the home editor through `HOME_3D_DEVICE`) to decide
 * whether a lazy 3D chunk is ever offered at all. It imports nothing.
 *
 * Two gates, for two kinds of view:
 * - `webgl2Capable()` alone, for a view whose 3D is the way to play it: the
 *   home room, the camp and the lake. Save-data does not block those; a
 *   browser that asks for less data gets them at the Low preset when its
 *   video setting is Auto (`GraphicsSettingsService`).
 * - `threeViewAvailable(enabled)`, for an optional view with a 2D one beside
 *   it (today the Colosseum's). It is offered only when all of these hold:
 *   - its own balance switch is on;
 *   - the player has not asked the browser to save data — a 3D chunk of
 *     optional scenery is exactly what reduced-data is for;
 *   - `webgl2Capable()`: `WebGL2RenderingContext` exists (three r185 needs
 *     WebGL2), a trial context can be created, and
 *     `MAX_TEXTURE_SIZE >= 2048`.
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

/**
 * WebGL2, a real context and big-enough textures. Unknown means no.
 *
 * `read`, when given, is handed the trial context before it is released,
 * so a caller that also wants something off it (the device report's
 * renderer string) asks for no second context.
 */
export function webgl2Capable(read?: (gl: WebGL2RenderingContext) => void): boolean {
    if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return false;
    try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2');
        if (!gl) return false;
        read?.(gl);
        const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return maxTexture >= MIN_TEXTURE_SIZE;
    } catch {
        return false;
    }
}

/**
 * The optional view's whole gate: its balance switch
 * (`COLOSSEUM_3D.enabled`, …), then save-data, then the device. Cheap
 * enough to run once per dialog, not per frame.
 */
export function threeViewAvailable(enabled: boolean): boolean {
    return enabled && !prefersReducedData() && webgl2Capable();
}
