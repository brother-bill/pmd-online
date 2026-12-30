import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { HIT_BLINK_COUNT, HIT_BLINK_INTERVAL_MS, hitBlinksAt } from '../hit-flash';
import { EnemyEntity } from './enemy-entity';
import { createEntityStats } from './entity-stats-factory';
import type { TurnEngineContext } from './entity-types';

/** A body's swing and flash at a late partner phase's pace (`partner-pace.ts`), and at its usual one. */
function setup(running = false) {
    const part = () => ({
        x: 10, y: 20, scene: {}, anims: { timeScale: 1 },
        setPosition: vi.fn(), setAlpha: vi.fn(), destroy: vi.fn(), on: vi.fn(), off: vi.fn(),
    });
    const sprite = part();
    const shadow = part();
    const driver = {
        initSprites: () => ({ sprite, shadow }),
        ensureAnimations: vi.fn(),
        setIdle: vi.fn(),
        // As the real driver: every play starts at the usual rate.
        playAttack: vi.fn(() => void (sprite.anims.timeScale = shadow.anims.timeScale = 1)),
        playNamed: vi.fn(),
    };
    const scene = {
        time: { delayedCall: (ms: number, run: () => void) => setTimeout(run, ms) },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
        cameras: { main: { worldView: { contains: () => true } } },
    } as unknown as Scene;
    const entity = new EnemyEntity('e-1', 'Pidgey', '0016', { x: 1, y: 1 }, scene,
        driver as unknown as IDungeonAnimationDriver, createEntityStats('Pidgey', 5), ['Tackle']);
    const context = { isRunning: () => running } as unknown as TurnEngineContext;
    const from = Date.now();
    const time = async (play: Promise<void>) => {
        let ended = -1;
        void play.then(() => void (ended = Date.now() - from));
        await vi.advanceTimersByTimeAsync(2000);
        return ended;
    };
    const swing = (pace?: number) => time(entity.executeAction({ type: 'attack', direction: 'right', pace }, context));
    return { entity, sprite, shadow, swing, time };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('EnemyEntity at a pace', () => {
    it('swings on both sprites at the pace, and stands again at the usual rate', async () => {
        const h = setup();
        const swing = h.swing(2);
        expect([h.sprite.anims.timeScale, h.shadow.anims.timeScale]).toEqual([2, 2]);
        expect(await swing).toBe(200);
        expect([h.sprite.anims.timeScale, h.shadow.anims.timeScale]).toEqual([1, 1]);
    });

    it('swings as it always did with no pace, and never cuts a swing under a running party\'s', async () => {
        const usual = setup();
        const swing = usual.swing();
        expect(usual.sprite.anims.timeScale).toBe(1);
        expect(await swing).toBe(400);
        expect(await setup().swing(10)).toBe(150);
        expect(await setup(true).swing(2)).toBe(150);
    });

    it('flashes with fewer blinks, never quicker ones', async () => {
        expect(hitBlinksAt(1)).toBe(HIT_BLINK_COUNT);
        expect(hitBlinksAt(2)).toBeLessThan(HIT_BLINK_COUNT);
        expect(hitBlinksAt(100)).toBe(1);
        const usual = setup();
        expect(await usual.time(usual.entity.playDamageFlash())).toBe((2 * HIT_BLINK_COUNT - 1) * HIT_BLINK_INTERVAL_MS);
        const quick = setup();
        expect(await quick.time(quick.entity.playDamageFlash(2))).toBe((2 * hitBlinksAt(2) - 1) * HIT_BLINK_INTERVAL_MS);
        expect(quick.sprite.setAlpha).toHaveBeenLastCalledWith(1);
    });
});
