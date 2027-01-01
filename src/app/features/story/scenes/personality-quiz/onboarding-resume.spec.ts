import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonalityQuizScene } from './personality-quiz.scene';
import { QUIZ_NEWCOMERS, QUIZ_STARTERS } from './quiz-sitting';
import { Scenes } from '../../../../shared/enums/scenes';
import { SaveService } from '../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdProfile, PmdProgress, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { FakeCollection } from '../../../../core/services/database/database.testing';
import { StoryStateService } from '../../services/story-state.service';
import { PartnerSelectDialogComponent } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import type { PartnerSelectData } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import { StarterChoiceDialogComponent } from '../../ui/dialog/starter-choice-dialog/starter-choice-dialog.component';
import type { StarterChoiceData, StarterChoiceResult } from '../../ui/dialog/starter-choice-dialog/starter-choice-dialog.component';
import { StoryTextDialogComponent } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { onboardingOwed } from '../../../../shared/lib/save-repair/onboarding-owed';
import { mulberry32 } from '@singularity/pmd-contracts';
import EN from '../../../../../../public/i18n/en.json';
import type { MenuOption } from '../../../../shared/components/menu/menu-option.model';
import { CHOOSABLE_STARTER_SPECIES, NEWCOMER_STARTER_SPECIES, QUIZ_LENGTHS, QUIZ_NATURES, QUIZ_STARTER_SPECIES, quizQuestionCount } from './quiz-sitting';
import type { QuizLength } from './quiz-sitting';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The quiz scene, opened by Play on a save that a reload left between the
 * quiz's result and the beach, picks up at the step it was on: the starter
 * choice, the reveal and the partner pick, never the questions again and
 * never the square without a Partner (player report, launch day 2026-12-02).
 * And the starter is the one the player CHOSE of the nature's two (owner
 * 2026-12-02), every one of the 32 reachable. The save is the
 * real `SaveService` over fake collections; the scene is a prototype
 * stand-in, as `arrival-routing.spec.ts` drives it.
 */
type Row = Record<string, unknown>;
const NATURE = 'Hardy';
const STARTER = QUIZ_STARTERS[NATURE][0];
/** True for the three `nature` offers: its pair and its newcomer. */
const suitsNature = (nature: string, species: string) =>
    QUIZ_STARTERS[nature].includes(species) || QUIZ_NEWCOMERS[nature].species === species;
const PARTNER = 'Pikachu';

/** The real question pool, as the scene reads it from the English pack. */
function packText(key: string): unknown {
    const questions = EN.personality_quiz.questions as Record<string, unknown>;
    if (key === 'personality_quiz.questions') return questions;
    const id = /^personality_quiz\.questions\.(.+)$/.exec(key)?.[1];
    return id ? questions[id] : key;
}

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
    /**
     * A fresh scene: what a page load (or a reload) builds. `choose` is the
     * pair index the player picks, or a species named outright (one taken
     * from the full list after "None of these, let me choose"); `gender` is the one
     * the dialog's card showed, omitted for a result that carries none, and
     * `genderChosen` says the confirm step asked the player.
     */
    const scene = (opts: {
        /** How each partner pick ends, in order: answered, still open at a reload, or closed with no pick. */
        partnerPick?: 'answer' | 'reload' | readonly ('answer' | 'reload' | 'close')[];
        choose?: 0 | 1 | 'reload' | { species: string };
        gender?: 'M' | 'F';
        genderChosen?: true;
        questions?: 'pack';
    } = {}) => {
        const { partnerPick = 'answer', choose = 0 } = opts;
        const picks = typeof partnerPick === 'string' ? [] : [...partnerPick];
        const nextPick = () => (typeof partnerPick === 'string' ? partnerPick : picks.shift() ?? 'answer');
        const active = { value: true };
        const opened: unknown[] = [];
        const data = new Map<unknown, unknown>();
        const stand = Object.assign(Object.create(PersonalityQuizScene.prototype), {
            trans: { instant: (key: string) =>
                opts.questions === 'pack' ? packText(key) : key === 'personality_quiz.questions'
                    ? { q1: { title: 'q1', options: { 0: { text: 'a' } } } } : key },
            logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn() },
            menuController: { openMenu: vi.fn(), clear: vi.fn() },
            uiSfx: { play: vi.fn() },
            sound: { stopAll: vi.fn() },
            databaseService: TestBed.inject(DatabaseService),
            saveService: save, storyState,
            guildRegistry: { register: vi.fn(async () => undefined) },
            session: { reannounceIdentity: vi.fn(async () => undefined) },
            dialogService: {
                open: vi.fn((component: unknown, config?: { data?: unknown }) => {
                    opened.push(component);
                    data.set(component, config?.data);
                    if (component === StarterChoiceDialogComponent) {
                        const pair = (config?.data as StarterChoiceData).pair;
                        if (choose === 'reload') return { closed: NEVER };
                        const species = typeof choose === 'number' ? pair[choose] : choose.species;
                        const result: StarterChoiceResult = {
                            species,
                            ...(opts.gender ? { gender: opts.gender } : {}),
                            ...(opts.genderChosen ? { genderChosen: true } : {}),
                        };
                        return { closed: of(result) };
                    }
                    if (component === PartnerSelectDialogComponent) {
                        // As the real pick: never the starter it is told to leave out.
                        const excluded = (config?.data as PartnerSelectData).excludeSpecies;
                        const pick = nextPick();
                        if (pick === 'close') return { closed: of(undefined) };
                        return { closed: pick === 'answer' ? of(excluded === PARTNER ? 'Meowth' : PARTNER) : NEVER };
                    }
                    return { closed: of(undefined) };
                }),
            },
            transitionTo: vi.fn(async () => undefined),
            transitionToKey: vi.fn(),
            scene: { isActive: () => active.value },
        });
        return {
            stand, opened, active,
            choiceData: () => data.get(StarterChoiceDialogComponent) as StarterChoiceData | undefined,
            partnerData: () => data.get(PartnerSelectDialogComponent) as PartnerSelectData | undefined,
            init: (initData?: object) => stand['onInit'](initData) as Promise<void>,
        };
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
        expect(second.opened).toEqual([StoryTextDialogComponent, StoryTextDialogComponent, PartnerSelectDialogComponent]);
        const roster = await f.save.getRoster();
        expect(roster.map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
        expect((await f.save.getProfile()).partnerRosterId).toBe(roster.find(r => r.species === PARTNER)?.id);
        expect(second.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
        expect(await f.save.onboardingOwed()).toBeNull();
    });

    describe('a save whose first run cannot be read is never asked the quiz again', () => {
        /** The scene's start and the loading card's Try again, as far as the quiz asks for them. */
        const onCard = (stand: object) => {
            const askRetry = vi.fn((_key: string, _options: { retry: () => void }) => undefined);
            Object.assign(stand, {
                sceneLoading: { begin: vi.fn(), askRetry },
                events: { on: vi.fn(), off: vi.fn() },
                load: { state: 0 },
            });
            return askRetry;
        };

        it('one failed read is read again, and the partner pick resumes', async () => {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            const s = f.scene();
            const askRetry = onCard(s.stand);
            vi.spyOn(f.save, 'onboardingOwed').mockRejectedValueOnce(new Error('The read failed'));
            await s.init();
            expect(s.stand.menuController.openMenu).not.toHaveBeenCalled();
            expect(askRetry).not.toHaveBeenCalled();
            expect((await f.save.getRoster()).map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
            expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
        });

        it('while it goes on failing the card offers Try again, and that one resumes', async () => {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            const s = f.scene();
            const askRetry = onCard(s.stand);
            const owed = vi.spyOn(f.save, 'onboardingOwed').mockRejectedValue(new Error('The read failed'));
            const started = s.init();
            await vi.waitFor(() => expect(askRetry).toHaveBeenCalledTimes(1));
            expect(s.stand.menuController.openMenu).not.toHaveBeenCalled();
            expect(s.opened).toEqual([]);
            owed.mockRestore();
            askRetry.mock.calls[0][1].retry();
            await started;
            expect(s.stand.menuController.openMenu).not.toHaveBeenCalled();
            expect(await f.save.getRoster()).toHaveLength(2);
        });
    });

    describe('the partner pick never ends in the square without a Partner (player report 2026-12-03)', () => {
        const picks = (opened: unknown[]) => opened.filter(c => c === PartnerSelectDialogComponent).length;

        it('the first run\'s pick closed with no choice is asked again, then the beach', async () => {
            const f = fixture();
            const s = f.scene({ partnerPick: ['close', 'answer'] });
            await s.init();
            s.stand['natureScores'] = { [NATURE]: 3 };
            await s.stand['processQuizResults']();
            expect(picks(s.opened)).toBe(2);
            expect((await f.save.getRoster()).map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
            expect(s.stand.transitionTo).toHaveBeenCalledTimes(1);
            expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
            expect(await f.save.onboardingOwed()).toBeNull();
        });

        it('a resumed pick closed with no choice is asked again, then the beach', async () => {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            const s = f.scene({ partnerPick: ['close', 'close', 'answer'] });
            await s.init();
            expect(picks(s.opened)).toBe(3);
            expect(s.stand.transitionTo).toHaveBeenCalledTimes(1);
            expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
            expect(await f.save.onboardingOwed()).toBeNull();
        });

        it('a Partner that failed to save is asked for again', async () => {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            const real = f.save.recruitPartner.bind(f.save);
            const recruit = vi.spyOn(f.save, 'recruitPartner')
                .mockRejectedValueOnce(new Error('QuotaExceededError'))
                .mockImplementation(real);
            const s = f.scene();
            await s.init();
            expect(recruit).toHaveBeenCalledTimes(2);
            expect(picks(s.opened)).toBe(2);
            expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
            expect(await f.save.onboardingOwed()).toBeNull();
        });

        it('a pick closed because the scene left goes nowhere and writes nothing: the next Play resumes there', async () => {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            const s = f.scene({ partnerPick: ['close'] });
            s.active.value = false;
            await s.init();
            expect(picks(s.opened)).toBe(1);
            expect(s.stand.transitionTo).not.toHaveBeenCalled();
            expect(s.stand.transitionToKey).not.toHaveBeenCalled();
            expect(await f.save.getRoster()).toHaveLength(1);
            expect(await f.save.onboardingOwed()).toBe('partner');
        });
    });

    it('a reload inside completeQuiz asks the saved verdict\'s choice again, then the pick', async () => {
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z', quizNature: NATURE } });
        const s = f.scene();
        await s.init();
        const roster = await f.save.getRoster();
        expect(roster.map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
        expect((await f.save.getProfile()).heroRosterId).toBe(roster.find(r => r.species === STARTER)?.id);
        expect(s.opened).toEqual([StoryTextDialogComponent, StarterChoiceDialogComponent, StoryTextDialogComponent,
            PartnerSelectDialogComponent]);
        expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
    });

    it('a reload on the starter choice comes back to the same two, and the second chosen is the starter', async () => {
        const f = fixture();
        const first = f.scene({ choose: 'reload' });
        await first.init();
        first.stand['natureScores'] = { [NATURE]: 3 };
        void first.stand['processQuizResults']();
        await vi.waitFor(() => expect(first.opened).toContain(StarterChoiceDialogComponent));
        // The verdict is saved and no starter is: Play owes the choice.
        expect(await f.save.onboardingOwed()).toBe('starter');
        expect((await f.save.getProfile()).quizNature).toBe(NATURE);
        expect(await f.save.getRoster()).toEqual([]);

        const second = f.scene({ choose: 1 });
        await second.init();
        expect(second.stand.menuController.openMenu).not.toHaveBeenCalled();
        expect(second.choiceData()?.pair).toEqual(QUIZ_STARTERS[NATURE]);
        const chosen = QUIZ_STARTERS[NATURE][1];
        const profile = await f.save.getProfile();
        const roster = await f.save.getRoster();
        expect(roster.find(r => r.id === profile.heroRosterId)?.species).toBe(chosen);
        expect(second.partnerData()?.excludeSpecies).toBe(chosen);
        expect(second.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species: chosen }), 'quiz', { nature: NATURE });
        expect(second.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
        expect(await f.save.onboardingOwed()).toBeNull();
    });

    it('the stamp with no verdict asks the quiz again, and its result still picks the Partner', async () => {
        const f = fixture({ profile: { quizCompletedAt: '2026-12-02T10:00:00.000Z' } });
        const s = f.scene();
        await s.init();
        expect(s.stand.menuController.openMenu).toHaveBeenCalledTimes(1);
        s.stand['natureScores'] = { [NATURE]: 3 };
        await s.stand['processQuizResults']();
        expect(s.opened).toEqual([StoryTextDialogComponent, StarterChoiceDialogComponent, StoryTextDialogComponent,
            PartnerSelectDialogComponent]);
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

describe('the starter is the one the player chose of the nature\'s two', () => {
    const pairs = Object.entries(QUIZ_STARTERS).flatMap(([nature, pair]) =>
        ([0, 1] as const).map(index => ({ nature, index, species: pair[index] })));

    it('covers all 32 entries of the 16 pairs', () => {
        expect(pairs).toHaveLength(32);
    });

    it.each(pairs)('$nature, column $index: $species', async ({ nature, index, species }) => {
        const f = fixture();
        const s = f.scene({ choose: index });
        await s.init();
        s.stand['natureScores'] = { [nature]: 4 };
        await s.stand['processQuizResults']();
        // Both of the nature's Pokémon were offered, in the table's order.
        expect(s.choiceData()?.pair).toEqual(QUIZ_STARTERS[nature]);
        // The choice is the starter, the hero, filed with the register as a quiz starter…
        const profile = await f.save.getProfile();
        const roster = await f.save.getRoster();
        const hero = roster.find(r => r.id === profile.heroRosterId);
        expect(hero?.species).toBe(species);
        expect(hero?.partySlot).toBe(0);
        // …with the nature that suits it, as the hero's and as its own.
        expect(profile.quizNature).toBe(nature);
        expect(hero?.quizNature).toBe(nature);
        expect(await f.save.heroNature()).toBe(nature);
        expect(s.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species }), 'quiz', { nature });
        // …and the partner pick that follows never offers it.
        expect(s.partnerData()?.excludeSpecies).toBe(species);
    });

    it('a tent retake offers the pair and adds the chosen one, with no partner pick', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner(PARTNER);
        const s = f.scene({ choose: 1 });
        await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        s.stand['natureScores'] = { Jolly: 4 };
        await s.stand['processQuizResults']();
        expect(s.choiceData()?.pair).toEqual(['Totodile', 'Eevee']);
        expect(s.opened).not.toContain(PartnerSelectDialogComponent);
        expect((await f.save.getRoster()).map(r => r.species).sort()).toEqual(['Eevee', PARTNER, STARTER].sort());
        // The story's hero is still the first quiz's starter, and keeps its
        // own nature: the retake's is the Eevee's (player report 2026-12-02).
        const profile = await f.save.getProfile();
        const roster = await f.save.getRoster();
        expect(roster.find(r => r.id === profile.heroRosterId)?.species).toBe(STARTER);
        expect(profile.quizNature).toBe(NATURE);
        expect(await f.save.heroNature()).toBe(NATURE);
        const eevee = roster.find(r => r.species === 'Eevee')!;
        expect(eevee.quizNature).toBe('Jolly');
        expect(await f.save.natureOf(eevee)).toBe('Jolly');
        expect(s.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Eevee' }), 'quiz', { nature: 'Jolly' });
    });

    /** What the town draws after a page load: the same save, read by a new `SaveService`. */
    async function townAfterReload() {
        const db = TestBed.inject(DatabaseService);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
        return TestBed.inject(SaveService).getTownLook();
    }

    it.each([['no Town look', false], ['the old starter as the Town look', true]] as const)(
        'the town draws a retake\'s starter, after a reload too, and a leader swap by hand still works (%s)',
        async (_label, townLook) => {
            const f = fixture();
            const old = await f.save.completeQuiz(NATURE, STARTER);
            const partner = await f.save.recruitPartner(PARTNER);
            if (townLook) await f.save.setTownLook(old.id);
            const s = f.scene({ choose: 1, gender: 'M', genderChosen: true });
            await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
            s.stand['natureScores'] = { Jolly: 4 };
            await s.stand['processQuizResults']();

            const town = await f.save.getTownLook();
            expect(town.leader).toEqual(expect.objectContaining({ species: 'Eevee', gender: 'M', partySlot: 0 }));
            expect(town.look?.id).toBe(town.leader?.id);
            // The old leader keeps a place on the team, and a party hears of the new one.
            expect((await f.save.getParty()).map(r => r.id)).toEqual([town.leader!.id, partner.id, old.id]);
            expect(s.stand.session.reannounceIdentity).toHaveBeenCalledTimes(1);

            const reloaded = await townAfterReload();
            expect(reloaded.look?.species).toBe('Eevee');

            const save = TestBed.inject(SaveService);
            await save.setLeader(old.id);
            expect((await save.getTownLook()).look?.id).toBe(old.id);
            expect((await townAfterReload()).look?.id).toBe(old.id);
        });

    it('a tent retake on a full roster says the remedy and goes back, with no choice and no starter (doc 93 §5.3)', async () => {
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner(PARTNER);
        const full = vi.spyOn(f.save, 'canAddToRoster').mockResolvedValue(false);
        const s = f.scene({ choose: 1 });
        await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        s.stand['natureScores'] = { Jolly: 4 };
        await s.stand['processQuizResults']();
        expect(full).toHaveBeenCalled();
        expect(s.opened).not.toContain(StarterChoiceDialogComponent);
        const said = (s.stand.dialogService.open as ReturnType<typeof vi.fn>).mock.calls
            .filter(([component]) => component === StoryTextDialogComponent)
            .flatMap(([, config]) => (config as { data: { lines: unknown[] } }).data.lines);
        expect(said).toContain('story.register.cap.full_hint');
        expect((await f.save.getRoster()).map(r => r.species).sort()).toEqual([PARTNER, STARTER].sort());
        expect(s.stand.transitionToKey).toHaveBeenCalledWith(Scenes.DistrictNorth, { from: Scenes.PersonalityQuiz });
    });

    it('the report: a Pikachu hero (Brave) and a Sassy retake leave Pikachu Brave and the Riolu Sassy', async () => {
        const f = fixture();
        const first = f.scene({ choose: 0 });
        await first.init();
        first.stand['natureScores'] = { Brave: 4 };
        await first.stand['processQuizResults']();
        const retake = f.scene({ choose: 0 });
        await retake.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        retake.stand['natureScores'] = { Sassy: 4 };
        await retake.stand['processQuizResults']();

        const profile = await f.save.getProfile();
        const roster = await f.save.getRoster();
        const hero = roster.find(r => r.id === profile.heroRosterId)!;
        const riolu = roster.find(r => r.species === 'Riolu')!;
        expect(hero.species).toBe('Pikachu');
        expect(await f.save.heroNature()).toBe('Brave');
        expect(await f.save.natureOf(hero)).toBe('Brave');
        expect(await f.save.natureOf(riolu)).toBe('Sassy');
        expect(profile.quizNature).toBe('Brave');
    });
});

/**
 * A starter chosen outside the verdict's three is the player's own pick, and
 * carries no nature: the verdict named three other Pokémon, and showing it
 * beside this one is the report of 2026-12-02 ("Pikachu as Sassy"). It is
 * filed with the register all the same, with no nature, and the register
 * picks one that suits it (#5850): a hero unsealed beside a sealed Partner
 * was the report of 2026-12-06.
 */
describe('"None of these, let me choose": any of the thirty-five, a nature only where it suits (owner 2026-12-02)', () => {
    it('lists the nineteen starters, the fifteen newcomers and Klefki, the one extra', () => {
        expect(QUIZ_STARTER_SPECIES).toHaveLength(19);
        expect(NEWCOMER_STARTER_SPECIES).toHaveLength(15);
        expect(CHOOSABLE_STARTER_SPECIES).toEqual([...QUIZ_STARTER_SPECIES, ...NEWCOMER_STARTER_SPECIES, 'Klefki'].sort());
    });

    it.each(CHOOSABLE_STARTER_SPECIES.map(species => [species]))('first run: %s from the grid on a Hardy verdict', async species => {
        const f = fixture();
        const s = f.scene({ choose: { species } });
        await s.init();
        s.stand['natureScores'] = { [NATURE]: 4 };
        await s.stand['processQuizResults']();
        const profile = await f.save.getProfile();
        const roster = await f.save.getRoster();
        const hero = roster.find(r => r.id === profile.heroRosterId);
        expect(hero?.species).toBe(species);
        expect(hero?.partySlot).toBe(0);
        const suits = suitsNature(NATURE, species);
        // The verdict's nature only on one of its own three; never beside another species.
        expect(profile.quizNature).toBe(suits ? NATURE : null);
        expect(hero?.quizNature).toBe(suits ? NATURE : undefined);
        expect(await f.save.heroNature()).toBe(suits ? NATURE : null);
        expect(s.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species }), 'quiz', suits ? { nature: NATURE } : {});
        expect(s.partnerData()?.excludeSpecies).toBe(species);
        expect(s.stand.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
    });

    it('tent retakes: every one of the thirty-five joins from the grid, with no partner pick', async () => {
        let now = Date.UTC(2026, 11, 2);
        vi.spyOn(Date, 'now').mockImplementation(() => now++);
        try {
            const f = fixture();
            await f.save.completeQuiz(NATURE, STARTER);
            await f.save.recruitPartner(PARTNER);
            for (const species of CHOOSABLE_STARTER_SPECIES) {
                const s = f.scene({ choose: { species } });
                await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
                s.stand['natureScores'] = { Calm: 4 };
                await s.stand['processQuizResults']();
                expect(s.opened, species).not.toContain(PartnerSelectDialogComponent);
                expect(s.stand.guildRegistry.register, species).toHaveBeenCalledWith(
                    expect.objectContaining({ species }), 'quiz',
                    suitsNature('Calm', species) ? { nature: 'Calm' } : {});
            }
            const roster = await f.save.getRoster();
            const joined = roster.filter(r => r.origin === 'quiz').map(r => r.species);
            // The first quiz's starter, then each of the full list once.
            expect(joined.slice().sort()).toEqual([STARTER, ...CHOOSABLE_STARTER_SPECIES].sort());
            const profile = await f.save.getProfile();
            expect(roster.find(r => r.id === profile.heroRosterId)?.species).toBe(STARTER);
            // The hero keeps the first quiz's nature; each retake starter has
            // Calm only where Calm suits it.
            expect(profile.quizNature).toBe(NATURE);
            for (const entry of roster.filter(r => r.origin === 'quiz' && r.id !== profile.heroRosterId)) {
                expect(await f.save.natureOf(entry), entry.species)
                    .toBe(suitsNature('Calm', entry.species) ? 'Calm' : null);
            }
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('a reload on the grid comes back to the choice, and the grid\'s pick is the starter', async () => {
        const f = fixture();
        const first = f.scene({ choose: 'reload' });
        await first.init();
        first.stand['natureScores'] = { [NATURE]: 3 };
        void first.stand['processQuizResults']();
        await vi.waitFor(() => expect(first.opened).toContain(StarterChoiceDialogComponent));
        expect(await f.save.onboardingOwed()).toBe('starter');

        const second = f.scene({ choose: { species: 'Riolu' }, gender: 'M' });
        await second.init();
        expect(second.choiceData()?.pair).toEqual(QUIZ_STARTERS[NATURE]);
        const profile = await f.save.getProfile();
        const hero = (await f.save.getRoster()).find(r => r.id === profile.heroRosterId);
        // Riolu sits in the table's male column (Sassy's first): male, whatever the result said.
        expect(hero).toEqual(expect.objectContaining({ species: 'Riolu', gender: 'M' }));
        // Hardy suits Torchic, Treecko and Popplio: the Riolu has no nature, and the
        // pending verdict is gone with the choice.
        expect(profile.quizNature).toBeNull();
        expect(await f.save.heroNature()).toBeNull();
        expect(second.partnerData()?.excludeSpecies).toBe('Riolu');
        expect(second.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Riolu' }), 'quiz', {});
    });

    it('a reload on the partner pick after a free pick shows the starter with no nature beside it', async () => {
        const f = fixture();
        await f.save.recordQuizVerdict('Sassy');
        await f.save.completeQuiz('Sassy', 'Pikachu');
        const s = f.scene();
        const said: string[] = [];
        s.stand['say'] = vi.fn(async (lines: { text: string }[]) => {
            said.push(...lines.map(line => line.text));
        });
        await s.init();
        expect(said).not.toContain('personality_quiz.reveal.nature');
        expect(said).toContain('personality_quiz.reveal.species');
        expect(s.opened).toEqual([PartnerSelectDialogComponent]);
    });

    it('a species that is no starter falls back to the pair\'s first', async () => {
        const f = fixture();
        const s = f.scene({ choose: { species: 'Mewtwo' } });
        await s.init();
        s.stand['natureScores'] = { [NATURE]: 4 };
        await s.stand['processQuizResults']();
        const profile = await f.save.getProfile();
        expect((await f.save.getRoster()).find(r => r.id === profile.heroRosterId)?.species).toBe(STARTER);
    });
});

describe('the gender the card showed is the one registered (owner 2026-12-02)', () => {
    afterEach(() => vi.restoreAllMocks());

    /** One sitting won by `NATURE`, the dialog answering `choose` / `gender`; the hero it saved. */
    async function sitting(opts: { choose: 0 | 1 | { species: string }; gender?: 'M' | 'F'; genderChosen?: true }) {
        TestBed.resetTestingModule();
        const f = fixture();
        const s = f.scene(opts);
        await s.init();
        s.stand['natureScores'] = { [NATURE]: 4 };
        await s.stand['processQuizResults']();
        const profile = await f.save.getProfile();
        return { hero: (await f.save.getRoster()).find(r => r.id === profile.heroRosterId), s };
    }

    it.each([[0, 'M'], [1, 'F']] as const)('the pair\'s %s is %s, against the roll either way', async (column, gender) => {
        // A roll that would give the other gender: Math.random under 0.875 is male for these starters.
        vi.spyOn(Math, 'random').mockReturnValue(gender === 'M' ? 0.99 : 0.01);
        const { hero, s } = await sitting({ choose: column, gender });
        expect(hero?.species).toBe(QUIZ_STARTERS[NATURE][column]);
        expect(hero?.gender).toBe(gender);
        expect(s.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ gender }), 'quiz', { nature: NATURE });
    });

    it.each(QUIZ_NATURES.map(nature => [nature]))('%s\'s newcomer is a hero with the table\'s nature and gender, on the first quiz and on a retake', async nature => {
        const { species, gender } = QUIZ_NEWCOMERS[nature];
        // A roll that would give the other gender, and a result that carries it: the row wins over both.
        const other = gender === 'M' ? 'F' : 'M';
        vi.spyOn(Math, 'random').mockReturnValue(gender === 'M' ? 0.99 : 0.01);
        const f = fixture();
        const first = f.scene({ choose: { species }, gender: other });
        await first.init();
        expect(first.choiceData()).toBeUndefined();
        first.stand['natureScores'] = { [nature]: 4 };
        await first.stand['processQuizResults']();
        expect(first.choiceData()).toEqual(expect.objectContaining({ pair: QUIZ_STARTERS[nature], newcomer: QUIZ_NEWCOMERS[nature] }));
        const profile = await f.save.getProfile();
        const hero = (await f.save.getRoster()).find(r => r.id === profile.heroRosterId)!;
        expect(hero).toEqual(expect.objectContaining({ species, gender, quizNature: nature, partySlot: 0 }));
        expect(profile.quizNature).toBe(nature);
        expect(await f.save.heroNature()).toBe(nature);

        // The tent: another sitting, the same verdict, a second starter beside the hero.
        TestBed.resetTestingModule();
        const g = fixture();
        await g.save.completeQuiz('Brave', 'Pikachu');
        await g.save.recruitPartner('Meowth');
        const retake = g.scene({ choose: { species }, gender });
        await retake.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        retake.stand['natureScores'] = { [nature]: 4 };
        await retake.stand['processQuizResults']();
        const joined = (await g.save.getRoster()).find(r => r.species === species)!;
        expect(joined).toEqual(expect.objectContaining({ gender, quizNature: nature, origin: 'quiz' }));
        expect(await g.save.natureOf(joined)).toBe(nature);
        expect(await g.save.heroNature()).toBe('Brave');
        expect(retake.stand.guildRegistry.register).toHaveBeenCalledWith(
            expect.objectContaining({ species, gender }), 'quiz', { nature });
    });

    it.each(['M', 'F'] as const)('a tie from the grid keeps the dialog\'s roll: %s', async gender => {
        // Mudkip sits once in each column, so its tile showed a roll.
        vi.spyOn(Math, 'random').mockReturnValue(gender === 'M' ? 0.99 : 0.01);
        const { hero } = await sitting({ choose: { species: 'Mudkip' }, gender });
        expect(hero).toEqual(expect.objectContaining({ species: 'Mudkip', gender }));
    });

    it('a result against the rule where the rule is fixed is put right, never saved', async () => {
        expect((await sitting({ choose: 0, gender: 'F' })).hero?.gender).toBe('M');
        expect((await sitting({ choose: 1, gender: 'M' })).hero?.gender).toBe('F');
        // Riolu leans male (Sassy's first), Eevee female (Jolly's second).
        expect((await sitting({ choose: { species: 'Riolu' }, gender: 'F' })).hero?.gender).toBe('M');
        expect((await sitting({ choose: { species: 'Eevee' }, gender: 'M' })).hero?.gender).toBe('F');
        // A species that is no starter is the pair's first, male.
        expect((await sitting({ choose: { species: 'Mewtwo' }, gender: 'F' })).hero).toEqual(
            expect.objectContaining({ species: STARTER, gender: 'M' }));
    });

    it.each([
        ['Shinx', 'F'], ['Riolu', 'F'], ['Phanpy', 'F'], ['Eevee', 'M'], ['Skitty', 'M'], ['Vulpix', 'M'],
    ] as const)('a %s the player made %s in the full list is saved so, on the first quiz and on a retake', async (species, gender) => {
        const { hero, s } = await sitting({ choose: { species }, gender, genderChosen: true });
        expect(hero).toEqual(expect.objectContaining({ species, gender }));
        expect(s.stand.guildRegistry.register).toHaveBeenCalledWith(expect.objectContaining({ species, gender }), 'quiz', {});

        TestBed.resetTestingModule();
        const f = fixture();
        await f.save.completeQuiz('Brave', 'Pikachu');
        await f.save.recruitPartner('Meowth');
        const retake = f.scene({ choose: { species }, gender, genderChosen: true });
        await retake.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
        retake.stand['natureScores'] = { [NATURE]: 4 };
        await retake.stand['processQuizResults']();
        expect((await f.save.getRoster()).find(r => r.species === species)).toEqual(
            expect.objectContaining({ gender, origin: 'quiz' }));
    });

    it('a gender chosen after a reload on the choice is kept too', async () => {
        const f = fixture();
        await f.save.recordQuizVerdict(NATURE);
        const s = f.scene({ choose: { species: 'Shinx' }, gender: 'F', genderChosen: true });
        await s.init();
        const { heroRosterId } = await f.save.getProfile();
        expect((await f.save.getRoster()).find(r => r.id === heroRosterId)).toEqual(
            expect.objectContaining({ species: 'Shinx', gender: 'F' }));
    });

    it('one of the nature\'s own three keeps a gender chosen in the list, and its nature', async () => {
        const { hero } = await sitting({ choose: 0, gender: 'F', genderChosen: true });
        expect(hero).toEqual(expect.objectContaining({ species: STARTER, gender: 'F', quizNature: NATURE }));
    });

    it('a chosen gender on a species that is no starter does not follow to the fallback', async () => {
        const { hero } = await sitting({ choose: { species: 'Mewtwo' }, gender: 'F', genderChosen: true });
        expect(hero).toEqual(expect.objectContaining({ species: STARTER, gender: 'M' }));
    });

    it('completeQuiz still rolls when given none, and never saves a gender the species cannot have', async () => {
        const f = fixture();
        const rolled = await f.save.completeQuiz(NATURE, STARTER);
        expect(['M', 'F']).toContain(rolled.gender);
        const tauros = await f.save.completeQuiz(NATURE, 'Tauros', 'F');
        expect(tauros.gender).toBe('M');
        const magnemite = await f.save.completeQuiz(NATURE, 'Magnemite', 'M');
        expect(magnemite.gender).toBeUndefined();
    });
});

describe('a tent retake is the same fair sitting as the first quiz (owner 2026-12-02)', () => {
    /**
     * The real scene, retaken at the tent over and over by a player who
     * answers at random: it asks the length, draws its questions, scores them
     * and offers the verdict's pair exactly as the first run does
     * (`startSitting`, `processQuizResults`), so every nature comes up and the
     * choice is open. `Math.random` (the scene's draw and tie-break) is a
     * seeded stream here, so the run is the same every time.
     */
    const RETAKES = 320;
    afterEach(() => vi.restoreAllMocks());

    it(`reaches all sixteen natures over ${RETAKES} retakes, each sitting its full length with no repeat`, async () => {
        const random = mulberry32(0x7e47);
        vi.spyOn(Math, 'random').mockImplementation(random);
        // A roster id is the species and the millisecond: hundreds of retakes
        // in one test would share milliseconds no player's could.
        let now = Date.UTC(2026, 11, 2);
        vi.spyOn(Date, 'now').mockImplementation(() => now++);
        const f = fixture();
        await f.save.completeQuiz(NATURE, STARTER);
        await f.save.recruitPartner(PARTNER);
        const verdicts: Record<string, number> = Object.fromEntries(QUIZ_NATURES.map(nature => [nature, 0]));
        const offered = new Set<string>();
        for (let retake = 0; retake < RETAKES; retake++) {
            const length: QuizLength = QUIZ_LENGTHS[retake % QUIZ_LENGTHS.length];
            const s = f.scene({ choose: (retake % 2) as 0 | 1, questions: 'pack' });
            await s.init({ returnTo: { scene: Scenes.DistrictNorth, spawn: Scenes.PersonalityQuiz } });
            const menus = s.stand.menuController.openMenu.mock.calls as [MenuOption[]][];
            // The length choice first, Standard on row 0.
            menus[0][0][QUIZ_LENGTHS.indexOf(length)].action?.();
            const asked = new Set<string>();
            for (let answered = 0; answered < quizQuestionCount(length); answered++) {
                const options = menus[answered + 1][0];
                asked.add(options[0].description ?? '');
                // The menu types an action as void; the scene's answer is async, and is awaited here.
                await (options[Math.floor(random() * options.length)].action?.() as unknown as Promise<void>);
            }
            expect(menus, `retake ${retake}: one menu per question after the length`).toHaveLength(quizQuestionCount(length) + 1);
            expect(asked.size, `retake ${retake} repeated a question`).toBe(quizQuestionCount(length));
            // The sitting's verdict is its starter's own nature: always one of the pair here.
            const newest = (await f.save.getRoster()).reduce((a, b) => (a.recruitedAt > b.recruitedAt ? a : b));
            const nature = newest.quizNature!;
            verdicts[nature]++;
            expect(s.choiceData()?.pair).toEqual(QUIZ_STARTERS[nature]);
            expect(s.opened).not.toContain(PartnerSelectDialogComponent);
            offered.add(QUIZ_STARTERS[nature][retake % 2]);
        }
        for (const nature of QUIZ_NATURES) expect(verdicts[nature], nature).toBeGreaterThan(0);
        // No nature runs away with the retakes either (even is 20 of 320).
        expect(Math.max(...Object.values(verdicts))).toBeLessThanOrEqual(2 * RETAKES / QUIZ_NATURES.length + 10);
        // The hero is still the first quiz's starter; every retake only added one.
        const profile = await f.save.getProfile();
        expect((await f.save.getRoster()).find(r => r.id === profile.heroRosterId)?.species).toBe(STARTER);
        expect(offered.size).toBeGreaterThan(12);
    });
});

describe('onboardingOwed', () => {
    const done = '2026-12-02T10:00:00.000Z';
    const none = { storyBegun: false, tutorialRecorded: false };
    it.each([
        ['no quiz yet', { rosterIds: [], ...none }, null],
        ['stamped, no starter', { quizCompletedAt: done, rosterIds: [], ...none }, 'starter'],
        ['starter only', { quizCompletedAt: done, rosterIds: ['a'], ...none }, 'partner'],
        ['partner recorded', { quizCompletedAt: done, partnerRosterId: 'b', rosterIds: ['a', 'b'], ...none }, null],
        ['partner recorded but gone', { quizCompletedAt: done, partnerRosterId: 'b', rosterIds: ['a'], ...none }, 'partner'],
        ['a second member cast() adopts', { quizCompletedAt: done, rosterIds: ['a', 'b'], ...none }, null],
        ['a solo save whose cold open is recorded', { quizCompletedAt: done, rosterIds: ['a'], ...none, storyBegun: true }, null],
        ['a solo save whose tutorial is recorded (a skip)', { quizCompletedAt: done, rosterIds: ['a'], ...none, tutorialRecorded: true }, null],
    ] as const)('%s', (_name, save, expected) => {
        expect(onboardingOwed(save)).toBe(expected);
    });
});
