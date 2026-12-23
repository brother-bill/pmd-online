import { BALANCE } from '../../../../shared/config/balance.config';
import { getEmoteDef, resolveEmoteAnimation } from '../../../../shared/config/emotes/emote-registry';
import { padVector } from '../../../../shared/lib/input/gamepad-poll';

/**
 * The emotes a body does by itself on a town map (owner 2026-12-19, Discord
 * #feedback "Emote features:"):
 *
 * - **Spin**: run in circles for `BALANCE.idleEmotes.spinCircleMs` and the
 *   walker stops and spins (the `anim.spin` row, Rotate).
 * - **Nap**: no input for `BALANCE.idleEmotes.afkNapMs` and the walker naps
 *   (the `anim.nap` row), only when its species has a Sleep or Laying
 *   animation ("if available"): a body that would show Idle shows nothing.
 *
 * Both are sent as the wheel sends an emote (`EmoteService.playNatural`, so
 * `ChatService.sendEmote`), so the party and the world see them. They need no
 * purchase and add nothing to the wheel. Both loop like the wheel's own: the
 * spin until the player walks on, the nap until any input.
 *
 * Everything here is pure: the scene hands over its walker, its "may an
 * emote start now" gate and the send, and calls `frame` every frame, `input`
 * on any key, pointer or pad input, and `tick` on a timer (a hidden tab draws
 * no frames and may still fall asleep). One trigger sends one emote: the
 * circle and the AFK clock each latch until the player moves or acts again.
 */

/** The row a run in circles plays. */
export const IDLE_SPIN_EMOTE = 'anim.spin';
/** The row a player gone quiet plays. */
export const IDLE_NAP_EMOTE = 'anim.nap';

export type IdleEmoteTuning = typeof BALANCE.idleEmotes;

const TAU = Math.PI * 2;
/** A heading change smaller than this is no turn (float noise on one facing). */
const TURN_EPSILON = 1e-3;

/** An angle folded into (-π, π]. */
export function wrapAngle(rad: number): number {
    let a = rad % TAU;
    if (a > Math.PI) a -= TAU;
    else if (a <= -Math.PI) a += TAU;
    return a;
}

/**
 * "Running in circles": the walker's heading turning one way while it moves,
 * continuously, for `spinCircleMs`, through at least one full turn.
 *
 * - The count starts at the first turn, not the first step, so a straight
 *   walk before the circling does not count toward it.
 * - Standing still, a stretch with no turn longer than `spinMaxStraightMs`,
 *   turning back the other way by more than `spinReverseDeg` (a
 *   figure-eight) or one jump of `spinBreakDeg` (a reversal) starts it again.
 * - It fires once per run: the next one needs the run broken first.
 */
export class CircleDetector {
    private prev: number | null = null;
    /** When the first turn of this run came, or null before it. */
    private since: number | null = null;
    private lastTurnAt = 0;
    /** The signed heading change of this run, radians. */
    private swept = 0;
    /** Which way this run turns: 1, -1, or 0 before its first turn. */
    private sign = 0;
    /** How far the heading has turned back against `sign` since its last turn forward. */
    private backtrack = 0;
    private fired = false;

    private readonly reverseRad: number;
    private readonly breakRad: number;

    constructor(private readonly tuning: IdleEmoteTuning = BALANCE.idleEmotes) {
        this.reverseRad = (tuning.spinReverseDeg * Math.PI) / 180;
        this.breakRad = (tuning.spinBreakDeg * Math.PI) / 180;
    }

    /** Forget the run: the walker stopped, or may not emote now. */
    reset(): void {
        this.prev = null;
        this.restart();
    }

    /**
     * One frame: the time, the walker's heading (radians) and whether it is
     * moving. True on the one frame the run reaches the threshold.
     */
    sample(atMs: number, heading: number, moving: boolean): boolean {
        if (!moving || !Number.isFinite(heading)) {
            this.reset();
            return false;
        }
        const prev = this.prev;
        this.prev = heading;
        if (prev === null) {
            this.restart();
            return false;
        }
        const turn = wrapAngle(heading - prev);
        const size = Math.abs(turn);
        if (size >= this.breakRad) {
            this.restart();
            return false;
        }
        if (size < TURN_EPSILON) {
            if (this.since !== null && atMs - this.lastTurnAt > this.tuning.spinMaxStraightMs) this.restart();
            return this.check(atMs);
        }
        const way = Math.sign(turn);
        if (this.sign === 0 || this.since === null) {
            this.sign = way;
            this.since = atMs;
        } else if (way === this.sign) {
            this.backtrack = 0;
        } else {
            this.backtrack += size;
            if (this.backtrack > this.reverseRad) {
                // The other way round now: a new run, starting with this turn.
                this.restart();
                this.sign = way;
                this.since = atMs;
            }
        }
        this.swept += turn;
        this.lastTurnAt = atMs;
        return this.check(atMs);
    }

    private check(atMs: number): boolean {
        if (this.fired || this.since === null) return false;
        if (atMs - this.since < this.tuning.spinCircleMs || Math.abs(this.swept) < TAU) return false;
        this.fired = true;
        return true;
    }

    private restart(): void {
        this.since = null;
        this.lastTurnAt = 0;
        this.swept = 0;
        this.sign = 0;
        this.backtrack = 0;
        this.fired = false;
    }
}

/**
 * The AFK clock: `due` is true once per quiet stretch, on the first check
 * that is allowed at or past `afkNapMs` since the last input. A check that is
 * not allowed (a dialog is open) does not use the stretch up.
 */
export class AfkClock {
    private last: number;
    private fired = false;

    constructor(nowMs: number, private readonly afkMs: number = BALANCE.idleEmotes.afkNapMs) {
        this.last = nowMs;
    }

    /** Any input: the clock starts again. */
    input(atMs: number): void {
        this.last = Math.max(this.last, atMs);
        this.fired = false;
    }

    due(atMs: number, allowed: boolean): boolean {
        if (this.fired || !allowed || atMs - this.last < this.afkMs) return false;
        this.fired = true;
        return true;
    }
}

/**
 * The animation the nap would play on a body with these animations: Sleep or
 * Laying, or null when the chain only reaches Idle ("if available": a body
 * standing at rest is no nap, so nothing is sent).
 */
export function idleNapAnimation(has: (animName: string) => boolean): string | null {
    const def = getEmoteDef(IDLE_NAP_EMOTE);
    if (!def) return null;
    const anim = resolveEmoteAnimation(def, has);
    return anim && anim !== 'Idle' ? anim : null;
}

/** Is anything on this pad held: a button, or a stick past its deadzone? */
export function padHasInput(pad: Gamepad | null): boolean {
    if (!pad) return false;
    if (pad.buttons.some(button => button?.pressed)) return true;
    const stick = padVector(pad);
    return stick.x !== 0 || stick.y !== 0;
}

/** The walker, as the idle emotes need it (`HubWorldPlayer`). */
export interface IdleEmoteWalker {
    readonly isMoving: boolean;
    /** Facing before the 8-way snap, radians. */
    readonly heading: number;
    /** Stand still until every direction is let go: the spin's stop. */
    holdUntilReleased(): void;
    /** Does this species' sprite have the animation at all (its manifest)? */
    hasEmoteAnimation(animName: string): boolean;
    /** End a held emote and rest: the nap, woken. */
    endEmote(): void;
}

/** What the scene hands over. */
export interface IdleEmoteHost {
    /** The walker standing on this map, or null before it is built. */
    walker(): IdleEmoteWalker | null;
    /**
     * May a natural emote start now: the map takes input, and no menu,
     * dialog, chat typing, cutscene or café service holds it.
     */
    allowed(): boolean;
    /** Send it as the wheel would (`EmoteService.playNatural`). */
    play(emoteId: string): boolean;
}

/** The spin and the nap for one visit to a town map. */
export class IdleEmotes {
    private readonly circle: CircleDetector;
    private readonly afk: AfkClock;
    /** When the stopped walker's spin goes out, or null. */
    private spinAt: number | null = null;
    /** The nap went out, and no input has woken it yet. */
    private napping = false;

    constructor(
        private readonly host: IdleEmoteHost,
        nowMs: number,
        private readonly tuning: IdleEmoteTuning = BALANCE.idleEmotes,
    ) {
        this.circle = new CircleDetector(tuning);
        this.afk = new AfkClock(nowMs, tuning.afkNapMs);
    }

    /** Every frame. */
    frame(nowMs: number): void {
        const walker = this.host.walker();
        if (!walker) {
            this.circle.reset();
            this.spinAt = null;
            return;
        }
        const allowed = this.host.allowed();
        // A step is input too, from whatever drives it (a pad's stick sends
        // the page no event at all).
        if (walker.isMoving) this.input(nowMs);
        if (this.circle.sample(nowMs, walker.heading, allowed && walker.isMoving)) {
            // Stop first: a step on the next frame would end the spin the
            // moment it started (a walk ends a held emote).
            walker.holdUntilReleased();
            this.spinAt = nowMs + this.tuning.spinSendDelayMs;
        }
        if (this.spinAt !== null && nowMs >= this.spinAt) {
            this.spinAt = null;
            // Walked on, or a dialog opened, meanwhile: the moment has gone.
            if (allowed && !walker.isMoving) this.host.play(IDLE_SPIN_EMOTE);
        }
        this.checkNap(nowMs, allowed);
    }

    /** Any input: a key, a pointer, a pad button, a step. Wakes the nap. */
    input(nowMs: number): void {
        this.afk.input(nowMs);
        if (!this.napping) return;
        this.napping = false;
        this.host.walker()?.endEmote();
    }

    /** The nap's check off the frame loop (a timer), for a tab drawing no frames. */
    tick(nowMs: number): void {
        this.checkNap(nowMs, this.host.allowed());
    }

    private checkNap(nowMs: number, allowed: boolean): void {
        if (!this.afk.due(nowMs, allowed)) return;
        const walker = this.host.walker();
        // A species with no Sleep or Laying does nothing, for this whole
        // quiet stretch: one decision per trigger.
        if (!walker || !idleNapAnimation(name => walker.hasEmoteAnimation(name))) return;
        this.napping = this.host.play(IDLE_NAP_EMOTE);
    }
}
