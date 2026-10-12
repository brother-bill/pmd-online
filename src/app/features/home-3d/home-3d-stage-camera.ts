import { HOME_3D_STAGE, type Home3dStageConfig, type Home3dStageStops } from '../../shared/config/home-3d-stage.config';
import { home3dWalkFollowX } from '../../shared/config/home-3d-walk.config';
import { padStick } from '../../shared/lib/input/gamepad-poll';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';

/** Which stops the camera is on: walk mode's one, or the editor's. */
export type Home3dStageMode = 'walk' | 'editor';

export interface Home3dStageCameraOptions {
    readonly reducedMotion: boolean;
    readonly mode: Home3dStageMode;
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
 * ## Stops, not an orbit
 *
 * Yaw and pitch sit on the mode's stops (`HOME_3D_STAGE.walk` / `.editor`),
 * and nothing moves them continuously. `peek`, `view` and `recentre` each
 * move the GOAL once; the right stick is a flick, which steps once and
 * re-arms only after the thumb comes back (`flick.release`), so a held
 * stick is one step, never a slow orbit. Zoom alone stays continuous,
 * within its clamps.
 *
 * Directions follow `PmdOrbitCamera`'s thumb convention (x right, y down,
 * and the camera swings `az -= x`, `polar -= y`), so a flick here turns the
 * same way a push turns the lake: `peek(1)` is the thumb going right, and
 * `view(1)` the thumb going down, which raises the camera towards Plan.
 *
 * ## Motion
 *
 * The pose eases to the goal at `damping`. `enter()` is the one deliberate
 * rotation: from the 2D view's overhead angle down to the stage, over
 * `enter.sec`. Reduced motion snaps both, as `PmdOrbitCamera` does.
 */
export class Home3dStageCamera {
    private readonly config: Home3dStageConfig;
    private readonly goalPose: OrbitPose;
    private readonly pose: OrbitPose;
    private startDistance: number;

    private stops: Home3dStageStops;
    private yawIndex = 0;
    private pitchIndex = 0;
    private reducedMotion: boolean;

    /** Seconds into `enter()`, or null when no entry is playing. */
    private entering: number | null = null;
    /** The stick came back under `flick.release` since the last flick. Not
     * at first: the push that opened the view may still be held. */
    private flickArmed = false;
    private follow = 0;

    constructor(options: Home3dStageCameraOptions) {
        this.config = options.config ?? HOME_3D_STAGE;
        this.reducedMotion = options.reducedMotion;
        this.stops = this.config[options.mode];
        this.startDistance = this.clampDistance(options.startDistance ?? this.config.startDistance);
        this.goalPose = { az: 0, polar: 0, dist: this.startDistance };
        this.toStart();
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

    /**
     * Change stops (walk ↔ editor): the goal goes to the new mode's start
     * yaw and pitch, and eases there. The distance stays the player's.
     */
    setMode(mode: Home3dStageMode): void {
        this.stops = this.config[mode];
        this.toStart();
    }

    // ─── one stop at a time ───

    /** Step the yaw one stop; `dir` is the thumb's x (1 = right). Clamps at the ends. */
    peek(dir: -1 | 1): void {
        this.yawIndex = clampIndex(this.yawIndex - dir, this.stops.yawStops);
        this.goalPose.az = this.stops.yawStops[this.yawIndex];
    }

    /** Step the pitch one stop; `dir` is the thumb's y (1 = down = raise). Clamps at the ends. */
    view(dir: -1 | 1): void {
        this.pitchIndex = clampIndex(this.pitchIndex - dir, this.stops.pitchStops);
        this.goalPose.polar = this.stops.pitchStops[this.pitchIndex];
    }

    /** Back to the mode's start stops and the start distance. */
    recentre(): void {
        this.toStart();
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
     * goal, which the entry lands on. Reduced motion lands at once.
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

    /**
     * Advance `dtSec`: read the right stick's flick (null when the view is
     * not the one being driven) and move the pose towards the goal. Returns
     * the pose to draw.
     */
    step(dtSec: number, pad: Gamepad | null = null): Readonly<OrbitPose> {
        this.readFlick(pad);

        if (this.entering !== null) {
            this.entering += dtSec;
            const { sec } = this.config.enter;
            if (this.reducedMotion || this.entering >= sec) {
                this.entering = null;
                this.snap();
            } else {
                const from = this.overhead();
                const k = smoothstep(this.entering / sec);
                this.pose.az = from.az + (this.goalPose.az - from.az) * k;
                this.pose.polar = from.polar + (this.goalPose.polar - from.polar) * k;
                this.pose.dist = this.goalPose.dist;
            }
            return this.pose;
        }

        const k = this.reducedMotion ? 1 : 1 - Math.exp(-this.config.damping * dtSec);
        this.pose.az += (this.goalPose.az - this.pose.az) * k;
        this.pose.polar += (this.goalPose.polar - this.pose.polar) * k;
        this.pose.dist += (this.goalPose.dist - this.pose.dist) * k;
        return this.pose;
    }

    // ─── internals ───

    /** One step per flick, on the axis the thumb went further along. */
    private readFlick(pad: Gamepad | null): void {
        const { x, y } = padStick(pad, 'right', 0);
        const reach = Math.hypot(x, y);
        const { enter, release } = this.config.flick;
        if (!this.flickArmed) {
            if (reach < release) this.flickArmed = true;
            return;
        }
        if (reach < enter) return;
        this.flickArmed = false;
        if (Math.abs(x) >= Math.abs(y)) this.peek(x > 0 ? 1 : -1);
        else this.view(y > 0 ? 1 : -1);
    }

    private toStart(): void {
        this.yawIndex = stopIndex(this.stops.yawStops, this.stops.startYaw);
        this.pitchIndex = stopIndex(this.stops.pitchStops, this.stops.startPitch);
        this.goalPose.az = this.stops.yawStops[this.yawIndex];
        this.goalPose.polar = this.stops.pitchStops[this.pitchIndex];
    }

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

function clampIndex(index: number, stops: readonly number[]): number {
    return Math.min(stops.length - 1, Math.max(0, index));
}

/** The stop nearest `value` — the start is one of them, so this is exact. */
function stopIndex(stops: readonly number[], value: number): number {
    let best = 0;
    for (let i = 1; i < stops.length; i++) {
        if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
    }
    return best;
}

function smoothstep(t: number): number {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
}
