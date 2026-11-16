import { InjectionToken } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { threeViewAvailable } from '../../../shared/lib/three/three-view-capability';

/**
 * The Lakeside 3D tab's capability gate (doc 44 §8.4): the shared 3D gate
 * (`threeViewAvailable`, which says what a device needs) behind the lake's
 * own switch. Three-free: it runs in the pond overlay, which is in the main
 * chunk, and decides whether the lazy chunk is ever offered at all.
 */
export function lakesideAvailable(): boolean {
    return threeViewAvailable(BALANCE.fish3dEnabled);
}

/**
 * The gate as the pond overlay reads it. A factory rather than a direct call
 * so a spec can say "this device can" without a WebGL2 stub in jsdom.
 */
export const LAKESIDE_AVAILABLE = new InjectionToken<() => boolean>('LAKESIDE_AVAILABLE', {
    providedIn: 'root',
    factory: () => lakesideAvailable,
});
