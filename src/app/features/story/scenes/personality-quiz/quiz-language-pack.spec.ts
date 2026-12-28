import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateLoader, TranslateModule, TranslateService, type TranslationObject } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalityQuizScene } from './personality-quiz.scene';
import { QUIZ_LENGTHS, QUIZ_LENGTH_RESUME_KEY, askableQuestionIds, quizQuestionCount } from './quiz-sitting';
import { LanguagePackService } from '../../../../core/services/i18n/language-pack.service';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../../../../core/services/scene/connection-health';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import type { MenuOption } from '../../../../shared/components/menu/menu-option.model';
import EN from '../../../../../../public/i18n/en.json';

/**
 * The quiz on a boot that got no language pack (Sentry PMD-ONLINE-HZ): the
 * real `TranslateService`, `LanguagePackService` and loading curtain, with a
 * loader that answers when the spec says; the scene is a prototype stand-in,
 * as in `onboarding-resume.spec.ts`.
 */
const KEY = Scenes.PersonalityQuiz;
const LOADER_IDLE = 0;
const LOADER_SHUTDOWN = 4;

function setup(options: { loaded?: boolean } = {}) {
    let gate = new Subject<TranslationObject>();
    const asked = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            importProvidersFrom(TranslateModule.forRoot()),
            { provide: TranslateLoader, useValue: { getTranslation: () => { asked(); return (gate = new Subject()); } } },
            { provide: UiSettingsService, useValue: { language: signal('en') } },
            { provide: CONNECTION_HEALTH, useValue: signal('good') },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    if (options.loaded) translate.setTranslation('en', EN);
    translate.currentLang = 'en';
    const loading = TestBed.inject(SceneLoadingService);
    const openMenu = vi.fn<(menu: MenuOption[]) => void>();
    const shutdown = new Set<() => void>();
    const stand = Object.assign(Object.create(PersonalityQuizScene.prototype), {
        trans: { instant: (key: string) => translate.instant(key) },
        languagePack: TestBed.inject(LanguagePackService),
        sceneLoading: loading,
        logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn() },
        menuController: { openMenu, clear: vi.fn() },
        uiSfx: { play: vi.fn() },
        music: { play: vi.fn() },
        databaseService: { saveQuizAnswer: vi.fn(async () => undefined) },
        saveService: { onboardingOwed: async () => null },
        events: {
            on: (event: string, fn: () => void) => { if (event === 'shutdown') shutdown.add(fn); },
            off: (_event: string, fn: () => void) => shutdown.delete(fn),
        },
        load: { state: LOADER_IDLE },
        scene: { key: KEY, isActive: () => true },
    });
    /** Phaser's start of the scene: init, the loader reset, create, and the curtain's lift once that settles. */
    const start = () => {
        void stand['onInit']();
        stand.load.state = LOADER_IDLE;
        loading.markCreated(KEY);
        void Promise.resolve(stand['onCreate']()).then(() => loading.arrive(KEY), () => undefined);
    };
    loading.begin(KEY, { exit: vi.fn(), retry: () => {
        // `scene.restart`: the old visit ends, with the loader left shut down.
        for (const fn of [...shutdown]) fn();
        stand.load.state = LOADER_SHUTDOWN;
        start();
    } });
    return {
        stand, loading, asked, openMenu, start,
        arrive: () => { gate.next(EN); gate.complete(); },
        fail: () => gate.error(new Error('no pack')),
        leave: () => { for (const fn of [...shutdown]) fn(); },
        menu: () => openMenu.mock.calls.at(-1)![0],
    };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

/** The length menu in words, and a sitting of real questions behind it. */
function expectTheQuiz(q: ReturnType<typeof setup>): void {
    expect(q.openMenu).toHaveBeenCalledTimes(1);
    expect(q.menu().map(row => row.label)).toEqual(QUIZ_LENGTHS.map(length => EN.personality_quiz.modes[length]));
    q.menu()[0].action!();
    const titles = Object.values(EN.personality_quiz.questions).map(question => question.title);
    expect(titles).toContain(q.menu()[0].description);
    expect(q.stand['selectedQuestionIds']).toHaveLength(quizQuestionCount(QUIZ_LENGTHS[0]));
}

describe('the quiz without a language pack', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.useFakeTimers();
    });
    afterEach(() => {
        TestBed.inject(SceneLoadingService).clear();
        vi.useRealTimers();
        TestBed.resetTestingModule();
        sessionStorage.clear();
    });

    it('with the pack in, asks for nothing and opens as it always has', async () => {
        const q = setup({ loaded: true });
        q.start();
        await flush();
        expect(q.asked).not.toHaveBeenCalled();
        expectTheQuiz(q);
    });

    it('late: nothing is offered until the pack is in, then the quiz', async () => {
        const q = setup();
        q.start();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(q.openMenu).not.toHaveBeenCalled();
        // The main menu's rows do not stay under the card, still pressable.
        expect(q.stand.menuController.clear).toHaveBeenCalled();
        expect(q.loading.curtain()).toMatchObject({ stalled: false, revealing: false });
        q.arrive();
        await flush();
        expectTheQuiz(q);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(q.loading.curtain()).toBeNull();
    });

    it('failed, then loaded: the card offers Try again, which asks again and opens the quiz', async () => {
        const q = setup();
        q.start();
        await flush();
        q.fail();
        await flush();
        expect(q.openMenu).not.toHaveBeenCalled();
        expect(q.loading.curtain()).toMatchObject({ stalled: true, canRetry: true });
        q.loading.retry();
        await flush();
        expect(q.asked).toHaveBeenCalledTimes(2);
        q.arrive();
        await flush();
        expectTheQuiz(q);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(q.loading.curtain()).toBeNull();
    });

    it('never loaded: Try again is there after every failure, and no menu ever opens', async () => {
        const q = setup();
        q.start();
        for (let round = 1; round <= 3; round++) {
            await flush();
            expect(q.asked).toHaveBeenCalledTimes(round);
            q.fail();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs * 2);
            expect(q.loading.curtain()).toMatchObject({ stalled: true, canRetry: true });
            q.loading.retry();
        }
        expect(q.openMenu).not.toHaveBeenCalled();
    });

    it('no answer by the time limit: the card stalls instead of lifting, and its Try again still leads to the quiz', async () => {
        const q = setup();
        q.start();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
        expect(q.loading.curtain()).toMatchObject({ stalled: true, canRetry: true, revealing: false });
        q.loading.retry();
        await flush();
        q.arrive();
        await flush();
        expectTheQuiz(q);
    });

    it('a pack that lands after the player left opens nothing', async () => {
        const q = setup();
        q.start();
        await flush();
        q.leave();
        q.arrive();
        await flush();
        expect(q.openMenu).not.toHaveBeenCalled();
    });

    it('a reload in the middle of the quiz resumes at its length once the pack is in', async () => {
        sessionStorage.setItem(QUIZ_LENGTH_RESUME_KEY, 'long');
        const q = setup();
        q.start();
        await flush();
        q.arrive();
        await flush();
        expect(q.openMenu).toHaveBeenCalledTimes(1);
        expect(q.stand['selectedQuestionIds']).toHaveLength(quizQuestionCount('long'));
    });

    it('a question that cannot be read is passed over, not a menu that does nothing', () => {
        const q = setup({ loaded: true });
        q.stand['selectedQuestionIds'] = ['nope', '0'];
        q.stand['currentQuestionIndex'] = 0;
        q.stand['updateMenuOptions']();
        expect(q.menu()[0].description).toBe(EN.personality_quiz.questions['0'].title);
    });

    it('only an object with options is a question', () => {
        expect(askableQuestionIds('personality_quiz.questions')).toEqual([]);
        expect(askableQuestionIds(undefined)).toEqual([]);
        expect(askableQuestionIds({ a: 'text', b: {}, c: { options: {} }, d: { options: { 0: { text: 'x' } } } })).toEqual(['d']);
        expect(askableQuestionIds(EN.personality_quiz.questions)).toHaveLength(64);
    });
});
