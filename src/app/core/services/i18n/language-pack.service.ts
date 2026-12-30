import { Injectable, inject } from '@angular/core';
import { TranslateLoader, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { settleWithin } from '../../boot/boot-sequence';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { DEFAULT_GAME_LANGUAGE, resolveStartLanguage } from '../../../shared/config/language.config';
import type { GameLanguage } from '../../../shared/config/language.config';

/**
 * Whether there is a language pack to read, and another try when there is
 * not (Sentry PMD-ONLINE-HZ).
 *
 * Bootstrap waits for the packs, but not for good: when every retry of the
 * loader has failed, the game starts without one, `instant()` answers with
 * the key, and ngx-translate never asks again. A screen that cannot work on
 * keys (the quiz, whose questions ARE the pack) awaits `ready()` first.
 */
@Injectable({ providedIn: 'root' })
export class LanguagePackService {
    private readonly translate = inject(TranslateService);
    private readonly loader = inject(TranslateLoader);
    private readonly settings = inject(UiSettingsService);
    /** The try under way: whoever asks meanwhile gets its answer, so the language is settled once. */
    private trying?: Promise<boolean>;
    /** Requests still out, for the next try to join. */
    private readonly asking = new Map<GameLanguage, Promise<GameLanguage>>();

    /**
     * True once the game has a pack to read: at once when the session's own
     * is in, whatever language it started in. Otherwise the player's language
     * and English are asked for again (with the loader's own retries): theirs
     * for `assetReadyCapMs`, then whichever comes. False when neither did;
     * calling again asks again.
     *
     * It only ever moves a session that has nothing to read into a language.
     * One that is running in English because the player's pack failed at boot
     * stays in English until the next boot (`UiSettingsService.language`).
     */
    ready(): Promise<boolean> {
        if (this.trying) return this.trying;
        if (this.has(this.translate.currentLang)) return Promise.resolve(true);
        return this.trying = this.askAgain().finally(() => (this.trying = undefined));
    }

    private async askAgain(): Promise<boolean> {
        const own = this.fetch(resolveStartLanguage(this.settings.language(), this.translate.getBrowserLang()));
        const english = this.fetch(DEFAULT_GAME_LANGUAGE);
        try {
            const lang = await settleWithin<GameLanguage | null>(own, BALANCE.titleSequence.assetReadyCapMs, null)
                ?? await Promise.any([own, english]);
            this.translate.use(lang);
            return true;
        } catch {
            return false;
        }
    }

    private has(lang: string | undefined): boolean {
        return !!lang && Object.keys(this.translate.translations[lang] ?? {}).length > 0;
    }

    /** `lang` once its pack is in; rejects when it did not come. */
    private fetch(lang: GameLanguage): Promise<GameLanguage> {
        if (this.has(lang)) return Promise.resolve(lang);
        const out = this.asking.get(lang);
        if (out) return out;
        // Through the loader, not `use()`: after a failure ngx-translate
        // answers `use()` from the failed request and never stores the pack.
        const request = firstValueFrom(this.loader.getTranslation(lang)).then(pack => {
            if (!Object.keys(pack).length) throw new Error(`empty language pack: ${lang}`);
            // Also repaints whatever is on screen showing keys.
            this.translate.setTranslation(lang, pack);
            return lang;
        });
        this.asking.set(lang, request);
        const done = () => this.asking.delete(lang);
        request.then(done, done);
        return request;
    }
}
