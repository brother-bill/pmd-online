import { HttpClient } from '@angular/common/http';
import { inject, type Provider } from '@angular/core';
import { TranslateLoader, type TranslationObject } from '@ngx-translate/core';
import { defer, switchMap, type Observable } from 'rxjs';
import { settleWithin } from '../../core/boot/boot-sequence';
import {
    BuildVersionService,
    DEV_BUILD_VERSION,
} from '../../core/services/build-version/build-version.service';
import { BALANCE } from '../config/balance.config';

/** Where the language packs sit in the browser output (`public/i18n/`). */
export const I18N_PATH = 'i18n/';

/**
 * The pack's URL for one build: `i18n/en.json?v=<version>`, or the bare path
 * when there is no stamp to add (`ng serve`, the unit specs, the e2e build).
 */
export function translationUrl(lang: string, version: string): string {
    const url = `${I18N_PATH}${lang}.json`;
    return version === DEV_BUILD_VERSION ? url : `${url}?v=${encodeURIComponent(version)}`;
}

/**
 * Fetches a language pack under the deploy's build stamp, so every deploy
 * asks for a URL no browser has cached yet.
 *
 * The JavaScript is content-hashed and the packs are not: pmd-online.com
 * serves `/i18n/en.json` with an ETag and a Last-Modified but no
 * Cache-Control, which lets a browser reuse it heuristically. After a deploy
 * that meant new code reading the previous build's en.json — and every key
 * added since rendered as itself (owner playtest 2026-09-27:
 * `story.fishing.ui.lake.action.waiting` on the lake's button,
 * `story.restaurant.station.tag.*` on the kitchen's).
 *
 * The stamp is `version.json`'s `version`, which names the superproject
 * commit and so moves whenever the app does. `BuildVersionService` fetches it
 * uncached; this waits for that same fetch, bounded by
 * `BALANCE.titleSequence.buildStampCapMs` because the pack blocks bootstrap
 * (ngx-utils' `provideTranslation` initializer) and the stamp must never be
 * what holds a boot. A stamp that is late or missing leaves the bare URL —
 * exactly what every boot fetched before this existed.
 *
 * App-local on purpose: the shared loader lives in `libs/ngx-utils`, outside
 * this repository, and the stamp is this app's own deploy contract.
 */
export class BuildStampedTranslateLoader implements TranslateLoader {
    constructor(
        private readonly http: HttpClient,
        private readonly build: BuildVersionService,
        private readonly stampCapMs: number,
    ) {}

    getTranslation(lang: string): Observable<TranslationObject> {
        return defer(() => settleWithin(this.build.load(), this.stampCapMs, undefined)).pipe(
            switchMap(() =>
                this.http.get<TranslationObject>(translationUrl(lang, this.build.version())),
            ),
        );
    }
}

/**
 * Replaces the `TranslateLoader` that `provideTranslation()` registers. List
 * it AFTER `provideTranslation()`: the later provider for a token is the one
 * the environment injector keeps.
 */
export function provideBuildStampedTranslations(): Provider {
    return {
        provide: TranslateLoader,
        useFactory: () =>
            new BuildStampedTranslateLoader(
                inject(HttpClient),
                inject(BuildVersionService),
                BALANCE.titleSequence.buildStampCapMs,
            ),
    };
}
