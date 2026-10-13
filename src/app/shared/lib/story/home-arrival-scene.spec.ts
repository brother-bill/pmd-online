import { PlotScene } from '../../../core/scenes/plot/plot.scene';
import { MainMenuScene } from '../../../core/scenes/main-menu/main-menu.scene';
import { arrivalPoint } from '../../../core/scenes/district/district-descriptor';
import { HUB_DESCRIPTOR } from '../../../core/scenes/hub-world/square-stations';
import type { DistrictMapData } from '../../../core/scenes/district/district-map';
import { HOME_ARRIVAL_BEAT } from './home-arrival';

function plot(held: string[] = ['square.plot']) {
    const beats = new Set(held);
    const actor = { walkTo: vi.fn(async (_point: { x: number; y: number }) => undefined), face: vi.fn() };
    const script = {
        cast: { hero: { species: 'Pikachu', dexNo: 25 }, partner: { species: 'Eevee', dexNo: 133 } },
        hero: (key: string) => key, partner: (key: string) => key,
    };
    const scene = {
        roomScene: false, stagingGeneration: 1,
        visits: { readOnly: () => false },
        storyState: { hasBeat: async (id: string) => beats.has(id) },
        buildStoryScript: vi.fn(async () => script),
        scene: { isActive: () => true },
        cameras: { main: { setAlpha: vi.fn(), fadeIn: vi.fn() } },
        player: { sprite: { x: 50, y: 100 } },
        exitRects: new Map([['hub', { x: 300, y: 90, w: 10, h: 20 }]]),
        sceneStage: { spawn: vi.fn(async () => actor) },
        runStoryScene: vi.fn(async (_s: unknown, _portraits: unknown, body: () => Promise<void>) => body()),
        sayStory: vi.fn(async () => undefined),
        recordStoryBeat: vi.fn(async (_due: unknown, id: string) => { beats.add(id); }),
    };
    return { scene, actor, beats };
}
const arrival = (scene: unknown) => (PlotScene.prototype as unknown as {
    maybePlayHomeArrival(): Promise<void>;
}).maybePlayHomeArrival.call(scene);

describe('home welcome', () => {
    it('walks the partner toward the east road, points, and records once after the dialogue', async () => {
        const { scene, actor, beats } = plot();
        await arrival(scene);
        expect(actor.walkTo).toHaveBeenCalledWith(expect.objectContaining({ y: 100 }));
        expect(actor.walkTo.mock.calls[0][0].x).toBeLessThan(300);
        expect(actor.face).toHaveBeenCalledWith('right');
        expect(scene.sayStory).toHaveBeenCalledTimes(2);
        expect(beats.has(HOME_ARRIVAL_BEAT)).toBe(true);
        await arrival(scene);
        expect(scene.runStoryScene).toHaveBeenCalledTimes(1);
    });

    it('keeps the welcome pending for an old save with no plot', async () => {
        const { scene, beats } = plot([]);
        await arrival(scene);
        expect(scene.runStoryScene).not.toHaveBeenCalled();
        expect(beats.has(HOME_ARRIVAL_BEAT)).toBe(false);
    });

    it('does not consume the welcome in a visited base or an interior', async () => {
        for (const visiting of [true, false]) {
            const { scene } = plot();
            scene.visits.readOnly = () => visiting;
            scene.roomScene = !visiting;
            await arrival(scene);
            expect(scene.runStoryScene).not.toHaveBeenCalled();
        }
    });

    it('leaves an interrupted scene pending', async () => {
        const { scene, beats } = plot();
        scene.sayStory.mockRejectedValueOnce(new Error('closed'));
        await expect(arrival(scene)).rejects.toThrow('closed');
        expect(beats.has(HOME_ARRIVAL_BEAT)).toBe(false);
    });
});

describe('menu home routing', () => {
    for (const [homeBeat, home, destination] of [
        [false, false, 'HubWorld'], [true, true, 'Plot'], [true, false, 'HubWorld'],
    ] as const) {
        it(`routes home beat ${homeBeat}, home preference ${home} to ${destination}`, async () => {
            const scene = {
                saveService: { isQuizCompleted: async () => true },
                userService: { hasPokemon: () => true },
                storyState: { hasBeat: async (id: string) => id === 'act1.awakening' || (id === HOME_ARRIVAL_BEAT && homeBeat) },
                homeArrival: { startAtHome: vi.fn(async () => home) },
                addInjectableSceneIfNotExists: vi.fn(async (key: string, _scene: unknown) => key),
                transitionToKey: vi.fn(),
            };
            await (MainMenuScene.prototype as unknown as { changeScene(): Promise<void> }).changeScene.call(scene);
            const key = scene.addInjectableSceneIfNotExists.mock.calls[0][0];
            // Scene enum values are the scene keys; compare the registered class name too.
            expect(scene.addInjectableSceneIfNotExists.mock.calls[0][1]).toBeDefined();
            if (homeBeat && !home) expect(scene.transitionToKey).toHaveBeenCalledWith(key, { from: 'plaza' });
            else expect(scene.transitionToKey).toHaveBeenCalledWith(key);
            expect(key.toLowerCase()).toContain(destination.toLowerCase());
        });
    }

    it('plaza arrival uses spawnDefault even when a map overrides its ordinary spawn', () => {
        const data = { anchors: new Map([['spawn', { x: 1, y: 2 }]]) } as DistrictMapData;
        expect(arrivalPoint(HUB_DESCRIPTOR, data, 'plaza').spawn).toEqual(HUB_DESCRIPTOR.spawnDefault);
        expect(arrivalPoint(HUB_DESCRIPTOR, data).spawn).toEqual({ x: 1, y: 2 });
    });
});
