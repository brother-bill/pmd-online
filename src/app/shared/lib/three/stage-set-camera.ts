import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH, type StageSetCameraConfig } from '../../config/stage-set-camera.config';
import { clamp } from '../util/clamp';
import type { OrbitPose } from './pmd-orbit-camera';

/** A point on the ground plane, world units. */
export interface StageSetPoint {
    readonly x: number;
    readonly z: number;
}

/**
 * A cinematic's framing: where the pivot goes, and optionally the distance
 * and the stop (an index into `stops`, clamped to them) it shows it from.
 * Whatever it leaves out stays the player's.
 */
export interface StageSetCinematic extends StageSetPoint {
    readonly dist?: number;
    readonly stop?: number;
}

/**
 * An opening shot (`openOn`): the pivot and the distance the set is first
 * seen from. Unlike a cinematic's, the distance is not optional.
 */
export interface StageSetOpening extends StageSetPoint {
    readonly dist: number;
}

export interface StageSetCameraOptions {
    readonly reducedMotion: boolean;
    /** The pivot's first place on the ground; absent, the origin. */
    readonly at?: StageSetPoint;
    /** The view's fitted start distance; absent, the config's. Clamped. */
    readonly startDistance?: number;
    /** The numbers; absent, `STAGE_SET_CAMERA`. A spec hands in its own. */
    readonly config?: StageSetCameraConfig;
}

/** How close (world units) the pivot must come back before a release is over. */
const RELEASE_SETTLE = 1e-3;

/**
 * The camera of a stage set (ticket #3303, step 4): a diorama seen from the
 * front, which the player may lean round a little but never walk behind.
 * No three.js and no DOM — like `Home3dStageCamera`, it is plain numbers.
 * `step` returns an `OrbitPose`, and `pivot` is the ground point it orbits;
 * the view puts the pivot at the ground's height there and hands both to
 * `placeOrbitCamera`.
 *
 * ## What moves
 *
 * - **The pitch** never does: `pitch`, always.
 * - **The azimuth** sits on one of `stops`. `turn(±1)` goes to the next stop
 *   and stops at the ends; there is no wrap. The constructor refuses a stop
 *   past ±π/4, and the pose only ever eases between stops, so the far side
 *   of the set is out of reach whatever the input.
 * - **The zoom** is `Home3dStageCamera`'s: continuous and clamped, eased at
 *   `damping`, and `fitTo` sets what `recentre` comes back to.
 * - **The pivot** follows the target `step` is handed, once it leaves the
 *   dead zone, eased at `damping`.
 *
 * A `cinematic` takes over the pivot, and the distance and stop when it
 * names them, until `release()`; the camera then eases back to the
 * player's framing. Input during a cinematic still moves the player's goal,
 * which is where the release lands.
 *
 * An opening shot (`openOn`) is a cut, not an ease: the pivot and the
 * distance stand there from the next frame, and the camera holds them,
 * following nothing, until `endOpening()`, a player's own camera input
 * (which keeps the shot's distance as the player's), a fit or a cinematic.
 * It ends as a release does, easing back to the player's distance and the
 * follow target. It is separate from a cinematic because a story's
 * director releases its cinematic every frame it has none.
 *
 * Reduced motion snaps every ease: a turn, the zoom, the follow, a
 * cinematic and its release. Input is the view's: it maps keys to `turn`
 * and `zoomStep`, and the wheel to `wheel`.
 */
export class StageSetCamera {
    private readonly config: StageSetCameraConfig;
    private readonly pose: OrbitPose;
    private readonly ground: { x: number; z: number };

    private reducedMotion: boolean;
    private startDistance: number;
    private readonly startStop: number;

    /** The player's own framing: the stop index and the distance. */
    private playerStop: number;
    private playerDist: number;

    /** The turn in progress: from and to azimuth, seconds in. Null when settled. */
    private turning: { from: number; to: number; t: number } | null = null;
    private aimedAzimuth: number;

    private scripted: StageSetCinematic | null = null;
    /** Where the pivot stood when a cinematic took it, for a release with no follow. */
    private home: StageSetPoint | null = null;
    private releasing = false;
    /** The opening shot holding the camera (`openOn`), or null. */
    private opening: StageSetOpening | null = null;

    constructor(options: StageSetCameraOptions) {
        this.config = options.config ?? STAGE_SET_CAMERA;
        validateConfig(this.config);
        this.reducedMotion = options.reducedMotion;
        this.startStop = this.config.stops.indexOf(this.config.startAzimuth);
        this.playerStop = this.startStop;
        this.startDistance = this.clampDistance(options.startDistance ?? this.config.startDistance);
        this.playerDist = this.startDistance;
        this.aimedAzimuth = this.config.startAzimuth;
        this.pose = { az: this.config.startAzimuth, polar: this.config.pitch, dist: this.startDistance };
        this.ground = { x: options.at?.x ?? 0, z: options.at?.z ?? 0 };
    }

    // ─── state ───

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    /** The player's framing, which the pose eases to outside a cinematic. */
    get goal(): Readonly<OrbitPose> {
        return { az: this.config.stops[this.playerStop], polar: this.config.pitch, dist: this.playerDist };
    }

    /**
     * The azimuth the last `step` drew, radians: the eased pose, mid-turn
     * and under a cinematic too, so it is the camera the screen shows.
     */
    get azimuth(): number {
        return this.pose.az;
    }

    /** The player's stop, an index into `stops`. */
    get stop(): number {
        return this.playerStop;
    }

    /** The ground point the camera orbits, as the last `step` left it. */
    get pivot(): StageSetPoint {
        return this.ground;
    }

    /** Is a turn between stops still easing? */
    get isTurning(): boolean {
        return this.turning !== null;
    }

    /** Is a cinematic holding the camera? */
    get inCinematic(): boolean {
        return this.scripted !== null;
    }

    /** Is an opening shot (`openOn`) holding the camera? */
    get inOpening(): boolean {
        return this.opening !== null;
    }

    /** Is the camera still easing back after a `release()`? */
    get isReleasing(): boolean {
        return this.releasing;
    }

    // ─── the stops ───

    /** Step to the neighbouring stop, `-1` or `+1`; the ends hold. */
    turn(direction: -1 | 1): void {
        this.endOpening(true);
        this.playerStop = this.clampStop(this.playerStop + Math.sign(direction));
        this.aim();
    }

    /** Back to the start stop and the start distance. */
    recentre(): void {
        this.endOpening();
        this.playerStop = this.startStop;
        this.playerDist = this.startDistance;
        this.aim();
    }

    // ─── zoom: continuous, clamped ───

    /** Move the goal's distance by `delta` world units (positive = away). */
    zoom(delta: number): void {
        this.endOpening(true);
        if (Number.isFinite(delta)) this.playerDist = this.clampDistance(this.playerDist + delta);
    }

    /** One zoom-button press: `+1` away, `-1` in, by `zoomPerPress`. */
    zoomStep(direction: -1 | 1): void {
        this.zoom(Math.sign(direction) * this.config.zoomPerPress);
    }

    /** Wheel pixels (down = away). Multiplicative, as the home stage's is. */
    wheel(deltaPx: number): void {
        this.endOpening(true);
        this.zoom(this.playerDist * deltaPx * this.config.zoomPerWheelPx);
    }

    /** Set the goal's distance outright, within the clamps. */
    zoomTo(dist: number): void {
        this.endOpening();
        if (Number.isFinite(dist)) this.playerDist = this.clampDistance(dist);
    }

    /**
     * The view framed the set at `dist`: go there, and make it where
     * `recentre` comes back to. Within the clamps.
     */
    fitTo(dist: number): void {
        if (!Number.isFinite(dist)) return;
        this.endOpening();
        this.startDistance = this.clampDistance(dist);
        this.playerDist = this.startDistance;
    }

    // ─── the cinematic ───

    /**
     * Frame `goal` until `release()`: the pivot eases there, and to its
     * distance and stop when it gives them. A second call re-aims the one
     * cinematic; the release still goes back to where the first one began.
     */
    cinematic(goal: StageSetCinematic): void {
        if (!Number.isFinite(goal.x) || !Number.isFinite(goal.z)) return;
        // The story's framing wins; its release goes back to the follow (or where the shot stood), not to the shot.
        this.opening = null;
        if (!this.scripted) this.home = this.releasing && this.home ? this.home : { ...this.ground };
        this.scripted = {
            x: goal.x,
            z: goal.z,
            dist: goal.dist !== undefined && Number.isFinite(goal.dist) ? this.clampDistance(goal.dist) : undefined,
            stop: goal.stop !== undefined && Number.isFinite(goal.stop) ? this.clampStop(Math.round(goal.stop)) : undefined,
        };
        this.releasing = false;
        this.aim();
    }

    /**
     * Hand the camera back: the pose eases to the player's stop and
     * distance, and the pivot to the follow target (or, with none, to where
     * it stood when the cinematic began).
     */
    release(): void {
        if (!this.scripted) return;
        this.scripted = null;
        this.releasing = true;
        this.aim();
    }

    // ─── the opening shot ───

    /**
     * Cut to `shot`: the pivot and the distance (clamped) stand there from
     * the next frame, with no ease, and hold until `endOpening()` or
     * anything else that ends it (the class's doc). Refused under a
     * cinematic, and for a shot that is not finite.
     */
    openOn(shot: StageSetOpening): void {
        if (this.scripted || !Number.isFinite(shot.x) || !Number.isFinite(shot.z) || !Number.isFinite(shot.dist)) return;
        const dist = this.clampDistance(shot.dist);
        this.opening = { x: shot.x, z: shot.z, dist };
        this.ground.x = shot.x;
        this.ground.z = shot.z;
        this.pose.dist = dist;
        // A release under way is cut short; `home` is reset by whatever ends the shot.
        this.releasing = false;
    }

    /**
     * End the opening shot, if one holds the camera: the camera eases back
     * to the player's distance and the follow target, as after a release.
     * `keepDistance` makes the shot's distance the player's first (a zoom
     * or a turn starts from the picture on screen, not from a distance the
     * player never saw).
     */
    endOpening(keepDistance = false): void {
        if (!this.opening) return;
        if (keepDistance) this.playerDist = this.opening.dist;
        this.opening = null;
        this.home = null;
        this.releasing = true;
    }

    // ─── every frame ───

    /**
     * Advance `dtSec`, following `follow` (null: hold the pivot). Returns
     * the pose to draw; `pivot` is where to draw it round.
     */
    step(dtSec: number, follow: StageSetPoint | null): Readonly<OrbitPose> {
        const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
        const k = this.reducedMotion ? 1 : 1 - Math.exp(-this.config.damping * dt);
        const target = follow && Number.isFinite(follow.x) && Number.isFinite(follow.z) ? follow : null;

        this.stepTurn(dt);
        this.pose.dist += (this.effectiveDist() - this.pose.dist) * k;

        if (this.scripted) {
            this.easePivot(this.scripted, k);
        } else if (this.opening) {
            // A cut holds where it stands: nothing to follow until it ends.
        } else if (this.releasing) {
            const back = target ?? this.home ?? this.ground;
            this.easePivot(back, k);
            if (Math.hypot(back.x - this.ground.x, back.z - this.ground.z) <= RELEASE_SETTLE) {
                this.ground.x = back.x;
                this.ground.z = back.z;
                this.releasing = false;
                this.home = null;
            }
        } else if (target) {
            this.follow(target, k);
        }
        return this.pose;
    }

    // ─── internals ───

    /** The target leaves the dead zone: the pivot eases to keep it on the zone's edge. */
    private follow(target: StageSetPoint, k: number): void {
        const dx = target.x - this.ground.x;
        const dz = target.z - this.ground.z;
        const off = Math.hypot(dx, dz);
        const zone = Math.max(0, this.config.followDeadZone);
        if (off <= zone) return;
        const pull = (off - zone) / off;
        this.easePivot({ x: this.ground.x + dx * pull, z: this.ground.z + dz * pull }, k);
    }

    private easePivot(to: StageSetPoint, k: number): void {
        this.ground.x += (to.x - this.ground.x) * k;
        this.ground.z += (to.z - this.ground.z) * k;
    }

    /** Start a turn towards the azimuth now in charge, if it changed. */
    private aim(): void {
        const az = this.config.stops[this.scripted?.stop ?? this.playerStop];
        if (az === this.aimedAzimuth) return;
        this.aimedAzimuth = az;
        if (this.reducedMotion || this.config.turnSec <= 0) {
            this.turning = null;
            this.pose.az = az;
            return;
        }
        this.turning = { from: this.pose.az, to: az, t: 0 };
    }

    private stepTurn(dt: number): void {
        if (!this.turning) return;
        this.turning.t += dt;
        if (this.reducedMotion || this.turning.t >= this.config.turnSec) {
            this.pose.az = this.turning.to;
            this.turning = null;
            return;
        }
        const { from, to, t } = this.turning;
        this.pose.az = from + (to - from) * smoothstep(t / this.config.turnSec);
    }

    private effectiveDist(): number {
        return this.scripted?.dist ?? this.opening?.dist ?? this.playerDist;
    }

    private clampStop(index: number): number {
        return clamp(index, 0, this.config.stops.length - 1);
    }

    private clampDistance(dist: number): number {
        return clamp(dist, this.config.minDistance, this.config.maxDistance);
    }
}

/** Refuse a config the camera could not keep its promises with. */
function validateConfig(config: StageSetCameraConfig): void {
    const { stops } = config;
    if (stops.length === 0) throw new RangeError('StageSetCamera: no azimuth stops');
    stops.forEach((stop, i) => {
        if (!Number.isFinite(stop) || Math.abs(stop) > STAGE_SET_MAX_AZIMUTH) {
            throw new RangeError(`StageSetCamera: stop ${stop} is outside ±π/4, which would show the set's far side`);
        }
        if (i > 0 && stop <= stops[i - 1]) throw new RangeError('StageSetCamera: stops must ascend');
    });
    if (!stops.includes(config.startAzimuth)) {
        throw new RangeError(`StageSetCamera: start azimuth ${config.startAzimuth} is not one of the stops`);
    }
    if (!(config.minDistance > 0) || !(config.maxDistance >= config.minDistance)) {
        throw new RangeError('StageSetCamera: distance clamps must satisfy 0 < min <= max');
    }
}

function smoothstep(t: number): number {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
}
