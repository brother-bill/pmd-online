import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { MainMenuScene } from './main-menu.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile, PmdProgress, PmdRosterEntry } from '../../../core/services/database/database.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import { StoryStateService } from '../../../features/story/services/story-state.service';
import { QUIZ_STARTERS } from '../../../features/story/scenes/personality-quiz/quiz-sitting';
import { TUTORIAL_RUN_OPEN_FLAG } from '../../../features/story/config/tutorial.config';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A reload between the quiz's result and the first tutorial floor (player
 * report, launch day 2026-12-02: "refreshed during partner selection and the
 * game skipped all the tutorial and my partner"). The save is the real
 * `SaveService` over fake collections, written by the same calls the quiz
 * makes, and Play is the main menu's own routing over it: what a reload at
 * each step would find.
 */
type Row = Record<string, unknown>;
const NATURE = 'Hardy';
const STARTER = QUIZ_STARTERS[NATURE][0];

function fixture(seed: { profile?: Partial<PmdProfile>; roster?: PmdRosterEntry[]; cleared?: string[] } = {}) {
    const profile: PmdProfile = {
        id: 'main', teamName: 'Rescue Team', money: 0, rankPoints: 0, storyFlags: {},
        updatedAt: '2026-12-02T00:00:00.000Z', ...seed.profile,
    };
    const progress: PmdProgress = {
        id: 'main', highestUnlockedIndex: 1, clearedIds: seed.cleared ?? [], updatedAt: '2026-12-02T00:00:00.000Z',
    };
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Row>('id', (seed.roster ?? []) as (PmdRosterEntry & Row)[]),
        pmdProfile: new FakeCollection<PmdProfile & Row>('id', [profile as PmdProfile & Row]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: {
                    saveGeneration: 1,
                    collections: async () => collections,
                    listRunStates: async () => [],
                    getProgress: async () => progress,
                },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const save = TestBed.inject(SaveService);
    const storyState = TestBed.inject(StoryStateService);
    const events = new TestEventEmitter();
    const auth = { accountVersion: 1, isSignedIn: () => false };
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), events, scene: { isActive: () => true },
        recoveryDb: { saveGeneration: 1 }, recoveryAuth: auth,
        cloudSave: { readyForPlay: async () => 'guest', playMayWait: () => false },
        skipRecovery: { recoverPending: async () => true }, saveService: save, storyState,
        homeArrival: { coldStartAtHome: async () => false }, trans: { instant: (key: string) => key },
        menuController: { setBusy: vi.fn() },
        dialogService: { open: vi.fn() }, ensureScene: vi.fn(async (key: string) => key),
        ensureCampScene: vi.fn(async () => 'Camp'), transitionToKey: vi.fn(),
    });
    /** Where Play sends this save. */
    const play = async (): Promise<string> => {
        scene.transitionToKey.mockClear();
        await scene['changeScene']();
        return scene.transitionToKey.mock.calls[0]?.[0] as string;
    };
    return { save, storyState, collections, play };
}

afterEach(() => TestBed.resetTestingModule());

/**
 * One row per place a tab can reload, from the first question to the
 * family's thanks, each with the save the steps before it wrote (the same
 * calls the quiz, the beach and the tutorial make) and where Play must go:
 * the quiz scene resumes the starter choice or the partner pick, the beach
 * resumes the cold open or the plea, and nothing ends in the square without
 * a Partner or without the tutorial.
 */
type Fixture = ReturnType<typeof fixture>;
const RELOAD_POINTS: readonly [string, (f: Fixture) => Promise<void>, string][] = [
    ['on a question (nothing saved yet)', async () => undefined, Scenes.PersonalityQuiz],
    ['on the nature reveal or the starter choice (the verdict is saved, no starter)',
        async f => f.save.recordQuizVerdict(NATURE), Scenes.PersonalityQuiz],
    ['inside completeQuiz (the starter saved, the hero anchor not yet)', async f => {
        await f.save.recordQuizVerdict(NATURE);
        await f.save.addToRoster(STARTER, 5, { origin: 'quiz' });
    }, Scenes.PersonalityQuiz],
    ['on the starter reveal', async f => { await f.save.completeQuiz(NATURE, STARTER); }, Scenes.PersonalityQuiz],
    ['on the partner pick', async f => { await f.save.completeQuiz(NATURE, STARTER); }, Scenes.PersonalityQuiz],
    ['inside recruitPartner (the Partner saved, its anchor not yet: cast() adopts it)', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.addToRoster('Pikachu', 5, { origin: 'partner' });
    }, Scenes.BeachIntro],
    ['right after the partner pick, before the beach', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
    }, Scenes.BeachIntro],
    ['on the plea (the cold open recorded)', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        await f.storyState.markBeat('act1.awakening');
    }, Scenes.BeachIntro],
    ['on a tutorial floor (the plea answered, the run still open)', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        await f.storyState.markBeat('act1.awakening');
        await f.save.setStoryFlag(TUTORIAL_RUN_OPEN_FLAG);
    }, Scenes.BeachIntro],
    ['after the child is found, before the thanks (settled at home or in the square)', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        await f.storyState.markBeat('act1.awakening');
        await f.save.setStoryFlag('tutorial-child-found');
    }, Scenes.HubWorld],
    ['after the thanks (the tutorial recorded)', async f => {
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        await f.storyState.markBeat('act1.awakening');
        await f.storyState.markBeat('act1.tutorial');
    }, Scenes.HubWorld],
];

describe('a reload anywhere between the first question and the tutorial resumes onboarding', () => {
    it.each(RELOAD_POINTS)('%s', async (_where, arrange, expected) => {
        const f = fixture();
        await arrange(f);
        const roster = (await f.save.getRoster()).length;
        expect(await f.play()).toBe(expected);
        // Play only routes: what the next scene resumes is still owed.
        expect(await f.save.getRoster()).toHaveLength(roster);
    });

    it('the quiz scene is sent the step it resumes: the starter choice, then the partner pick', async () => {
        const f = fixture();
        await f.save.recordQuizVerdict(NATURE);
        expect(await f.save.onboardingOwed()).toBe('starter');
        await f.save.completeQuiz(NATURE, STARTER);
        expect(await f.save.onboardingOwed()).toBe('partner');
        await f.save.recruitPartner('Pikachu');
        expect(await f.save.onboardingOwed()).toBeNull();
    });
});

describe('a save already broken that way is repaired at boot', () => {
    const starter = (): PmdRosterEntry => ({
        id: 'hero-1', species: STARTER, dexNo: 1, level: 5, xp: 0, moves: [], heldItem: null,
        partySlot: 0, isBossRecruit: false, recruitedAt: '2026-12-02T10:00:00.000Z',
    });
    // What the reported save holds: the quiz's stamp and verdict, the
    // starter, whatever the square gave it since (a team name, money), and
    // no story beat — the beach needs a Partner, so it was never played.
    const broken = {
        quizCompletedAt: '2026-12-02T10:00:00.000Z', quizNature: NATURE, heroRosterId: 'hero-1', money: 120,
        teamName: 'Team Refresh', storyFlags: { 'team-named': true },
    } as Partial<PmdProfile>;

    it('onboarding stamped done, no partner, no story beat: Play goes to the partner pick, nothing else touched', async () => {
        const f = fixture({ profile: broken, roster: [starter()] });
        const before = await f.save.getProfile();
        expect(await f.play()).toBe(Scenes.PersonalityQuiz);
        const after = await f.save.getProfile();
        expect(after.money).toBe(120);
        expect(after.teamName).toBe('Team Refresh');
        expect(after.storyFlags).toEqual(before.storyFlags);
        expect(after.story).toEqual(before.story);
        expect(after.quizCompletedAt).toBe(before.quizCompletedAt);
    });

    it('a partner-less save whose story has begun is left alone (a pre-partner save, the e2e boot)', async () => {
        const f = fixture({
            profile: { ...broken, story: { v: 3, beats: { 'spine.act1.awakening': true, 'spine.act1.tutorial': true },
                choices: {}, witnessed: {} } } as Partial<PmdProfile>,
            roster: [starter()],
        });
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.HubWorld);
    });

    it('a tutorial skipped without a Partner is left alone (the tutorial is recorded)', async () => {
        const f = fixture({
            profile: { ...broken, story: { v: 3, beats: { 'spine.act1.tutorial': true }, choices: {}, witnessed: {} } } as Partial<PmdProfile>,
            roster: [starter()],
        });
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.HubWorld);
    });

    it('a legacy record from before the tutorial (v2, the cold open only) is left alone', async () => {
        const f = fixture({
            profile: { ...broken, story: { v: 2, beats: { 'spine.act1.awakening': true } } } as unknown as Partial<PmdProfile>,
            roster: [starter()],
        });
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.HubWorld);
    });

    it('a broken save that cleared Tiny Woods alone since still goes to the partner pick (report 2026-12-03)', async () => {
        const f = fixture({ profile: broken, roster: [starter()], cleared: ['tiny-woods'] });
        expect(await f.save.onboardingOwed()).toBe('partner');
        expect(await f.play()).toBe(Scenes.PersonalityQuiz);
        // Its clears and everything else it earned stay.
        expect(await f.save.getRoster()).toHaveLength(1);
    });

    it('a broken save that has recruited since: cast() makes the recruit its Partner, and Play opens the beach', async () => {
        const recruit: PmdRosterEntry = { ...starter(), id: 'recruit-1', species: 'Caterpie', partySlot: -1,
            recruitedAt: '2026-12-02T11:00:00.000Z' };
        const f = fixture({ profile: broken, roster: [starter(), recruit], cleared: ['tiny-woods'] });
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.BeachIntro);
    });
});
