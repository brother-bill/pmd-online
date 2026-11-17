import { InjectionToken } from '@angular/core';

/**
 * Whether a scene draws its physics bodies. A developer switch: the dev
 * tools say when it is on (`provideColliderMarkers()` in `app.config.ts`),
 * and without them it is off. Read inside an effect, it follows the switch.
 */
export const COLLIDER_MARKERS = new InjectionToken<() => boolean>('COLLIDER_MARKERS', {
    providedIn: 'root',
    factory: () => () => false,
});
