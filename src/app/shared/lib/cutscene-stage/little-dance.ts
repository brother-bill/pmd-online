import { BALANCE } from '../../config/balance.config';
import { LITTLE_DANCE_ANIMATIONS } from '../../config/sprite-animation-sets';
import type { Direction8 } from '../../types/grid';
import { playOneShot, type OneShotDriver } from './one-shot';

/**
 * The little dance (doc 71 §15 item 9): "a new hero emote for any species (a
 * two-step wiggle, two frames of the walk cycle and a hop)". The hero did it
 * when they ate; the Partner remembers it. ONE choreography, played the same
 * way by every caller: `CutsceneDirector.dance`, a Keeper scene's
 * `{ dance: id }` (`floor-staging.ts`) and a memory shade's `{ shade, dance }`
 * (`memory-shades.ts`).
 *
 * 1. The two-step: one stride frame of the Walk cycle held facing left, then
 *    the other foot's held facing right (`littleDanceSteps`), each
 *    `BALANCE.littleDance.stepMs`.
 * 2. The hop: SpriteCollab's `Hop` once, facing the way the body faced
 *    before it began, at most `BALANCE.littleDance.hopMaxMs`.
 * 3. At rest again, facing that way.
 *
 * Any species: Walk and Hop are in every sprite in the dump
 * (`UNIVERSAL_ANIMATIONS`), and a cutscene declares them as
 * `LITTLE_DANCE_ANIMATIONS`, never a full variant. Under Reduce motion the
 * dance is the two-step only, with no lift: two held frames are a change of
 * pose, not movement across the screen.
 *
 * The dance asks for its own animations as it starts (a body staged with
 * the walk set alone has no Hop yet), so the Hop has the two-step's length
 * to arrive; one that has not shows the driver's stand-in meanwhile.
 *
 * A body whose driver cannot hold a frame (`holdFrame` absent, or Walk not
 * loaded yet) turns left and right at rest instead, so the beat still reads
 * as a wiggle. A body with no Hop in its manifest skips the hop.
 */

/** What the dance plays on: a sprite's animation driver (`PMDAnimationDriver` is one). */
export interface LittleDanceDriver extends OneShotDriver {
    /** Hold one frame of an animation (`PMDAnimationDriver.holdFrame`); false when it could not. */
    holdFrame?(animName: string, direction: Direction8, frame: number): boolean;
    /** How many frames one Walk cycle has. */
    getWalkFrameCount?(): number;
    /** Fetch animations ahead of their first play, manifest names only; never throws. */
    preloadAnimations?(names: readonly string[]): Promise<void>;
}

/** One held frame of the two-step. */
export interface LittleDanceStep {
    readonly facing: Direction8;
    /** Index into the Walk cycle. */
    readonly frame: number;
}

/** The walk animation the two-step borrows, and the one-shot after it. */
export const LITTLE_DANCE_WALK = 'Walk';
export const LITTLE_DANCE_HOP = 'Hop';

/**
 * The two-step on a Walk cycle of `walkFrames` frames: a stride a quarter of
 * the way in, held facing left, then the stride half a cycle later (the
 * other foot), held facing right. A four-frame walk holds frames 1 and 3.
 */
export function littleDanceSteps(walkFrames: number): readonly LittleDanceStep[] {
    const frames = Number.isFinite(walkFrames) ? Math.max(1, Math.floor(walkFrames)) : 1;
    const first = Math.floor(frames / 4);
    const second = (first + Math.floor(frames / 2)) % frames;
    return [
        { facing: 'left', frame: first },
        { facing: 'right', frame: second },
    ];
}

export interface LittleDanceOptions {
    /** The way the body faces before and after the dance. */
    facing: Direction8;
    /** Reduce motion: the two-step only, no hop. */
    reducedMotion: boolean;
    /** Stop halfway: the first held step, then at rest (no hop). */
    halfway?: boolean;
    /** The scene's clock (`CutsceneDirector.wait`, a `delayedCall`). */
    wait(ms: number): Promise<void>;
    /** False once the body is gone: the dance stops where it is. */
    alive?(): boolean;
}

/** What the dance did: whether it hopped (false under Reduce motion, halfway, with no Hop, or once the body was gone before the hop). */
export interface LittleDanceResult {
    hopped: boolean;
}

/** Play the little dance on one body. Resolves at rest, facing `facing`. */
export async function littleDance(driver: LittleDanceDriver, opts: LittleDanceOptions): Promise<LittleDanceResult> {
    const alive = opts.alive ?? (() => true);
    const tuning = BALANCE.littleDance;
    const twoStepOnly = opts.reducedMotion || opts.halfway === true;
    const wanted = twoStepOnly ? LITTLE_DANCE_ANIMATIONS.filter(name => name !== LITTLE_DANCE_HOP) : LITTLE_DANCE_ANIMATIONS;
    void driver.preloadAnimations?.(wanted).catch(() => undefined);
    const steps = littleDanceSteps(driver.getWalkFrameCount?.() ?? 4);
    for (const step of opts.halfway ? steps.slice(0, 1) : steps) {
        if (!alive()) return { hopped: false };
        if (!driver.holdFrame?.(LITTLE_DANCE_WALK, step.facing, step.frame)) driver.setIdle(step.facing);
        await opts.wait(tuning.stepMs);
    }
    if (!alive()) return { hopped: false };
    if (twoStepOnly) {
        driver.setIdle(opts.facing);
        return { hopped: false };
    }
    // `playOneShot` stands the body back at rest, facing `facing`, after the hop.
    const hop = await playOneShot(driver, { name: LITTLE_DANCE_HOP, direction: opts.facing, maxMs: tuning.hopMaxMs }, opts.wait, alive);
    if (hop === null && alive()) driver.setIdle(opts.facing);
    return { hopped: hop !== null };
}
