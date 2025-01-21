import {
    ApplicationConfig,
    provideZoneChangeDetection,
    provideExperimentalZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
    providers: [
        provideZoneChangeDetection({ eventCoalescing: true }), //todo keep in mind
        // provideExperimentalZonelessChangeDetection(),
        provideRouter(appRoutes),
    ],
};
