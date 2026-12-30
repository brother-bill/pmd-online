import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import type { CampId } from '../../../shared/config/terrain-registry';

/**
 * Where the Guild's banner stands on each camp, the foot of its post in plot
 * px: at the road the camp is entered by, across it from the road sign or
 * beside it. A home has no gate of its own; that road is it.
 *
 * It is scenery: nothing is solid and nothing is asked there.
 * `gate-banner.config.spec.ts` keeps each point near the road, off the walls,
 * and clear of the sign, the arrival point, Sudowoodo's stall, what lies on
 * the ground, and every yard the camp sells.
 */
export const GATE_BANNER_SPOTS: Readonly<Record<CampId, MapPoint>> = {
    forest: { x: 366, y: 370 },
    cliff: { x: 738, y: 330 },
    cavestop: { x: 390, y: 280 },
    // Right of the sign: left of it is the pool in 3D.
    spring: { x: 434, y: 284 },
};

/** Its group in the camp's 3D scene. */
export const GATE_BANNER_GROUP = 'camp-gate-banner';
