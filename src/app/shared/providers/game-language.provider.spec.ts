import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { TranslateLoader, TranslateService, type TranslationObject } from '@ngx-translate/core';
import { provideTranslation } from '@singularity/ngx-utils';
import { Subject, config as rxjsConfig, of, throwError, type Observable } from 'rxjs';
import { provideGameLanguage } from './game-language.provider';

const STORAGE_KEY = 'pmd:ui-settings';

/** One pack per language, each holding its own code under `who`. */
function pack(lang: string): TranslationObject {
    return { who: lang, ...(lang === 'en' ? { onlyEnglish: 'english row' } : {}) };
}

/**
 * The boot the app makes (`app.config.ts`): ngx-utils' `provideTranslation`,
 * this app's loader in place of the shared one, then `provideGameLanguage`.
 * `held` languages answer only when the spec releases them.
 */
function boot(options: { browser?: string; saved?: string; held?: string[]; failing?: string[] } = {}) {
    if (options.browser !== undefined) {
        vi.spyOn(navigator, 'languages', 'get').mockReturnValue([options.browser]);
    }
    if (options.saved) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1, language: options.saved }));
    }
    const requested: string[] = [];
    const gates = new Map<string, Subject<TranslationObject>>();
    const loader: TranslateLoader = {
        getTranslation(lang: string): Observable<TranslationObject> {
            requested.push(lang);
            if (options.failing?.includes(lang)) return throwError(() => new Error(`no ${lang}`));
            if (options.held?.includes(lang)) {
                const gate = new Subject<TranslationObject>();
                gates.set(lang, gate);
                return gate;
            }
            return of(pack(lang));
        },
    };
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideTranslation('en'),
            { provide: TranslateLoader, useValue: loader },
            provideGameLanguage(),
        ],
    });
    const translate = TestBed.inject(TranslateService);
    const init = TestBed.inject(ApplicationInitStatus);
    const release = (lang: string) => {
        const gate = gates.get(lang)!;
        gate.next(pack(lang));
        gate.complete();
    };
    return { translate, init, requested, release };
}

describe('provideGameLanguage', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        document.documentElement.lang = 'en';
    });

    it('registers all three packs, English as the fallback', async () => {
        const { translate, init } = boot({ browser: 'en-GB' });
        await init.donePromise;
        expect(translate.getLangs()).toEqual(['en', 'es', 'ja']);
        expect(translate.getDefaultLang()).toBe('en');
        expect(translate.currentLang).toBe('en');
    });

    it('follows a browser that prefers Spanish or Japanese on a first boot', async () => {
        const { translate, init } = boot({ browser: 'ja-JP' });
        await init.donePromise;
        expect(translate.currentLang).toBe('ja');
        expect(translate.instant('who')).toBe('ja');
        // A key the pack lacks still reads from English, not as itself
        expect(translate.instant('onlyEnglish')).toBe('english row');
    });

    it('stays in English for a browser language the game has no pack for', async () => {
        const { translate, init, requested } = boot({ browser: 'fr-FR' });
        await init.donePromise;
        expect(translate.currentLang).toBe('en');
        expect(requested).toEqual(['en']);
    });

    it('puts a saved choice ahead of the browser, whichever pack lands last', async () => {
        // The browser's pack is asked for by init and arrives AFTER the
        // chosen one: it still must not take over.
        const { translate, init, release } = boot({ browser: 'ja', saved: 'es', held: ['ja'] });
        await init.donePromise;
        expect(translate.currentLang).toBe('es');
        release('ja');
        expect(translate.currentLang).toBe('es');
        expect(translate.instant('who')).toBe('es');
    });

    it('keeps a saved English over a Spanish browser', async () => {
        const { translate, init, release } = boot({ browser: 'es-ES', saved: 'en', held: ['es'] });
        await init.donePromise;
        release('es');
        expect(translate.currentLang).toBe('en');
        expect(translate.instant('who')).toBe('en');
    });

    it('holds bootstrap until the chosen pack has landed', async () => {
        const { translate, init, release } = boot({ browser: 'en', saved: 'ja', held: ['ja'] });
        let booted = false;
        void init.donePromise.then(() => (booted = true));
        await Promise.resolve();
        await Promise.resolve();
        expect(booted).toBe(false);
        release('ja');
        await init.donePromise;
        expect(booted).toBe(true);
        expect(translate.instant('who')).toBe('ja');
    });

    it('boots in English when the chosen pack cannot be fetched', async () => {
        // ngx-translate's own subscription inside use() has no error
        // handler, so the failure reaches rxjs's unhandled-error hook (and,
        // in the app, the crash reporter) — exactly as a failed English load
        // always has. Caught here so it is asserted rather than leaked.
        const unhandled: unknown[] = [];
        const previous = rxjsConfig.onUnhandledError;
        rxjsConfig.onUnhandledError = error => unhandled.push(error);
        try {
            const { translate, init } = boot({ browser: 'en', saved: 'es', failing: ['es'] });
            await init.donePromise;
            expect(translate.currentLang).toBe('en');
            expect(translate.instant('who')).toBe('en');
            await new Promise(resolve => setTimeout(resolve));
            expect(unhandled).toEqual([new Error('no es')]);
        } finally {
            rxjsConfig.onUnhandledError = previous;
        }
    });
});
