import { LibGamepadButton } from '@singularity/ngx-ui';

import { padButtonPressed, padStick } from '../input/gamepad-poll';
import { clamp } from '../util/clamp';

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
 * reads. Each view hands in its own (`FISHING_3D.orbit` is the lake's), so a
 * new view tunes its camera without touching the lake's. A config with more
 * keys (the lake's pivot and look-ahead, which its scene reads) fits as it
 * is. The home does not orbit: its camera is `Home3dStageCamera`, which
 * returns the same `OrbitPose`.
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
     * Radians. A view whose scenery has no back keeps the camera in a front
     * arc; absent, it orbits all the way round, as the lake does.
     */
    readonly minAzimuth?: number;
    readonly maxAzimuth?: number;
    /**
     * Does the pad's left stick orbit (default true)? A view whose left
     * stick and d-pad belong to something else says no, and the right stick
     * alone turns the camera.
     */
    readonly leftStickOrbits?: boolean;
    /**
     * Do LT/RT zoom (default true)? A view that shares them with list paging
     * says no and zooms on them itself.
     */
    readonly triggersZoom?: boolean;
    /**
     * Does R3 recentre (default true)? A view whose recentre is a remappable
     * action says no, and reads it there.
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
    /** Told each time a two-finger pinch zooms (a view's pinch hint fades on the first). */
    readonly onPinch?: () => void;
    /**
     * A view whose lens may be slid about says how far it was pushed, CSS px
     * (right and down positive): two fingers moving together, and whatever
     * the view's input hands `pan`. With it, two fingers also twist the view
     * round. Absent, two fingers only zoom.
     */
    readonly onPan?: (dx: number, dy: number) => void;
}

const TAU = Math.PI * 2;
const NO_PULL: PullVector = { x: 0, y: 0 };

/** What a held key means. Directions are the left stick's; zoom the triggers'. */
type OrbitKey = 'left' | 'right' | 'up' | 'down' | 'zoomOut' | 'zoomIn';

/**
 * The orbit's keys, by `KeyboardEvent.key` (lower-cased). Arrows and WASD are
 * the keyboard's left stick; Q/E (and -/+) its triggers; R (and C, doc 44's
 * first draft) its R3. The lake's, until it moved to `StageSetCamera` and the
 * player's camera bindings; nothing outside this file reads it.
 */
const ORBIT_KEYS: Readonly<Record<string, OrbitKey | 'recentre'>> = {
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
 * in. (The lake orbited on it until it took the camp's `StageSetCamera`.)
 *
 * ## One model for every device
 *
 * Every input is expressed as one of the GAMEPAD's controls, so the three
 * worlds cannot drift apart:
 * - **Left stick** — the pad's, the touch deck's (`virtual-pad.ts`, which
 *   `activeGamepad()` already returns), and the keyboard's arrows / WASD.
 *   It orbits.
 * - **Right stick** — the pad's, and a mouse or one-finger drag on the
 *   scene. It ALWAYS orbits, so the camera is never unavailable.
 * - **Triggers** — LT/RT, Q/E (and -/+), the wheel, and a pinch: zoom.
 * - **R3** — R (and C), and the on-screen button: recentre.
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
    private readonly onPinch: () => void;
    private readonly onPan: ((dx: number, dy: number) => void) | null;

    private readonly held = new Set<OrbitKey>();
    private readonly pointers = new Map<number, { x: number; y: number }>();
    private pinchSpan = 0;
    private r3Was = false;

    constructor(options: PmdOrbitCameraOptions) {
        this.reducedMotion = options.reducedMotion;
        this.orbit = options.orbit;
        this.onPinch = options.onPinch ?? (() => undefined);
        this.onPan = options.onPan ?? null;
        const O = this.orbit;
        this.goal = { az: O.startAzimuth, polar: O.startPolar, dist: O.startDistance };
        this.pose = { ...this.goal };
    }

    // ─── state ───

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    // ─── world 1: keyboard + mouse ───

    /** A key went down on the focused scene. True when it is one of ours. */
    keyDown(key: string): boolean {
        const meaning = ORBIT_KEYS[key.toLowerCase()];
        if (!meaning) return false;
        if (meaning === 'recentre') this.recentre();
        else this.held.add(meaning);
        return true;
    }

    /** Released wherever focus went, so a key cannot stick. */
    keyUp(key: string): void {
        const meaning = ORBIT_KEYS[key.toLowerCase()];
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
     * that maps its own keys, buttons or gestures onto the orbit.
     */
    turn(x: number, y: number): void {
        this.orbitBy(x, y);
    }

    /** Move the goal's distance by `delta` world units (positive = away), within the clamps. */
    zoom(delta: number): void {
        this.zoomBy(delta);
    }

    /** Can this view be slid about? Its input then takes the right button, the middle one and Shift for it. */
    get pans(): boolean {
        return this.onPan !== null;
    }

    /** Slide the view by a hand's travel, CSS px. */
    pan(dx: number, dy: number): void {
        if (dx || dy) this.onPan?.(dx, dy);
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
        const angle = this.twist();
        this.pointers.set(id, { x, y });
        if (this.pointers.size === 1) {
            const { dragRadPerPx } = this.orbit;
            this.orbitBy(dx * dragRadPerPx, dy * dragRadPerPx);
            return;
        }
        // Two fingers: a pinch zooms and does not orbit. Spreading them
        // (a bigger span) brings the camera in, as on every map app.
        const span = this.span();
        if (this.pinchSpan > 0 && span > 0 && span !== this.pinchSpan) {
            this.zoomBy(this.goal.dist * (this.pinchSpan / span - 1));
            this.onPinch();
        }
        this.pinchSpan = span;
        if (!this.onPan) return;
        // The middle of two fingers goes half as far as the one that moved.
        this.pan(dx / this.pointers.size, dy / this.pointers.size);
        const turned = this.twist() - angle;
        // Fingers going round clockwise take the scene with them, the short way.
        this.orbitBy(-Math.atan2(Math.sin(turned), Math.cos(turned)), 0);
    }

    pointerUp(id: number): void {
        this.pointers.delete(id);
        this.pinchSpan = this.span();
    }

    /** Is a pointer steering the camera right now? */
    get dragging(): boolean {
        return this.pointers.size > 0;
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
        this.orbitBy(keys.x * O.keyRadPerSec * dtSec, keys.y * O.keyRadPerSec * dtSec);
        const zoomKeys = (this.held.has('zoomOut') ? 1 : 0) - (this.held.has('zoomIn') ? 1 : 0);
        if (zoomKeys !== 0) this.zoomBy(zoomKeys * O.zoomPerSec * dtSec);

        const k = this.reducedMotion ? 1 : 1 - Math.exp(-O.damping * dtSec);
        this.pose.az += (this.goal.az - this.pose.az) * k;
        this.pose.polar += (this.goal.polar - this.pose.polar) * k;
        this.pose.dist += (this.goal.dist - this.pose.dist) * k;
        return this.pose;
    }

    /** Be where the goal is now, with no way there: for a view that opens. */
    snap(): void {
        Object.assign(this.pose, this.goal);
    }

    // ─── internals ───

    private readPad(pad: Gamepad | null, dtSec: number): void {
        const O = this.orbit;
        const right = padStick(pad, 'right', O.stickDeadzone);
        this.orbitBy(right.x * O.stickRadPerSec * dtSec, right.y * O.stickRadPerSec * dtSec);

        const left = padStick(pad, 'left', O.stickDeadzone);
        if (O.leftStickOrbits !== false) {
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

    /** The way from the first finger to the second, radians. */
    private twist(): number {
        if (this.pointers.size < 2) return 0;
        const [a, b] = [...this.pointers.values()];
        return Math.atan2(b.y - a.y, b.x - a.x);
    }

    private span(): number {
        if (this.pointers.size < 2) return 0;
        const [a, b] = [...this.pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    }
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
