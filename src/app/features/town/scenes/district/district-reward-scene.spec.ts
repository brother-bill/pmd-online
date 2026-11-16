import { describe, expect, it, vi } from 'vitest';

import { GuildGroundsScene } from './guild-grounds.scene';
import { isRewardSceneHost } from '../../../../core/services/story/reward-scene.service';
import type { RewardSceneStaging } from '../../../../shared/lib/story/reward-scene';

/**
 * Every district hosts the reward scene (owner brief 2026-10-13) through the
 * same `runStoryScene` every story beat uses — input lock, portraits, the
 * party's `inCutscene` bit, the camera — and declines while another scene
 * holds the stage, so the service falls back to the story box.
 *
 * Driven over a hand-built stand-in, as `district-story-moments.spec.ts`
 * does: a real district needs a Phaser game.
 */

function standIn(state: { active?: boolean; cutscene?: boolean; player?: boolean } = {}) {
    const sprite = { x: 10, y: 20, displayHeight: 32 };
    const stage = { tag: 'stage' };
    const director = { tag: 'director' };
    const scene = Object.assign(Object.create(GuildGroundsScene.prototype), {
        scene: { isActive: () => state.active ?? true },
        cutsceneActive: state.cutscene ?? false,
        player: state.player === false ? undefined : { sprite },
        sceneStage: undefined as unknown,
        sceneDirector: undefined as unknown,
        runStoryScene: vi.fn(async function (
            this: { sceneStage: unknown; sceneDirector: unknown },
            _script: unknown,
            _dexNos: number[],
            body: () => Promise<unknown>,
        ) {
            // The real helper builds the stage and director before the body
            this.sceneStage = stage;
            this.sceneDirector = director;
            return body();
        }),
    }) as GuildGroundsScene;
    return { scene, sprite, stage, director };
}

describe('DistrictScene as a reward-scene host', () => {
    it('is one', () => {
        expect(isRewardSceneHost(standIn().scene)).toBe(true);
    });

    it('stages it through runStoryScene, handing the play its stage, director and player', async () => {
        const { scene, sprite, stage, director } = standIn();
        const script = { cast: {} } as never;
        const animations = [{ species: 'Whismur', animations: ['Idle', 'Walk'] }];
        let got: RewardSceneStaging | undefined;

        const result = await scene.stageRewardScene(script, [293], animations, async staging => {
            got = staging;
            return 'played';
        });

        expect(result).toBe('played');
        expect(got).toEqual({ stage, director, playerSprite: sprite });
        const run = (scene as unknown as { runStoryScene: ReturnType<typeof vi.fn> }).runStoryScene;
        expect(run).toHaveBeenCalledWith(script, [293], expect.any(Function), animations);
    });

    it.each([
        ['another scene is playing', { cutscene: true }],
        ['the district is not live', { active: false }],
        ['there is nobody to thank yet', { player: false }],
    ])('declines when %s', (_why, state) => {
        const { scene } = standIn(state);
        expect(scene.stageRewardScene({} as never, [], [], async () => 'played')).toBeNull();
    });
});
