import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenSetup } from '../../../../shared/lib/kitchen/kitchen-machine';
import { RestaurantScene } from '../restaurant.scene';

/**
 * `__pmdTestApi.restaurantTutorialSeconds` (the café e2e's shorter shift):
 * the same `tutorialSetup` Spinda offers, with only its length changed, and
 * only for the visit it was asked in. Driven on a prototype stand-in, as a
 * real scene needs a game.
 */
function makeScene() {
    const started: KitchenSetup[] = [];
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        records: { load: async () => ({ tutorialDone: false }), record: () => ({ tutorialDone: false }) },
        scene: { isActive: () => true },
        sayStory: async () => ({}),
        storyText: (key: string) => key,
        dialogService: { confirm: async () => true },
        quickStartSetup: () => ({ seed: 7, chefs: [{ peer: 'me', species: '0004' }], species: ['Pikachu'] }),
        startService: vi.fn(async (setup: KitchenSetup) => void started.push(setup)),
    }) as RestaurantScene;
    const offer = () => (scene as unknown as { offerTutorialFirst(): Promise<boolean> }).offerTutorialFirst();
    return { scene, started, offer };
}

describe('RestaurantScene tutorial length for the e2e', () => {
    it('offers the shipped one-minute shift when nothing shortened it', async () => {
        const { started, offer } = makeScene();
        await offer();
        expect(started[0].serviceSeconds).toBe(BALANCE.restaurant.tutorial.seconds);
    });

    it('offers the shortened shift, changing nothing else about it', async () => {
        const plain = makeScene();
        await plain.offer();
        const { scene, started, offer } = makeScene();
        expect(scene.debugTutorialLength(40)).toBe(true);
        await offer();
        expect(started[0]).toEqual({ ...plain.started[0], serviceSeconds: 40 });
    });

    it('refuses a length that is not a positive number', () => {
        const { scene } = makeScene();
        expect(scene.debugTutorialLength(0)).toBe(false);
        expect(scene.debugTutorialLength(Number.NaN)).toBe(false);
    });
});
