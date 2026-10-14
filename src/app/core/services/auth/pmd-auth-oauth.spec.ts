import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { webcrypto } from 'node:crypto';
import { PmdAuthService } from './pmd-auth.service';
import { createBrowserPkce } from './browser-pkce';
import { AUTH_BROWSER_REDIRECT } from '../../../../../../../libs/ngx-auth/src/lib/auth-redirect.token';

const pending = { provider: 'twitch', displayName: 'Private name', emailHint: 'b•••@gmail.com',
    existingProviders: ['google'], expiresAt: '2099-01-01T00:00:00Z' };
const tokens = { accessToken: `new.${btoa(JSON.stringify({ exp: 4102444800 }))}.jwt`, refreshToken: 'new-refresh' };
const response = (body: unknown, status = 200) => ({ ok: status === 200, status, json: async () => body }) as Response;
const current = () => response({ id: 7, email: 'owner@example.com', name: 'Never retained' });

describe('PMD browser-to-bearer auth', () => {
    let auth: PmdAuthService;
    let http: HttpTestingController;
    let redirect: ReturnType<typeof vi.fn>;
    beforeEach(() => {
        localStorage.clear(); sessionStorage.clear();
        vi.stubGlobal('crypto', webcrypto);
        vi.stubGlobal('fetch', vi.fn(async () => current()));
        TestBed.resetTestingModule();
        redirect = vi.fn();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => { http.verify(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
    const providers = async (body: object) => {
        const load = auth.loadAuthProviders(); http.expectOne('/api/auth/providers').flush(body); await load;
    };

    it('keeps linking-only and absent readiness disabled, even with Twitch credentials', async () => {
        for (const body of [{ google: true, twitch: true }, { google: true, twitch: true, browserBearerSignin: false },
            { google: true, twitch: false, browserBearerSignin: true }]) {
            await providers(body); expect(auth.twitchAvailable()).toBe(false);
            await auth.signInWithTwitch(); expect(redirect).not.toHaveBeenCalled();
        }
        await providers({ google: true, twitch: true, browserBearerSignin: true });
        expect(auth.twitchAvailable()).toBe(true);
    });

    it('starts only same-origin bearer flow with real per-tab S256 proof and no secret in the URL', async () => {
        await providers({ google: true, twitch: true, browserBearerSignin: true });
        await auth.signInWithTwitch();
        const url = new URL(redirect.mock.calls[0][0], window.location.origin);
        const verifier = sessionStorage.getItem('pmd-browser-auth-verifier')!;
        expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
        const digest = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        const challenge = Buffer.from(digest).toString('base64url');
        expect(url.origin).toBe(window.location.origin); expect(url.pathname).toBe('/api/auth/twitch');
        expect(url.searchParams.get('responseMode')).toBe('bearer');
        expect(url.searchParams.get('codeChallengeMethod')).toBe('S256');
        expect(url.searchParams.get('codeChallenge')).toBe(challenge);
        expect(url.href).not.toContain(verifier); expect(localStorage.length).toBe(0);
        const first = verifier; await auth.signInWithTwitch();
        expect(sessionStorage.getItem('pmd-browser-auth-verifier')).not.toBe(first);
    });

    it('redeems once with credentials and installs only returned TokenPair before announcing success', async () => {
        await createBrowserPkce();
        const verifier = sessionStorage.getItem('pmd-browser-auth-verifier');
        const signed = vi.fn(); auth.onSignedIn = signed;
        const first = auth.handleAuthFlowResult('signed_in', 'opaque-code');
        const duplicate = auth.handleAuthFlowResult('signed_in', 'opaque-code');
        const req = http.expectOne('/api/auth/browser/complete');
        expect(req.request.body).toEqual({ code: 'opaque-code', codeVerifier: verifier });
        expect(req.request.withCredentials).toBe(true);
        expect(req.request.headers.get('Origin')).toBe(window.location.origin);
        expect(sessionStorage.length).toBe(0); expect(auth.isSignedIn()).toBe(false);
        expect(auth.flowResult()).toBeNull();
        req.flush(tokens); await Promise.all([first, duplicate]);
        await auth.handleAuthFlowResult('signed_in', 'opaque-code');
        expect(auth.isSignedIn()).toBe(true); expect(auth.flowResult()).toBe('signed_in');
        expect(auth.user()).toEqual({ id: 7, email: 'owner@example.com' });
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
        expect(signed).toHaveBeenCalledOnce();
    });

    it('fails closed if per-tab storage is unavailable', async () => {
        auth.twitchAvailable.set(true);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Unavailable', 'SecurityError'); });
        await auth.signInWithTwitch();
        expect(redirect).not.toHaveBeenCalled(); expect(auth.flowResult()).toBe('provider_unavailable');
    });

    it('does not resurrect a session signed out during redemption', async () => {
        await createBrowserPkce();
        const completed = auth.handleAuthFlowResult('signed_in', 'late-code');
        const request = http.expectOne('/api/auth/browser/complete');
        auth.signOut(); request.flush(tokens); await completed;
        expect(auth.isSignedIn()).toBe(false); expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
    });

    it('does not authenticate forged/missing-proof callbacks or raw success parameters', async () => {
        await auth.handleAuthFlowResult('signed_in');
        expect(auth.flowResult()).toBe('provider_unavailable');
        await auth.handleAuthFlowResult('signed_in', 'forged-code');
        expect(auth.isSignedIn()).toBe(false); http.expectNone('/api/auth/browser/complete');
        expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
    });

    it.each([401, 503])('keeps an established session on failed completion %s', async status => {
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(tokens));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService); http = TestBed.inject(HttpTestingController);
        await auth.sessionReady; await createBrowserPkce();
        const completed = auth.handleAuthFlowResult('linked', 'unusable-code');
        http.expectOne('/api/auth/browser/complete').flush({}, { status, statusText: 'Failure' });
        await completed;
        expect(auth.isSignedIn()).toBe(true); expect(auth.flowResult()).toBe('provider_unavailable');
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
    });

    it('prevents a deferred restored profile rejection from deleting newly redeemed tokens', async () => {
        let release!: (response: Response) => void;
        const old = { ...tokens, accessToken: tokens.accessToken.replace('new.', 'old.') };
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(old));
        const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(r => { release = r; }))
            .mockImplementation(async () => current());
        vi.stubGlobal('fetch', fetchMock);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService); http = TestBed.inject(HttpTestingController);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
        await createBrowserPkce();
        const completed = auth.handleAuthFlowResult('signed_in', 'fresh-code');
        http.expectOne('/api/auth/browser/complete').flush(tokens); await completed;
        release(response({}, 401)); await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(true); expect(auth.user()?.id).toBe(7);
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
    });

    it('prevents a deferred old refresh rejection from deleting newly redeemed tokens', async () => {
        let release!: (response: Response) => void;
        const old = { accessToken: `old.${btoa(JSON.stringify({ exp: 1 }))}.jwt`, refreshToken: 'old-refresh' };
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(old));
        const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(r => { release = r; }))
            .mockImplementation(async () => current());
        vi.stubGlobal('fetch', fetchMock);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService); http = TestBed.inject(HttpTestingController);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
        expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/refresh');
        await createBrowserPkce();
        const completed = auth.handleAuthFlowResult('signed_in', 'replacement-code');
        http.expectOne('/api/auth/browser/complete').flush(tokens); await completed;
        release(response({}, 401)); await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(true); expect(auth.user()?.id).toBe(7);
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
    });

    it.each(['browser', 'gis'] as const)('a successful old refresh cannot discard the newer %s sign-in', async mode => {
        let finishRefresh!: (res: Response) => void;
        let finishGoogle!: (res: Response) => void;
        const refresh = new Promise<Response>(r => { finishRefresh = r; });
        const google = new Promise<Response>(r => { finishGoogle = r; });
        const old = { accessToken: `old.${btoa(JSON.stringify({ exp: 1 }))}.jwt`, refreshToken: 'old-refresh' };
        const refreshed = { accessToken: tokens.accessToken.replace('new.', 'old-refreshed.'), refreshToken: 'old-refreshed-token' };
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(old));
        const fetchMock = vi.fn((url: string, init?: RequestInit) => {
            if (url.endsWith('/auth/refresh')) return refresh;
            if (url.endsWith('/auth/google/id-token')) return google;
            const authorization = (init?.headers as { Authorization?: string })?.Authorization;
            return Promise.resolve(response(authorization === `Bearer ${tokens.accessToken}`
                ? { id: 7, email: 'owner@example.com' } : { id: 3, email: 'old@example.com' }));
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService); http = TestBed.inject(HttpTestingController);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
        await createBrowserPkce();
        const interactive = mode === 'browser'
            ? auth.handleAuthFlowResult('signed_in', 'new-account-code')
            : (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('new-account-credential');
        const request = mode === 'browser' ? http.expectOne('/api/auth/browser/complete') : null;
        finishRefresh(response(refreshed)); await auth.sessionReady;
        expect(auth.user()?.id).toBe(3);
        if (request) request.flush(tokens); else finishGoogle(response(tokens));
        await interactive;
        expect(auth.user()?.id).toBe(7);
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
        if (mode === 'browser') expect(auth.flowResult()).toBe('signed_in');
    });

    it.each(['browser', 'gis'] as const)('the later interactive request wins when %s finishes last', async earlier => {
        let finishGoogle!: (res: Response) => void;
        const google = new Promise<Response>(r => { finishGoogle = r; });
        const laterTokens = { accessToken: tokens.accessToken.replace('new.', 'later.'), refreshToken: 'later-refresh' };
        vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
            if (url.endsWith('/auth/google/id-token')) return google;
            const authorization = (init?.headers as { Authorization?: string })?.Authorization;
            return Promise.resolve(response({ id: authorization === `Bearer ${laterTokens.accessToken}` ? 8 : 7,
                email: 'owner@example.com' }));
        }));
        await createBrowserPkce();
        const gis = () => (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('credential');
        const browser = () => auth.handleAuthFlowResult('signed_in', 'ordered-code');
        const first = earlier === 'browser' ? browser() : gis();
        const second = earlier === 'browser' ? gis() : browser();
        const request = http.expectOne('/api/auth/browser/complete');
        if (earlier === 'browser') finishGoogle(response(laterTokens)); else request.flush(laterTokens);
        await second;
        if (earlier === 'browser') request.flush(tokens); else finishGoogle(response(tokens));
        await first;
        expect(auth.user()?.id).toBe(8);
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(laterTokens);
    });

    it('keeps a new tab proof when the previous account is rejected before the callback', async () => {
        let finish!: (res: Response) => void;
        localStorage.setItem('pmd-auth-tokens', JSON.stringify({ accessToken: 'expired', refreshToken: 'old' }));
        const refresh = new Promise<Response>(r => { finish = r; });
        vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/auth/refresh') ? refresh : Promise.resolve(current())));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService); http = TestBed.inject(HttpTestingController);
        await createBrowserPkce();
        finish(response({}, 401)); await auth.sessionReady;
        expect(sessionStorage.getItem('pmd-browser-auth-verifier')).not.toBeNull();
        const completed = auth.handleAuthFlowResult('signed_in', 'new-session-code');
        http.expectOne('/api/auth/browser/complete').flush(tokens); await completed;
        expect(auth.isSignedIn()).toBe(true); expect(auth.user()?.id).toBe(7);
    });

    it('continues Google confirmation when its browser backend is ready and Twitch is unavailable', async () => {
        const load = auth.handleAuthFlowResult('link_required');
        http.expectOne('/api/auth/link/pending').flush(pending); await load;
        await providers({ google: true, twitch: false, browserBearerSignin: true });
        expect(auth.twitchAvailable()).toBe(false);
        await auth.continuePendingLink('google');
        expect(redirect.mock.calls[0]?.[0]).toContain('/api/auth/google?');
        expect(sessionStorage.getItem('pmd-browser-auth-verifier')).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
    });

    it('uses same-origin pending cookies, bearer Google continuation, and cancellation', async () => {
        const load = auth.handleAuthFlowResult('link_required');
        const request = http.expectOne('/api/auth/link/pending');
        expect(request.request.withCredentials).toBe(true); request.flush(pending); await load;
        await providers({ google: true, twitch: true, browserBearerSignin: true });
        await auth.continuePendingLink('twitch'); expect(redirect).not.toHaveBeenCalled();
        await auth.continuePendingLink('google'); expect(redirect.mock.calls[0][0]).toContain('/api/auth/google?');
        const cancel = auth.cancelPendingLink();
        http.expectOne('/api/auth/link/pending').flush(null); expect(await cancel).toBe(true);
        expect(auth.pendingLink()).toBeNull();
    });

    it('handles expired pending confirmation without retaining provider metadata', async () => {
        const load = auth.handleAuthFlowResult('link_required');
        http.expectOne('/api/auth/link/pending').flush({}, { status: 404, statusText: 'Not Found' }); await load;
        expect(auth.flowResult()).toBe('link_mismatch'); expect(auth.pendingLink()).toBeNull();
    });

    it('opts GIS into confirmation outcomes while preserving bearer account privacy', async () => {
        await providers({ google: true, twitch: true, browserBearerSignin: true });
        const mock = vi.fn().mockResolvedValueOnce(response({ ...tokens, authResult: 'linked' })).mockResolvedValueOnce(current());
        vi.stubGlobal('fetch', mock);
        await (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('google-id-token');
        expect(mock.mock.calls[0]).toEqual(['/api/auth/google/id-token', expect.objectContaining({
            credentials: 'include', body: JSON.stringify({ idToken: 'google-id-token', includeAuthResult: true }),
        })]);
        expect(auth.flowResult()).toBe('linked'); expect(auth.isSignedIn()).toBe(true);
        expect(JSON.parse(localStorage.getItem('pmd-auth-tokens')!)).toEqual(tokens);
        expect(auth.user()).toEqual({ id: 7, email: 'owner@example.com' });
    });

    it('preserves the old GIS request shape when bearer confirmation readiness is absent', async () => {
        const mock = vi.fn().mockResolvedValueOnce(response(tokens)).mockResolvedValueOnce(current());
        vi.stubGlobal('fetch', mock);
        await (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('legacy-credential');
        expect(mock.mock.calls[0][1].body).toBe(JSON.stringify({ idToken: 'legacy-credential' }));
        expect(auth.isSignedIn()).toBe(true);
    });

    it('hands a refused GIS email collision to the credentialed pending-confirmation flow', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'link_required', message: 'Confirm existing sign-in' }, 409)));
        const signIn = (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('credential');
        const request = await vi.waitFor(() => http.expectOne('/api/auth/link/pending'));
        expect(request.request.withCredentials).toBe(true); request.flush(pending); await signIn;
        expect(auth.pendingLink()?.emailHint).toBe(pending.emailHint);
        expect(auth.isSignedIn()).toBe(false); expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
    });

    it('starts authenticated Google linking with generated JSON operation, not cookie-only navigation', async () => {
        await providers({ google: true, twitch: true, browserBearerSignin: true });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(tokens)).mockResolvedValueOnce(current()));
        await (auth as unknown as { exchangeCredential(idToken: string): Promise<void> }).exchangeCredential('credential');
        const link = auth.linkGoogle();
        const request = await vi.waitFor(() => http.expectOne(r => r.url === '/api/auth/google/link'));
        expect(request.request.headers.get('Authorization')).toBe(`Bearer ${tokens.accessToken}`);
        expect(request.request.headers.get('Accept')).toBe('application/json');
        expect(request.request.withCredentials).toBe(true);
        request.flush({ url: 'https://accounts.google.com/o/oauth2/v2/auth?state=opaque' }); await link;
        expect(redirect).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=opaque');
        expect(auth.isSignedIn()).toBe(true);
    });
});
