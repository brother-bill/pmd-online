/**
 * The stage-set camera's numbers (`StageSetCamera`, ticket #3303 step 4): a
 * fixed pitch, a few azimuth stops that only ever look at the set's front,
 * a clamped zoom, and a follow. A sibling of `home-3d-stage.config.ts`
 * rather than a key in it, so the home's camera and this one never edit the
 * same const (doc 58 §1.4's reason).
 *
 * Angles are radians: the pitch from straight down (`OrbitPose.polar`), an
 * azimuth round from +z (`OrbitPose.az`). Lengths are world units.
 *
 * Deliberately free of three.js, as every config here is.
 */
export interface StageSetCameraConfig {
    /** The one pitch. No input moves it. */
    readonly pitch: number;
    /**
     * The azimuths `turn(±1)` steps between, ascending. A set is painted
     * from the front only, so the camera refuses any stop past
     * ±`STAGE_SET_MAX_AZIMUTH`: the far side is never reachable.
     */
    readonly stops: readonly number[];
    /** Where the camera starts and `recentre` turns back to; one of `stops`. */
    readonly startAzimuth: number;
    /** The start distance; the view's fit (`fitTo`) replaces it. */
    readonly startDistance: number;
    readonly minDistance: number;
    readonly maxDistance: number;
    /**
     * The farthest a view's fit (`fitTo`) may stand, past `maxDistance`: the
     * camp's yard editor framing a 19×19 yard (#6142). While a fit stands
     * past `maxDistance`, the player's zoom reaches out to it and no
     * further. Absent, `maxDistance`. Never below it: the camera does not
     * check (its chunk is budgeted), the camp's spec holds `CAMP_3D` to it.
     */
    readonly fitMaxDistance?: number;
    /** Fraction of the distance one wheel pixel moves the camera. */
    readonly zoomPerWheelPx: number;
    /** One zoom-button press (a key, a pad button), world units. */
    readonly zoomPerPress: number;
    /**
     * Exponential smoothing rate (1/s) of the zoom, the follow and the
     * cinematic, each as `1 - exp(-damping * dt)`. Reduced motion snaps.
     */
    readonly damping: number;
    /**
     * The follow's dead zone (world units, radial on the ground): the target
     * walks this far from the pivot before the camera moves.
     */
    readonly followDeadZone: number;
    /** Seconds one stop-to-stop turn takes (smoothstep). Reduced motion snaps. */
    readonly turnSec: number;
    /**
     * A set drawn on every side (the camp, owner 2026-12-25): the player
     * turns the camera all the way round, by a drag, a held key or stick, or
     * a button's `step` (radians), eased at `damping` (1/s). `stops` are then
     * a cinematic's alone. Absent, the camera keeps to its stops.
     */
    readonly free?: { readonly step: number; readonly damping: number };
}

/** The widest stop any stage set may have: an eighth of a turn either side. */
export const STAGE_SET_MAX_AZIMUTH = Math.PI / 4;

export const STAGE_SET_CAMERA: StageSetCameraConfig = {
    pitch: 0.9,
    stops: [-0.4, 0, 0.4],
    startAzimuth: 0,
    startDistance: 6,
    minDistance: 3,
    maxDistance: 14,
    zoomPerWheelPx: 0.001,
    zoomPerPress: 1,
    damping: 10,
    followDeadZone: 0.5,
    turnSec: 0.35,
};
