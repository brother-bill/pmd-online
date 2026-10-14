import { describe, expect, it, vi } from 'vitest';
import { playTutorialThanks, tutorialThanksAnimations, tutorialThanksSpec } from './tutorial-thanks-cutscene';
import { tutorialCast, TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { StoryScript } from '../../../shared/lib/story/story-script';
import type { RewardSceneContext } from '../../../shared/lib/story/reward-scene';
import type { CutsceneStage, StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';

function harness(reducedMotion = false) {
    let active = true;
    const actors = Array.from({ length: 2 }, () => ({
        sprite: { x: 0, y: 0 }, position: { x: 0, y: 0 },
        setAlpha: vi.fn(), fadeTo: vi.fn(async () => undefined),
        walkTo: vi.fn(async () => undefined), faceToward: vi.fn(),
    }));
    let nextActor = 0;
    const spawn = vi.fn<CutsceneStage['spawn']>(async () => actors[nextActor++] as unknown as StageActor);
    const stage = { spawn, remove: vi.fn() };
    const director = { emote: vi.fn(async () => undefined), sparkle: vi.fn(async () => undefined), flashWhite: vi.fn(async () => undefined) };
    const script = new StoryScript({ instant: key => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Partner' },
    });
    const say = vi.fn<RewardSceneContext['say']>(async () => ({}));
    const ctx: RewardSceneContext = {
        script, say, hold: work => work(),
        speaker: species => ({ species, dexNo: tutorialCast().parent.dexNo, name: species }),
        itemName: id => id, reducedMotion, chime: vi.fn(),
        staging: { stage: stage as unknown as CutsceneStage, director: director as unknown as CutsceneDirector, playerSprite: { x: 200, y: 100 } },
    };
    return { ctx, actors, stage, director, say, active: () => active, depart: () => { active = false; } };
}

describe('tutorial thank-you', () => {
    it('stages both speakers at the live player, then hands out the original paid rewards', async () => {
        const h = harness();
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(true);
        expect(h.stage.spawn.mock.calls).toEqual([
            [tutorialCast().parent.species, { x: 183, y: 196 }, expect.any(Object)],
            [tutorialCast().child.species, { x: 217, y: 196 }, expect.any(Object)],
        ]);
        const opening = h.say.mock.calls[0][0];
        expect(opening.map(line => typeof line === 'string' ? line : line.text)).toEqual([
            TUTORIAL_LINES.return.parentReunion, TUTORIAL_LINES.return.parentRelief,
            TUTORIAL_LINES.return.parentThanks, TUTORIAL_LINES.return.childApology, TUTORIAL_LINES.return.childThanks,
        ]);
        expect(h.say).toHaveBeenCalledTimes(6);
        expect(tutorialThanksSpec().rewards).toEqual([
            { kind: 'money', amount: TUTORIAL_REWARD.money }, { kind: 'rp', amount: TUTORIAL_REWARD.rp },
            ...TUTORIAL_REWARD.materials.map(m => ({ kind: 'item', itemId: m.itemId, count: m.qty })),
        ]);
        expect(tutorialThanksSpec().grant).toBeUndefined();
        expect(h.ctx.chime).toHaveBeenNthCalledWith(5, true);
        expect(h.stage.remove).toHaveBeenCalledTimes(2);
        expect(h.stage.remove).toHaveBeenNthCalledWith(1, h.actors[0]);
        expect(h.stage.remove).toHaveBeenNthCalledWith(2, h.actors[1]);
        expect(tutorialThanksAnimations()[0].species).toBe(tutorialCast().parent.species);
    });

    it('uses reduced motion without dropping either thanker or the final jingle', async () => {
        const h = harness(true);
        await playTutorialThanks(h.ctx, h.active);
        expect(h.stage.spawn).toHaveBeenCalledTimes(2);
        expect(h.actors[0].walkTo).not.toHaveBeenCalled();
        expect(h.director.flashWhite).not.toHaveBeenCalled();
        expect(h.ctx.chime).toHaveBeenLastCalledWith(true);
    });

    it('stops after interrupted dialogue without chiming or opening a replacement handout', async () => {
        const h = harness();
        h.say.mockImplementationOnce(async () => { h.depart(); return {}; });
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.say).toHaveBeenCalledOnce();
        expect(h.ctx.chime).not.toHaveBeenCalled();
    });

    it('removes a late actor from its captured stage and never walks it on a new visit', async () => {
        const h = harness();
        h.stage.spawn.mockImplementationOnce(async () => { h.depart(); return h.actors[0] as unknown as StageActor; });
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.stage.remove).toHaveBeenCalledWith(h.actors[0]);
        expect(h.actors[0].walkTo).not.toHaveBeenCalled();
        expect(h.say).not.toHaveBeenCalled();
    });

    it('propagates a failed handout so the hub can retry without recording completion', async () => {
        const h = harness();
        h.say.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('dialog failed'));
        await expect(playTutorialThanks(h.ctx, h.active)).rejects.toThrow('dialog failed');
        expect(h.ctx.chime).not.toHaveBeenCalled();
    });
});
