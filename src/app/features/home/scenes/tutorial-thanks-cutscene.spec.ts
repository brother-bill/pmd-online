import { describe, expect, it, vi } from 'vitest';
import {
    playTutorialThanks,
    TUTORIAL_THANKS_REWARDS,
    tutorialThanksAnimations,
    tutorialThanksMarks,
} from './tutorial-thanks-cutscene';
import type { TutorialThanksContext } from './tutorial-thanks-cutscene';
import { tutorialCast, TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { StoryScript } from '../../../shared/lib/story/story-script';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { CutsceneStage, StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';

const PLAYER = { x: 200, y: 100 };
const PARTNER_MARK = { x: 200, y: 116 };
const ROAD = { x: 236, y: 100 };

function harness(reducedMotion = false) {
    let active = true;
    const order: string[] = [];
    const actors = Array.from({ length: 3 }, (_, i) => {
        const actor = {
            sprite: { x: 0, y: 0 },
            get position() { return { x: actor.sprite.x, y: actor.sprite.y }; },
            setAlpha: vi.fn(), fadeTo: vi.fn(async () => undefined),
            walkTo: vi.fn(async (to: { x: number; y: number }) => {
                order.push(`walk:${i}`);
                Object.assign(actor.sprite, to);
            }),
            faceToward: vi.fn(), face: vi.fn(),
        };
        return actor;
    });
    let nextActor = 0;
    const spawn = vi.fn<CutsceneStage['spawn']>(async (_species, at) => {
        const actor = actors[nextActor++];
        Object.assign(actor.sprite, at);
        return actor as unknown as StageActor;
    });
    const stage = { spawn, remove: vi.fn() };
    const director = {
        emote: vi.fn(async (_target: unknown, glyph: string) => void order.push(`emote:${glyph}`)),
        sparkle: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        panTo: vi.fn(async () => undefined),
    };
    const script = new StoryScript({ instant: (key: string) => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Partner' },
    });
    const said: (string | StoryLine)[][] = [];
    const say = vi.fn<TutorialThanksContext['say']>(async lines => {
        said.push(lines);
        order.push('say');
        return {};
    });
    const pay = vi.fn<TutorialThanksContext['pay']>(async () => {
        order.push('pay');
        return [];
    });
    const ctx: TutorialThanksContext = {
        script, say, hold: work => work(),
        speaker: species => ({ species, dexNo: tutorialCast().parent.dexNo, name: species }),
        itemName: id => id, reducedMotion, chime: vi.fn(), pay,
        staging: {
            stage: stage as unknown as CutsceneStage,
            director: director as unknown as CutsceneDirector,
            playerSprite: PLAYER, partnerMark: PARTNER_MARK, road: ROAD,
        },
    };
    const text = (batch: (string | StoryLine)[]) => batch.map(line => typeof line === 'string' ? line : line.text);
    const speakers = (batch: (string | StoryLine)[]) =>
        batch.map(line => typeof line === 'string' ? null : line.speaker?.name ?? null);
    return { ctx, actors, stage, director, say, said, pay, order, text, speakers, active: () => active, depart: () => { active = false; } };
}

describe('tutorial thank-you at home', () => {
    it('stages the family west of the team, the Partner on the home welcome\'s own mark', async () => {
        const h = harness();
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(true);
        const { parent, child } = tutorialCast();
        const marks = tutorialThanksMarks(PLAYER, PARTNER_MARK);
        expect(h.stage.spawn.mock.calls.map(([species, at]) => [species, at])).toEqual([
            [parent.species, marks.parent],
            [child.species, marks.childStart],
            ['Pikachu', PARTNER_MARK],
        ]);
        // Level with the middle of the team, the parent further out than the child.
        expect(marks.parent.y).toBe(108);
        expect(marks.parent.x).toBeLessThan(marks.child.x);
        expect(marks.child.x).toBeLessThan(marks.childStart.x);
        expect(marks.childStart.x).toBeLessThan(PLAYER.x);
        // The child runs over to the parent before a word is said.
        expect(h.actors[1].walkTo.mock.calls[0][0]).toEqual(marks.child);
        expect(h.order.slice(0, h.order.indexOf('say'))).toEqual(['emote:…', 'emote:!', 'emote:!', 'walk:1', 'emote:♪', 'emote:♪']);
        // The Partner never moves, and is never struck by the scene: the home
        // welcome stands its own Partner on the same mark.
        expect(h.actors[2].walkTo).not.toHaveBeenCalled();
        expect(h.stage.remove.mock.calls).toEqual([[h.actors[0]], [h.actors[1]]]);
    });

    it('plays the reunion, the thanks, a paid handout and the goodbyes, in that order', async () => {
        const h = harness();
        h.pay.mockImplementationOnce(async () => {
            h.order.push('pay');
            return [{ text: 'rank-up' }];
        });
        await playTutorialThanks(h.ctx, h.active);
        const lines = TUTORIAL_LINES.return;
        const { parent, child } = tutorialCast();
        expect(h.text(h.said[0])).toEqual([lines.parentReunion, lines.childApology, lines.parentRelief]);
        expect(h.speakers(h.said[0])).toEqual([parent.species, child.species, parent.species]);
        expect(h.text(h.said[1])).toEqual([lines.parentGratitude, lines.childThanks, lines.partnerReply, lines.parentGift]);
        expect(h.speakers(h.said[1])).toEqual([parent.species, child.species, 'Partner', parent.species]);
        // Paid after the thanks, before the first reward is offered.
        expect(h.order.indexOf('pay')).toBe(h.order.indexOf('say', h.order.indexOf('say') + 1) + 1);
        const handout = h.said.slice(2, 2 + TUTORIAL_THANKS_REWARDS.length).map(batch => h.text(batch)[0]);
        expect(handout).toEqual([
            'story.reward.handout.money', 'story.reward.handout.rp',
            ...TUTORIAL_REWARD.materials.map(() => 'story.reward.handout.items'),
        ]);
        expect(h.ctx.chime).toHaveBeenCalledTimes(TUTORIAL_THANKS_REWARDS.length);
        expect(h.ctx.chime).toHaveBeenLastCalledWith(true);
        expect(h.director.flashWhite).toHaveBeenCalledOnce();
        // The rank the RP crossed, then goodbyes.
        const after = h.said.slice(2 + TUTORIAL_THANKS_REWARDS.length).map(batch => h.text(batch));
        expect(after).toEqual([['rank-up'], [lines.parentThanks, lines.childFarewell]]);
        // Family turned to the team before thanking it.
        expect(h.actors[0].faceToward).toHaveBeenCalledWith(PLAYER);
        expect(h.actors[1].faceToward).toHaveBeenCalledWith(PLAYER);
    });

    it('hands over the five original paid rewards', () => {
        expect(TUTORIAL_THANKS_REWARDS).toEqual([
            { kind: 'money', amount: TUTORIAL_REWARD.money }, { kind: 'rp', amount: TUTORIAL_REWARD.rp },
            ...TUTORIAL_REWARD.materials.map(m => ({ kind: 'item', itemId: m.itemId, count: m.qty })),
        ]);
    });

    it('walks the family off down the road to town, below the team, fading', async () => {
        const h = harness();
        await playTutorialThanks(h.ctx, h.active);
        for (const actor of h.actors.slice(0, 2)) {
            const last = actor.walkTo.mock.calls.at(-1)![0];
            expect(last.x).toBe(ROAD.x);
            expect(last.y).toBeGreaterThan(PARTNER_MARK.y);
            expect(actor.fadeTo).toHaveBeenCalledWith(0, expect.any(Number));
        }
    });

    it('declares every cast member\'s walk, once per species', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
            partner: { species: 'Pikachu', dexNo: 25, name: 'Partner' },
        });
        expect(tutorialThanksAnimations(script).map(need => need.species))
            .toEqual([...new Set([tutorialCast().parent.species, tutorialCast().child.species, 'Pikachu'])]);
    });

    it('uses reduced motion without dropping a speaker, a reward or the final jingle', async () => {
        const h = harness(true);
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(true);
        const marks = tutorialThanksMarks(PLAYER, PARTNER_MARK);
        // Already reunited: the child stands by the parent from the start.
        expect(h.stage.spawn.mock.calls[1][1]).toEqual(marks.child);
        for (const actor of h.actors) expect(actor.walkTo).not.toHaveBeenCalled();
        expect(h.director.emote).not.toHaveBeenCalled();
        expect(h.director.panTo).not.toHaveBeenCalled();
        expect(h.director.flashWhite).not.toHaveBeenCalled();
        expect(h.say).toHaveBeenCalledTimes(3 + TUTORIAL_THANKS_REWARDS.length);
        expect(h.ctx.chime).toHaveBeenLastCalledWith(true);
        expect(h.stage.remove).toHaveBeenCalledTimes(2);
    });

    it('stops after interrupted dialogue without paying, chiming or opening a replacement handout', async () => {
        const h = harness();
        h.say.mockImplementationOnce(async () => { h.depart(); return {}; });
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.say).toHaveBeenCalledOnce();
        expect(h.pay).not.toHaveBeenCalled();
        expect(h.ctx.chime).not.toHaveBeenCalled();
    });

    it('offers nothing when the payment finds the visit gone', async () => {
        const h = harness();
        h.pay.mockResolvedValueOnce(null);
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.say).toHaveBeenCalledTimes(2);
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

    it('stops a departed reunion run before a word is said', async () => {
        const h = harness();
        h.actors[1].walkTo.mockImplementation(async () => { h.depart(); });
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.say).not.toHaveBeenCalled();
        expect(h.stage.remove).not.toHaveBeenCalled();
    });

    it('stops a departed walk-off before it strikes anything on the replacement stage', async () => {
        const h = harness();
        // The parent's only walk is the one off down the road.
        h.actors[0].walkTo.mockImplementation(async () => { h.depart(); });
        expect(await playTutorialThanks(h.ctx, h.active)).toBe(false);
        expect(h.ctx.chime).toHaveBeenLastCalledWith(true);
        expect(h.stage.remove).not.toHaveBeenCalled();
    });

    it('propagates a failed payment or handout so the plot can retry without recording completion', async () => {
        const failedPay = harness();
        failedPay.pay.mockRejectedValueOnce(new Error('disk unavailable'));
        await expect(playTutorialThanks(failedPay.ctx, failedPay.active)).rejects.toThrow('disk unavailable');
        expect(failedPay.ctx.chime).not.toHaveBeenCalled();

        const failedHandout = harness();
        failedHandout.say.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('dialog failed'));
        await expect(playTutorialThanks(failedHandout.ctx, failedHandout.active)).rejects.toThrow('dialog failed');
        expect(failedHandout.ctx.chime).not.toHaveBeenCalled();
    });
});

// ─── the plot's thank-you and the 3D views (ticket #3303, B3D-12) ───
import { signal } from '@angular/core';
import { PlotScene } from './plot.scene';
import { DatabaseService } from '../../../core/services/database/database.service';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * `PlotScene.maybeThankForRescue` on a bare scene: the child is found, the
 * thanks not yet recorded, and the story stand-in completes at once. What
 * varies is which 3D view is up.
 */
function rescueFixture() {
    const db = Object.assign(Object.create(DatabaseService.prototype), { saveEpoch: signal(0), saveOperations: Promise.resolve() }) as DatabaseService;
    const auth = { accountVersion: 1, isSignedIn: () => true };
    const mode = { overlay: false, walk: false, camp: false };
    const beats = new Set<string>();
    const script = new StoryScript({ instant: (key: string) => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Partner' },
    });
    const runStoryScene = vi.fn(async () => true);
    const scene = Object.assign(Object.create(PlotScene.prototype), {
        interactionDb: db, interactionAuth: auth, roomScene: false, scene: { isActive: () => true },
        stagingGeneration: 1, visits: { operation: () => 1, readOnly: () => false },
        home3d: { isOpen: () => mode.overlay }, home3dWalk: { isOpen: () => mode.walk },
        camp3dWalk: { isOpen: () => mode.camp },
        save: { getStoryFlag: async (flag: string) => flag === 'tutorial-child-found' },
        storyState: {
            hasBeat: async (id: string) => beats.has(id),
            markBeat: vi.fn(async (id: string, owned: () => boolean) => { if (owned()) beats.add(id); }),
        },
        buildStoryScript: async () => script,
        player: { sprite: { x: 180, y: 180 } },
        runStoryScene,
    });
    const play = () => Reflect.get(PlotScene.prototype, 'maybeThankForRescue').call(scene, { generation: 1, owner: 1 }) as Promise<boolean>;
    return { mode, beats, runStoryScene, play };
}

describe("the plot's thank-you and the 3D views (B3D-12)", () => {
    it("plays with the camp's 3D view open, and records the thanks", async () => {
        const f = rescueFixture();
        f.mode.camp = true;
        expect(await f.play()).toBe(true);
        expect(f.runStoryScene).toHaveBeenCalledOnce();
        expect(f.beats.size).toBe(1);
    });

    it.each(['overlay', 'walk'] as const)("never plays with a room's 3D view (%s) up, and stays owed", async reason => {
        const f = rescueFixture();
        f.mode.camp = true;
        f.mode[reason] = true;
        expect(await f.play()).toBe(false);
        expect(f.runStoryScene).not.toHaveBeenCalled();
        expect(f.beats.size).toBe(0);
    });
});
