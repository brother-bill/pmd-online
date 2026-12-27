import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { PlotScene } from './plot.scene';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { TutorialRewardService } from '../../story/services/tutorial-reward.service';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { TUTORIAL_REWARD } from '../../story/config/tutorial.config';
import { TUTORIAL_LINES } from '../../story/config/tutorial-lines';
import { tiersCrossed } from '../../dungeon/lib/progression';
import { rankBadgeView, type RankTier } from '../../../shared/config/rank.config';

/**
 * The tutorial rescue's thank-you, at home (owner playtest 2026-10-17): what
 * `PlotScene` decides around `playTutorialThanks` — whether it is owed, that
 * the reward is paid once, that `act1.tutorial` is recorded only after the
 * family has left, and that the home welcome waits behind it. The square used
 * to own all of this (`hub-story-moments.spec.ts` keeps what it still does:
 * send the team home). The scene body is the real one, dialogue-only (the
 * stage spawns nothing).
 */

const HANDOUT_LINES = 5;

function setup(options: { beats?: string[]; found?: boolean } = {}) {
    const beats = new Set(options.beats ?? ['act1.awakening', 'square.plot']);
    const flags: Record<string, boolean> = { 'tutorial-child-found': options.found ?? true };
    const database = fakeDatabaseService();
    let operation = 0;
    const said: (string | StoryLine)[][] = [];
    const script = new StoryScript({ instant: (key: string) => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Squirtle', dexNo: 7, name: 'Partner' },
    });
    const reward = {
        pay: vi.fn(async (alive: () => boolean): Promise<RankTier[] | null> => alive() ? [] : null),
    };
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        stagingGeneration: 1,
        interactionDb: database.service,
        interactionAuth: { accountVersion: 0, isSignedIn: () => false },
        save: { getStoryFlag: vi.fn(async (flag: string) => flags[flag] === true) },
        home3d: { isOpen: () => false }, home3dWalk: { isOpen: () => false }, roomScene: false,
        visits: { operation: () => operation, readOnly: () => false },
        storyState: {
            hasBeat: async (id: string) => beats.has(id),
            markBeat: vi.fn(async (id: string) => void beats.add(id)),
            speciesName: (species: string) => species,
        },
        trans: { instant: (key: string) => key },
        buildStoryScript: vi.fn(async () => script),
        scene: { isActive: () => true },
        exitRects: new Map([['hub', { x: 180, y: 30, w: 8, h: 32 }]]),
        player: { sprite: { x: 160, y: 40 } },
        sceneStage: { spawn: vi.fn(async () => null), remove: vi.fn() },
        sceneDirector: {
            emote: vi.fn(async () => undefined), panTo: vi.fn(async () => undefined),
            sparkle: vi.fn(async () => undefined), flashWhite: vi.fn(async () => undefined),
        },
        sayStory: vi.fn(async (lines: (string | StoryLine)[]) => { said.push(lines); return {}; }),
        storySay: { close: vi.fn(), hold: (work: () => Promise<unknown>) => work() },
        ambienceSettings: { reduceMotion: () => false },
        battleSfx: { playAsset: vi.fn(async () => undefined) },
        tutorialReward: reward,
        crashReports: { reportRejection: () => () => undefined },
        runStoryScene: vi.fn(async (_script: StoryScript, _portraits: number[], play: () => Promise<unknown>) => play()),
    }) as unknown as PlotScene & Record<string, never>;
    const s = scene as unknown as {
        sayStory: ReturnType<typeof vi.fn>; storySay: { close: ReturnType<typeof vi.fn> };
        storyState: { markBeat: ReturnType<typeof vi.fn> }; runStoryScene: ReturnType<typeof vi.fn>;
        stagingGeneration: number; sceneStage: object; tutorialReward: typeof reward;
    };
    const thank = () => Reflect.apply(Reflect.get(PlotScene.prototype, 'maybeThankForRescue') as (stage: object) => Promise<boolean>,
        scene, [{ generation: 1, owner: 0 }]);
    return { scene, s, thank, beats, said, reward, beginVisit: () => { operation++; } };
}

const text = (batch: (string | StoryLine)[]) => batch.map(line => typeof line === 'string' ? line : line.text);

describe('PlotScene tutorial thank-you', () => {
    it('plays once the child is found, pays, and records the beat only after the family leaves', async () => {
        const { s, thank, beats, said, reward } = setup();
        expect(await thank()).toBe(true);
        expect(reward.pay).toHaveBeenCalledOnce();
        expect(text(said[0])[0]).toBe(TUTORIAL_LINES.return.parentReunion);
        expect(text(said.at(-1)!)).toEqual([TUTORIAL_LINES.return.parentThanks, TUTORIAL_LINES.return.childFarewell]);
        expect(said).toHaveLength(2 + HANDOUT_LINES + 1);
        expect(s.storyState.markBeat).toHaveBeenCalledExactlyOnceWith('act1.tutorial', expect.any(Function));
        expect(s.storyState.markBeat.mock.invocationCallOrder[0]).toBeGreaterThan(s.sayStory.mock.invocationCallOrder.at(-1)!);
        expect(s.storySay.close).toHaveBeenCalledOnce();
        expect(beats.has('act1.tutorial')).toBe(true);
        // Settled: the next arrival plays nothing and pays nothing.
        expect(await thank()).toBe(true);
        expect(reward.pay).toHaveBeenCalledOnce();
    });

    it.each([
        { name: 'no child found yet', found: false, beats: ['act1.awakening', 'square.plot'] },
        { name: 'an already settled rescue', found: true, beats: ['act1.awakening', 'act1.tutorial', 'square.plot'] },
        { name: 'a skipped tutorial', found: false, beats: ['act1.awakening', 'act1.tutorial', 'square.plot'] },
    ])('owes nothing for $name, so the welcome may follow', async ({ found, beats }) => {
        const { s, thank, reward } = setup({ found, beats });
        expect(await thank()).toBe(true);
        expect(s.runStoryScene).not.toHaveBeenCalled();
        expect(reward.pay).not.toHaveBeenCalled();
        expect(s.storyState.markBeat).not.toHaveBeenCalled();
    });

    it('shows every rank the RP crossed, after the handout and before the goodbyes', async () => {
        const { thank, said, reward } = setup();
        const crossed = tiersCrossed(0, 100);
        expect(crossed.length).toBeGreaterThan(0);
        reward.pay.mockResolvedValueOnce(crossed);
        await thank();
        const announced = said[2 + HANDOUT_LINES];
        expect(announced).toEqual(crossed.flatMap(tier => [
            { text: TUTORIAL_LINES.rank.up },
            { text: TUTORIAL_LINES.rank.reward, badge: rankBadgeView(tier.tier) },
        ]));
    });

    it('records nothing after a visit departs mid-dialogue, and the next arrival plays it again', async () => {
        const { s, thank, beginVisit, reward } = setup();
        s.sayStory.mockImplementationOnce(async () => { beginVisit(); return {}; });
        expect(await thank()).toBe(false);
        expect(reward.pay).not.toHaveBeenCalled();
        expect(s.storyState.markBeat).not.toHaveBeenCalled();
    });

    it('closes the owning final box before completion, and never a replacement scene\'s', async () => {
        for (const replaced of [false, true]) {
            const { s, thank } = setup();
            let release!: () => void;
            const pending = new Promise<void>(resolve => { release = resolve; });
            const final = vi.fn();
            s.sayStory.mockImplementation(async () => {
                if (s.sayStory.mock.calls.length === 2 + HANDOUT_LINES + 1) {
                    final();
                    await pending;
                }
                return {};
            });
            const playing = thank();
            await vi.waitFor(() => expect(final).toHaveBeenCalledOnce());
            expect(s.storySay.close).not.toHaveBeenCalled();
            if (replaced) s.sceneStage = {};
            release();
            expect(await playing).toBe(!replaced);
            expect(s.storySay.close).toHaveBeenCalledTimes(replaced ? 0 : 1);
            expect(s.storyState.markBeat).toHaveBeenCalledTimes(replaced ? 0 : 1);
        }
    });

    it('leaves a failed payment or handout due, and the retry pays nothing twice', async () => {
        const { s, thank, reward, beats } = setup();
        reward.pay.mockRejectedValueOnce(new Error('storage interrupted'));
        await expect(thank()).rejects.toThrow('storage interrupted');
        expect(beats.has('act1.tutorial')).toBe(false);
        s.sayStory.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('handout interrupted'));
        await expect(thank()).rejects.toThrow('handout interrupted');
        expect(beats.has('act1.tutorial')).toBe(false);
        expect(await thank()).toBe(true);
        expect(reward.pay).toHaveBeenCalledTimes(3);
        expect(beats.has('act1.tutorial')).toBe(true);
    });

    it('holds the home welcome behind an unfinished thank-you', async () => {
        const { scene, s, beginVisit } = setup();
        const welcome = vi.fn(async () => undefined);
        Object.assign(scene, { maybeWelcomeHome: welcome, maybeAskForCamp: async () => true });
        s.sayStory.mockImplementationOnce(async () => { beginVisit(); return {}; });
        const story = (stage: object) => Reflect.apply(Reflect.get(PlotScene.prototype, 'playHomeStory') as (stage: object) => Promise<void>, scene, [stage]);
        await story({ generation: 1, owner: 0 });
        expect(welcome).not.toHaveBeenCalled();
        // The next visit's arrival thanks first, then welcomes.
        await story({ generation: 1, owner: 1 });
        expect(welcome).toHaveBeenCalledOnce();
        expect(s.storyState.markBeat.mock.invocationCallOrder[0]).toBeLessThan(welcome.mock.invocationCallOrder[0]);
    });
});

describe('PlotScene tutorial thank-you on real storage', () => {
    it('recovers every reward exactly once across a failed grant and a failed handout', async () => {
        const fake = fakeDatabaseService({ profile: [{ id: 'main', teamName: 'Team', money: 7, rankPoints: 0, storyFlags: { 'tutorial-child-found': true }, updatedAt: '' }] });
        TestBed.configureTestingModule({ providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
        ] });
        const { scene, s, thank, beats } = setup();
        const save = TestBed.inject(SaveService);
        Object.assign(scene, { tutorialReward: TestBed.inject(TutorialRewardService), interactionDb: fake.service });
        const claim = vi.spyOn(save, 'claimStoryReward');
        vi.spyOn(fake.collections.pmdPendingGrants, 'insert').mockRejectedValueOnce(new Error('disk unavailable'));
        await expect(thank()).rejects.toThrow('disk unavailable');
        expect(claim).not.toHaveBeenCalled();
        expect(await save.getProfile()).toMatchObject({ money: 7, rankPoints: 0 });
        // Paid this time, then the handout fails: the reward stays paid, the beat due.
        s.sayStory.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('handout interrupted'));
        await expect(thank()).rejects.toThrow('handout interrupted');
        expect(beats.has('act1.tutorial')).toBe(false);
        expect(await thank()).toBe(true);
        expect(claim).toHaveBeenCalledTimes(2);
        // The replay found it claimed: the handout shows again, nothing pays twice.
        expect(await Promise.all(claim.mock.results.map(async result => (await result.value).claimed))).toEqual([true, false]);
        expect(await save.getProfile()).toMatchObject({ money: 7 + TUTORIAL_REWARD.money, rankPoints: TUTORIAL_REWARD.rp });
        const held = [...await save.getBag(), ...await save.getStorage()];
        for (const material of TUTORIAL_REWARD.materials) {
            expect(held.filter(row => row.itemId === material.itemId).reduce((sum, row) => sum + row.qty, 0)).toBe(material.qty);
        }
        expect(beats.has('act1.tutorial')).toBe(true);
    });
});
