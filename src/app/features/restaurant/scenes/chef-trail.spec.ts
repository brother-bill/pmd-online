import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { RestaurantScene } from './restaurant.scene';

/**
 * `__pmdTestApi.restaurantChefTrail` (the café e2e's pace reading): the local
 * chef on every tick the machine applies, where a frame reading the state
 * sees only the last of the ticks it applied. On a prototype stand-in.
 */
type Applied = (state: unknown) => void;

function makeScene() {
    const hooks = new Set<Applied>();
    const kitchenSession = {
        me: 1,
        onEveryApplied: (hook: Applied) => {
            hooks.add(hook);
            return () => hooks.delete(hook);
        },
    };
    const scene = Object.assign(Object.create(RestaurantScene.prototype), { kitchen: {}, kitchenSession }) as RestaurantScene;
    const tick = (n: number, x: number, run: 0 | 1 = 0) => {
        for (const hook of hooks) hook({ tick: n, chefs: [{ x: -1, move: 0, run: 0 }, { x, move: 3, run }] });
    };
    return { scene, hooks, tick };
}

describe('RestaurantScene chef trail', () => {
    it('keeps every applied tick of the local chef, two in one frame included', () => {
        const { scene, tick } = makeScene();
        const trail = scene.debugRestaurantChefTrail(true);
        tick(384, 1382);
        tick(385, 1510);
        tick(386, 1702, 1);
        expect(trail).toEqual([
            { tick: 384, x: 1382, move: 3, run: false },
            { tick: 385, x: 1510, move: 3, run: false },
            { tick: 386, x: 1702, move: 3, run: true },
        ]);
    });

    it('stops when told, and starts a second recording afresh', () => {
        const { scene, hooks, tick } = makeScene();
        const first = scene.debugRestaurantChefTrail(true);
        const second = scene.debugRestaurantChefTrail(true);
        tick(1, 10);
        expect(first).toEqual([]);
        expect(second).toHaveLength(1);
        expect(scene.debugRestaurantChefTrail(false)).toBeNull();
        expect(hooks.size).toBe(0);
    });

    it('is null with no service on screen', () => {
        const { scene, hooks } = makeScene();
        (scene as unknown as { kitchen: undefined }).kitchen = undefined;
        expect(scene.debugRestaurantChefTrail(true)).toBeNull();
        expect(hooks.size).toBe(0);
    });
});
