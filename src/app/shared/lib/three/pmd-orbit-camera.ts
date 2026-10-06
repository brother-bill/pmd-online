import { LibGamepadButton } from '@singularity/ngx-ui';

import { padButtonPressed, padStick } from '../input/gamepad-poll';

/** Orbit pose: radians, radians from straight down, world units. */
export interface OrbitPose {
    az: number;
    polar: number;
    dist: number;
}

/** A stick-shaped vector, each axis in [-1, 1], y DOWN (the Gamepad API's). */
export interface PullVector {
    readonly x: number;
    readonly y: number;
}

/**
 * The numbers an orbit is made of — every rate, clamp and start the camera
 * reads. Each view hands in its own (`FISHING_3D.orbit` is the lake's, and
 * the café's today), so a new view tunes its camera without touching the
 * lake's. A config with more keys (the lake's pivot and look-ahead, which
 * its scene reads) fits as it is.
 */
export interface OrbitConfig {
    /** Radians. */
    readonly startAzimuth: number;
    /** Radians from straight down. */
    readonly startPolar: number;
    readonly startDistance: number;
    readonly minDistance: number;
    readonly maxDistance: number;
    readonly minPolar: number;
    readonly maxPolar: number;
    /**
     * Radians. A view whose scenery has no back (the home's card art, ticket
     * #1583) keeps the camera in a front arc; absent, it orbits all the way
     * round, as the lake and the café do.
     */
    readonly minAzimuth?: number;
    readonly maxAzimuth?: number;
    /**
     * Does the pad's left stick orbit (default true)? The home's 3D view
     * says no: there the left stick and the d-pad are the editor's, and the
     * right stick alone turns the camera (ticket #1583, step 3).
     */
    readonly leftStickOrbits?: boolean;
    /**
     * Do LT/RT zoom (default true)? The home's 3D view says no and zooms
     * on them itself, only while they are not turning a list's page.
     */
    readonly triggersZoom?: boolean;
    /**
     * Does R3 recentre (default true)? The home's 3D view says no: its
     * recentre is a remappable action whose default is R3, read there.
     */
    readonly r3Recentres?: boolean;
    /** Mouse or one-finger drag, radians per CSS pixel. */
    readonly dragRadPerPx: number;
    /** Either stick at full deflection. */
    readonly stickRadPerSec: number;
    /** Arrows / WASD. */
    readonly keyRadPerSec: number;
    /** Radial stick deadzone, and the triggers' resting-drift floor. */
    readonly stickDeadzone: number;
    /** Fraction of the distance one wheel pixel moves the camera. */
    readonly zoomPerWheelPx: number;
    /** Q/E, -/+ and LT/RT at full travel, world units per second. */
    readonly zoomPerSec: number;
    /** Exponential smoothing rate (1/s). Reduced motion snaps instead. */
    readonly damping: number;
}

export interface PmdOrbitCameraOptions {
    readonly reducedMotion: boolean;
    readonly orbit: OrbitConfig;
}

const TAU = Math.PI * 2;
const NO_PULL: PullVector = { x: 0, y: 0 };

/** What a held key means. Directions are the left stick's; zoom the triggers'. */
type LakeKey = 'left' | 'right' | 'up' | 'down' | 'zoomOut' | 'zoomIn';

/**
 * The view's keys, by `KeyboardEvent.key` (lower-cased). Arrows and WASD are
 * the keyboard's left stick; Q/E (and -/+) its triggers; R (and C, doc 44's
 * first draft) its R3. Exported so the tab's help text and the spec agree
 * with what is actually bound.
 */
export const LAKE_KEYS: Readonly<Record<string, LakeKey | 'recentre'>> = {
    arrowleft: 'left',
    a: 'left',
    arrowright: 'right',
    d: 'right',
    arrowup: 'up',
    w: 'up',
    arrowdown: 'down',
    s: 'down',
    q: 'zoomOut',
    '-': 'zoomOut',
    _: 'zoomOut',
    e: 'zoomIn',
    '+': 'zoomIn',
    '=': 'zoomIn',
    r: 'recentre',
    c: 'recentre',
};

/**
 * The 3D views' camera (doc 44 §1.4, §1.5, §3.1; doc 48): one orbit, three
 * input worlds, and nothing else. No three.js and no DOM — a scene asks it
 * for a pose each frame (`placeOrbitCamera`) and its view forwards events to
 * it (`bindOrbitInput`), so the whole input model is testable as plain
 * numbers. Every rate and clamp comes from the `OrbitConfig` the view hands
 * in; the lake's is `FISHING_3D.orbit` (`LakesideCamera`).
 *
 * ## One model for every device
 *
 * Every input is expressed as one of the GAMEPAD's controls, so the three
 * worlds cannot drift apart:
 * - **Left stick** — the pad's, the touch deck's (`virtual-pad.ts`, which
 *   `activeGamepad()` already returns), and the keyboard's arrows / WASD.
 *   Outside the wrangle it orbits; during it, it is the rod (D4 (a)) and the
 *   camera does not move for it.
 * - **Right stick** — the pad's, and a mouse or one-finger drag on the
 *   scene. It ALWAYS orbits, so the camera is never unavailable.
 * - **Triggers** — LT/RT, Q/E (and -/+), the wheel, and a pinch: zoom.
 * - **R3** — R (and C), and the on-screen button: recentre.
 * - **The reel pad** — touch's rod, because one finger cannot both orbit
 *   and pull. A press on either end is a full pull without moving, so it is
 *   not a drag-only control (WCAG 2.5.7).
 *
 * Sign convention, everywhere: a vector points the way the thumb pushes
 * (x right, y down, as the Gamepad API reports it), and the camera swings
 * `az -= x`, `polar -= y` — the spike's, which the owner approved.
 *
 * ## Motion (§3.1)
 *
 * Input moves a GOAL; the pose eases to it at `orbit.damping`. Under reduced
 * motion the pose snaps to the goal instead, so the camera moves exactly as
 * far as the thumb did and stops when the thumb stops. The camera never moves
 * by itself in either mode: without input, the goal never changes.
 */
export class PmdOrbitCamera {
    /** Where input has steered to; the pose eases (or snaps) here. */
    readonly goal: OrbitPose;
    private readonly pose: OrbitPose;
    private readonly orbit: OrbitConfig;

    private reducedMotion: boolean;
    private wrangling = false;

    private readonly held = new Set<LakeKey>();
    private readonly pointers = new Map<number, { x: number; y: number }>();
    private pinchSpan = 0;
    private reel: number | null = null;
    private padPull: PullVector = NO_PULL;
    private r3Was = false;

    constructor(options: PmdOrbitCameraOptions) {
        this.reducedMotion = options.reducedMotion;
        this.orbit = options.orbit;
        const O = this.orbit;
        this.goal = { az: O.startAzimuth, polar: O.startPolar, dist: O.startDistance };
        this.pose = { ...this.goal };
    }

    // ─── state ───

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    /**
     * The wrangle is on (F3D-5 flips this on the machine's phase): the left
     * stick, and so the keyboard's arrows, become the rod. Leaving it drops
     * any pull, so a stick still held from the fight does not swing the
     * camera the instant the fish lands — the player has to re-push.
     */
    setWrangling(on: boolean): void {
        if (on === this.wrangling) return;
        this.wrangling = on;
        this.reel = null;
        this.padPull = NO_PULL;
        this.held.delete('left');
        this.held.delete('right');
        this.held.delete('up');
        this.held.delete('down');
    }

    get isWrangling(): boolean {
        return this.wrangling;
    }

    /**
     * The rod's direction during the wrangle, for the machine to read: the
     * reel pad while a finger is on it, else the keyboard, else the left
     * stick. Zero outside the wrangle.
     */
    pull(): PullVector {
        if (!this.wrangling) return NO_PULL;
        if (this.reel !== null) return { x: this.reel, y: 0 };
        const keys = this.keyVector();
        if (keys.x !== 0 || keys.y !== 0) return keys;
        return this.padPull;
    }

    // ─── world 1: keyboard + mouse ───

    /** A key went down on the focused scene. True when it is one of ours. */
    keyDown(key: string): boolean {
        const meaning = LAKE_KEYS[key.toLowerCase()];
        if (!meaning) return false;
        if (meaning === 'recentre') this.recentre();
        else this.held.add(meaning);
        return true;
    }

    /** Released wherever focus went, so a key cannot stick. */
    keyUp(key: string): void {
        const meaning = LAKE_KEYS[key.toLowerCase()];
        if (meaning && meaning !== 'recentre') this.held.delete(meaning);
    }

    /** Focus left the scene (or the window): nothing is held any more. */
    releaseKeys(): void {
        this.held.clear();
    }

    /** Wheel pixels (down = away). Multiplicative, so a notch feels alike near and far. */
    wheel(deltaPx: number): void {
        this.zoomBy(this.goal.dist * deltaPx * this.orbit.zoomPerWheelPx);
    }

    /**
     * Swing the goal by a thumb vector already in radians (x right, y down —
     * the sign convention below), within the config's clamps. For a view
     * that maps its own keys, buttons or gestures onto the orbit (the
     * home's: rotate keys, camera buttons, a two-finger drag).
     */
    turn(x: number, y: number): void {
        this.orbitBy(x, y);
    }

    /** Move the goal's distance by `delta` world units (positive = away), within the clamps. */
    zoom(delta: number): void {
        this.zoomBy(delta);
    }

    // ─── worlds 1 and 3: pointers (mouse drag, one-finger drag, pinch) ───

    pointerDown(id: number, x: number, y: number): void {
        this.pointers.set(id, { x, y });
        this.pinchSpan = this.span();
    }

    pointerMove(id: number, x: number, y: number): void {
        const was = this.pointers.get(id);
        if (!was) return;
        const dx = x - was.x;
        const dy = y - was.y;
        this.pointers.set(id, { x, y });
        if (this.pointers.size === 1) {
            const { dragRadPerPx } = this.orbit;
            this.orbitBy(dx * dragRadPerPx, dy * dragRadPerPx);
            return;
        }
        // Two fingers: a pinch zooms and does not orbit. Spreading them
        // (a bigger span) brings the camera in, as on every map app.
        const span = this.span();
        if (this.pinchSpan > 0 && span > 0) this.zoomBy(this.goal.dist * (this.pinchSpan / span - 1));
        this.pinchSpan = span;
    }

    pointerUp(id: number): void {
        this.pointers.delete(id);
        this.pinchSpan = this.span();
    }

    /** Is a pointer steering the camera right now? */
    get dragging(): boolean {
        return this.pointers.size > 0;
    }

    // ─── world 3: the reel pad ───

    /**
     * Where the finger sits on the reel pad, -1 (left end) to 1 (right end),
     * or null when it lifts. Position, not travel: a press on an end pulls
     * fully without any drag at all.
     */
    setReelPad(x: number | null): void {
        this.reel = x === null ? null : clamp(x, -1, 1);
    }

    // ─── world 2: the gamepad, and every frame ───

    /** Back to the start pose, the short way round. */
    recentre(): void {
        // An unbounded azimuth (a player may orbit five times) takes the
        // start angle in whichever turn is nearest: recentring never spins
        // the camera the long way. A bounded one never left its turn.
        const O = this.orbit;
        const turns = this.azimuthBounded() ? 0 : Math.round((this.pose.az - O.startAzimuth) / TAU);
        this.goal.az = O.startAzimuth + turns * TAU;
        this.goal.polar = O.startPolar;
        this.goal.dist = O.startDistance;
    }

    /**
     * Advance `dtSec`: read the pad (the view's poll, doc 44 §1.5 — null when
     * the dialog is not the one being driven), apply the held keys, and move
     * the pose towards the goal. Returns the pose to draw.
     */
    step(dtSec: number, pad: Gamepad | null = null): Readonly<OrbitPose> {
        this.readPad(pad, dtSec);

        const O = this.orbit;
        const keys = this.keyVector();
        if (!this.wrangling) this.orbitBy(keys.x * O.keyRadPerSec * dtSec, keys.y * O.keyRadPerSec * dtSec);
        const zoomKeys = (this.held.has('zoomOut') ? 1 : 0) - (this.held.has('zoomIn') ? 1 : 0);
        if (zoomKeys !== 0) this.zoomBy(zoomKeys * O.zoomPerSec * dtSec);

        const k = this.reducedMotion ? 1 : 1 - Math.exp(-O.damping * dtSec);
        this.pose.az += (this.goal.az - this.pose.az) * k;
        this.pose.polar += (this.goal.polar - this.pose.polar) * k;
        this.pose.dist += (this.goal.dist - this.pose.dist) * k;
        return this.pose;
    }

    // ─── internals ───

    private readPad(pad: Gamepad | null, dtSec: number): void {
        const O = this.orbit;
        const right = padStick(pad, 'right', O.stickDeadzone);
        this.orbitBy(right.x * O.stickRadPerSec * dtSec, right.y * O.stickRadPerSec * dtSec);

        const left = padStick(pad, 'left', O.stickDeadzone);
        if (this.wrangling) this.padPull = left;
        else if (O.leftStickOrbits !== false) {
            this.orbitBy(left.x * O.stickRadPerSec * dtSec, left.y * O.stickRadPerSec * dtSec);
        }

        // LT pulls the camera back, RT pushes in — Q and E, in the same order.
        if (O.triggersZoom !== false) {
            const zoom = padTriggerPull(pad, O.stickDeadzone);
            if (zoom !== 0) this.zoomBy(zoom * O.zoomPerSec * dtSec);
        }

        const r3 = padButtonPressed(pad, LibGamepadButton.R3);
        if (r3 && !this.r3Was && O.r3Recentres !== false) this.recentre();
        this.r3Was = r3;
    }

    private keyVector(): PullVector {
        const x = (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0);
        const y = (this.held.has('down') ? 1 : 0) - (this.held.has('up') ? 1 : 0);
        return x === 0 && y === 0 ? NO_PULL : { x, y };
    }

    private orbitBy(x: number, y: number): void {
        if (x === 0 && y === 0) return;
        this.goal.az = clamp(
            this.goal.az - x,
            this.orbit.minAzimuth ?? Number.NEGATIVE_INFINITY,
            this.orbit.maxAzimuth ?? Number.POSITIVE_INFINITY,
        );
        this.goal.polar = clamp(this.goal.polar - y, this.orbit.minPolar, this.orbit.maxPolar);
    }

    private azimuthBounded(): boolean {
        return this.orbit.minAzimuth !== undefined || this.orbit.maxAzimuth !== undefined;
    }

    private zoomBy(delta: number): void {
        this.goal.dist = clamp(this.goal.dist + delta, this.orbit.minDistance, this.orbit.maxDistance);
    }

    private span(): number {
        if (this.pointers.size < 2) return 0;
        const [a, b] = [...this.pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    }
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/**
 * LT minus RT, each with the stick's deadzone: positive pulls the camera
 * back. Exported for a view that zooms on the triggers itself
 * (`OrbitConfig.triggersZoom: false`).
 */
export function padTriggerPull(pad: Gamepad | null, deadzone: number): number {
    return trigger(pad, LibGamepadButton.LT, deadzone) - trigger(pad, LibGamepadButton.RT, deadzone);
}

/** An analog trigger's travel, with the stick's deadzone against resting drift. */
function trigger(pad: Gamepad | null, index: number, deadzone: number): number {
    const button = pad?.buttons[index];
    if (!button) return 0;
    const value = button.value || (button.pressed ? 1 : 0);
    return value > deadzone ? value : 0;
}
