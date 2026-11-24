import { HttpClient } from '@angular/common/http';
import type { HttpContext, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { getCurrentUser, logout, refreshToken } from '@singularity/auth-contract';
import type { TokenPair, UserPublic } from '@singularity/auth-contract';
import { callRoute } from '@singularity/ngx-utils';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { apiBase } from '../../../shared/lib/http/online-features';

/**
 * The three auth routes pmd-online's session drives itself
 * (`PmdAuthService.sessionEndpoints`): their definitions in
 * `@singularity/auth-contract`, sent through ngx-utils' `callRoute` to
 * `apiBase()`, where `authInterceptor` sends them credentials. ngx-auth's own
 * client for the same routes is internal to it, and the session's endpoints
 * here are pmd-online's (a restore that reports when it settled, a guest's
 * `current-user` without the interceptor's refresh), so this is that much of
 * it.
 *
 * Each call is lazy (nothing is sent until subscribed) and answers the
 * response body; a refusal errors with the `HttpErrorResponse`, as the
 * session store expects. Bodies are not validated: the server's serializer
 * validates what it sends. A spec answers for the server by providing a
 * stand-in (`src/testing/fake-auth-session.ts`).
 */
@Injectable({ providedIn: 'root' })
export class PmdAuthApi {
    private readonly http = inject(HttpClient);

    /** `GET /auth/current-user`, on `context` when given. */
    getCurrentUser(context?: HttpContext): Observable<UserPublic> {
        return body(callRoute(this.http, getCurrentUser, {}, { baseUrl: apiBase(), context }));
    }

    /**
     * `POST /auth/refresh`, with an empty body: the refresh token travels as
     * an httpOnly cookie. `context` marks it for the interceptor.
     */
    refreshToken(context?: HttpContext): Observable<TokenPair> {
        return body(callRoute(this.http, refreshToken, { body: {} }, { baseUrl: apiBase(), context }));
    }

    /** `POST /auth/logout`. */
    logout(): Observable<unknown> {
        return body(callRoute(this.http, logout, {}, { baseUrl: apiBase() }));
    }
}

/** The response's body, as `HttpClient` read it, typed as the route declares it. */
function body<T>(response: Observable<HttpResponse<unknown>>): Observable<T> {
    return response.pipe(map(answer => answer.body as T));
}
