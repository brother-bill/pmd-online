import type { EnvironmentProviders } from '@angular/core';
import { inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import { AUTH_CONFIG, AuthService, SessionStore, provideSessionEndpoints } from '@singularity/ngx-auth';
import type { AuthConfig, CurrentUser, SessionEndpoints } from '@singularity/ngx-auth';
import { apiBase, ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { PmdAuthApi } from './pmd-auth-api';
import { PmdAuthService } from './pmd-auth.service';

/**
 * ngx-auth's cookie session, as pmd-online runs it (doc 09 §3). Pair it with
 * `authInterceptor` in `provideHttpClient(withInterceptors([...]))`.
 *
 * - The API is same-origin (`environment.apiBaseUrl`, `/api` in every
 *   build), so the interceptor sends credentials to it and to nothing else.
 * - A logout stays on the page (`onLogout` replaces ngx-auth's default
 *   navigation to `/`): the game has no signed-in-only route to leave.
 * - `SessionStore` drives `PmdAuthService.sessionEndpoints()`, over the
 *   auth routes' definitions (`PmdAuthApi`); ngx-auth's `AuthService` runs
 *   the sign-in flows over its own.
 * - The session starts at boot, without holding it up. In the community
 *   build (no server) it starts as a guest and asks nothing.
 */
export const PMD_AUTH_CONFIG: AuthConfig = {
    apiBaseUrl: apiBase(),
    onLogout: () => undefined,
};

/** The endpoints the session store drives. Called in an injection context. */
export function pmdSessionEndpoints(): SessionEndpoints<CurrentUser> {
    return inject(PmdAuthService).sessionEndpoints(inject(PmdAuthApi));
}

/**
 * Start the session on the store built from those endpoints. Called in an
 * injection context. A build with no server (`ONLINE_FEATURES` false) builds
 * no store at all and starts a guest (`PmdAuthService.startOffline`).
 */
export function startPmdAuth(): void {
    if (!inject(ONLINE_FEATURES)) {
        inject(PmdAuthService).startOffline();
        return;
    }
    inject(PmdAuthService).start({
        store: inject<SessionStore<CurrentUser>>(SessionStore),
        flows: inject(AuthService),
        api: inject(PmdAuthApi),
    });
}

export function providePmdAuth(): EnvironmentProviders {
    return makeEnvironmentProviders([
        { provide: AUTH_CONFIG, useValue: PMD_AUTH_CONFIG },
        provideSessionEndpoints(pmdSessionEndpoints),
        provideAppInitializer(startPmdAuth),
    ]);
}
