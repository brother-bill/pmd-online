import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { describe, expect, it, vi } from 'vitest';
import { MainMenuScene } from '../../../../shell/scenes/main-menu/main-menu.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { HubWorldScene } from './hub-world.scene';
import { HUB_DESCRIPTOR } from './square-stations';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictMapData } from '../../../../core/scenes/district-kit/district-map';

describe('home start and square arrival', () => {
    it.each([true, false])('cold Play routes home=%s and registers the square', async atHome => {
        const add = vi.fn(async (key: string) => key);
        const transition = vi.fn();
        const scene = Object.assign(Object.create(MainMenuScene.prototype), {
            events: new TestEventEmitter(), scene: { isActive: () => true },
            recoveryDb: fakeDatabaseService().service,
            recoveryAuth: { accountVersion: 0, isSignedIn: () => false },
            menuController: { setBusy: vi.fn() }, trans: { instant: (key: string) => key },
            cloudSave: { readyForPlay: async () => 'guest', playMayWait: () => false },
            skipRecovery: { recoverPending: vi.fn(async () => true) },
            saveService: { isQuizCompleted: async () => true, onboardingOwed: async () => null },
            storyState: { hasBeat: async () => true },
            homeArrival: { coldStartAtHome: async () => atHome },
            ensureScene: add,
            transitionToKey: transition,
        });
        await (MainMenuScene.prototype as unknown as { changeScene(): Promise<void> }).changeScene.call(scene);
        expect(add.mock.calls[0][0]).toBe(Scenes.HubWorld);
        expect(transition).toHaveBeenCalledWith(atHome ? Scenes.Plot : Scenes.HubWorld, atHome ? {} : { from: 'plaza' });
    });

    it('plaza requests use spawnDefault, while walking east uses the west-road arrival', () => {
        const west = { x: 20, y: 306 };
        const data = { anchors: new Map([['spawn', { x: 1, y: 2 }], ['spawn-west', west]]) } as unknown as DistrictMapData;
        expect(arrivalPoint(HUB_DESCRIPTOR, data, 'plaza').spawn).toEqual(HUB_DESCRIPTOR.spawnDefault);
        expect(arrivalPoint(HUB_DESCRIPTOR, data, 'plot').spawn).toEqual(west);
    });

    it.each([true, false])('the west road retains the legacy closed line when granted=%s', remembered => {
        const sayStory = vi.fn();
        const scene = {
            hubMenu: { open: () => false },
            roads: new Map([['plot', { remembered, closedShown: false, road: { closedLineKey: 'story.home.closed.1' } }]]),
            storyText: (key: string) => key,
            sayStory,
        };
        const canDepart = (HubWorldScene.prototype as unknown as { canDepart(name: string): boolean }).canDepart;
        expect(canDepart.call(scene, 'plot')).toBe(remembered);
        expect(sayStory).toHaveBeenCalledTimes(remembered ? 0 : 1);
    });
});
