import type { EnvironmentProviders } from '@angular/core';
import { DestroyRef, inject, provideEnvironmentInitializer } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TranslateService } from '@ngx-translate/core';

/**
 * Keeps `<html lang>` equal to the active language pack.
 *
 * index.html ships `lang="en"` and nothing else touched it, so a switch to
 * es or ja would have left the page announcing English (WCAG 3.1.1) — and,
 * since styles.scss sizes the dialog heading's line box by `:lang()`, left a
 * kana title in the game font's 0.625 box that halves it. Listening to
 * ngx-translate's own `onLangChange` covers every switch, whoever calls
 * `use()` (ngx-utils' `provideTranslation` initializer, or
 * `provideGameLanguage`, which starts the boot in the pack picked in
 * Settings → Language) — so there is one place this happens.
 */
export function provideDocumentLanguage(): EnvironmentProviders {
    return provideEnvironmentInitializer(() => {
        const root = inject(DOCUMENT).documentElement;
        const translate = inject(TranslateService);
        const sync = (lang: string | undefined) => {
            if (lang) root.lang = lang;
        };
        sync(translate.currentLang);
        const subscription = translate.onLangChange.subscribe(({ lang }) => sync(lang));
        inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    });
}
