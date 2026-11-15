/** Approved SpriteCollab species used for distant lake flybys. */
export const LAKESIDE_FLYER_DEX_ID = '0278';

/** Two billboards share one Wingull sprite sheet; do not grow this into a crowd. */
export const LAKESIDE_FLYER_COUNT = 2;

export interface LakesideFlyerPose {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly facing: { readonly x: number; readonly z: number };
}

const PERIOD_MS = 42_000;
const RADIUS_X = 82;
const RADIUS_Z = 58;
const CENTER_Z = -25;
const ALTITUDE = 21;
const BOB = 1.5;

/**
 * Stable, scene-clock flight paths around the lake. The pair share the same
 * atlas and run half a lap apart; reduced motion freezes both at their
 * deterministic starting points.
 */
export function lakesideFlyerPose(index: number, elapsedMs: number, reducedMotion: boolean): LakesideFlyerPose {
    const phase = (Math.max(0, index) % LAKESIDE_FLYER_COUNT) * Math.PI;
    const angle = phase + ((reducedMotion ? 0 : Math.max(0, elapsedMs)) / PERIOD_MS) * Math.PI * 2;
    return {
        x: RADIUS_X * Math.cos(angle),
        y: ALTITUDE + (reducedMotion ? 0 : BOB * Math.sin(angle * 2)),
        z: CENTER_Z + RADIUS_Z * Math.sin(angle),
        facing: { x: -Math.sin(angle), z: Math.cos(angle) },
    };
}
