import type { ApplicationConfig } from '@angular/core';
import {
    inject,
    provideAppInitializer,
    provideCheckNoChangesConfig,
    provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { apiAvailabilityInterceptor, provideApiAvailability } from '@singularity/ngx-ui';
import { environment } from '../environments/environment';
import { provideTranslation } from '@singularity/ngx-utils';
import { providePmdSoundFx } from './shared/providers/pmd-sound-fx.provider';
import { BuildVersionService } from './core/services/build-version/build-version.service';

export const appConfig: ApplicationConfig = {
    providers: [
        provideZonelessChangeDetection(),
        provideCheckNoChangesConfig({
            interval: 2500, // run change detection every
            exhaustive: true, // check all components
        }),
        provideRouter(appRoutes),
        provideHttpClient(withInterceptors([apiAvailabilityInterceptor])),
        provideApiAvailability({ apiBaseUrl: environment.apiBaseUrl, monitorFetch: true }),
        provideTranslation('en'),
        providePmdSoundFx(),
        // Fired, not awaited: the promise is deliberately NOT returned, so
        // bootstrap (and the loading screen behind it) never waits on the
        // build stamp. It reads 'dev' until the file lands, or forever if it
        // does not.
        provideAppInitializer(() => {
            void inject(BuildVersionService).load();
        }),
    ],
};
