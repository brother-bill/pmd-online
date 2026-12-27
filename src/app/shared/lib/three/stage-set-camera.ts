import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH, type StageSetCameraConfig } from '../../config/stage-set-camera.config';
import { clamp } from '../util/clamp';
import type { OrbitPose } from './pmd-orbit-camera';

/** A point on the ground plane, world units. */
export interface StageSetPoint {
    readonly x: number;
    readonly z: number;
}

/**
 * A cinematic's framing: where the pivot goes, and optionally the distance,
 * the stop (an index into `stops`, clamped to them) and the pitch it shows
 * it from. The pitch only ever rises: it is clamped to
 * `STAGE_SET_MIN_CINEMATIC_PITCH`..the config's `pitch`, so a cutscene can
 * look down on its cast from higher than the player's framing but never
 * from lower. Whatever it leaves out stays the player's.
 */
export interface StageSetCinematic extends StageSetPoint {
    readonly dist?: number;
    readonly stop?: number;
    readonly pitch?: number;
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

/** A whole turn, radians. */
const TURN = Math.PI * 2;

/** How close (world units) the pivot must come back before a release is over. */
const RELEASE_SETTLE = 1e-3;

/**
 * The steepest pitch a cinematic may ask for (radians from straight down).
 * A cinematic only ever raises the camera over the player's `pitch`; this
 * keeps it short of straight down, where the orbit's look-at has no
 * horizon to roll by and the set's cards stand edge-on. Here rather than in
 * the config module, which this file's lazy chunk imports by name.
 */
export const STAGE_SET_MIN_CINEMATIC_PITCH = 0.3;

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
 * - **The pitch** never moves for the player: `pitch`, always. Only a
 *   cinematic may raise it (a smaller polar), and the release eases it back.
 * - **The azimuth** sits on one of `stops`. `turn(±1)` goes to the next stop
 *   and stops at the ends; there is no wrap. The constructor refuses a stop
 *   past ±π/4, and the pose only ever eases between stops, so the far side
 *   of the set is out of reach whatever the input.
 * - **The zoom** is `Home3dStageCamera`'s: continuous and clamped, eased at
 *   `damping`, and `fitTo` sets what `recentre` comes back to.
 * - **The pivot** follows the target `step` is handed, once it leaves the
 *   dead zone, eased at `damping`.
 *
 * A `cinematic` takes over the pivot, and the distance, stop and pitch when
 * it names them, until `release()`; the camera then eases back to the
 * player's framing. Input during a cinematic still moves the player's goal,
 * which is where the release lands.
 *
 * `settleOn` is a cut, not an ease: the pivot stands on a point and the
 * pose on the player's framing at once, so a view's first frame is already
 * the follow's (owner 2026-11-30: the camp opened on the middle of the plot
 * and closed in on the leader only at its first step).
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

    /** The player's own framing: the stop index (or, turning freely, the azimuth) and the distance. */
    private playerStop: number;
    private playerAz: number;
    private playerDist: number;

    /** The turn in progress: from and to azimuth, seconds in. Null when settled. */
    private turning: { from: number; to: number; t: number } | null = null;
    private aimedAzimuth: number;

    private scripted: StageSetCinematic | null = null;
    /** Where the pivot stood when a cinematic took it, for a release with no follow. */
    private home: StageSetPoint | null = null;
    private releasing = false;

    constructor(options: StageSetCameraOptions) {
        // Every config is a shipped constant, held by `validateStageSetCameraConfig`
        // in the spec (each caller's config listed there), not checked here:
        // the camp's chunk has no room for the check (`camp-3d-chunk.spec.ts`).
        this.config = options.config ?? STAGE_SET_CAMERA;
        this.reducedMotion = options.reducedMotion;
        this.startStop = this.config.stops.indexOf(this.config.startAzimuth);
        this.playerStop = this.startStop;
        this.playerAz = this.config.startAzimuth;
        this.startDistance = clamp(options.startDistance ?? this.config.startDistance, this.config.minDistance, this.config.maxDistance);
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
        return { az: this.playerAzimuth(), polar: this.config.pitch, dist: this.playerDist };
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
        return this.turning !== null || (!!this.config.free && Math.abs(this.aimedAzimuth - this.pose.az) > 1e-3);
    }

    /** Is a cinematic holding the camera? */
    get inCinematic(): boolean {
        return this.scripted !== null;
    }

    /** Is the camera still easing back after a `release()`? */
    get isReleasing(): boolean {
        return this.releasing;
    }

    // ─── the stops ───

    /** Does the player turn it all the way round (`StageSetCameraConfig.free`)? */
    get turnsFreely(): boolean {
        return this.config.free !== undefined;
    }

    /** Turn by `radians` (positive as `turn(1)`): a drag, a held key. Nothing on a camera of stops. */
    swing(radians: number): void {
        if (!this.config.free || !Number.isFinite(radians)) return;
        this.playerAz += radians;
        this.aim();
    }

    /** Turn to `azimuth`, the short way round. Nothing on a camera of stops. */
    turnTo(azimuth: number): void {
        if (!this.config.free || !Number.isFinite(azimuth)) return;
        this.playerAz = this.nearPose(azimuth);
        this.aim();
    }

    /**
     * Step to the neighbouring stop, `-1` or `+1`; the ends hold. Turning
     * freely, on to the next whole `free.step`.
     */
    turn(direction: -1 | 1): void {
        const step = this.config.free?.step;
        if (step) {
            const at = this.playerAz / step;
            this.swing((direction > 0 ? Math.floor(at + 1.001) : Math.ceil(at - 1.001)) * step - this.playerAz);
            return;
        }
        this.playerStop = this.clampStop(this.playerStop + Math.sign(direction));
        this.aim();
    }

    /** Back to the start stop and the start distance. */
    recentre(): void {
        this.playerStop = this.startStop;
        this.playerAz = this.nearPose(this.config.startAzimuth);
        this.playerDist = this.startDistance;
        this.aim();
    }

    // ─── zoom: continuous, clamped ───

    /** Move the goal's distance by `delta` world units (positive = away). */
    zoom(delta: number): void {
        if (Number.isFinite(delta)) this.playerDist = this.clampDistance(this.playerDist + delta);
    }

    /** One zoom-button press: `+1` away, `-1` in, by `zoomPerPress`. */
    zoomStep(direction: -1 | 1): void {
        this.zoom(Math.sign(direction) * this.config.zoomPerPress);
    }

    /** Wheel pixels (down = away). Multiplicative, as the home stage's is. */
    wheel(deltaPx: number): void {
        this.zoom(this.playerDist * deltaPx * this.config.zoomPerWheelPx);
    }

    /** Set the goal's distance outright, within the clamps. */
    zoomTo(dist: number): void {
        if (Number.isFinite(dist)) this.playerDist = this.clampDistance(dist);
    }

    /**
     * The view framed the set at `dist`: go there, and make it where
     * `recentre` comes back to. Within `minDistance` and `fitMaxDistance`
     * (`maxDistance` without one).
     */
    fitTo(dist: number): void {
        if (!Number.isFinite(dist)) return;
        this.startDistance = clamp(dist, this.config.minDistance, this.config.fitMaxDistance ?? this.config.maxDistance);
        this.playerDist = this.startDistance;
    }

    // ─── the cinematic ───

    /**
     * Frame `goal` until `release()`: the pivot eases there, and to its
     * distance, stop and pitch when it gives them. A second call re-aims the one
     * cinematic; the release still goes back to where the first one began.
     */
    cinematic(goal: StageSetCinematic): void {
        if (!Number.isFinite(goal.x) || !Number.isFinite(goal.z)) return;
        if (!this.scripted) this.home = this.releasing && this.home ? this.home : { ...this.ground };
        this.scripted = {
            x: goal.x,
            z: goal.z,
            dist: goal.dist !== undefined && Number.isFinite(goal.dist) ? this.clampDistance(goal.dist) : undefined,
            stop: goal.stop !== undefined && Number.isFinite(goal.stop) ? this.clampStop(Math.round(goal.stop)) : undefined,
            // Never lower than the player's: the config's pitch wins over the floor.
            pitch: goal.pitch !== undefined && Number.isFinite(goal.pitch) ? Math.min(this.config.pitch, Math.max(STAGE_SET_MIN_CINEMATIC_PITCH, goal.pitch)) : undefined,
        };
        this.releasing = false;
        this.aim();
    }

    /**
     * Hand the camera back: the pose eases to the player's stop, distance
     * and pitch, and the pivot to the follow target (or, with none, to where
     * it stood when the cinematic began).
     */
    release(): void {
        if (!this.scripted) return;
        this.scripted = null;
        this.releasing = true;
        this.playerAz = this.nearPose(this.playerAz);
        this.aim();
    }

    // ─── the cut ───

    /**
     * Stand the camera on `at` now, with no ease: the pivot there, and the
     * pose on the player's stop and distance. Ends a release under way.
     * Refused under a cinematic, and for a point that is not finite.
     */
    settleOn(at: StageSetPoint): void {
        if (this.scripted || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
        this.ground.x = at.x;
        this.ground.z = at.z;
        this.turning = null;
        this.aimedAzimuth = this.playerAzimuth();
        this.pose.az = this.aimedAzimuth;
        this.pose.dist = this.playerDist;
        this.releasing = false;
        this.home = null;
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
        this.pose.polar += ((this.scripted?.pitch ?? this.config.pitch) - this.pose.polar) * k;

        if (this.scripted) {
            this.easePivot(this.scripted, k);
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
        if (this.config.free) {
            const stop = this.scripted?.stop;
            this.aimedAzimuth = stop === undefined ? this.playerAz : this.nearPose(this.config.stops[stop]);
            return;
        }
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

    /** The same heading counted in the turns nearest the pose, so no ease goes the long way round. */
    private nearPose(azimuth: number): number {
        return azimuth + TURN * Math.round((this.pose.az - azimuth) / TURN);
    }

    /** The azimuth the player asked for. */
    private playerAzimuth(): number {
        return this.config.free ? this.playerAz : this.config.stops[this.playerStop];
    }

    private stepTurn(dt: number): void {
        if (this.config.free) {
            const k = this.reducedMotion ? 1 : 1 - Math.exp(-(this.scripted ? this.config.damping : this.config.free.damping) * dt);
            this.pose.az += (this.aimedAzimuth - this.pose.az) * k;
            // It lands: the walker's keys turn by this, and square on is square on.
            if (Math.abs(this.aimedAzimuth - this.pose.az) < 1e-4) this.pose.az = this.aimedAzimuth;
            return;
        }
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
        return this.scripted?.dist ?? this.playerDist;
    }

    private clampStop(index: number): number {
        return clamp(index, 0, this.config.stops.length - 1);
    }

    /** The zoom's clamps: out to `maxDistance`, or to a fit that stands farther. */
    private clampDistance(dist: number): number {
        return clamp(dist, this.config.minDistance, Math.max(this.config.maxDistance, this.startDistance));
    }
}

/**
 * Refuse a config the camera could not keep its promises with. Not called at
 * run time: `stage-set-camera.spec.ts` runs it over every config that a
 * camera built in the app passes, and fails a caller it does not
 * list, so a bad config fails the unit suite instead of a player's view.
 */
export function validateStageSetCameraConfig(config: StageSetCameraConfig): void {
    const { stops } = config;
    if (stops.length === 0) throw new RangeError('StageSetCamera: no azimuth stops');
    stops.forEach((stop, i) => {
        // Past ±π/4 the camera would show the set's unpainted far side.
        if (!Number.isFinite(stop) || Math.abs(stop) > STAGE_SET_MAX_AZIMUTH) {
            throw new RangeError(`StageSetCamera: stop ${stop} is past ±π/4`);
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
