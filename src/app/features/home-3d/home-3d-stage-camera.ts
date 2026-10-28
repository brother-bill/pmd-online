import { HOME_3D_STAGE, type Home3dStageConfig } from '../../shared/config/home-3d-stage.config';
import { home3dWalkFollowX } from '../../shared/config/home-3d-walk.config';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';

export interface Home3dStageCameraOptions {
    readonly reducedMotion: boolean;
    /** The view's fitted start distance; absent, the config's. Clamped. */
    readonly startDistance?: number;
    /** The numbers; absent, `HOME_3D_STAGE`. A spec hands in its own. */
    readonly config?: Home3dStageConfig;
}

/**
 * The home's 3D camera, Paper Mario's stage (owner, 2026-10-12): a fixed
 * yaw, a fixed pitch, and a follow along x. No three.js and no DOM — like
 * `PmdOrbitCamera`, which the lake keeps, it is plain numbers, and `step`
 * returns the same `OrbitPose` so `placeOrbitCamera` draws it unchanged.
 *
 * ## Zoom, not an orbit
 *
 * The yaw is 0 and the pitch is `HOME_3D_STAGE.pitch`, in walk mode and the
 * editor alike, and no input turns them (owner playtest 2026-10-27: "Only
 * allow zooming in/out"). Zoom is the one thing input steers, continuously
 * and within its clamps; `recentre` puts it back.
 *
 * ## Motion
 *
 * The zoom eases to the goal at `damping`. `enter()` is the one rotation,
 * and nobody steers it: from the 2D view's overhead angle down to the
 * stage, over `enter.sec`. Reduced motion snaps both, as `PmdOrbitCamera`
 * does.
 */
export class Home3dStageCamera {
    private readonly config: Home3dStageConfig;
    private readonly goalPose: OrbitPose;
    private readonly pose: OrbitPose;
    private startDistance: number;

    private reducedMotion: boolean;

    /** Seconds into `enter()`, or null when no entry is playing. */
    private entering: number | null = null;
    private follow = 0;

    constructor(options: Home3dStageCameraOptions) {
        this.config = options.config ?? HOME_3D_STAGE;
        this.reducedMotion = options.reducedMotion;
        this.startDistance = this.clampDistance(options.startDistance ?? this.config.startDistance);
        this.goalPose = { az: 0, polar: this.config.pitch, dist: this.startDistance };
        this.pose = { ...this.goalPose };
    }

    // ─── state ───

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    /** Where input has steered to; the pose eases (or snaps) here. */
    get goal(): Readonly<OrbitPose> {
        return this.goalPose;
    }

    /** Is `enter()`'s rotation still playing? */
    get isEntering(): boolean {
        return this.entering !== null;
    }

    /** The follow's x, as the last `track` left it (0 before any). */
    get followX(): number {
        return this.follow;
    }

    /** Back to the start distance. */
    recentre(): void {
        this.goalPose.dist = this.startDistance;
    }

    // ─── zoom: continuous, clamped ───

    /** Move the goal's distance by `delta` world units (positive = away). */
    zoom(delta: number): void {
        this.goalPose.dist = this.clampDistance(this.goalPose.dist + delta);
    }

    /** Wheel pixels (down = away). Multiplicative, as the orbit's is. */
    wheel(deltaPx: number): void {
        this.zoom(this.goalPose.dist * deltaPx * this.config.zoomPerWheelPx);
    }

    /** Set the goal's distance outright (the view's fit), within the clamps. */
    zoomTo(dist: number): void {
        this.goalPose.dist = this.clampDistance(dist);
    }

    /**
     * The view framed the room at `dist`: go there, and make it where
     * `recentre` comes back to. Within the clamps.
     */
    fitTo(dist: number): void {
        this.startDistance = this.clampDistance(dist);
        this.goalPose.dist = this.startDistance;
    }

    // ─── the follow, and the entry ───

    /**
     * Follow the leader along x and return the camera's x. The leader roams
     * `deadZone` (`trackDeadZone` unless given) either side first; past that
     * the follow is `home3dWalkFollowX`'s, so it clamps at the side walls and
     * keeps a room that fits centred. The editor passes a dead zone as wide
     * as the view less `cursorMargin`, so its cursor is kept in view rather
     * than centred.
     */
    track(targetX: number, roomHalfWidth: number, visibleHalfWidth: number, dtSec: number,
        reducedMotion: boolean, deadZone: number = this.config.trackDeadZone): number {
        const off = targetX - this.follow;
        const zone = Math.max(0, deadZone);
        const leader = Math.abs(off) <= zone ? this.follow : targetX - Math.sign(off) * zone;
        this.follow = home3dWalkFollowX(this.follow, leader, roomHalfWidth, visibleHalfWidth, dtSec, reducedMotion);
        return this.follow;
    }

    /**
     * Slide the stage along x by `dx` world units (a right-drag or a
     * two-finger drag in the editor): the camera's x moves at once, as a
     * hand on the stage would move it. The next `track` keeps it inside the
     * side walls.
     */
    slide(dx: number): void {
        if (Number.isFinite(dx)) this.follow += dx;
    }

    /**
     * The switch from 2D: start overhead, as the 2D room is drawn, and turn
     * down to the stage over `enter.sec`. Input during it still moves the
     * zoom, which the entry lands on. Reduced motion lands at once.
     */
    enter(): void {
        if (this.reducedMotion) {
            this.entering = null;
            this.snap();
            return;
        }
        this.entering = 0;
        Object.assign(this.pose, this.overhead());
    }

    // ─── every frame ───

    /** Advance `dtSec`, moving the pose towards the goal. Returns the pose to draw. */
    step(dtSec: number): Readonly<OrbitPose> {
        if (this.entering !== null) {
            this.entering += dtSec;
            const { sec } = this.config.enter;
            if (this.reducedMotion || this.entering >= sec) {
                this.entering = null;
                this.snap();
            } else {
                const from = this.overhead();
                const k = smoothstep(this.entering / sec);
                this.pose.polar = from.polar + (this.goalPose.polar - from.polar) * k;
                this.pose.dist = this.goalPose.dist;
            }
            return this.pose;
        }

        const k = this.reducedMotion ? 1 : 1 - Math.exp(-this.config.damping * dtSec);
        this.pose.dist += (this.goalPose.dist - this.pose.dist) * k;
        return this.pose;
    }

    // ─── internals ───

    /** The 2D view's angle: straight on, from (nearly) overhead. */
    private overhead(): OrbitPose {
        return { az: 0, polar: this.config.enter.fromPolar, dist: this.goalPose.dist };
    }

    private snap(): void {
        Object.assign(this.pose, this.goalPose);
    }

    private clampDistance(dist: number): number {
        return Math.min(this.config.maxDistance, Math.max(this.config.minDistance, dist));
    }
}

function smoothstep(t: number): number {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
}
