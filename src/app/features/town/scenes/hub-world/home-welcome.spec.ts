import { SceneLoadCancelled } from '../../../../shared/lib/dungeon/scene-load-visit';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { StoryScript } from '../../../../shared/lib/story/story-script';

function setup(beats = ['square.plot']) {
    const markBeat = vi.fn(async () => undefined);
    const script = new StoryScript({ instant: key => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Squirtle', dexNo: 7, name: 'Partner' },
    });
    let operation = 0;
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        stagingGeneration: 1,
        interactionDb: fakeDatabaseService().service,
        interactionAuth: { accountVersion: 0, isSignedIn: () => false },
        // This suite exercises the ordinary owner welcome, with no skip intent.
        save: { getStoryFlag: vi.fn(async () => false) },
        home3d: { isOpen: () => false }, home3dWalk: { isOpen: () => false }, roomScene: false,
        visits: { operation: () => operation, readOnly: () => false },
        storyState: { hasBeat: async (id: string) => beats.includes(id), markBeat },
        buildStoryScript: vi.fn(async () => script),
        scene: { isActive: () => true },
        homeDeeds: { healGrantedPlot: vi.fn(async () => false) },
        exitRects: new Map([['hub', { x: 180, y: 30, w: 20, h: 40 }]]),
        player: { sprite: { x: 20, y: 40 } },
        sceneStage: { spawn: vi.fn(async () => null) },
        sceneDirector: {},
        sayStory: vi.fn(async () => ({})),
        runStoryScene: vi.fn(async (_script: StoryScript, _portraits: number[], play: () => Promise<void>) => play()),
    });
    // The stage that asked: generation 1, reset under visit operation 0.
    const play = () => (PlotScene.prototype as unknown as {
        maybeWelcomeHome(stage: { generation: number; owner: number }): Promise<void>;
    }).maybeWelcomeHome.call(scene, { generation: 1, owner: 0 });
    return { scene, play, markBeat, beginVisit: () => { operation++; } };
}

describe('PlotScene welcome persistence', () => {
    it('records the home arrival only after all dialogue completes', async () => {
        const { scene, play, markBeat } = setup();
        await play();
        expect(scene.buildStoryScript).toHaveBeenCalledWith('original');
        expect(scene.sayStory).toHaveBeenCalledTimes(2);
        expect(markBeat).toHaveBeenCalledWith('home.arrival', expect.any(Function));
        expect(markBeat.mock.invocationCallOrder[0]).toBeGreaterThan(scene.sayStory.mock.invocationCallOrder[1]);
    });

    it.each([{ beats: [] }, { beats: ['square.plot', 'home.arrival'] }])('waits for the grant and never replays a seen welcome: $beats', async ({ beats }) => {
        const { scene, play, markBeat } = setup(beats);
        await play();
        expect(scene.runStoryScene).not.toHaveBeenCalled();
        expect(markBeat).not.toHaveBeenCalled();
    });

    it('does not stamp a welcome after the same scene restarts during dialogue', async () => {
        const { scene, play, markBeat } = setup();
        scene.sayStory.mockImplementationOnce(async () => {
            scene.stagingGeneration += 1;
            return {};
        });
        await expect(play()).rejects.toBeInstanceOf(SceneLoadCancelled);
        expect(markBeat).not.toHaveBeenCalled();
    });

    it('does not stamp a welcome after a visit begins during dialogue', async () => {
        const { scene, play, markBeat, beginVisit } = setup();
        scene.sayStory.mockImplementationOnce(async () => {
            beginVisit();
            return {};
        });
        await expect(play()).rejects.toBeInstanceOf(SceneLoadCancelled);
        expect(markBeat).not.toHaveBeenCalled();
    });

    it('leaves an interrupted dialogue unrecorded so the next entry can retry', async () => {
        const { scene, play, markBeat } = setup();
        scene.sayStory.mockRejectedValueOnce(new Error('interrupted'));
        await expect(play()).rejects.toThrow('interrupted');
        expect(markBeat).not.toHaveBeenCalled();
    });
});
