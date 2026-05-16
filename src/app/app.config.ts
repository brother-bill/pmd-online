import type { ApplicationConfig } from '@angular/core';
import { provideCheckNoChangesConfig, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { provideHttpClient } from '@angular/common/http';
import { provideTranslation } from '@singularity/ngx-utils';
import { providePmdSoundFx } from './shared/providers/pmd-sound-fx.provider';

export const appConfig: ApplicationConfig = {
    providers: [
        provideZonelessChangeDetection(),
        provideCheckNoChangesConfig({
            interval: 2500, // run change detection every
            exhaustive: true, // check all components
        }),
        provideRouter(appRoutes),
        provideHttpClient(),
        provideTranslation('en'),
        providePmdSoundFx(),
    ],
};
