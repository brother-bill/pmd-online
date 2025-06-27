import {
    ApplicationConfig,
    provideExperimentalCheckNoChangesForDebug,
    provideExperimentalZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { provideHttpClient } from '@angular/common/http';
import { provideTranslation } from '@singularity/ngx-utils';

export const appConfig: ApplicationConfig = {
    providers: [
        provideExperimentalZonelessChangeDetection(),
        provideExperimentalCheckNoChangesForDebug({
            interval: 2500, // run change detection every
            exhaustive: true, // check all components
        }),
        provideRouter(appRoutes),
        provideHttpClient(),
        provideTranslation('en'),
    ],
};
