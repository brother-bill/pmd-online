import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import type { HttpEvent, HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { pmdSave } from '@singularity/pmd-contracts';
import { Observable } from 'rxjs';
import type { PmdApiMethod, PmdApiReply } from './pmd-api-testing';

/**
 * The cloud save's specs (`core/services/sync`, `core/services/unlock-ledger`):
 * what they need beyond `pmd-api-testing.ts`.
 */

<<<<<<< HEAD
/** One `/pmd/save` (`/pmd/save/suspended-run` too) or `/pmd/unlocks` request as a spec's api-time sees it. */
=======
/** One `/pmd/save` (its suspended run included) or `/pmd/unlocks` request as a spec's api-time sees it. */
>>>>>>> origin/main
export interface SaveApiRequest {
    method: PmdApiMethod;
    /** As the client sends it, query included: `/api/pmd/save?fork=true`. */
    url: string;
    /** The body as it crossed the wire (a copy, read back from its JSON), null for none. */
    body: unknown;
}

/** A spec's api-time for the save routes: an answer per request, or `'offline'`. */
export type SaveApiServer = (request: SaveApiRequest) => PmdApiReply | Promise<PmdApiReply>;

/**
 * The routes {@link provideFakePmdSave} answers, as sent under the specs'
 * `/api` base: the paths of pmd-contracts' `pmdSave` route definitions, the
 * same ones the services send.
 */
const SAVE_ROUTES: ReadonlySet<string> = new Set(
<<<<<<< HEAD
    [pmdSave.pmdGetSave, pmdSave.pmdPutSave, pmdSave.pmdClearSuspendedRun, pmdSave.pmdRecordUnlocks].map(route => `/api${route.path}`),
=======
    [pmdSave.pmdGetSave, pmdSave.pmdPutSave, pmdSave.pmdClearSuspendedRun, pmdSave.pmdRecordUnlocks].map(
        route => `/api${route.path}`,
    ),
>>>>>>> origin/main
);

/**
 * api-time's `/pmd/save` and `/pmd/unlocks` for a spec that runs the REAL
 * cookie session (`fake-auth-session.ts`): an HttpBackend answering those
 * routes from `serve`, so one fake server answers the session and the save,
 * and `serve` reads the session server's `user` for whose cookies a request
 * carries. Every other request goes on to the testing backend, as before.
 *
 * Each call reaches `serve` as the request the service sent (its route
 * definition through `callRoute`), one microtask after `pmdCall` subscribes
 * (a real answer is never synchronous), and is answered as an `HttpResponse`
 * for a 2xx, an `HttpErrorResponse` with the body as its `error` otherwise,
 * and status 0 for `'offline'`. A 401 therefore runs `pmdCall`'s renewal
 * through the real `SessionStore`. A call the caller dropped first (a
 * timeout) is never answered.
 */
export function provideFakePmdSave(serve: SaveApiServer): Provider[] {
    return [{
        provide: HttpBackend,
        useFactory: () => {
            // The controller IS the testing backend (`provideHttpClientTesting`).
            const testing = inject(HttpTestingController) as unknown as HttpBackend;
            return {
                handle: (request: HttpRequest<unknown>) =>
                    SAVE_ROUTES.has(request.url)
                        ? answered(serve, request.method as PmdApiMethod, request.urlWithParams, sentJson(request))
                        : testing.handle(request),
            } as HttpBackend;
        },
    }];
}

/**
 * A request's JSON body as it went over the wire, read back: what api-time
 * got, and a copy the code under test can no longer change. Null for none.
 * For the requests `answerPmdApiAsSent` hands a spec.
 */
export function sentJson(request: HttpRequest<unknown>): unknown {
    const body = request.serializeBody();
    return typeof body === 'string' ? (JSON.parse(body) as unknown) : null;
}

function answered(serve: SaveApiServer, method: PmdApiMethod, url: string, body: unknown): Observable<HttpEvent<unknown>> {
    const sent: SaveApiRequest = { method, url, body };
    return new Observable<HttpEvent<unknown>>(observer => {
        let open = true;
        void Promise.resolve()
            .then(() => serve(sent))
            .then(answer => {
                if (!open) return;
                if (answer === 'offline') {
                    observer.error(new HttpErrorResponse({ status: 0, statusText: '', error: new ProgressEvent('error'), url }));
                    return;
                }
                const { status = 200, body: reply = null, headers } = answer;
                const init = { status, statusText: status < 300 ? 'OK' : 'Refused', headers: new HttpHeaders(headers), url };
                if (status >= 200 && status < 300) {
                    observer.next(new HttpResponse({ ...init, body: reply }));
                    observer.complete();
                } else {
                    observer.error(new HttpErrorResponse({ ...init, error: reply }));
                }
            });
        return () => {
            open = false;
        };
    });
}
