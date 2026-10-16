import type { EnvironmentProviders } from '@angular/core';
import { inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { catchError, firstValueFrom, of } from 'rxjs';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import {
    DEFAULT_GAME_LANGUAGE,
    GAME_LANGUAGES,
    resolveStartLanguage,
} from '../config/language.config';

/**
 * Starts the game in the player's language, and holds bootstrap until that
 * pack has landed.
 *
 * ngx-utils' `TranslationService.init` registers the packs and follows the
 * browser; a choice saved in Settings (`UiSettingsService.language`) then
 * outranks it. That second `use()` wins even when the browser's pack is
 * still in flight: ngx-translate only switches to the pack it was asked
 * for LAST (`lastUseLanguage`), whatever order the files arrive in.
 *
 * Waiting is the point. `provideTranslation`'s initializer already blocks on
 * English for the same reason: everything rendered at boot reads
 * `instant()`, once, and does not repaint under OnPush (nor does Phaser text
 * drawn in a scene's `create`). A pack that landed after the title screen
 * drew would leave it English under a Spanish game. A pack that fails to
 * load falls through, as English's does — the game boots in English (the
 * fallback pack) rather than not at all.
 *
 * Listed after `provideTranslation` in `app.config.ts`.
 */
export function provideGameLanguage(): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideAppInitializer(() => {
            const translate = inject(TranslateService);
            inject(TranslationService).init(DEFAULT_GAME_LANGUAGE, [...GAME_LANGUAGES]);
            const start = resolveStartLanguage(
                inject(UiSettingsService).language(),
                translate.getBrowserLang(),
            );
            return firstValueFrom(translate.use(start).pipe(catchError(() => of(undefined))));
        }),
    ]);
}
