import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonalityQuizScene } from './personality-quiz.scene';
import { QUIZ_STARTERS } from './quiz-sitting';
import { Scenes } from '../../../../shared/enums/scenes';
import { SaveService } from '../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdProfile, PmdProgress, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { FakeCollection } from '../../../../core/services/database/database.testing';
import { StoryStateService } from '../../services/story-state.service';
import { PartnerSelectDialogComponent } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import { StoryTextDialogComponent } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { onboardingOwed } from '../../../../shared/lib/save-repair/onboarding-owed';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The quiz scene, opened by Play on a save that a reload left between the
 * quiz's result and the beach, picks up at the step it was on: the reveal
 * and the partner pick, never the questions again and never the square
 * without a Partner (player report, launch day 2026-12-02). The save is the
 * real `SaveService` over fake collections; the scene is a prototype
 * stand-in, as `arrival-routing.spec.ts` drives it.
 */
type Row = Record<string, unknown>;
const NATURE = 'Hardy';
const STARTER = QUIZ_STARTERS[NATURE][0];
const PARTNER = 'Pikachu';

function fixture(seed: { profile?: Partial<PmdProfile>; roster?: PmdRosterEntry[] } = {}) {
    const profile = { id: 'main', teamName: 'Rescue Team', money: 0, rankPoints: 0, storyFlags: {},
        updatedAt: '2026-12-02T00:00:00.000Z', ...seed.profile } as PmdProfile;
    const progress: PmdProgress = { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: profile.updatedAt };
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
            { provide: DatabaseService, useValue: { saveGeneration: 1, collections: async () => collections,
                listRunStates: async () => [], getProgress: async () => progress, saveQuizAnswer: async () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const save = TestBed.inject(SaveService);
    const storyState = TestBed.inject(StoryStateService);
    /** A fresh scene: what a page load (or a reload) builds. */
    const scene = (opts: { partnerPick: 'answer' | 'reload' } = { partnerPick: 'answer' }) => {
        const opened: unknown[] = [];
        const stand = Object.assign(Object.create(PersonalityQuizScene.prototype), {
            trans: { instant: (key: string) => (key === 'personality_quiz.questions' ? { q1: {} } : key) },
            logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn() },
            menuController: { openMenu: vi.fn(), clear: vi.fn() },
            sound: { stopAll: vi.fn() },
            databaseService: TestBed.inject(DatabaseService),
            saveService: save, storyState,
            guildRegistry: { register: vi.fn(async () => undefined) },
            dialogService: {
                open: vi.fn((component: unknown) => {
                    opened.push(component);
                    if (component === PartnerSelectDialogComponent) {
                        return { closed: opts.partnerPick === 'answer' ? of(PARTNER) : NEVER };
                    }
                    return { closed: of(undefined) };
                }),
            },
            transitionTo: vi.fn(async () => undefined),
            transitionToKey: vi.fn(),
        });
        return { stand, opened, init: (data?: object) => stand['onInit'](data) as Promise<void> };
    };
    return { save, scene };
}

afterEach(() => TestBed.resetTestingModule());

describe('the first run resumes where a reload left it', () => {
    it('a fresh save is asked the quiz, as before', async () => {
        const f = fixture();
        const s = f.scene();
        await s.init();
        expect(s.stand.menuController.openMenu).toHaveBeenCalledTimes(1);
        expect(s.opened).toEqual([]);
    });

    it('a reload on the partner pick shows the reveal and the pick again, then goes to the beach', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        // The first page: the pick is open when the tab reloads.
        const first = f.scene({ partnerPick: 'reload' });
        void first.init();
        await vi.waitFor(() => expect(first.opened).toContain(PartnerSelectDialogComponent));
        expect(await f.save.onboardingOwed()).toBe('partner');

        const second = f.scene();
        await second.init();
        expect(second.stand.menuController.openMenu).not.toHaveBeenCalled();
        expect(second.opened).toEqual([StoryTextDialogComponent, PartnerSelectDialogComponent]);
        const roster = await f.save.getRoster();
        expect(roster.map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
        expect((await f.save.getProfile()).partnerRosterId).toBe(roster.find(r => r.species === PARTNER)?.id);
        expect(second.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
        expect(await f.save.onboardingOwed()).toBeNull();
    });

    it('a reload inside completeQuiz stocks the saved verdict\'s starter, then the pick', async () => {
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z', quizNature: NATURE } });
        const s = f.scene();
        await s.init();
        const roster = await f.save.getRoster();
        expect(roster.map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
        expect((await f.save.getProfile()).heroRosterId).toBe(roster.find(r => r.species === STARTER)?.id);
        expect(s.opened).toEqual([StoryTextDialogComponent, PartnerSelectDialogComponent]);
        expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
    });

    it('the stamp with no verdict asks the quiz again, and its result still picks the Partner', async () => {
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z' } });
        const s = f.scene();
        await s.init();
        expect(s.stand.menuController.openMenu).toHaveBeenCalledTimes(1);
        s.stand['natureScores'] = { [NATURE]: 3 };
        await s.stand['processQuizResults']();
        expect(s.opened).toEqual([StoryTextDialogComponent, PartnerSelectDialogComponent]);
        expect(await f.save.onboardingOwed()).toBeNull();
    });

    it('a partner-less save retaking the quiz at the tent gets its Partner, not a second starter as one', async () => {
        const hero: PmdRosterEntry = { id: 'hero-1', species: STARTER, dexNo: 1, level: 5, xp: 0, moves: [],
            heldItem: null, partySlot: 0, isBossRecruit: false, recruitedAt: '2026-12-02T10:00:00.000Z' };
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z', quizNature: NATURE,
            heroRosterId: 'hero-1' }, roster: [hero] });
        const s = f.scene();
        await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        s.stand['natureScores'] = { [NATURE]: 3 };
        await s.stand['processQuizResults']();
        expect(s.opened).toContain(PartnerSelectDialogComponent);
        const profile = await f.save.getProfile();
        expect((await f.save.getRoster()).find(r => r.id === profile.partnerRosterId)?.species).toBe(PARTNER);
    });
});

describe('onboardingOwed', () => {
    const done = '2026-12-02T10:00:00.000Z';
    it.each([
        ['no quiz yet', { rosterIds: [], clearedCount: 0, storyBegun: false }, null],
        ['stamped, no starter', { quizCompletedAt: done, rosterIds: [], clearedCount: 0, storyBegun: false }, 'starter'],
        ['starter only', { quizCompletedAt: done, rosterIds: ['a'], clearedCount: 0, storyBegun: false }, 'partner'],
        ['partner recorded', { quizCompletedAt: done, partnerRosterId: 'b', rosterIds: ['a', 'b'], clearedCount: 0, storyBegun: false }, null],
        ['partner recorded but gone', { quizCompletedAt: done, partnerRosterId: 'b', rosterIds: ['a'], clearedCount: 0, storyBegun: false }, 'partner'],
        ['a second member cast() adopts', { quizCompletedAt: done, rosterIds: ['a', 'b'], clearedCount: 0, storyBegun: false }, null],
        ['a solo save whose story has begun', { quizCompletedAt: done, rosterIds: ['a'], clearedCount: 0, storyBegun: true }, null],
        ['a legacy solo save that cleared a dungeon', { quizCompletedAt: done, rosterIds: ['a'], clearedCount: 1, storyBegun: false }, null],
    ] as const)('%s', (_name, save, expected) => {
        expect(onboardingOwed(save)).toBe(expected);
    });
});
