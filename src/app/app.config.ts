import {
    ApplicationConfig,
    isDevMode,
    provideExperimentalCheckNoChangesForDebug,
    provideExperimentalZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { provideHttpClient } from '@angular/common/http';
import { TranslocoHttpLoader } from '@core/services/translation/transloco-loader/transloco-loader.service';
import { provideTransloco } from '@jsverse/transloco';
import { DEFAULT_LANG } from '@shared/config/translation.config';

export const appConfig: ApplicationConfig = {
    providers: [
        provideExperimentalCheckNoChangesForDebug({
            interval: 5000, // run change detection every
            exhaustive: true, // check all components
        }),
        provideExperimentalZonelessChangeDetection(),
        provideRouter(appRoutes),
        provideHttpClient(),
        provideTransloco({
            config: {
                availableLangs: ['en', 'es', 'ja'],
                defaultLang: DEFAULT_LANG,
                // Remove this option if your application doesn't support changing language in runtime.
                reRenderOnLangChange: true,
                prodMode: !isDevMode(),
            },
            loader: TranslocoHttpLoader,
        }),
    ],
};
