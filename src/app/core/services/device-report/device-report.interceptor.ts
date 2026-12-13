import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { defer, finalize, from, switchMap, tap } from 'rxjs';

import { apiBase, apiConfigured } from '../../../shared/lib/http/online-features';
import { DEVICE_REPORT_HEADER } from './device-report';
import { DeviceReportService, deviceReportRecorded } from './device-report.service';

/**
 * Is `url` api-time's `/pmd` API in this build: on the API's origin, under
 * `<apiBase>/pmd`? Never another host, and never `/admin/pmd`. Resolved
 * against the page, so a relative base (`/api`, the production and e2e
 * builds) and an absolute one compare the same way.
 */
export function isPmdApiUrl(url: string, base: string = apiBase()): boolean {
    if (!apiConfigured(base)) return false;
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
    try {
        const api = new URL(base.replace(/\/+$/, ''), origin);
        const target = new URL(url, origin);
        const root = `${api.pathname.replace(/\/+$/, '')}/pmd`;
        return target.origin === api.origin && (target.pathname === root || target.pathname.startsWith(`${root}/`));
    } catch {
        return false;
    }
}

/**
 * Puts the device report (`X-PMD-Device`, `DeviceReportService`) on a
 * signed-in `/pmd` request the game is already sending, when one is due:
 * the first one at session start (the boot cloud sync's `GET /pmd/save` or
 * the Helper badge's `GET /pmd/players/me`, whichever goes first; a 5xx
 * leaves it due, so the next one carries it again), then the next
 * such request at least 30 minutes after the last report landed. No request
 * is made for it, and nothing else about the request changes.
 *
 * Every other request passes untouched: a guest's, another host's, and a
 * signed-in one while a report is not due or is already riding on another.
 *
 * The header makes a cross-origin request preflighted. api-time lists it
 * in `allowedHeaders`; the production build calls `/api` on its own origin,
 * so it sends no preflight at all. HttpClient retries a 401 by
 * resubscribing (`pmdCall`, `authInterceptor`), which runs this again: the
 * refused attempt settled unrecorded, so the retry carries the report.
 */
export const deviceReportInterceptor: HttpInterceptorFn = (request, next) => {
    if (!isPmdApiUrl(request.url)) return next(request);
    const reports = inject(DeviceReportService);
    return defer(() => {
        if (!reports.claim()) return next(request);
        let recorded = false;
        return from(reports.header()).pipe(
            switchMap(value => next(request.clone({ setHeaders: { [DEVICE_REPORT_HEADER]: value } }))),
            tap({
                next: event => {
                    if (event instanceof HttpResponse) recorded = deviceReportRecorded(event.status);
                },
                error: (error: unknown) => {
                    recorded = error instanceof HttpErrorResponse && deviceReportRecorded(error.status);
                },
            }),
            finalize(() => reports.settle(recorded)),
        );
    });
};
