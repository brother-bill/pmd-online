import type { Provider } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import type { UserPublic } from '@singularity/auth-contract';
import { AUTH_CONFIG, provideSessionEndpoints } from '@singularity/ngx-auth';
import { of, throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import { PmdAuthApi } from '../app/core/services/auth/pmd-auth-api';
import { pmdSessionEndpoints } from '../app/core/services/auth/pmd-auth.providers';

/**
 * api-time's auth endpoints as a spec sets them: who `current-user` names
 * (null answers 401) and what `/auth/refresh` answers. Every answer is
 * synchronous, so a restore settles inside the call that starts it.
 */
export interface FakeAuthServer {
    user: (Pick<UserPublic, 'id' | 'email'> & Partial<Pick<UserPublic, 'name'>>) | null;
    refreshStatus: number;
    /** Replaces the synchronous `current-user` answer (a held one, say). */
    currentUser?: () => Observable<unknown>;
    /** `/auth/logout`; unset, it answers 200 at once. */
    logout?: () => Observable<unknown>;
}

function refused(status: number): Observable<never> {
    return throwError(() => new HttpErrorResponse({ status, url: '/api/auth' }));
}

/**
 * The REAL cookie session for a spec: ngx-auth's `SessionStore` driving
 * `PmdAuthService.sessionEndpoints()`, over a stand-in for its auth routes
 * (`PmdAuthApi`) answering from `server`. Inject `PmdAuthService` and call
 * `start()`; `renewSession()` then runs the real refresh path, a 401 from
 * which ends the session as it would in the app.
 */
export function provideFakeAuthSession(server: FakeAuthServer): Provider[] {
    // Each member stands in for `PmdAuthApi`'s method of that name: a lazy
    // call answering the body its auth-contract route declares.
    const api: { [K in keyof PmdAuthApi]: () => Observable<unknown> } = {
        getCurrentUser: () => server.currentUser?.()
            ?? (server.user ? of<UserPublic>({ created_at: '', name: '', ...server.user }) : refused(401)),
        refreshToken: () => (server.refreshStatus === 200 ? of({}) : refused(server.refreshStatus)),
        logout: () => server.logout?.() ?? of(null),
    };
    return [
        { provide: AUTH_CONFIG, useValue: { apiBaseUrl: '/api', onLogout: () => undefined } },
        { provide: PmdAuthApi, useValue: api },
        provideSessionEndpoints(pmdSessionEndpoints),
    ];
}
