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
import { provideBuildStampedTranslations } from './shared/providers/build-stamped-translate-loader';
import { provideDocumentLanguage } from './shared/providers/document-language.provider';
import { provideGameLanguage } from './shared/providers/game-language.provider';
import { BuildVersionService } from './core/services/build-version/build-version.service';
import { provideCrashReporting } from './core/services/crash-report/crash-reporting-error-handler';

export const appConfig: ApplicationConfig = {
    providers: [
        // Uncaught throws and unhandled rejections go to the tracker, each
        // distinct message once (CrashReportService.captureUnhandled).
        provideCrashReporting(),
        provideZonelessChangeDetection(),
        provideCheckNoChangesConfig({
            interval: 2500, // run change detection every
            exhaustive: true, // check all components
        }),
        provideRouter(appRoutes),
        provideHttpClient(withInterceptors([apiAvailabilityInterceptor])),
        provideApiAvailability({ apiBaseUrl: environment.apiBaseUrl, monitorFetch: true }),
        provideTranslation('en'),
        // After provideTranslation, so its loader is the one kept: the packs
        // are fetched under the deploy's build stamp (a cached en.json from
        // the previous deploy rendered new keys raw — playtest 2026-09-27).
        provideBuildStampedTranslations(),
        // en/es/ja, in the language saved in Settings (else the browser's),
        // and bootstrap waits for that pack as it does for English.
        provideGameLanguage(),
        // <html lang> follows the active pack: the dialog heading's
        // fallback-face line box is keyed on :lang() (styles.scss).
        provideDocumentLanguage(),
        providePmdSoundFx(),
        // Fired, not awaited: the promise is deliberately NOT returned, so
        // bootstrap never waits on the build stamp for the LABEL. It reads
        // 'dev' until the file lands, or forever if it does not. (The
        // translation loader above does wait on this same fetch, for its
        // cache-busting stamp — bounded by BALANCE.titleSequence.buildStampCapMs.)
        provideAppInitializer(() => {
            void inject(BuildVersionService).load();
        }),
    ],
};
