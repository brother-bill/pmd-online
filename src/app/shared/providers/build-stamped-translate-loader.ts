import { HttpClient, HttpErrorResponse, HttpEventType, type HttpResponse } from '@angular/common/http';
import { inject, type Provider } from '@angular/core';
import { TranslateLoader, type TranslationObject } from '@ngx-translate/core';
import {
    TimeoutError,
    defer,
    filter,
    map,
    retry,
    switchMap,
    throwError,
    timeout,
    timer,
    type Observable,
} from 'rxjs';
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
        /**
         * How long the pack's request may go SILENT (`BALANCE.bootWatch.packTimeoutMs`)
         * before it is given up and asked again after `retryDelaysMs`. Bootstrap
         * waits for this pack, so a request that hangs on a degraded edge must
         * not be waited on for good (2026-10-28). Silence, not total time: the
         * clock restarts with every chunk of download progress, so a big pack
         * on a slow link that is still delivering is never cut off.
         */
        private readonly packTimeoutMs = Number.POSITIVE_INFINITY,
        private readonly retryDelaysMs: readonly number[] = [],
    ) {}

    getTranslation(lang: string): Observable<TranslationObject> {
        return defer(() => settleWithin(this.build.load(), this.stampCapMs, undefined)).pipe(
            switchMap(() => {
                const events = this.http.get<TranslationObject>(translationUrl(lang, this.build.version()), {
                    observe: 'events',
                    reportProgress: true,
                });
                const watched = Number.isFinite(this.packTimeoutMs)
                    ? events.pipe(timeout({ each: this.packTimeoutMs }))
                    : events;
                return watched.pipe(
                    filter((event): event is HttpResponse<TranslationObject> => event.type === HttpEventType.Response),
                    map(response => response.body ?? {}),
                );
            }),
            retry({
                count: this.retryDelaysMs.length,
                delay: (error: unknown, attempt: number) =>
                    isTransientFailure(error) ? timer(this.retryDelaysMs[attempt - 1]) : throwError(() => error),
            }),
        );
    }
}

/**
 * Worth asking again: no answer in time, a network error, or the server's
 * (or its edge's) 5xx. A 404 is not: the pack is not there to retry for.
 */
export function isTransientFailure(error: unknown): boolean {
    if (error instanceof TimeoutError) return true;
    return error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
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
                BALANCE.bootWatch.packTimeoutMs,
                BALANCE.bootWatch.retryDelaysMs,
            ),
    };
}
