import { describe, expect, it } from 'vitest';
import { DistrictScene } from './district.scene';

/**
 * `DistrictScene.waitForPlayerInitialization` after the walker's `ready`
 * settles with no sprite. `HubWorldPlayer.ready` resolves that way only when
 * its scene shut down during the load (a retirement). A restart while the
 * walker loads (a reset's `rebuildDebugScene`, the plot's
 * `restageForTerrain`) does exactly that, and leaves the scene ACTIVE for
 * the new visit. So the old visit's own `alive` is what says whether the
 * missing sprite is a failure. Asked of `scene.isActive()` alone, the old
 * visit threw "PlotScene player sprite failed to initialize", which failed
 * the new visit's curtain and rejected the e2e reset waiting on the visit
 * (operator 2026-11-29).
 */
function sceneWithRetiredWalker(): DistrictScene {
    return Object.assign(Object.create(DistrictScene.prototype) as DistrictScene, {
        descriptor: { key: 'PlotScene' },
        // The newer visit owns the scene: it is active.
        scene: { isActive: () => true },
        player: { ready: Promise.resolve(), sprite: undefined },
    });
}

function wait(scene: DistrictScene, alive: () => boolean): Promise<void> {
    const method = Reflect.get(scene, 'waitForPlayerInitialization') as (alive: () => boolean) => Promise<void>;
    return Reflect.apply(method, scene, [alive]);
}

describe('DistrictScene walker retirement', () => {
    it('ends a superseded visit quietly when its walker retired, though the scene is active again', async () => {
        await expect(wait(sceneWithRetiredWalker(), () => false)).resolves.toBeUndefined();
    });

    it('still fails a live visit whose walker built no sprite', async () => {
        await expect(wait(sceneWithRetiredWalker(), () => true)).rejects.toThrow('PlotScene player sprite failed to initialize');
    });
});
