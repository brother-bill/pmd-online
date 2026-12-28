import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslateLoader, TranslateModule, TranslateService, type TranslationObject } from '@ngx-translate/core';
import { importProvidersFrom, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { LanguagePackService } from './language-pack.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { GameLanguage } from '../../../shared/config/language.config';

/** A session after bootstrap, whose loader answers only when the spec says so. */
function session(options: { saved: GameLanguage; loaded?: GameLanguage[] }) {
    const asked: string[] = [];
    let gates = new Map<string, Subject<TranslationObject>>();
    TestBed.configureTestingModule({
        providers: [
            importProvidersFrom(TranslateModule.forRoot()),
            { provide: TranslateLoader, useValue: { getTranslation: (lang: string) => {
                asked.push(lang);
                const gate = new Subject<TranslationObject>();
                gates.set(lang, gate);
                return gate;
            } } },
            { provide: UiSettingsService, useValue: { language: signal(options.saved) } },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    for (const lang of options.loaded ?? []) translate.setTranslation(lang, { who: lang });
    // What `use('en')` leaves behind at boot, whether or not the pack came.
    translate.currentLang = 'en';
    return {
        translate, asked, packs: TestBed.inject(LanguagePackService),
        arrive: (lang: string, pack: TranslationObject = { who: lang }) => {
            gates.get(lang)!.next(pack);
            gates.get(lang)!.complete();
        },
        fail: (lang: string) => gates.get(lang)!.error(new Error(`no ${lang}`)),
        forget: () => { gates = new Map(); asked.length = 0; },
    };
}

describe('LanguagePackService', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('asks for nothing when the session has its pack', async () => {
        const s = session({ saved: 'en', loaded: ['en'] });
        expect(await s.packs.ready()).toBe(true);
        expect(s.asked).toEqual([]);
    });

    it('leaves a session running in English there, though the player prefers Spanish', async () => {
        const s = session({ saved: 'es', loaded: ['en'] });
        expect(await s.packs.ready()).toBe(true);
        expect(s.asked).toEqual([]);
        expect(s.translate.currentLang).toBe('en');
    });

    it('waits for a pack that is late, and two askers share one request', async () => {
        const s = session({ saved: 'en' });
        const both = Promise.all([s.packs.ready(), s.packs.ready()]);
        expect(s.asked).toEqual(['en']);
        s.arrive('en');
        expect(await both).toEqual([true, true]);
        expect(s.translate.instant('who')).toBe('en');
    });

    it("starts in the player's language when both packs come", async () => {
        const s = session({ saved: 'ja' });
        const ready = s.packs.ready();
        s.arrive('en');
        s.arrive('ja');
        expect(await ready).toBe(true);
        expect(s.translate.currentLang).toBe('ja');
        expect(s.translate.instant('who')).toBe('ja');
    });

    it("falls back to English when the player's pack fails", async () => {
        const s = session({ saved: 'es' });
        const ready = s.packs.ready();
        s.arrive('en');
        s.fail('es');
        expect(await ready).toBe(true);
        expect(s.translate.instant('who')).toBe('en');
    });

    it("gives the player's pack its time, then English; a later arrival does not switch the running game", async () => {
        vi.useFakeTimers();
        const s = session({ saved: 'es' });
        const answered = vi.fn();
        void s.packs.ready().then(answered);
        s.arrive('en');
        await vi.advanceTimersByTimeAsync(BALANCE.titleSequence.assetReadyCapMs - 1);
        expect(answered).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(answered).toHaveBeenCalledWith(true);
        s.arrive('es');
        await vi.advanceTimersByTimeAsync(0);
        expect(s.translate.instant('who')).toBe('en');
    });

    it('says so when neither came (an empty pack is none), and asks again when asked again', async () => {
        const s = session({ saved: 'es' });
        const first = s.packs.ready();
        s.fail('es');
        s.arrive('en', {});
        expect(await first).toBe(false);
        s.forget();
        const second = s.packs.ready();
        expect(s.asked).toEqual(['es', 'en']);
        s.arrive('es');
        expect(await second).toBe(true);
        expect(s.translate.instant('who')).toBe('es');
    });
});
