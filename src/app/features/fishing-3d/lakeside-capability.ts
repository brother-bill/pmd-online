import { InjectionToken } from '@angular/core';
import { BALANCE } from '../../shared/config/balance.config';

/**
 * The Lakeside 3D tab's capability gate (doc 44 §8.4). Three-free: it runs
 * in the pond overlay, which is in the main chunk, and decides whether the
 * lazy chunk is ever offered at all.
 *
 * The tab appears only when all of these hold:
 * - `WebGL2RenderingContext` exists (three r185 needs WebGL2);
 * - a trial context can be created;
 * - `MAX_TEXTURE_SIZE >= 2048`;
 * - the player has not asked the browser to save data — the chunk is ~150 KB
 *   gzip of optional scenery, which is exactly what reduced-data is for.
 *
 * The trial context is released straight away (`WEBGL_lose_context`): iOS
 * Safari caps live contexts at a small number and reclaims abandoned ones
 * late, and the lake will want one of its own a moment later.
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

/** The whole gate: the balance switch, then the device. Runs once per dialog. */
export function lakesideAvailable(): boolean {
    return BALANCE.fish3dEnabled && !prefersReducedData() && webgl2Capable();
}

/**
 * The gate as the pond overlay reads it. A factory rather than a direct call
 * so a spec can say "this device can" without a WebGL2 stub in jsdom.
 */
export const LAKESIDE_AVAILABLE = new InjectionToken<() => boolean>('LAKESIDE_AVAILABLE', {
    providedIn: 'root',
    factory: () => lakesideAvailable,
});
