import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Consume the whole frame without stepping through thin walls. Only the first
 * step synchronizes bodies from sprites; Arcade's postupdate then publishes
 * the TOTAL displacement once, before the camera follows it.
 *
 * Switching to fixedStep on slow frames reintroduces accumulator jitter.
 * Calling world.update repeatedly instead loses all but the last substep:
 * Body.preUpdate resets prevFrame from the still-unpublished sprite each time.
 */
export function stepDistrictPhysics(
    world: Phaser.Physics.Arcade.World,
    time: number,
    delta: number,
): void {
    if (world.isPaused) return;
    const steps = Math.max(1, Math.ceil(delta / BALANCE.districtPhysicsMaxStepMs));
    const stepMs = delta / steps;
    world.update(time, stepMs);
    for (let i = 1; i < steps && !world.isPaused; i++) world.step(stepMs / 1000);
}

/** Install once per district visit, before the walker registers its update. */
export function installDistrictPhysics(scene: Phaser.Scene): void {
    scene.physics.disableUpdate();
    scene.physics.world.fixedStep = false;
    const update = (time: number, delta: number) =>
        stepDistrictPhysics(scene.physics.world, time, delta);
    scene.events.on('update', update);
    scene.events.once('shutdown', () => scene.events.off('update', update));
}
