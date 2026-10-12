/**
 * The home's Paper Mario stage camera (`Home3dStageCamera`, owner
 * 2026-10-12: "more like Paper Mario, less rotating perspective"). A
 * sibling of `home-3d.config.ts` and `home-3d-walk.config.ts`, so the
 * camera and the furniture tickets never edit the same const (doc 58 §1.4's
 * reason). Walk mode and the editor both stand on it (doc 56 §4).
 *
 * The camera has no free orbit. Yaw and pitch sit on discrete STOPS, and
 * every input moves one stop; only zoom is continuous. Angles are radians:
 * yaw round from +z (`OrbitPose.az`), pitch from straight down
 * (`OrbitPose.polar`). Lengths are world units.
 *
 * ## The default pitches (the owner's to confirm)
 *
 * - **Stage, 1.0 rad (57° from straight down).** The side-on stage view,
 *   for walking and for the editor's default. Today's walk is 0.85; 1.0
 *   reads more like the decomp's shallow stage camera while the back wall's
 *   shelves stay in frame (the old orbit's `maxPolar` was 1.1).
 * - **Plan, 0.6 rad (34°).** The editor's second stop, nearer top down for
 *   placing precisely. It is the old orbit's `minPolar`, the steepest angle
 *   the 3D view has ever been tuned for.
 *
 * Walk mode and the editor share the stage pitch, so switching between them
 * never tilts the camera.
 */
const STAGE_POLAR = 1.0;
const PLAN_POLAR = 0.6;

/**
 * The editor's peek either side of straight on: 20°. A turnaround piece has
 * eight views, one per 45°, so its view changes at ±22.5° (doc 58 §2.5);
 * a peek that stays inside that never flips a piece's art.
 */
const PEEK = 0.35;

/** One mode's stops. Each list is ascending, and holds its start. */
export interface Home3dStageStops {
    readonly yawStops: readonly number[];
    readonly startYaw: number;
    readonly pitchStops: readonly number[];
    readonly startPitch: number;
}

export interface Home3dStageConfig {
    /** Walk mode: one yaw, one pitch — the stage, and only the stage. */
    readonly walk: Home3dStageStops;
    /** The editor: a peek either side, and Stage or Plan. */
    readonly editor: Home3dStageStops;
    /** A floor: the view pulls back to fit the room, within min/max. */
    readonly startDistance: number;
    readonly minDistance: number;
    readonly maxDistance: number;
    /** Fraction of the distance one wheel pixel moves the camera. */
    readonly zoomPerWheelPx: number;
    /** Exponential smoothing rate (1/s) from stop to stop. Reduced motion snaps. */
    readonly damping: number;
    /**
     * The right stick steps a stop when it crosses `enter` (radial, full
     * travel 1), and re-arms only once it is back under `release`. The gap is
     * the hysteresis: a thumb resting near `enter` cannot chatter.
     */
    readonly flick: { readonly enter: number; readonly release: number };
    /**
     * The x follow's dead zone (world units): the leader walks this far
     * either side of the camera's x before it follows. The follow itself is
     * `home3dWalkFollowX`'s.
     */
    readonly trackDeadZone: number;
    /**
     * The editor's follow keeps the cursor this far (world units) inside
     * the framed area's side edges, and otherwise leaves the camera where
     * it is: the cursor is followed to the edge of the view, never centred,
     * so a slide of the stage is not undone by the next frame.
     */
    readonly cursorMargin: number;
    /**
     * `enter()`: the one deliberate rotation, from the 2D view's overhead
     * angle down to the stage over `sec`. `fromPolar` is not 0: a camera
     * looking straight down has no defined up for `lookAt`.
     */
    readonly enter: { readonly fromPolar: number; readonly sec: number };
}

export const HOME_3D_STAGE: Home3dStageConfig = {
    walk: {
        yawStops: [0],
        startYaw: 0,
        pitchStops: [STAGE_POLAR],
        startPitch: STAGE_POLAR,
    },
    editor: {
        yawStops: [-PEEK, 0, PEEK],
        startYaw: 0,
        pitchStops: [PLAN_POLAR, STAGE_POLAR],
        startPitch: STAGE_POLAR,
    },
    startDistance: 5,
    minDistance: 2.5,
    maxDistance: 14,
    zoomPerWheelPx: 0.001,
    damping: 10,
    flick: { enter: 0.6, release: 0.3 },
    trackDeadZone: 0.25,
    cursorMargin: 0.75,
    enter: { fromPolar: 0.3, sec: 0.6 },
};
