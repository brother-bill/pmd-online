import { InjectionToken } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { webgl2Capable } from '../../../shared/lib/three/three-view-capability';

/**
 * The Lakeside 3D view's capability gate (doc 44 §8.4): the lake's own
 * switch, then the device's ability to draw (`webgl2Capable`), as the home
 * room's gate reads it (`home-3d-capability.ts`). Three-free: it runs in the
 * pond overlay, which is in the main chunk, and decides whether the lazy
 * chunk is ever offered at all.
 *
 * Save-data does NOT block it. The pond has no 2D fallback, so turning the
 * lake away left a data-saving player no fishing at all; and a browser that
 * asks for less data already gets every 3D view at the Low preset when its
 * video setting is Auto (`GraphicsSettingsService`), which is the lake's
 * light water and thinned shore.
 */
export function lakesideAvailable(): boolean {
    return BALANCE.fish3dEnabled && webgl2Capable();
}

/**
 * The gate as the pond overlay reads it. A factory rather than a direct call
 * so a spec can say "this device can" without a WebGL2 stub in jsdom.
 */
export const LAKESIDE_AVAILABLE = new InjectionToken<() => boolean>('LAKESIDE_AVAILABLE', {
    providedIn: 'root',
    factory: () => lakesideAvailable,
});
