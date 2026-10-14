import { tutorialCast, TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { playRewardScene, rewardSceneAnimations } from '../../../shared/lib/story/reward-scene';
import type { RewardSceneContext, RewardSceneSpec } from '../../../shared/lib/story/reward-scene';
import type { StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';

export function tutorialThanksSpec(): RewardSceneSpec {
    const { parent, child } = tutorialCast();
    const lines = TUTORIAL_LINES.return;
    return {
        thankers: [
            { species: parent.species, lines: [
                { key: lines.parentReunion }, { key: lines.parentRelief }, { key: lines.parentThanks },
            ] },
            { species: child.species, lines: [
                { key: lines.childApology }, { key: lines.childThanks },
            ] },
        ],
        rewards: [
            { kind: 'money', amount: TUTORIAL_REWARD.money },
            { kind: 'rp', amount: TUTORIAL_REWARD.rp },
            ...TUTORIAL_REWARD.materials.map(material => ({
                kind: 'item' as const, itemId: material.itemId, count: material.qty,
            })),
        ],
    };
}

export const tutorialThanksAnimations = () => rewardSceneAnimations(tutorialThanksSpec());

class DepartedTutorialVisit extends Error {}

/** Use the owning hub's captured stage; never fall back to a replacement scene. */
export async function playTutorialThanks(ctx: RewardSceneContext, isActive: () => boolean): Promise<boolean> {
    const check = () => { if (!isActive()) throw new DepartedTutorialVisit(); };
    // The canonical sequence awaits walks, emotes and dialogue. Check every
    // subsequent effect, including actor verbs, before it can resume on a
    // departed visit. Methods stay bound to their original Phaser objects.
    const guard = <T extends object>(target: T): T => new Proxy(target, {
        get(object, key, receiver) {
            const value: unknown = Reflect.get(object, key, receiver);
            if (typeof value !== 'function') return value;
            return (...args: unknown[]) => {
                check();
                return Reflect.apply(value, object, args) as unknown;
            };
        },
    });
    try {
        check();
        if (!ctx.staging) throw new Error('Tutorial thanks requires its hub stage');
        const staging = ctx.staging;
        const stage = guard(staging.stage);
        const originalActors = new WeakMap<StageActor, StageActor>();
        const guardedStage = new Proxy(stage, {
            get(object, key, receiver) {
                if (key === 'remove') return (actor: StageActor) => {
                    check();
                    staging.stage.remove(originalActors.get(actor) ?? actor);
                };
                if (key !== 'spawn') return Reflect.get(object, key, receiver) as unknown;
                return async (...args: Parameters<typeof stage.spawn>) => {
                    check();
                    const actor = await staging.stage.spawn(...args);
                    if (!isActive()) {
                        if (actor) staging.stage.remove(actor);
                        check();
                    }
                    if (!actor) return null;
                    const guardedActor = guard(actor);
                    originalActors.set(guardedActor, actor);
                    return guardedActor;
                };
            },
        });
        await playRewardScene({
            ...ctx,
            staging: { ...staging, stage: guardedStage, director: guard(staging.director) },
            say: async lines => { check(); const result = await ctx.say(lines); check(); return result; },
            hold: work => { check(); return ctx.hold(work); },
            chime: last => { check(); ctx.chime(last); },
        }, tutorialThanksSpec());
        check();
        return true;
    } catch (error) {
        if (error instanceof DepartedTutorialVisit) return false;
        throw error;
    }
}
