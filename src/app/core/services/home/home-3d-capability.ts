import { InjectionToken } from '@angular/core';
import { prefersReducedData, webgl2Capable } from '../../../shared/lib/three/three-view-capability';

/**
 * Why this device does not get the home's 3D view, or null when it does
 * (ticket #1583). The same two checks as `threeViewAvailable()`, kept apart
 * so the editor can SAY which one failed: the toggle is disabled with a
 * visible reason, never silently missing.
 *
 * Main chunk: the editor reads it to decide whether the lazy chunk is ever
 * offered. It may import `three-view-capability` and nothing else from
 * `shared/lib/three` (`lakeside-chunk.spec.ts` holds both lines).
 */
export type Home3dDeviceBlock = 'save-data' | 'no-webgl';

export function home3dDeviceBlock(): Home3dDeviceBlock | null {
    if (prefersReducedData()) return 'save-data';
    return webgl2Capable() ? null : 'no-webgl';
}

/**
 * The gate as the editor reads it. A factory, so a spec can say "this device
 * can" without a WebGL2 stub in jsdom. It makes a trial WebGL context, so it
 * is asked once per editor visit, not per change detection.
 */
export const HOME_3D_DEVICE = new InjectionToken<() => Home3dDeviceBlock | null>('HOME_3D_DEVICE', {
    providedIn: 'root',
    factory: () => home3dDeviceBlock,
});
