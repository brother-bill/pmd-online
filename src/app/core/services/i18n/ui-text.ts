import { InjectionToken, inject, type Provider } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/**
 * A translated string by key, for the few platform pieces that say one thing
 * and must work with no translation pack loaded: the dialog frame's close
 * button, the notice that the save was closed.
 *
 * The app says the text comes from the loaded pack (`provideUiText()` in
 * `app.config.ts`). Without that the key is the text, so a bare frame in a
 * spec, or a boot that failed before translations, still renders.
 *
 * A component with a template of its own uses the `translate` pipe as before;
 * this is not a second way to translate a screen.
 */
export type UiText = (key: string, params?: Record<string, unknown>) => string;

export const UI_TEXT = new InjectionToken<UiText>('UI_TEXT', {
    providedIn: 'root',
    factory: () => key => key,
});

/** Text comes from the loaded translation pack. Provided once, in `app.config.ts`. */
export function provideUiText(): Provider {
    return {
        provide: UI_TEXT,
        useFactory: (): UiText => {
            const translate = inject(TranslateService);
            return (key, params) => String(translate.instant(key, params));
        },
    };
}
