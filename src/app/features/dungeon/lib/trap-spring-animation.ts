import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { AppEvents, EventBus } from '../../../shared/events';
import type { GridPosition } from '../../../shared/types/grid';
import { TRAP_SPRING_FALLBACK_KEY, trapSpringVfxKey } from '../config/trap-spring-vfx.config';

/**
 * The trap spring (doc 30 §1.2): the beat between "something stepped on a
 * trap" and "the trap did something". Before it the effect landed the same
 * frame the trap was revealed, so a Warp Trap read as the leader vanishing
 * mid-step and a Slumber Trap as falling asleep for no reason.
 *
 * What plays: the trap's sprite pops on its tile (a scale up and back, no
 * flashing), and its burst (`TRAP_SPRING_VFX`) goes out on `PLAY_PARTICLE`
 * as a one-shot at the tile, so it is drawn by the move-VFX pipeline at the
 * tile-anchored effect depth, over whoever stepped on it.
 *
 * ## Timing
 *
 * The turn engine awaits the promise this returns at the ONE trap
 * resolution point (`TurnEngine.resolveTrap`, through `onTrapSpring`),
 * before the effect is applied, and bounds it like every other animation
 * await (`'trap-spring'`). It draws nothing from the seeded stream and
 * moves nothing in the round's order, so the combat golden and a party's
 * lockstep are untouched: only the wall clock between the step and the
 * effect grows, by `BALANCE.trapSpringMs`, on the stepper's own screen.
 *
 * The promise resolves on the beat's own timer, not on the particle (a
 * sheet still loading from the CDN must not stretch the turn), and at once
 * if the scene shuts down mid-beat.
 *
 * ## Reduced motion
 *
 * Keeps the beat and drops the motion: no pop and no burst. The sprite is
 * drawn and held still for the same length, so the trap is seen before its
 * effect either way, and the turn takes the same time with the setting on
 * or off (the house rule for column VFX too, `column-vfx.ts`).
 */

/** The narrow slice of a Phaser scene the beat needs; a real `Phaser.Scene` satisfies it. */
export interface TrapSpringScene {
    time: { delayedCall(delay: number, callback: () => void): { remove(dispatchCallback?: boolean): void } };
    tweens: {
        add(config: {
            targets: object;
            scale: number;
            duration: number;
            yoyo: boolean;
            ease: string;
            onComplete?: () => void;
        }): unknown;
    };
    events: { once(event: string, callback: () => void): unknown; off(event: string, callback: () => void): unknown };
}

/** The trap's own sprite on its tile, when the scene has drawn one. */
export interface TrapSpringSprite {
    scale: number;
    setScale(scale: number): unknown;
    active?: boolean;
}

export interface TrapSpring {
    at: GridPosition;
    trapType: string;
}

export interface TrapSpringOptions {
    /** The sprite to pop; absent, the burst still plays. */
    sprite?: TrapSpringSprite | null;
    reducedMotion: boolean;
}

/**
 * Each trap sprite's scale at rest, taken the first time it pops. A second
 * spring that starts while the first is mid-pop (a teammate's replay over
 * our own, two reports in a row) would otherwise read the popped scale as
 * its rest and leave the trap drawn that size for good. Keyed on the sprite
 * itself, so it goes with the sprite.
 */
const restScales = new WeakMap<TrapSpringSprite, number>();

/** How long the turn waits on a spring, with reduced motion on or off. */
export const TRAP_SPRING_MS = BALANCE.trapSpringMs;

/** The burst a spring emits, or null when it plays none (reduced motion, an unknown trap). */
export function trapSpringParticle(
    spring: TrapSpring,
    reducedMotion: boolean,
): { key: string; fallbackKey: string; mode: 'once'; worldX: number; worldY: number } | null {
    if (reducedMotion) return null;
    const key = trapSpringVfxKey(spring.trapType);
    if (!key) return null;
    return {
        key,
        fallbackKey: TRAP_SPRING_FALLBACK_KEY,
        mode: 'once',
        worldX: tileToWorld(spring.at.x),
        worldY: tileToWorld(spring.at.y),
    };
}

/** Play one spring; resolves when its beat is over or the scene shuts down. */
export function animateTrapSpring(
    scene: TrapSpringScene,
    spring: TrapSpring,
    opts: TrapSpringOptions,
): Promise<void> {
    return new Promise(resolve => {
        const sprite = opts.sprite;
        const restScale = sprite ? restScales.get(sprite) ?? sprite.scale : 1;
        if (sprite) restScales.set(sprite, restScale);
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            scene.events.off('shutdown', finish);
            // Shutdown is an event, never synchronous, so the timer is set by now.
            timer.remove(false);
            // A beat cut short leaves the sprite at rest, never mid-pop.
            if (sprite && sprite.active !== false) sprite.setScale(restScale);
            resolve();
        };
        scene.events.once('shutdown', finish);
        if (!opts.reducedMotion && sprite) {
            scene.tweens.add({
                targets: sprite,
                scale: restScale * BALANCE.trapSpringPopScale,
                duration: BALANCE.trapSpringPopMs,
                yoyo: true,
                ease: 'Quad.easeOut',
            });
        }
        const particle = trapSpringParticle(spring, opts.reducedMotion);
        if (particle) EventBus.emit(AppEvents.PLAY_PARTICLE, particle);
        const timer = scene.time.delayedCall(TRAP_SPRING_MS, finish);
    });
}
