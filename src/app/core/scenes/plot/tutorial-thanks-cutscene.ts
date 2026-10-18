import { tutorialCast, TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { playHandout } from '../../../shared/lib/story/reward-scene';
import type { RewardSceneContext, RewardSceneReward, RewardSceneStaging } from '../../../shared/lib/story/reward-scene';
import { spriteVariantFor } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { CutsceneAnimationDecl, CutsceneStage, StageActor, StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';

/**
 * The tutorial rescue's thank-you (owner playtest 2026-10-17): the parent and
 * the child the team just brought out of Tiny Woods, at the team's new home
 * on its first arrival — no longer in the square, where it played as two
 * strangers walking up to a player in a crowd.
 *
 * The beats, around the live hero, who arrives by the road on the camp's
 * east side (every camp's spawn is there):
 *
 * 1. the reunion: the parent is waiting in the camp, looking the other way;
 *    the child spots them and runs over, and the two have a moment of their
 *    own before anyone turns to the team,
 * 2. the thanks, to both of them, and the Partner's answer,
 * 3. the handout, through the reward scene's own `playHandout` (one reward
 *    per confirm, the ding, the jingle and the sparkle), paid by `pay` just
 *    before the first reward is offered — nothing is shown as handed over
 *    that was not paid,
 * 4. any rank the RP crossed, then goodbyes, and the family walks off down
 *    the road to town.
 *
 * The Partner stands where the home welcome (`playHomeArrival`) then picks
 * them up, so the two scenes run on as one arrival.
 */

/** The five paid rewards, in the order they are offered. */
export const TUTORIAL_THANKS_REWARDS: readonly RewardSceneReward[] = [
    { kind: 'money', amount: TUTORIAL_REWARD.money },
    { kind: 'rp', amount: TUTORIAL_REWARD.rp },
    ...TUTORIAL_REWARD.materials.map(material => ({
        kind: 'item' as const, itemId: material.itemId, count: material.qty,
    })),
];

/** Stage layout, in world px. */
const STAGING = {
    /** How far west of the hero the parent waits. */
    parentGap: 60,
    /** Parent and child side by side once reunited. */
    familyGap: 22,
    /** The child walked home with the team: just in front of them. */
    childLead: 20,
    /** How far below the team the family passes on its way to the road. */
    exitDrop: 22,
    walkPxPerSec: 64,
    runPxPerSec: 128,
    exitFadeMs: 900,
} as const;

export interface TutorialThanksStaging extends RewardSceneStaging {
    /** Where the Partner stands: the home welcome's own start. */
    partnerMark: StagePoint;
    /** The mouth of the road to town (the plot's `hub` exit). */
    road: StagePoint;
}

export interface TutorialThanksContext extends Omit<RewardSceneContext, 'staging'> {
    staging: TutorialThanksStaging;
    /**
     * Pay the reward (`TutorialRewardService.pay`). Resolves with the lines
     * to announce after the handout (a rank crossed), or null when the visit
     * left first — then nothing is offered.
     */
    pay(): Promise<(string | StoryLine)[] | null>;
}

/** Where everyone stands, around the live hero. */
export function tutorialThanksMarks(player: StagePoint, partnerMark: StagePoint) {
    // Level with the middle of the team, so the family faces both of them.
    const y = (player.y + partnerMark.y) / 2;
    const parent = { x: player.x - STAGING.parentGap, y };
    return {
        parent,
        child: { x: parent.x + STAGING.familyGap, y },
        childStart: { x: player.x - STAGING.childLead, y },
        partner: { ...partnerMark },
    };
}

/** What the scene asks of its cast (`CutsceneStage.ensureLoaded`). */
export function tutorialThanksAnimations(script: StoryScript): CutsceneAnimationDecl {
    const { parent, child } = tutorialCast();
    return [...new Set([parent.species, child.species, script.cast.partner.species])]
        .map(species => ({ species, animations: CUTSCENE_WALK_ANIMATIONS }));
}

class DepartedTutorialVisit extends Error {}

/**
 * Play it on the owning plot's captured stage. Resolves true once the family
 * has left, false when the visit departed part-way (nothing after that point
 * runs, and a pending spawn is struck); a failure propagates, so the caller
 * can leave the beat due and try again on the next arrival.
 */
export async function playTutorialThanks(ctx: TutorialThanksContext, isActive: () => boolean): Promise<boolean> {
    const check = () => { if (!isActive()) throw new DepartedTutorialVisit(); };
    // Every effect after an await (a walk, an emote, a line) checks first, so
    // a departed visit never resumes on whatever replaced it. Methods stay
    // bound to their original Phaser objects.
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
        const { staging, script, reducedMotion } = ctx;
        const director = guard(staging.director);
        // Guarded actors, struck through the originals the stage tracks.
        const originals = new WeakMap<StageActor, StageActor>();
        const spawn = async (...args: Parameters<CutsceneStage['spawn']>): Promise<StageActor | null> => {
            check();
            const actor = await staging.stage.spawn(...args);
            if (!isActive()) {
                if (actor) staging.stage.remove(actor);
                check();
            }
            if (!actor) return null;
            const guarded = guard(actor);
            originals.set(guarded, actor);
            return guarded;
        };
        const remove = (actor: StageActor) => staging.stage.remove(originals.get(actor) ?? actor);
        const say = async (lines: (string | StoryLine)[]) => { check(); await ctx.say(lines); check(); };
        const { parent: parentCast, child: childCast } = tutorialCast();
        const parentSpeaker = ctx.speaker(parentCast.species);
        const parentSays = script.as(parentSpeaker);
        const childSays = script.as(ctx.speaker(childCast.species));
        const lines = TUTORIAL_LINES.return;
        const player = staging.playerSprite;
        const marks = tutorialThanksMarks(player, staging.partnerMark);
        // Y-sorted rather than pinned, like the home welcome's Partner: the
        // family passes in front of the team on its way out.
        const opts = { walkSpeed: STAGING.walkPxPerSec };

        // Under reduced motion everyone is already standing reunited. The
        // Partner is only ever struck with the stage.
        const [parent, child] = await Promise.all([
            spawn(parentCast.species, marks.parent, { ...opts, facing: reducedMotion ? 'right' : 'left' }),
            spawn(childCast.species, reducedMotion ? marks.child : marks.childStart, { ...opts, facing: 'left' }),
            spawn(script.cast.partner.species, marks.partner, {
                ...opts, facing: 'left', variant: spriteVariantFor(script.cast.partner, 'never'),
            }),
        ]);
        const family = [parent, child].filter((actor): actor is StageActor => actor !== null);

        // 1. The reunion.
        if (!reducedMotion) {
            await director.panTo({ x: (player.x + marks.parent.x) / 2, y: marks.parent.y }, 600);
            if (parent) await director.emote(parent.sprite, '…', 700, '#ffffff');
            if (child) await director.emote(child.sprite, '!');
            if (parent && child) {
                parent.faceToward(child.position);
                await director.emote(parent.sprite, '!');
            }
            if (child) await child.walkTo(marks.child, STAGING.runPxPerSec);
            if (parent && child) {
                child.faceToward(parent.position);
                parent.faceToward(child.position);
            }
            await Promise.all(family.map(actor => director.emote(actor.sprite, '♪', 520)));
        }
        await say([
            parentSays(lines.parentReunion, 'Joyous'),
            childSays(lines.childApology, 'Sad'),
            parentSays(lines.parentRelief, 'Happy'),
        ]);

        // 2. The thanks, to the team.
        for (const actor of family) actor.faceToward(player);
        await say([
            parentSays(lines.parentGratitude, 'Happy'),
            childSays(lines.childThanks, 'Happy'),
            script.partner(lines.partnerReply, 'Happy'),
            parentSays(lines.parentGift, 'Happy'),
        ]);

        // 3. The handout, paid first.
        check();
        const announce = await ctx.pay();
        check();
        if (announce === null) throw new DepartedTutorialVisit();
        await playHandout({
            ...ctx,
            staging: { stage: staging.stage, director, playerSprite: player },
            say: async handout => { check(); const result = await ctx.say(handout); check(); return result; },
            hold: work => { check(); return ctx.hold(work); },
            chime: last => { check(); ctx.chime(last); },
        }, TUTORIAL_THANKS_REWARDS, parentSpeaker.name);

        // 4. A rank crossed, goodbyes, and off down the road.
        if (announce.length > 0) await say(announce);
        await say([
            parentSays(lines.parentThanks, 'Happy'),
            childSays(lines.childFarewell, 'Joyous'),
        ]);
        if (!reducedMotion) {
            const below = staging.partnerMark.y + STAGING.exitDrop;
            await Promise.all(family.map(async (actor, i) => {
                // A row apart, so the two do not walk through each other.
                const lane = below + i * 4;
                await actor.walkTo({ x: actor.position.x, y: lane });
                await Promise.all([
                    actor.walkTo({ x: staging.road.x, y: lane }),
                    actor.fadeTo(0, STAGING.exitFadeMs),
                ]);
            }));
        }
        check();
        for (const actor of family) remove(actor);
        return true;
    } catch (error) {
        if (error instanceof DepartedTutorialVisit) return false;
        throw error;
    }
}
