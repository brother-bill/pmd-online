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
        skipRecovery: { recoverPending: async () => true }, saveService: save, storyState,
        homeArrival: { coldStartAtHome: async () => false }, trans: { instant: (key: string) => key },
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

describe('a reload between the quiz result and the first tutorial floor resumes there', () => {
    it('before the result is saved: the quiz is asked', async () => {
        const f = fixture();
        expect(await f.play()).toBe(Scenes.PersonalityQuiz);
    });

    it('inside completeQuiz, quizCompletedAt written but no starter yet: back to the quiz scene', async () => {
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z', quizNature: NATURE } });
        expect(await f.save.onboardingOwed()).toBe('starter');
        expect(await f.play()).toBe(Scenes.PersonalityQuiz);
    });

    it('on the reveal or the partner pick (starter saved, no partner): back to the partner pick', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        expect(await f.save.onboardingOwed()).toBe('partner');
        // Before the fix Play went to the square: no partner, no beach, no tutorial.
        expect(await f.play()).toBe(Scenes.PersonalityQuiz);
        // Play wrote nothing: still owed, still one Pokémon.
        expect(await f.save.onboardingOwed()).toBe('partner');
        expect(await f.save.getRoster()).toHaveLength(1);
    });

    it('once the partner is picked: the beach, which opens the tutorial', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.BeachIntro);
    });

    it('after the cold open (the plea still owed): the beach again', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner('Pikachu');
        await f.storyState.markBeat('act1.awakening');
        expect(await f.play()).toBe(Scenes.BeachIntro);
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

    it('onboarding stamped done, no partner, no dungeon cleared: Play goes to the partner pick, nothing else touched', async () => {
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

    it('a partner-less save that has cleared a dungeon is left alone (a legacy save that played on)', async () => {
        const f = fixture({ profile: broken, roster: [starter()], cleared: ['tiny-woods'] });
        expect(await f.save.onboardingOwed()).toBeNull();
        expect(await f.play()).toBe(Scenes.HubWorld);
    });
});
