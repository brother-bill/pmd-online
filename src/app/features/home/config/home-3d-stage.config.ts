/**
 * The home's Paper Mario stage camera (`Home3dStageCamera`, owner
 * 2026-10-12: "more like Paper Mario, less rotating perspective"). A
 * sibling of `home-3d.config.ts` and `home-3d-walk.config.ts`, so the
 * camera and the furniture tickets never edit the same const (doc 58 §1.4's
 * reason). Walk mode and the editor both stand on it (doc 56 §4).
 *
 * The camera never turns (owner playtest 2026-10-27: "Don't allow rotating
 * the camera view when in the house in 3D. Only allow zooming in/out"). Its
 * yaw is 0, straight on, and its pitch is `pitch`, in walk mode and the
 * editor alike; zoom is the one thing input moves. Angles are radians:
 * pitch from straight down (`OrbitPose.polar`). Lengths are world units.
 *
 * ## The pitch
 *
 * **Stage, 1.0 rad (57° from straight down).** The side-on stage view. It
 * reads like the decomp's shallow stage camera while the back wall's
 * shelves stay in frame (the old orbit's `maxPolar` was 1.1). The editor's
 * second stop, Plan (0.6 rad), and its peek either side (±0.35 rad) went
 * with the rotation.
 */
const STAGE_POLAR = 1.0;

export interface Home3dStageConfig {
    /** The one pitch, walk mode's and the editor's: the stage. */
    readonly pitch: number;
    /** A floor: the view pulls back to fit the room, within min/max. */
    readonly startDistance: number;
    readonly minDistance: number;
    /**
     * The farthest the camera stands, and the ceiling walk mode's yard fit
     * (`home3dYardDistance`) searches under. Sized to the yard table's
     * largest square, `YARD_PLOT_MAX_SIDE` (23 a side, fit 17.3 on a
     * desktop or a phone on its side), not to the largest yard a camp sells:
     * it was 14 until #6142, which held the 15×15 (12.4) and the 17×17 (13.6)
     * but clamped the 19×19 (14.8), cropping its far corners. A larger
     * square in that table moves this too (`home-3d-yard-sizes.spec.ts`
     * fails until it does).
     */
    readonly maxDistance: number;
    /** Fraction of the distance one wheel pixel moves the camera. */
    readonly zoomPerWheelPx: number;
    /** Exponential smoothing rate (1/s) of the zoom. Reduced motion snaps. */
    readonly damping: number;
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
    pitch: STAGE_POLAR,
    startDistance: 5,
    minDistance: 2.5,
    maxDistance: 18,
    zoomPerWheelPx: 0.001,
    damping: 10,
    trackDeadZone: 0.25,
    cursorMargin: 0.75,
    enter: { fromPolar: 0.3, sec: 0.6 },
};
