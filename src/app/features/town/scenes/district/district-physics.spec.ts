import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { stepDistrictPhysics, installDistrictPhysics } from './district-physics';
import { BALANCE } from '../../../../shared/config/balance.config';

/** Models Arcade's discrete collision and its once-per-frame sprite sync. */
function worldAt(x = 0, wall = Infinity) {
    let spriteX = x;
    let bodyX = x;
    let before = x;
    const advance = (seconds: number) => {
        bodyX += 240 * seconds;
        // A 4px wall + 16px walker can only separate if this step lands in it.
        if (bodyX > wall && bodyX < wall + 20) bodyX = wall;
    };
    const world = {
        isPaused: false,
        update: vi.fn((_time: number, ms: number) => {
            bodyX = spriteX;
            before = spriteX;
            advance(ms / 1000);
        }),
        step: vi.fn(advance),
    };
    return {
        world: world as unknown as Phaser.Physics.Arcade.World,
        publish: () => (spriteX += bodyX - before),
    };
}

describe('district variable substeps', () => {
    it.each([1000 / 144, 1000 / 60, 33, 148, 317])('covers the full %sms frame', ms => {
        const model = worldAt();
        stepDistrictPhysics(model.world, 0, ms);
        expect(model.publish()).toBeCloseTo(240 * ms / 1000, 10);
        expect(model.world.update).toHaveBeenCalledTimes(1);
    });

    it('stops at a thin wall instead of snapping through it on a long frame', () => {
        const model = worldAt(0, 8);
        stepDistrictPhysics(model.world, 0, 317);
        expect(model.publish()).toBe(8);
        for (const [seconds] of vi.mocked(model.world.step).mock.calls) {
            expect(seconds).toBeLessThanOrEqual(BALANCE.districtPhysicsMaxStepMs / 1000);
        }
    });

    it('does not advance paused physics or continue after a collision pauses it', () => {
        const model = worldAt();
        model.world.isPaused = true;
        stepDistrictPhysics(model.world, 0, 317);
        expect(model.world.update).not.toHaveBeenCalled();
        model.world.isPaused = false;
        vi.mocked(model.world.update).mockImplementation(() => { model.world.isPaused = true; });
        stepDistrictPhysics(model.world, 0, 317);
        expect(model.world.step).not.toHaveBeenCalled();
    });

    it('removes the per-visit listener on shutdown', () => {
        const events = new Map<string, (...args: number[]) => void>();
        const scene = {
            physics: { disableUpdate: vi.fn(), world: { fixedStep: true } },
            events: {
                on: (name: string, fn: (...args: number[]) => void) => events.set(name, fn),
                once: (name: string, fn: () => void) => events.set(name, fn),
                off: (name: string) => events.delete(name),
            },
        };
        installDistrictPhysics(scene as unknown as Phaser.Scene);
        expect(scene.physics.disableUpdate).toHaveBeenCalledOnce();
        expect(scene.physics.world.fixedStep).toBe(false);
        events.get('shutdown')!();
        expect(events.has('update')).toBe(false);
    });
});
