import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { EnemyEntity } from './enemy-entity';
import { createEntityStats } from './entity-stats-factory';

/**
 * A foe's or partner's faint: one spin, then the fade. The turn engine waits
 * on `playFaint`, so it must resolve as early as it did without a spin
 * (250 ms), and the body must outlive the `destroy` that follows.
 */
const TURN_WAIT_MS = 250;
const SPIN_MS = 300;

function setup(opts: { boss?: boolean; visible?: boolean } = {}) {
    const part = () => {
        const p = { x: 10, y: 20, scene: {} as object | undefined, setPosition: vi.fn(), setAlpha: vi.fn(), destroy: vi.fn() };
        p.destroy.mockImplementation(() => void (p.scene = undefined));
        return p;
    };
    const sprite = part();
    const shadow = part();
    const driver = {
        initSprites: () => ({ sprite, shadow }),
        ensureAnimations: vi.fn(),
        setIdle: vi.fn(),
        playNamed: vi.fn(),
        playEmote: vi.fn(),
        endEmote: vi.fn(),
        hasAnimation: (name: string) => name === 'Rotate',
        getAnimDurationMs: () => SPIN_MS,
    };
    const tween = vi.fn((config: { duration: number; onComplete: () => void }) => void setTimeout(config.onComplete, config.duration));
    const scene = {
        time: { delayedCall: (ms: number, run: () => void) => setTimeout(run, ms) },
        tweens: { add: tween, killTweensOf: vi.fn() },
        cameras: { main: { worldView: { contains: () => opts.visible !== false } } },
    } as unknown as Scene;
    const entity = new EnemyEntity('e-1', 'Pidgey', '0016', { x: 1, y: 1 }, scene,
        driver as unknown as IDungeonAnimationDriver, createEntityStats('Pidgey', 5), ['Tackle']);
    if (opts.boss) entity.isBoss = true;
    let faintedAt: number | null = null;
    const from = Date.now();
    // What `defeatEntity` does: wait for the faint, then take the body away.
    const faint = (pace?: number) => void entity.playFaint(pace).then(() => {
        faintedAt = Date.now() - from;
        entity.destroy();
    });
    return { driver, tween, sprite, shadow, faint, faintedAt: () => faintedAt };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
    vi.useRealTimers();
    setReducedMotionOverride(undefined);
});

describe('EnemyEntity.playFaint', () => {
    it('hands the turn back as early as before, and spins, fades and frees the body behind it', async () => {
        const h = setup();
        h.faint();
        expect(h.driver.playEmote).toHaveBeenCalledExactlyOnceWith('Rotate', 'down', SPIN_MS);
        await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
        expect(h.faintedAt()).toBe(TURN_WAIT_MS);
        expect(h.sprite.destroy).not.toHaveBeenCalled();
        expect(h.tween).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(SPIN_MS - TURN_WAIT_MS);
        expect(h.tween).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
        expect(h.sprite.destroy).toHaveBeenCalledTimes(1);
        expect(h.shadow.destroy).toHaveBeenCalledTimes(1);
    });

    it.each([['a boss', { boss: true }, false], ['Reduce motion', {}, true]] as const)(
        'fades at once with no spin for %s', async (_name, opts, reduced) => {
            if (reduced) setReducedMotionOverride(true);
            const h = setup(opts);
            h.faint();
            expect(h.driver.playEmote).not.toHaveBeenCalled();
            expect(h.tween).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
            expect(h.faintedAt()).toBe(TURN_WAIT_MS);
            expect(h.sprite.destroy).toHaveBeenCalledTimes(1);
        });

    it('hands the turn back sooner late in a long partner phase, with the spin still whole', async () => {
        const h = setup();
        h.faint(2);
        await vi.advanceTimersByTimeAsync(TURN_WAIT_MS / 2);
        expect(h.faintedAt()).toBe(TURN_WAIT_MS / 2);
        expect(h.driver.playEmote).toHaveBeenCalledExactlyOnceWith('Rotate', 'down', SPIN_MS);
        const boss = setup({ boss: true });
        boss.faint(2);
        await vi.advanceTimersByTimeAsync(TURN_WAIT_MS / 2);
        expect(boss.faintedAt()).toBe(TURN_WAIT_MS / 2);
    });

    it('does not touch a body whose scene went away mid-spin', async () => {
        const h = setup();
        h.faint();
        h.sprite.scene = undefined;
        h.shadow.scene = undefined;
        await vi.advanceTimersByTimeAsync(1000);
        expect(h.tween).not.toHaveBeenCalled();
        expect(h.sprite.destroy).not.toHaveBeenCalled();
    });

    it('costs an off-screen faint nothing', async () => {
        const h = setup({ visible: false });
        h.faint();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.faintedAt()).toBe(0);
        expect(h.driver.playEmote).not.toHaveBeenCalled();
    });
});
