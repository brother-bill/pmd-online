import type { Provider, Signal } from '@angular/core';
import { InjectionToken, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

/**
 * The active language ("en", "es", "ja") as a signal.
 *
 * `TranslationService.instant` is a plain call, so under OnPush and zoneless
 * nothing repaints a component that only calls it. `injectText({ live: true })`
 * (`inject-text.ts`) reads this signal with every lookup, so each string a
 * component translates with it, in its template and in its `computed`s,
 * follows a language switch.
 *
 * English unless `providePageLanguage()` says otherwise (`app.config.ts`),
 * so a spec that fakes `TranslationService` alone needs nothing more, and
 * one that switches language provides a signal of its own.
 */
export const PAGE_LANGUAGE = new InjectionToken<Signal<string>>('PAGE_LANGUAGE', {
    providedIn: 'root',
    factory: () => signal('en').asReadonly(),
});

/** The language ngx-translate has loaded, through every switch, whoever calls `use()`. */
export function providePageLanguage(): Provider {
    return {
        provide: PAGE_LANGUAGE,
        useFactory: () => {
            const translate = inject(TranslateService);
            return toSignal(translate.onLangChange.pipe(map(({ lang }) => lang)), {
                initialValue: translate.currentLang || 'en',
            });
        },
    };
}
