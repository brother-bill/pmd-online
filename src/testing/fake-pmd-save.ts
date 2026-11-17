import type { Provider } from '@angular/core';
import { PmdSaveService } from '@singularity/contracts/angular';
import type {
    PmdGetSaveRequestParams,
    PmdPutSaveRequestParams,
    PmdRecordUnlocksRequestParams,
} from '@singularity/contracts/angular';
import { servePmdApi, type PmdApiServer } from './pmd-api-testing';

/**
 * api-time's `/pmd/save` and `/pmd/unlocks` for a spec that runs the REAL
 * cookie session (`fake-auth-session.ts`): a stand-in for the generated
 * `PmdSaveService` answering from `serve`, the way that file stands in for
 * the generated `AuthService`. So one fake server answers both: the session
 * spec's `serve` reads `server.user` for whose cookies a request carries.
 *
 * Each call reaches `serve` as the request the real client would send
 * (`/api/pmd/save?slot=2`, `/api/pmd/save?fork=true`, the body as JSON),
 * one microtask after `pmdCall` subscribes, and answers as an
 * `HttpResponse` or `HttpErrorResponse` (`servePmdApi`). A 401 therefore
 * runs `pmdCall`'s renewal through the real `SessionStore`.
 */
export function provideFakePmdSave(serve: PmdApiServer): Provider[] {
    const api: Partial<Record<keyof PmdSaveService, unknown>> = {
        pmdGetSave: (params?: PmdGetSaveRequestParams) =>
            servePmdApi(serve, 'GET', withQuery('/api/pmd/save', { slot: params?.slot })),
        pmdPutSave: (params: PmdPutSaveRequestParams) =>
            servePmdApi(serve, 'PUT', withQuery('/api/pmd/save', { fork: params.fork }), params.pmdPutSaveRequest),
        pmdRecordUnlocks: (params: PmdRecordUnlocksRequestParams) =>
            servePmdApi(serve, 'POST', '/api/pmd/unlocks', params.pmdRecordUnlocksRequest),
    };
    return [{ provide: PmdSaveService, useValue: api }];
}

/** `path` with the query the generated client builds: a param left undefined is left out. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
    const query = Object.entries(params)
        .filter((entry): entry is [string, string] => entry[1] !== undefined)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
    return query ? `${path}?${query}` : path;
}
