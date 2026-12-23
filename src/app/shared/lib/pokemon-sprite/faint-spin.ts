import { BALANCE } from '../../config/balance.config';
import type { Direction8 } from '../../types/grid';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import { prefersReducedMotion } from '../motion/reduced-motion';
import type { IDungeonAnimationDriver } from './pmd-animation-driver';

/**
 * The faint spin (player idea, owner 2026-12-21): a Pokémon whose HP reaches
 * 0 turns once on the spot before it faints. ONE choreography for every body
 * that can fall: a dungeon foe or partner (`EnemyEntity`), the leader
 * (`DungeonPlayer`), a teammate's ghost and a Colosseum fighter.
 *
 * - Its own `Rotate` sheet once, which every sprite in the dump has
 *   (`UNIVERSAL_ANIMATIONS`): nine frames, 0.3 s, back to the facing it
 *   started in.
 * - With no `Rotate` to play, its Idle stepped through the eight facings.
 *
 * `Rotate` is in no load set: it is a sheet a body needs once, at its end.
 * `prepareFaintSpin` asks for it when the body is first hit, and a body that
 * goes down before it lands steps its Idle instead, so nothing waits on the
 * network.
 *
 * It is only a picture. A caller never makes a turn wait for it.
 */

export const FAINT_SPIN_ANIMATION = 'Rotate';

export type FaintSpinDriver = Pick<
    IDungeonAnimationDriver,
    'setIdle' | 'playNamed' | 'playEmote' | 'endEmote' | 'holdFrame' | 'hasAnimation' | 'getAnimDurationMs' | 'preloadAnimations'
>;

export interface FaintSpinOptions {
    /** The way the body faces before and after the spin. */
    facing: Direction8;
    /** The scene's clock (a `delayedCall`). */
    wait(ms: number): Promise<void>;
    /** False once the body is gone: the spin stops where it is. */
    alive(): boolean;
    /** Playback speed (the Colosseum's `animScale`); 1 when absent. */
    rate?: number;
    /** The sprites `rate` speeds the sheet up on. */
    bodies?: readonly ({ anims: { timeScale: number } } | null)[];
}

/** Fetch the spin's sheet ahead of the faint, once the body is being hit. Never throws. */
export function prepareFaintSpin(driver: Partial<FaintSpinDriver> | null | undefined): void {
    if (!driver?.preloadAnimations || prefersReducedMotion()) return;
    if (driver.hasAnimation?.(FAINT_SPIN_ANIMATION, 'down')) return;
    void driver.preloadAnimations([FAINT_SPIN_ANIMATION]).catch(() => undefined);
}

/** The eight facings of one turn, in the `Rotate` sheet's order, ending on `facing`. */
export function faintSpinFacings(facing: Direction8): readonly Direction8[] {
    const from = PMD_DIRECTIONS.indexOf(facing);
    return PMD_DIRECTIONS.map((_, i) => PMD_DIRECTIONS[(from + 1 + i) % PMD_DIRECTIONS.length]);
}

/**
 * Spin the body once. Null under Reduce motion: the caller faints it as if
 * there were no spin. Otherwise resolves when the turn is done, at most
 * `BALANCE.faintSpin.maxMs` later, or early once the body is gone.
 *
 * Both halves hold the body as an emote does (`playEmote`), because a hit
 * flash ending, a wake-up or the leader's own update calls `setIdle` during
 * it, and that would stop the spin on its first frame.
 */
export function startFaintSpin(driver: FaintSpinDriver, opts: FaintSpinOptions): Promise<void> | null {
    return prefersReducedMotion() ? null : spin(driver, opts);
}

async function spin(driver: FaintSpinDriver, opts: FaintSpinOptions): Promise<void> {
    const { facing, wait, alive } = opts;
    const { maxMs, stepMs } = BALANCE.faintSpin;
    const rate = opts.rate ?? 1;
    if (driver.hasAnimation?.(FAINT_SPIN_ANIMATION, facing)) {
        const ms = Math.min(driver.getAnimDurationMs?.(FAINT_SPIN_ANIMATION) || maxMs, maxMs);
        if (driver.playEmote) driver.playEmote(FAINT_SPIN_ANIMATION, facing, ms);
        else driver.playNamed(FAINT_SPIN_ANIMATION, facing);
        if (rate !== 1) for (const body of opts.bodies ?? []) if (body) body.anims.timeScale = rate;
        await wait(ms / rate);
    } else {
        for (const step of faintSpinFacings(facing)) {
            if (!alive()) return;
            if (!driver.holdFrame?.('Idle', step, 0, stepMs)) driver.setIdle(step);
            await wait(stepMs / rate);
        }
    }
    if (!alive()) return;
    if (driver.endEmote) driver.endEmote(facing);
    else driver.setIdle(facing);
}
