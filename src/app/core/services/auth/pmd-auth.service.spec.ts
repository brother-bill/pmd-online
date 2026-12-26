import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { computed } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Provider } from '@angular/core';
import { AUTH_BROWSER_REDIRECT, SESSION_ACCOUNT_KEY, authInterceptor } from '@singularity/ngx-auth';
import type { SessionAccountChange } from '@singularity/ngx-auth';
import { BALANCE } from '../../../shared/config/balance.config';
import { LAST_USER_HINT_KEY, LEGACY_TOKEN_STORAGE_KEY, PmdAuthService, SIGNED_OUT_ON_PURPOSE_KEY } from './pmd-auth.service';
import { providePmdAuth } from './pmd-auth.providers';
import { AuthFlowHostService } from './auth-flow-host.service';
import { DISCORD_REDIRECT_PENDING_KEY, GOOGLE_REDIRECT_PENDING_KEY, TWITCH_REDIRECT_PENDING_KEY } from './browser-auth-callback';

/**
 * pmd-online's account session is ngx-auth's cookie session (owner,
 * 2026-11-10, LIB-05). What is pinned here:
 *
 * - The bearer build's `pmd-auth-tokens` is deleted on the first load of
 *   this build, the player starts it signed out, and nothing is exchanged.
 * - No request carries an Authorization header; every API request goes
 *   with credentials.
 * - An outage or an offline start ('unreachable') is never a sign-out: a
 *   returning player stays signed in on the last-known-user hint, and no
 *   account-bound local state is touched.
 * - A Google id-token sign-in is confirmed by restoring the session from
 *   the cookies it set, and one that set none says so.
 * - Sign out is api-time's to confirm: until it has, the player is still
 *   signed in, and a failed one says so (`logoutState`) and can be retried.
 * - `sessionReady` waits for the first restore's answer, hint or no hint,
 *   and a sign-out landing mid-restore still settles it.
 *
 * And from before the port, still true (playtest 2026-09-12): a returning
 * player is signed in BEFORE the profile resolves, not only after. A spec
 * that only checks the resolved state passes with that bug fully intact.
 */

/**
 * What `/auth/current-user` answers — `name` included, because it still does
 * and other apps in the monorepo still render it.
 */
const CURRENT_USER = { id: 7, email: 'owner@example.com', name: 'Owner', created_at: '2026-01-01' };

/**
 * …and what this app is willing to hold on to (owner, 2026-09-22): no Google
 * display name.
 */
const USER = { id: 7, email: 'owner@example.com' };

const GOOGLE_IDENTITY = { provider: 'google' as const, displayName: 'Private Google name',
    email: 'owner@example.com', emailVerified: true, linkedAt: '2026-10-14' };
const TWITCH_IDENTITY = { ...GOOGLE_IDENTITY, provider: 'twitch' as const, displayName: 'Streamer', email: null };
const ACCOUNT = { ...CURRENT_USER, identities: [GOOGLE_IDENTITY, TWITCH_IDENTITY],
    links: { twitch: { login: 'streamer', displayName: 'Streamer' } } };

const CURRENT_USER_URL = '/api/auth/current-user';

interface Booted {
    auth: PmdAuthService;
    http: HttpTestingController;
    redirect: ReturnType<typeof vi.fn>;
    /** Every request this spec has taken, so the last check can see them all. */
    seen: TestRequest[];
    take(url: string | ((req: { url: string; method: string }) => boolean)): Promise<TestRequest>;
}

function boot(options: { legacy?: boolean; hint?: number; providers?: Provider[] } = {}): Booted {
    if (options.legacy) {
        localStorage.setItem(LEGACY_TOKEN_STORAGE_KEY, JSON.stringify({ accessToken: 'old.access.jwt', refreshToken: 'old-refresh' }));
    }
    if (options.hint !== undefined) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: options.hint }));
    TestBed.resetTestingModule();
    const redirect = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideRouter([]),
            provideHttpClient(withInterceptors([authInterceptor])),
            provideHttpClientTesting(),
            providePmdAuth(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect },
            ...(options.providers ?? []),
        ],
    });
    const auth = TestBed.inject(PmdAuthService);
    const http = TestBed.inject(HttpTestingController);
    const seen: TestRequest[] = [];
    return {
        auth, http, redirect, seen,
        async take(url) {
            const req = await vi.waitFor(() =>
                typeof url === 'string' ? http.expectOne(url) : http.expectOne(r => url({ url: r.url, method: r.method })));
            seen.push(req);
            return req;
        },
    };
}

/** The cookie session's shape of a request: credentials on, no Authorization. */
function expectCookieRequest(req: TestRequest): void {
    expect(req.request.withCredentials, `${req.request.method} ${req.request.url} goes with credentials`).toBe(true);
    expect(req.request.headers.has('Authorization'), `${req.request.method} ${req.request.url} carries no Authorization`).toBe(false);
}

const unreachable = (req: TestRequest) => req.error(new ProgressEvent('error'));
const refused = (req: TestRequest) => req.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

/**
 * The server saying nobody is signed in: current-user refused, and, for a
 * device with a last-user hint, so is the one refresh `authInterceptor`
 * answers that with. A device with no hint asks once (no refresh: a guest's
 * boot is one 401, not two).
 */
async function nobody(booted: Booted, hinted = false): Promise<void> {
    refused(await booted.take(CURRENT_USER_URL));
    if (hinted) refused(await booted.take('/api/auth/refresh'));
    else booted.http.expectNone('/api/auth/refresh');
}

/** A signed-in session: a returning player whose restore the server answered. */
async function signedIn(account: object = ACCOUNT, providers: Provider[] = []): Promise<Booted> {
    const booted = boot({ hint: 7, providers });
    (await booted.take(CURRENT_USER_URL)).flush(account);
    await booted.auth.sessionReady;
    return booted;
}

/** Wires a fake Google Identity Services and returns its credential callback. */
async function renderGsi(auth: PmdAuthService): Promise<(credential: string) => void> {
    let callback!: (response: { credential: string }) => void;
    vi.spyOn(auth, 'signInAvailable', 'get').mockReturnValue(true);
    vi.stubGlobal('google', { accounts: { id: {
        initialize: (options: { callback: typeof callback }) => { callback = options.callback; },
        renderButton: vi.fn(),
    } } });
    expect(await auth.renderSignInButton(document.createElement('div'))).toBe(true);
    return credential => callback({ credential });
}

let current: Booted | null = null;

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

afterEach(() => {
    if (current) {
        // No request this spec saw carried a bearer, and every one went with
        // credentials — the session is cookies or it is nothing.
        for (const req of current.seen) expectCookieRequest(req);
        current.http.verify({ ignoreCancelled: true });
        current = null;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
});

describe('PmdAuthService — the one-time sign-out of the bearer build', () => {
    it('deletes pmd-auth-tokens on the first load and starts signed out, exchanging nothing', async () => {
        current = boot({ legacy: true });
        const { auth, http } = current;
        expect(localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY)).toBeNull();
        expect(auth.isSignedIn(), 'signed out from the first frame').toBe(false);

        // Any cookie session the old sign-in left is cleared before the
        // first restore asks who is signed in.
        const logout = await current.take('/api/auth/logout');
        expect(logout.request.method).toBe('POST');
        http.expectNone(CURRENT_USER_URL);
        logout.flush(null);

        await nobody(current);
        await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(false);
        expect(auth.status()).toBe('signed-out');
        // No token exchange: the old pair is never sent anywhere.
        http.expectNone('/api/auth/refresh');
        for (const req of current.seen) expect(JSON.stringify(req.request.body ?? '')).not.toContain('old-refresh');
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
    });

    it('still starts signed out when that logout cannot reach api-time', async () => {
        current = boot({ legacy: true });
        unreachable(await current.take('/api/auth/logout'));
        unreachable(await current.take(CURRENT_USER_URL));
        await current.auth.sessionReady;
        expect(current.auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY)).toBeNull();
    });

    it('bounds that logout: an api-time that never answers it does not hold the restore', async () => {
        vi.useFakeTimers();
        try {
            current = boot({ legacy: true });
            const logout = await current.take('/api/auth/logout');
            current.http.expectNone(CURRENT_USER_URL);
            vi.advanceTimersByTime(BALANCE.legacyLogoutTimeoutMs);
            await vi.waitFor(() => expect(logout.cancelled).toBe(true));
            await nobody(current);
            await current.auth.sessionReady;
            expect(current.auth.status()).toBe('signed-out');
        } finally {
            vi.useRealTimers();
        }
    });

    it('happens once: the next load restores the cookie session as usual', async () => {
        current = boot({ legacy: true });
        (await current.take('/api/auth/logout')).flush(null);
        await nobody(current);
        current.http.verify();
        current.seen.length = 0;

        current = boot();
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        current.http.expectNone('/api/auth/logout');
        await vi.waitFor(() => expect(current?.auth.isSignedIn()).toBe(true));
    });
});

describe('PmdAuthService — what "signed in" means', () => {
    it('a returning player is signed in BEFORE the profile resolves, and still signed in after', async () => {
        current = boot({ hint: 7 });
        const { auth } = current;
        expect(auth.isSignedIn(), 'signed in from the last-known-user hint').toBe(true);
        expect(auth.user()).toBeNull();
        expect(auth.accountId(), 'and by that account, before the server names it').toEqual(expect.any(Number));
        expect(auth.user(), 'the profile has not arrived yet').toBeNull();
        expect(auth.resolving()).toBe(true);

        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(true);
        expect(auth.user()).toEqual(USER);
        // The name the endpoint sent is dropped on the floor, not stored.
        expect(auth.user()).not.toHaveProperty('name');
        expect(auth.resolving()).toBe(false);
    });

    it('the hint is an id and nothing else: never a credential, never the email', async () => {
        current = await signedIn();
        expect(JSON.parse(localStorage.getItem(LAST_USER_HINT_KEY) ?? 'null')).toEqual({ id: 7 });
        const everything = JSON.stringify({ ...localStorage });
        expect(everything).not.toContain('owner@example.com');
        expect(everything).not.toMatch(/token/i);
    });

    for (const [what, fail] of [
        ['offline (status 0)', unreachable],
        ['an outage (503)', (req: TestRequest) => req.flush('down', { status: 503, statusText: 'Service Unavailable' })],
    ] as const) {
        it(`an offline start or outage — ${what} — is never a sign-out, and wipes nothing`, async () => {
            localStorage.setItem('pmd-save-slot', '2');
            localStorage.setItem('pmd-last-synced', '{"userId":7}');
            current = boot({ hint: 7 });
            const { auth } = current;
            const version = auth.accountVersion;
            fail(await current.take(CURRENT_USER_URL));
            await auth.sessionReady;

            expect(auth.status()).toBe('unreachable');
            expect(auth.isSignedIn(), 'an outage is not evidence of anything').toBe(true);
            expect(auth.user()).toBeNull();
            expect(auth.accountId(), 'whose device state this is').toBe(7);
            expect(auth.resolving()).toBe(false);
            expect(auth.accountVersion, 'no account switch').toBe(version);
            // The account-bound state on this device is left alone.
            expect(localStorage.getItem('pmd-save-slot')).toBe('2');
            expect(localStorage.getItem('pmd-last-synced')).toBe('{"userId":7}');
            expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBe('{"id":7}');
        });
    }

    it('signs out when the server says nobody is signed in — the "until" is real', async () => {
        current = boot({ hint: 7 });
        expect(current.auth.isSignedIn()).toBe(true);
        await nobody(current, true);
        await current.auth.sessionReady;
        expect(current.auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
    });

    it('a device that remembers no account is signed out, asks once, and sessionReady waits for the answer', async () => {
        current = boot();
        expect(current.auth.isSignedIn()).toBe(false);
        let ready = false;
        void current.auth.sessionReady.then(() => (ready = true));
        const restore = await current.take(CURRENT_USER_URL);
        await Promise.resolve();
        expect(ready, 'a cookie session may still be behind it').toBe(false);
        refused(restore);
        await current.auth.sessionReady;
        // One 401 and nothing else: no refresh to prove what the 401 said.
        current.http.expectNone('/api/auth/refresh');
        expect(current.auth.isSignedIn()).toBe(false);
    });

    it('a cookie session the device had no hint for is found BEFORE sessionReady resolves', async () => {
        current = boot();
        const started = vi.fn();
        current.auth.sessionStarted$.subscribe(started);
        let signedInWhenReady: boolean | undefined;
        void current.auth.sessionReady.then(() => (signedInWhenReady = current?.auth.isSignedIn()));
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await current.auth.sessionReady;
        expect(signedInWhenReady, 'what save sync reads when it decides to reconcile').toBe(true);
        expect(current.auth.user()).toEqual(USER);
        expect(started).toHaveBeenCalledOnce();
    });

    it('announces each new account session, and not a renewal of the same one', async () => {
        current = boot({ hint: 7 });
        const started = vi.fn();
        current.auth.sessionStarted$.subscribe(started);
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await current.auth.sessionReady;
        expect(started).toHaveBeenCalledTimes(1);

        const renewing = current.auth.renewSession();
        (await current.take('/api/auth/refresh')).flush({});
        await renewing;
        expect(started).toHaveBeenCalledTimes(1);

        // Signed out, then the same account again: a new session.
        current.auth.signOut();
        (await current.take('/api/auth/logout')).flush(null);
        const handling = current.auth.handleAuthFlowResult('signed_in');
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await handling;
        expect(started).toHaveBeenCalledTimes(2);
    });

    it('another tab changing the account is announced at once, and the session is asked again', async () => {
        current = await signedIn();
        const elsewhere = vi.fn();
        const started = vi.fn();
        current.auth.sessionChangedElsewhere$.subscribe(elsewhere);
        current.auth.sessionStarted$.subscribe(started);
        const otherTab = (id: number | null) => {
            if (id === null) localStorage.removeItem(LAST_USER_HINT_KEY);
            else localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id }));
            window.dispatchEvent(new StorageEvent('storage', { key: LAST_USER_HINT_KEY, storageArea: localStorage }));
        };

        // The same account restored there: nothing to do here.
        otherTab(7);
        expect(elsewhere).not.toHaveBeenCalled();
        current.http.expectNone(CURRENT_USER_URL);

        // Signed in to another account there: announced before the answer.
        otherTab(8);
        expect(elsewhere).toHaveBeenCalledTimes(1);
        expect(current.auth.status()).toBe('restoring');
        let settled = false;
        void current.auth.whenSettled().then(() => (settled = true));
        (await current.take(CURRENT_USER_URL)).flush({ ...CURRENT_USER, id: 8, email: 'other@example.com' });
        await vi.waitFor(() => expect(settled).toBe(true));
        expect(current.auth.user()?.id).toBe(8);
        expect(started).toHaveBeenCalledTimes(1);

        // Signed out there: this page asks (its refresh refused too, the
        // cookies being gone), and is signed out as well.
        otherTab(null);
        expect(elsewhere).toHaveBeenCalledTimes(2);
        await nobody(current, true);
        await vi.waitFor(() => expect(current?.auth.isSignedIn()).toBe(false));
        expect(current?.auth.accountId()).toBeNull();
    });

    it('never builds the session in a spec that does not start it', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [PmdAuthService] });
        const auth = TestBed.inject(PmdAuthService);
        expect(auth.isSignedIn()).toBe(false);
        expect(auth.status()).toBe('restoring');
    });
});

describe('PmdAuthService — renewing and ending the session', () => {
    it('renewSession refreshes the cookies, sharing one refresh between callers', async () => {
        current = await signedIn();
        const [a, b] = [current.auth.renewSession(), current.auth.renewSession()];
        const refresh = await current.take('/api/auth/refresh');
        expect(refresh.request.method).toBe('POST');
        refresh.flush({});
        expect(await a).toBe(true);
        expect(await b).toBe(true);
    });

    it('a refused refresh ends the session', async () => {
        current = await signedIn();
        const renewing = current.auth.renewSession();
        refused(await current.take('/api/auth/refresh'));
        expect(await renewing).toBe(false);
        expect(current.auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
    });

    it('an unreachable refresh changes nothing', async () => {
        current = await signedIn();
        const renewing = current.auth.renewSession();
        unreachable(await current.take('/api/auth/refresh'));
        expect(await renewing).toBe(false);
        expect(current.auth.isSignedIn()).toBe(true);
        expect(current.auth.user()).toEqual(USER);
    });

    it('an HttpClient 401 is refreshed and retried by the interceptor, with credentials both times', async () => {
        current = await signedIn();
        const unlinking = current.auth.unlinkProvider('twitch');
        refused(await current.take('/api/auth/identities/twitch'));
        (await current.take('/api/auth/refresh')).flush({});
        (await current.take('/api/auth/identities/twitch')).flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
        expect(await unlinking).toBe('unlinked');
    });

    it('signOut moves accountVersion at once, and signs out, clearing the hint, when api-time confirms', async () => {
        current = await signedIn();
        const { auth } = current;
        const observed = computed(() => auth.accountVersion);
        const before = observed();
        auth.signOut();
        expect(observed()).toBe(before + 1);
        expect(auth.logoutState()).toBe('signing-out');
        // The cookies are still set until api-time answers.
        expect(auth.isSignedIn()).toBe(true);

        (await current.take('/api/auth/logout')).flush(null);
        expect(auth.logoutState()).toBe('idle');
        expect(auth.status()).toBe('signed-out');
        expect(auth.isSignedIn()).toBe(false);
        expect(auth.user()).toBeNull();
        expect(auth.identities()).toBeNull();
        expect(auth.twitchLink()).toBeNull();
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
    });

    for (const [what, fail] of [
        ['offline', unreachable],
        ['a 503', (req: TestRequest) => req.flush('down', { status: 503, statusText: 'Service Unavailable' })],
    ] as const) {
        it(`a sign-out api-time never confirmed (${what}) leaves the player signed in, says so, and can be retried`, async () => {
            current = await signedIn();
            const { auth } = current;
            auth.signOut();
            fail(await current.take('/api/auth/logout'));
            // A reload would sign them straight back in, so the screen must not say otherwise.
            expect(auth.logoutState()).toBe('failed');
            expect(auth.isSignedIn()).toBe(true);
            expect(auth.user()).toEqual(USER);
            expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBe('{"id":7}');

            auth.signOut();
            expect(auth.logoutState()).toBe('signing-out');
            (await current.take('/api/auth/logout')).flush(null);
            expect(auth.logoutState()).toBe('idle');
            expect(auth.isSignedIn()).toBe(false);
        });
    }

    it('a sign-out that lands while a restore is in flight settles sessionReady and every waiter', async () => {
        current = boot({ hint: 7 });
        const { auth } = current;
        let ready = false;
        void auth.sessionReady.then(() => (ready = true));
        const restore = await current.take(CURRENT_USER_URL);
        const handling = auth.handleAuthFlowResult('signed_in');
        expect(auth.flowBusy()).toBe(true);
        auth.signOut();
        (await current.take('/api/auth/logout')).flush(null);
        await handling;
        expect(restore.cancelled, 'the boot restore was superseded').toBe(true);
        expect(ready, 'sessionReady').toBe(true);
        expect(auth.flowBusy(), 'flowBusy is released').toBe(false);
        expect(auth.isSignedIn()).toBe(false);
    });
});

describe('PmdAuthService — Google id-token sign-in', () => {
    it('signs in through ngx-auth, then restores the session from the cookies it set', async () => {
        current = boot();
        await nobody(current);
        const { auth } = current;
        const onSignedIn = vi.fn();
        auth.onSignedIn = onSignedIn;
        const before = auth.accountVersion;
        const credential = await renderGsi(auth);

        credential('gis-id-token');
        const signIn = await current.take('/api/auth/google/id-token');
        expect(signIn.request.method).toBe('POST');
        expect(signIn.request.body).toEqual({ idToken: 'gis-id-token', includeAuthResult: true });
        // The body's tokens are api-time's old courtesy; nothing keeps them.
        signIn.flush({ accessToken: 'body.access.jwt', refreshToken: 'body-refresh', authResult: 'linked' });

        // The session is whatever the cookies now say.
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
        expect(auth.isSignedIn()).toBe(true);
        expect(auth.user()).toEqual(USER);
        expect(auth.flowResult(), 'authResult is kept').toBe('linked');
        expect(auth.accountVersion).toBeGreaterThan(before);
        const everything = JSON.stringify({ ...localStorage, ...sessionStorage });
        expect(everything).not.toContain('body.access.jwt');
        expect(everything).not.toContain('body-refresh');
    });

    it('moves accountVersion on the credential itself, before any response', async () => {
        current = boot();
        await nobody(current);
        const { auth } = current;
        const observed = computed(() => auth.accountVersion);
        const original = observed();
        const credential = await renderGsi(auth);
        credential('gis-id-token');
        expect(observed()).toBe(original + 1);
        const signIn = await current.take('/api/auth/google/id-token');
        auth.signOut();
        expect(observed()).toBe(original + 2);
        (await current.take('/api/auth/logout')).flush(null);
        signIn.flush({ authResult: 'linked' });
        // A sign-out after the credential owns the session: nobody is
        // announced, and the restore the store no longer owns is not run.
        await Promise.resolve();
        current.http.expectNone(CURRENT_USER_URL);
        expect(auth.flowResult()).toBeNull();
        expect(auth.isSignedIn()).toBe(false);
        expect(auth.user()).toBeNull();
    });

    it('says so when api-time answered yes and set no session cookie', async () => {
        current = boot();
        await nobody(current);
        const { auth } = current;
        const onSignedIn = vi.fn();
        auth.onSignedIn = onSignedIn;
        const credential = await renderGsi(auth);
        credential('gis-id-token');
        (await current.take('/api/auth/google/id-token')).flush({ accessToken: 'x', refreshToken: 'y' });
        // The restore finds no cookie behind the 200.
        await nobody(current);
        await vi.waitFor(() => expect(auth.flowResult()).toBe('provider_unavailable'));
        expect(auth.isSignedIn()).toBe(false);
        expect(onSignedIn).not.toHaveBeenCalled();
    });

    it('hands a refused email collision to the pending-confirmation flow', async () => {
        current = boot();
        await nobody(current);
        const credential = await renderGsi(current.auth);
        credential('gis-id-token');
        (await current.take('/api/auth/google/id-token')).flush({ code: 'link_required' }, { status: 409, statusText: 'Conflict' });
        // The failed sign-in restores the session as it was.
        await nobody(current);
        const pending = { provider: 'twitch', displayName: 'Private name', emailHint: 'b•••@gmail.com',
            existingProviders: ['google'], expiresAt: '2099-01-01T00:00:00Z' };
        (await current.take('/api/auth/link/pending')).flush(pending);
        await vi.waitFor(() => expect(current?.auth.pendingLink()).toEqual(pending));
        expect(current.auth.flowResult()).toBe('link_required');
        expect(current.auth.isSignedIn()).toBe(false);
    });
});

describe('PmdAuthService — browser-redirect flows through the cookie session', () => {
    async function providers(booted: Booted, body: object): Promise<void> {
        const loading = booted.auth.loadAuthProviders();
        (await booted.take('/api/auth/providers')).flush(body);
        await loading;
    }

    it('Twitch sign-in leaves for the cookie flow: no bearer response mode, no proof in the URL', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { google: true, twitch: false });
        current.auth.signInWithTwitch();
        expect(current.redirect).not.toHaveBeenCalled();

        await providers(current, { google: true, twitch: true });
        current.auth.signInWithTwitch();
        const url = new URL(current.redirect.mock.calls[0][0] as string, window.location.origin);
        expect(url.origin).toBe(window.location.origin);
        expect(url.pathname).toBe('/api/auth/twitch');
        expect(url.searchParams.get('origin')).toBe(window.location.origin);
        expect(url.searchParams.has('responseMode')).toBe(false);
        expect(url.searchParams.has('codeChallenge')).toBe(false);
        // No verifier; only the mark that says a result coming back is Twitch's.
        expect(sessionStorage.length).toBe(1);
        expect(sessionStorage.getItem(TWITCH_REDIRECT_PENDING_KEY)).toBe('1');
        sessionStorage.removeItem(TWITCH_REDIRECT_PENDING_KEY);
    });

    it('offers Discord only when GET /auth/providers says discord: true, and forgets it when the read fails', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { google: true, twitch: true });
        expect(current.auth.discordAvailable()).toBe(false);
        await providers(current, { google: true, twitch: true, discord: true });
        expect(current.auth.discordAvailable()).toBe(true);
        const loading = current.auth.loadAuthProviders();
        unreachable(await current.take('/api/auth/providers'));
        await loading;
        expect(current.auth.discordAvailable()).toBe(false);
    });

    it('Discord sign-in leaves for the same cookie flow as Twitch, marking the tab as Discord sign-in', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { google: true, twitch: true, discord: false });
        current.auth.signInWithDiscord();
        expect(current.redirect).not.toHaveBeenCalled();

        await providers(current, { google: true, twitch: true, discord: true });
        current.auth.signInWithDiscord();
        const url = new URL(current.redirect.mock.calls[0][0] as string, window.location.origin);
        expect(url.origin).toBe(window.location.origin);
        expect(url.pathname).toBe('/api/auth/discord');
        expect(url.searchParams.get('origin')).toBe(window.location.origin);
        expect(url.searchParams.get('returnUrl')).toBe(window.location.pathname + window.location.search + window.location.hash);
        expect(url.searchParams.has('responseMode')).toBe(false);
        expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBe('sign-in');
        sessionStorage.clear();
    });

    it('a Discord sign-in that cannot leave takes its mark back and says so', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { discord: true });
        current.redirect.mockImplementation(() => { throw new Error('blocked'); });
        current.auth.signInWithDiscord();
        expect(current.auth.flowResult()).toBe('provider_unavailable');
        expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBeNull();
    });

    it('continues a pending link through Discord when the account signs in with Discord', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { google: true, discord: true });
        const handling = current.auth.handleAuthFlowResult('link_required');
        const pending = { provider: 'google', displayName: 'Private name', emailHint: 'b•••@gmail.com',
            existingProviders: ['discord'], expiresAt: '2099-01-01T00:00:00Z' };
        (await current.take('/api/auth/link/pending')).flush(pending);
        await handling;
        current.auth.continuePendingLink('discord');
        expect(new URL(current.redirect.mock.calls[0][0] as string, window.location.origin).pathname).toBe('/api/auth/discord');
        expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBe('sign-in');
        sessionStorage.clear();
    });

    describe('Link Discord: GET /auth/discord/link as JSON, then navigate to its url', () => {
        const DISCORD_AUTHORIZE = 'https://discord.com/oauth2/authorize?client_id=1&state=s';
        const answer = (status: number, body: unknown): Response =>
            new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

        afterEach(() => {
            vi.unstubAllGlobals();
            sessionStorage.clear();
        });

        it('asks with credentials for JSON, then leaves for the authorize URL, marking the tab as a Discord link', async () => {
            current = await signedIn();
            await providers(current, { google: true, discord: true });
            const fetch = vi.fn(async () => answer(200, { url: DISCORD_AUTHORIZE }));
            vi.stubGlobal('fetch', fetch);
            expect(await current.auth.linkDiscord()).toBe('navigating');
            const [requested, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
            const url = new URL(requested, window.location.origin);
            expect(url.pathname).toBe('/api/auth/discord/link');
            expect(url.searchParams.get('origin')).toBe(window.location.origin);
            expect(url.searchParams.get('returnUrl')).toBe(window.location.pathname + window.location.search + window.location.hash);
            expect(init.credentials).toBe('include');
            expect((init.headers as Record<string, string>)['Accept']).toBe('application/json');
            expect(Object.keys(init.headers as Record<string, string>).map(name => name.toLowerCase())).not.toContain('authorization');
            expect(current.redirect).toHaveBeenCalledExactlyOnceWith(DISCORD_AUTHORIZE);
            expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBe('link');
        });

        it('asks nothing when Discord is switched off', async () => {
            const fetch = vi.fn();
            vi.stubGlobal('fetch', fetch);
            current = await signedIn();
            await providers(current, { google: true, discord: false });
            expect(await current.auth.linkDiscord()).toBe('not_configured');
            expect(fetch).not.toHaveBeenCalled();
            expect(current.redirect).not.toHaveBeenCalled();
        });

        it('asks nothing when nobody is signed in', async () => {
            const fetch = vi.fn();
            vi.stubGlobal('fetch', fetch);
            current = boot();
            await nobody(current);
            await providers(current, { discord: true });
            expect(await current.auth.linkDiscord()).toBe('signed-out');
            expect(fetch).not.toHaveBeenCalled();
            expect(current.redirect).not.toHaveBeenCalled();
        });

        it.each([
            ['an unreachable server', () => Promise.reject(new TypeError('offline')), 'offline'],
            ['a Discord account that is another player\'s', () => Promise.resolve(answer(409, { code: 'identity_in_use' })), 'identity_in_use'],
            ['a server with Discord switched off', () => Promise.resolve(answer(503, { code: 'not_configured' })), 'not_configured'],
            ['a server error', () => Promise.resolve(answer(500, { message: 'boom' })), 'unavailable'],
            ['an answer with no url', () => Promise.resolve(answer(200, { link: DISCORD_AUTHORIZE })), 'unavailable'],
            ['a url that is not a web address', () => Promise.resolve(answer(200, { url: 'javascript:alert(1)' })), 'unavailable'],
        ] as const)('stays on the page for %s', async (_, reply, outcome) => {
            current = await signedIn();
            await providers(current, { discord: true });
            vi.stubGlobal('fetch', vi.fn(reply));
            expect(await current.auth.linkDiscord()).toBe(outcome);
            expect(current.redirect).not.toHaveBeenCalled();
            expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBeNull();
        });
    });

    it('linking Google is the cookie link flow, signed in only', async () => {
        current = await signedIn();
        await providers(current, { google: false, twitch: false });
        current.auth.linkGoogle();
        expect(current.redirect).not.toHaveBeenCalled();
        expect(current.auth.flowResult()).toBe('not_configured');

        await providers(current, { google: true, twitch: false });
        current.auth.linkGoogle();
        expect(new URL(current.redirect.mock.calls[0][0] as string, window.location.origin).pathname).toBe('/api/auth/google/link');
    });

    it('a flow that came back signed in is confirmed by restoring from the cookies', async () => {
        current = boot();
        await nobody(current);
        const onSignedIn = vi.fn();
        current.auth.onSignedIn = onSignedIn;
        const handling = current.auth.handleAuthFlowResult('signed_in');
        expect(current.auth.flowBusy()).toBe(true);
        (await current.take(CURRENT_USER_URL)).flush(ACCOUNT);
        await handling;
        expect(current.auth.flowResult()).toBe('signed_in');
        expect(current.auth.isSignedIn()).toBe(true);
        expect(current.auth.twitchLink()).toEqual({ login: 'streamer', displayName: 'Streamer' });
        expect(onSignedIn).toHaveBeenCalledOnce();
    });

    it('a "signed_in" the cookies do not back up is not a sign-in', async () => {
        current = boot();
        await nobody(current);
        const handling = current.auth.handleAuthFlowResult('signed_in');
        await nobody(current);
        await handling;
        expect(current.auth.flowResult()).toBe('provider_unavailable');
        expect(current.auth.isSignedIn()).toBe(false);
    });

    it('continues and cancels a pending link with the pending cookie', async () => {
        current = boot();
        await nobody(current);
        await providers(current, { google: true, twitch: false });
        const handling = current.auth.handleAuthFlowResult('link_required');
        const pending = { provider: 'twitch', displayName: 'Private name', emailHint: 'b•••@gmail.com',
            existingProviders: ['google'], expiresAt: '2099-01-01T00:00:00Z' };
        (await current.take('/api/auth/link/pending')).flush(pending);
        await handling;
        current.auth.continuePendingLink('twitch');
        expect(current.redirect).not.toHaveBeenCalled();
        current.auth.continuePendingLink('google');
        expect(new URL(current.redirect.mock.calls[0][0] as string, window.location.origin).pathname).toBe('/api/auth/google');
        // Google's plain success comes back with no ?auth=: the tab remembers it left.
        expect(sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY)).toBe('1');
        sessionStorage.clear();

        const cancelling = current.auth.cancelPendingLink();
        const cancel = await current.take(r => r.url === '/api/auth/link/pending' && r.method === 'DELETE');
        cancel.flush(null);
        expect(await cancelling).toBe(true);
        expect(current.auth.pendingLink()).toBeNull();
    });
});

describe('PmdAuthService — identities', () => {
    it('keeps provider profile details separate from the game user', async () => {
        current = await signedIn();
        expect(current.auth.user()).toEqual(USER);
        expect(current.auth.identities()).toEqual(ACCOUNT.identities);
    });

    it('never invents identities when current-user omits them', async () => {
        current = await signedIn(CURRENT_USER);
        expect(current.auth.identities()).toBeNull();
        expect(await current.auth.unlinkProvider('google')).toBe('unavailable');
        current.http.expectNone('/api/auth/identities/google');
    });

    it('unlinks with the cookie session and republishes identities and links', async () => {
        current = await signedIn();
        const { auth } = current;
        const action = auth.unlinkProvider('twitch');
        expect(await auth.unlinkProvider('twitch'), 'one at a time').toBe('unavailable');
        const request = await current.take('/api/auth/identities/twitch');
        expect(request.request.method).toBe('DELETE');
        request.flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
        expect(await action).toBe('unlinked');
        expect(auth.identities()).toEqual([GOOGLE_IDENTITY]);
        expect(auth.twitchLink()).toBeNull();
        expect(await auth.unlinkProvider('google')).toBe('last_identity');
    });

    for (const code of ['last_identity', 'twitch_pokemon_away'] as const) {
        it(`preserves the identity list on ${code}`, async () => {
            current = await signedIn();
            const identities = current.auth.identities();
            const action = current.auth.unlinkProvider('twitch');
            (await current.take('/api/auth/identities/twitch')).flush({ code }, { status: 409, statusText: 'Conflict' });
            expect(await action).toBe(code);
            expect(current.auth.identities()).toBe(identities);
        });
    }

    it('ignores an unlink reply after a sign-out', async () => {
        current = await signedIn();
        const action = current.auth.unlinkProvider('twitch');
        const request = await current.take('/api/auth/identities/twitch');
        current.auth.signOut();
        (await current.take('/api/auth/logout')).flush(null);
        request.flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
        expect(await action).toBe('stale');
        expect(current.auth.identities()).toBeNull();
        expect(current.auth.user()).toBeNull();
    });
});

describe('PmdAuthService — the account menu: Switch account, auto-select, another tab', () => {
    /** A fake Google Identity Services with only `disableAutoSelect`, and sign-in configured. */
    function stubGsi(auth: PmdAuthService): ReturnType<typeof vi.fn> {
        const disableAutoSelect = vi.fn();
        vi.spyOn(auth, 'signInAvailable', 'get').mockReturnValue(true);
        vi.stubGlobal('google', { accounts: { id: { initialize: vi.fn(), renderButton: vi.fn(), disableAutoSelect } } });
        return disableAutoSelect;
    }

    function switchHost(): { openSwitchAccount: ReturnType<typeof vi.fn>; providers: Provider[] } {
        const openSwitchAccount = vi.fn(async () => undefined);
        return { openSwitchAccount, providers: [{ provide: AuthFlowHostService, useValue: { openSwitchAccount } }] };
    }

    it('Sign out turns Google\'s auto-select off, so One Tap does not sign the same account back in', async () => {
        current = await signedIn();
        const disableAutoSelect = stubGsi(current.auth);
        current.auth.signOut();
        await vi.waitFor(() => expect(disableAutoSelect).toHaveBeenCalledOnce());
        (await current.take('/api/auth/logout')).flush(null);
    });

    it('Switch account ends the session first, then opens the sign-in (never a redirect), once api-time confirmed', async () => {
        const host = switchHost();
        current = await signedIn(ACCOUNT, host.providers);
        const { auth } = current;
        const observed = computed(() => auth.accountVersion);
        const before = observed();
        auth.switchAccount();
        expect(observed()).toBe(before + 1);
        expect(auth.logoutState()).toBe('signing-out');
        expect(auth.isSignedIn(), 'signed in until api-time clears the cookies').toBe(true);
        expect(host.openSwitchAccount).not.toHaveBeenCalled();

        const logout = await current.take('/api/auth/logout');
        expect(logout.request.method).toBe('POST');
        logout.flush(null);
        expect(auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
        expect(host.openSwitchAccount).toHaveBeenCalledOnce();
        // Google Identity Services, not the redirect flow ngx-auth would start by default.
        expect(current.redirect).not.toHaveBeenCalled();
    });

    it('a Switch account whose logout api-time never confirmed opens nothing and leaves the player signed in', async () => {
        const host = switchHost();
        current = await signedIn(ACCOUNT, host.providers);
        const { auth } = current;
        auth.switchAccount();
        unreachable(await current.take('/api/auth/logout'));
        expect(auth.logoutState()).toBe('failed');
        expect(auth.isSignedIn()).toBe(true);
        expect(auth.user()).toEqual(USER);
        expect(host.openSwitchAccount).not.toHaveBeenCalled();
        expect(current.redirect).not.toHaveBeenCalled();
    });

    it('Switch account does nothing signed out', async () => {
        const host = switchHost();
        current = boot({ providers: host.providers });
        await nobody(current);
        current.auth.switchAccount();
        current.http.expectNone('/api/auth/logout');
        expect(host.openSwitchAccount).not.toHaveBeenCalled();
    });

    it("forwards ngx-auth's another-tab change once the answer is published, and not this page's own switch", async () => {
        const host = switchHost();
        current = await signedIn(ACCOUNT, host.providers);
        const { auth } = current;
        const changes: { change: SessionAccountChange; user: number | null }[] = [];
        auth.accountChangedElsewhere$.subscribe(change => changes.push({ change, user: auth.user()?.id ?? null }));

        // Another tab of this origin answered for account 8: ngx-auth's key.
        localStorage.setItem(SESSION_ACCOUNT_KEY, JSON.stringify({ id: 8 }));
        window.dispatchEvent(new StorageEvent('storage', { key: SESSION_ACCOUNT_KEY, storageArea: localStorage }));
        expect(changes, 'not before the server has answered').toEqual([]);
        (await current.take(CURRENT_USER_URL)).flush({ ...CURRENT_USER, id: 8, email: 'other@example.com' });
        await vi.waitFor(() => expect(changes).toHaveLength(1));
        expect(changes[0].change.previous?.id).toBe(7);
        expect(changes[0].change.account).toEqual(expect.objectContaining({ id: 8, email: 'other@example.com' }));
        expect(changes[0].user, 'user() already names the new account').toBe(8);

        // This page's own Switch account is not "another tab".
        auth.switchAccount();
        (await current.take('/api/auth/logout')).flush(null);
        expect(changes).toHaveLength(1);
    });
});

describe('PmdAuthService — signing out on purpose, which moves the save (account-management §7)', () => {
    function switchHost(): Provider[] {
        return [{ provide: AuthFlowHostService, useValue: { openSwitchAccount: vi.fn(async () => undefined) } }];
    }

    /** Another tab of this origin changed the shared cookies to nobody: ngx-auth's key, then the restore's answer. */
    async function otherTabSignedOut(booted: Booted): Promise<void> {
        localStorage.removeItem(SESSION_ACCOUNT_KEY);
        window.dispatchEvent(new StorageEvent('storage', { key: SESSION_ACCOUNT_KEY, storageArea: localStorage }));
        refused(await booted.take(CURRENT_USER_URL));
        const refresh = booted.http.match('/api/auth/refresh');
        for (const request of refresh) refused(request);
    }

    it('a Sign out api-time confirmed is announced, and recorded for other tabs and a later boot', async () => {
        current = await signedIn();
        const signedOut = vi.fn();
        current.auth.signedOut$.subscribe(signedOut);
        current.auth.signOut();
        expect(signedOut, 'not before api-time answers').not.toHaveBeenCalled();
        (await current.take('/api/auth/logout')).flush(null);
        expect(signedOut).toHaveBeenCalledOnce();
        expect(localStorage.getItem(SIGNED_OUT_ON_PURPOSE_KEY)).not.toBeNull();
        expect(current.auth.signedOutOnPurpose()).toBe(true);
    });

    it('a Sign out api-time never confirmed announces nothing', async () => {
        current = await signedIn();
        const signedOut = vi.fn();
        current.auth.signedOut$.subscribe(signedOut);
        current.auth.signOut();
        unreachable(await current.take('/api/auth/logout'));
        expect(signedOut).not.toHaveBeenCalled();
        expect(current.auth.signedOutOnPurpose()).toBe(false);
    });

    it('an expired session is not a sign-out: nothing is announced or recorded', async () => {
        current = await signedIn();
        const signedOut = vi.fn();
        current.auth.signedOut$.subscribe(signedOut);
        const renewing = current.auth.renewSession();
        refused(await current.take('/api/auth/refresh'));
        await renewing;
        expect(current.auth.isSignedIn()).toBe(false);
        expect(signedOut).not.toHaveBeenCalled();
        expect(localStorage.getItem(SIGNED_OUT_ON_PURPOSE_KEY)).toBeNull();
    });

    it('Switch account waits for its sign-in: one that ends with nobody is a sign-out, one that signs in is not', async () => {
        current = await signedIn(ACCOUNT, switchHost());
        const { auth } = current;
        const signedOut = vi.fn();
        auth.signedOut$.subscribe(signedOut);

        auth.switchAccount();
        (await current.take('/api/auth/logout')).flush(null);
        expect(auth.isSignedIn()).toBe(false);
        expect(signedOut, 'the account signing in next decides the save').not.toHaveBeenCalled();
        auth.signInClosed();
        expect(signedOut).toHaveBeenCalledOnce();

        // Signed in again, then switched, and this time somebody signs in.
        const handling = auth.handleAuthFlowResult('signed_in');
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await handling;
        expect(localStorage.getItem(SIGNED_OUT_ON_PURPOSE_KEY), 'a sign-in clears it').toBeNull();
        auth.switchAccount();
        (await current.take('/api/auth/logout')).flush(null);
        const next = auth.handleAuthFlowResult('signed_in');
        (await current.take(CURRENT_USER_URL)).flush({ ...CURRENT_USER, id: 8, email: 'other@example.com' });
        await next;
        auth.signInClosed();
        expect(signedOut).toHaveBeenCalledOnce();
    });

    it('another tab’s sign-out is announced here; its expiry is not', async () => {
        current = await signedIn();
        const signedOut = vi.fn();
        current.auth.signedOut$.subscribe(signedOut);

        // Expiry there: nothing was written beside the change.
        await otherTabSignedOut(current);
        await vi.waitFor(() => expect(current?.auth.isSignedIn()).toBe(false));
        expect(signedOut).not.toHaveBeenCalled();

        // Signed in again; then a sign-out there, which wrote the marker first.
        const handling = current.auth.handleAuthFlowResult('signed_in');
        (await current.take(CURRENT_USER_URL)).flush(CURRENT_USER);
        await handling;
        localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
        await otherTabSignedOut(current);
        await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
    });
});
