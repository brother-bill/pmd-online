import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { BALANCE } from '../../../shared/config/balance.config';
import { DEFAULT_BLUEPRINT_ID } from '../../../shared/config/restaurant/blueprints';
import type { KitchenSetup } from '../../../shared/lib/kitchen/kitchen-machine';
import { KitchenLink } from './kitchen-link';
import { RestaurantScene } from './restaurant.scene';
import type { RestaurantSceneData } from './restaurant.scene';
import { paletteFor } from './restaurant-map';

/**
 * A service runs in the room on screen, or the room is rebuilt for it first
 * (owner playtest 2026-11-13). Spinda's tutorial shift, the first shift
 * every player works, used to run the Diner's machine under the default
 * Open Kitchen's art and colliders, so the chef stopped at counters nobody
 * could see and walked through the pass that was drawn. It runs in the
 * Open Kitchen now, the room the player walked into (owner, 2026-11-14),
 * and the scene's one gate (`startService`) rebuilds the room for any
 * setup on another layout. `room-art.spec.ts` replays the old room pair.
 * Driven on a prototype stand-in, as a real scene needs a game.
 */
function makeScene(blueprintId: string) {
    const restarts: RestaurantSceneData[] = [];
    const entered: string[] = [];
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        blueprintId,
        palette: paletteFor('tiny-woods'),
        player: { sprite: {} },
        kitchen: undefined,
        joiningRun: undefined,
        session: { selfId: 'me' },
        kitchenSession: {},
        debugTutorialSeconds: undefined,
        records: { load: async () => ({ tutorialDone: false }), record: () => ({ tutorialDone: false }) },
        scene: { isActive: () => true },
        sayStory: async () => ({}),
        storyText: (key: string) => key,
        dialogService: { confirm: async () => true },
        quickStartSetup: () => ({ seed: 7, blueprintId, chefs: [{ peer: 'me', species: '0004' }], species: ['Pikachu'] }),
        restartVisit: vi.fn((data: RestaurantSceneData) => void restarts.push(data)),
        enterService: vi.fn(async (_kitchen: unknown, _key: string, tutorial: boolean) => void entered.push(tutorial ? 'tutorial' : 'service')),
    }) as RestaurantScene;
    return { scene, restarts, entered };
}

describe('RestaurantScene runs a service only in the room on screen', () => {
    it('starts Spinda’s shift in the room the player walked into, with no room change', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene(DEFAULT_BLUEPRINT_ID);
        expect(BALANCE.restaurant.tutorial.blueprintId).toBe(DEFAULT_BLUEPRINT_ID);
        await (scene as unknown as { offerTutorialFirst(): Promise<boolean> }).offerTutorialFirst();
        expect(restarts).toEqual([]);
        expect(entered).toEqual(['tutorial']);
        vi.restoreAllMocks();
    });

    it('rebuilds the room into a setup’s own layout before it starts, the tutorial flag and all', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene(DEFAULT_BLUEPRINT_ID);
        const setup: KitchenSetup = { seed: 1, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0004' }] };
        await scene.startService(setup, { tutorial: true });
        expect(entered).toEqual([]);
        expect(KitchenLink.start).not.toHaveBeenCalled();
        expect(restarts).toEqual([{ blueprintId: 'diner', paletteDungeon: 'tiny-woods', pendingStart: setup, pendingTutorial: true }]);

        const rebuilt = makeScene('diner');
        (rebuilt.scene as unknown as { onInit(data: object): void }).onInit(restarts[0]);
        const internals = rebuilt.scene as unknown as { pendingStart?: KitchenSetup; pendingTutorial: boolean };
        expect(internals.pendingStart).toEqual(setup);
        expect(internals.pendingTutorial).toBe(true);
        await rebuilt.scene.startService(internals.pendingStart!, { tutorial: internals.pendingTutorial });
        expect(rebuilt.restarts).toEqual([]);
        expect(rebuilt.entered).toEqual(['tutorial']);
        vi.restoreAllMocks();
    });

    it('starts a service on the room’s own layout in place', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene('terrace');
        await scene.startService({ seed: 1, blueprintId: 'terrace', menu: ['steak'], chefs: [{ peer: 'me', species: '0004' }] });
        expect(restarts).toEqual([]);
        expect(entered).toEqual(['service']);
        vi.restoreAllMocks();
    });
});
