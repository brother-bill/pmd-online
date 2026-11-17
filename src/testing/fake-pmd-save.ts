import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import type { HttpRequest } from '@angular/common/http';
import type { Provider } from '@angular/core';
import { PmdSaveService } from '@singularity/contracts/angular';
import type {
    PmdGetSaveRequestParams,
    PmdPutSaveRequestParams,
    PmdRecordUnlocksRequestParams,
} from '@singularity/contracts/angular';
import { Observable } from 'rxjs';
import type { PmdApiMethod, PmdApiReply } from './pmd-api-testing';

/**
 * The cloud save's specs (`core/services/sync`, `core/services/unlock-ledger`):
 * what they need beyond `pmd-api-testing.ts`.
 */

/** One `/pmd/save` or `/pmd/unlocks` request as a spec's api-time sees it. */
export interface SaveApiRequest {
    method: PmdApiMethod;
    /** As the generated client sends it, query included: `/api/pmd/save?fork=true`. */
    url: string;
    /** The body as it crossed the wire (a copy, read back from its JSON), null for none. */
    body: unknown;
}

/** A spec's api-time for the save routes: an answer per request, or `'offline'`. */
export type SaveApiServer = (request: SaveApiRequest) => PmdApiReply | Promise<PmdApiReply>;

/**
 * api-time's `/pmd/save` and `/pmd/unlocks` for a spec that runs the REAL
 * cookie session (`fake-auth-session.ts`): a stand-in for the generated
 * `PmdSaveService` answering from `serve`, the way that file stands in for
 * the generated `AuthService`. So one fake server answers both, and `serve`
 * reads the session server's `user` for whose cookies a request carries.
 *
 * Each call reaches `serve` as the request the real client would send, one
 * microtask after `pmdCall` subscribes (a real answer is never synchronous),
 * and is answered as an `HttpResponse` for a 2xx, an `HttpErrorResponse`
 * with the body as its `error` otherwise, and status 0 for `'offline'`. A
 * 401 therefore runs `pmdCall`'s renewal through the real `SessionStore`. A
 * call the caller dropped first (a timeout) is never answered.
 */
export function provideFakePmdSave(serve: SaveApiServer): Provider[] {
    const api: Partial<Record<keyof PmdSaveService, unknown>> = {
        pmdGetSave: (params?: PmdGetSaveRequestParams) =>
            answered(serve, 'GET', withQuery('/api/pmd/save', { slot: params?.slot }), null),
        pmdPutSave: (params: PmdPutSaveRequestParams) =>
            answered(serve, 'PUT', withQuery('/api/pmd/save', { fork: params.fork }), params.pmdPutSaveRequest),
        pmdRecordUnlocks: (params: PmdRecordUnlocksRequestParams) =>
            answered(serve, 'POST', '/api/pmd/unlocks', params.pmdRecordUnlocksRequest),
    };
    return [{ provide: PmdSaveService, useValue: api }];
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

function answered(serve: SaveApiServer, method: PmdApiMethod, url: string, body: unknown): Observable<HttpResponse<unknown>> {
    const sent: SaveApiRequest = { method, url, body: body === null ? null : (JSON.parse(JSON.stringify(body)) as unknown) };
    return new Observable<HttpResponse<unknown>>(observer => {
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

/** `path` with the query the generated client builds: a param left undefined is left out. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
    const query = Object.entries(params)
        .filter((entry): entry is [string, string] => entry[1] !== undefined)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
    return query ? `${path}?${query}` : path;
}
