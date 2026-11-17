import type { Provider } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService as GeneratedAuthService } from '@singularity/contracts/angular';
import { AUTH_CONFIG, provideSessionEndpoints } from '@singularity/ngx-auth';
import { inject } from '@angular/core';
import { NEVER, of, throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import { PmdAuthService } from '../app/core/services/auth/pmd-auth.service';
import { pmdSessionEndpoints } from '../app/core/services/auth/pmd-auth.providers';

/**
 * api-time's auth endpoints as a spec sets them: who `current-user` names
 * (null answers 401) and what `/auth/refresh` answers. Every answer is
 * synchronous, so a restore settles inside the call that starts it.
 */
export interface FakeAuthServer {
    user: { id: number; email: string; name?: string } | null;
    refreshStatus: number;
    /** Replaces the synchronous `current-user` answer (a held one, say). */
    currentUser?: () => Observable<unknown>;
    /** The Google id-token sign-in; unset, it never answers. */
    idToken?: () => Observable<unknown>;
    /** `/auth/logout`; unset, it answers 200 at once. */
    logout?: () => Observable<unknown>;
}

function refused(status: number): Observable<never> {
    return throwError(() => new HttpErrorResponse({ status, url: '/api/auth' }));
}

/**
 * The REAL cookie session for a spec: ngx-auth's `SessionStore` driving
 * `PmdAuthService.sessionEndpoints()`, over a stand-in for the generated
 * client answering from `server`. Inject `PmdAuthService` and call
 * `start()`; `renewSession()` then runs the real refresh path, a 401 from
 * which ends the session as it would in the app.
 */
export function provideFakeAuthSession(server: FakeAuthServer): Provider[] {
    const api: Partial<Record<keyof GeneratedAuthService, unknown>> = {
        getCurrentUser: () => server.currentUser?.()
            ?? (server.user ? of({ created_at: '', name: '', ...server.user }) : refused(401)),
        authenticateWithGoogleIdToken: () => server.idToken?.() ?? NEVER,
        refreshToken: () => (server.refreshStatus === 200 ? of({}) : refused(server.refreshStatus)),
        logout: () => server.logout?.() ?? of(null),
    };
    return [
        { provide: AUTH_CONFIG, useValue: { apiBaseUrl: '/api', onLogout: () => undefined } },
        { provide: GeneratedAuthService, useValue: api },
        provideSessionEndpoints(pmdSessionEndpoints),
    ];
}
