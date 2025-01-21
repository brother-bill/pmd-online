import {
    ApplicationConfig,
    provideExperimentalZonelessChangeDetection,
    provideExperimentalCheckNoChangesForDebug,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
    providers: [
        // provideZoneChangeDetection({ eventCoalescing: true }), //todo keep in mind
        provideExperimentalCheckNoChangesForDebug({
            interval: 5000, // run change detection every second
            exhaustive: true, // check all components
        }),
        provideExperimentalZonelessChangeDetection(),
        provideRouter(appRoutes),
    ],
};
