import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { computed } from '@angular/core';
import { AuthProviderName as GeneratedProvider } from '@singularity/contracts/angular';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AUTH_BROWSER_REDIRECT } from '../../../../../../../libs/ngx-auth/src/lib/auth-redirect.token';
import { PmdAuthService } from './pmd-auth.service';

/**
 * What "signed in" means (playtest 2026-09-12).
 *
 * The owner, signed in for weeks, was told by Meowth to sign in. Nothing was
 * wrong with the account and nothing was wrong with the copy — the predicate
 * was. `isSignedIn` was `user() !== null`, and the user is a network fetch:
 * a stored session is restored synchronously at boot but only *validated* one
 * round trip later, so between those two moments the app reported a player
 * with a perfectly good account as a guest. With api-time unreachable the
 * window never closed at all.
 *
 * So the property under test is a SEQUENCE, not a settled state: signed in
 * before the profile resolves, still signed in after. A spec that only checks
 * the resolved state passes with the bug fully intact.
 *
 * The other half is the one thing that must still flip it off: the server
 * rejecting the stored session. "Signed in until told otherwise" is only
 * honest if being told otherwise works — and a network failure is not being
 * told otherwise.
 */

const TOKENS = {
    // exp far in the future, so nothing here needs the refresh endpoint
    accessToken: `x.${btoa(JSON.stringify({ exp: 4102444800 }))}.y`,
    refreshToken: 'refresh-token',
};
/**
 * What `/auth/current-user` answers — `name` included, because it still does
 * and other apps in the monorepo still render it.
 */
const CURRENT_USER = { id: 7, email: 'owner@example.com', name: 'Owner' };

/**
 * …and what this app is willing to hold on to (owner, 2026-09-22): no Google
 * display name. A field that is never stored cannot be rendered by accident,
 * which is the whole defence — the player's byline everywhere else is their
 * pseudonym.
 */
const USER = { id: 7, email: 'owner@example.com' };

function inject(): PmdAuthService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [PmdAuthService] });
    return TestBed.inject(PmdAuthService);
}

/** A fetch that stays pending until the returned `resolve` is called. */
function deferredFetch() {
    let release!: (res: Response) => void;
    const pending = new Promise<Response>(resolve => {
        release = resolve;
    });
    const fetchMock = vi.fn(() => pending);
    vi.stubGlobal('fetch', fetchMock);
    return {
        fetchMock,
        answer(body: unknown, ok = true) {
            release({ ok, status: ok ? 200 : 401, json: async () => body } as Response);
            // Let fetchCurrentUser's two awaits settle
            return new Promise(resolve => setTimeout(resolve, 0));
        },
    };
}

describe('PmdAuthService — what "signed in" means', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    describe('a restored session', () => {
        beforeEach(() => {
            localStorage.setItem('pmd-auth-tokens', JSON.stringify(TOKENS));
        });

        it('is signed in BEFORE the profile resolves, and still signed in after', async () => {
            const { answer } = deferredFetch();
            const auth = inject();

            // The unresolved half — this is the frame the owner opened the
            // coin toss in, and the one the old predicate got wrong.
            expect(auth.isSignedIn(), 'signed in the instant the session is read').toBe(true);
            expect(auth.user(), 'the profile has not arrived yet').toBeNull();
            expect(auth.resolving()).toBe(true);

            // …and the resolved half, which the old predicate got right.
            await answer(CURRENT_USER);
            expect(auth.isSignedIn()).toBe(true);
            expect(auth.user()).toEqual(USER);
            // The name the endpoint sent is dropped on the floor, not stored.
            expect(auth.user()).not.toHaveProperty('name');
            expect(auth.resolving()).toBe(false);
        });

        it('stays signed in when api-time cannot be reached at all', async () => {
            vi.stubGlobal(
                'fetch',
                vi.fn(() => Promise.reject(new Error('offline'))),
            );
            const auth = inject();
            expect(auth.isSignedIn()).toBe(true);

            await new Promise(resolve => setTimeout(resolve, 0));
            // Unreachable is not evidence of anything. The session stands,
            // and the player is not asked to fix a problem they don't have.
            expect(auth.isSignedIn()).toBe(true);
            expect(auth.user()).toBeNull();
        });

        it('signs out when the server REJECTS the session — the "until" is real', async () => {
            const { answer } = deferredFetch();
            const auth = inject();
            expect(auth.isSignedIn()).toBe(true);

            await answer({ message: 'Unauthorized' }, false);
            expect(auth.isSignedIn(), 'a 401 is being told otherwise').toBe(false);
            expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
        });
    });

    describe('no session on this device', () => {
        it('is signed out, before and after any fetch could have happened', async () => {
            const fetchMock = vi.fn();
            vi.stubGlobal('fetch', fetchMock);
            const auth = inject();

            expect(auth.isSignedIn()).toBe(false);
            expect(auth.resolving(), 'nothing to resolve').toBe(false);
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(auth.isSignedIn()).toBe(false);
            expect(fetchMock, 'and a guest asks the server nothing').not.toHaveBeenCalled();
        });

        it('hands out no access token', async () => {
            vi.stubGlobal('fetch', vi.fn());
            expect(await inject().getValidAccessToken()).toBeNull();
        });
    });

    describe('a null access token', () => {
        it('does not mean signed out when the refresh could not reach the server', async () => {
            // An expired access token plus an unreachable /auth/refresh. The
            // session survives on purpose — so callers must not read the null
            // as "no account", which is exactly what the coin toss did.
            localStorage.setItem(
                'pmd-auth-tokens',
                JSON.stringify({
                    accessToken: `x.${btoa(JSON.stringify({ exp: 1 }))}.y`,
                    refreshToken: 'refresh-token',
                }),
            );
            vi.stubGlobal(
                'fetch',
                vi.fn(() => Promise.reject(new Error('offline'))),
            );
            const auth = inject();

            expect(await auth.getValidAccessToken()).toBeNull();
            expect(auth.isSignedIn(), 'the account is still there').toBe(true);
        });
    });

    /**
     * `/auth/refresh` answering, but not with tokens. During an api-time
     * outage the answer is Cloudflare's — a 502/530 HTML page, or a 503 —
     * and the old `!res.ok → signOut()` read that as a rejected refresh
     * token, deleting `pmd-auth-tokens` on nearly every returning visit
     * until the player signed in with Google again. Only the server saying
     * no (400/401/403) is being told otherwise.
     */
    describe('a refresh the server answers with an error', () => {
        const EXPIRED = {
            accessToken: `x.${btoa(JSON.stringify({ exp: 1 }))}.y`,
            refreshToken: 'refresh-token',
        };

        beforeEach(() => {
            localStorage.setItem('pmd-auth-tokens', JSON.stringify(EXPIRED));
        });

        /** Every fetch answers `status`; an error page's body is not JSON. */
        function answerEverything(status: number, contentType: string) {
            const fetchMock = vi.fn(async () =>
                new Response(
                    contentType === 'text/html'
                        ? `<html><body>error code: ${status}</body></html>`
                        : JSON.stringify({ message: 'Unauthorized' }),
                    { status, headers: { 'Content-Type': contentType } },
                ),
            );
            vi.stubGlobal('fetch', fetchMock);
            return fetchMock;
        }

        it.each([400, 401, 403])('signs out on a %i — the refresh token was rejected', async status => {
            const fetchMock = answerEverything(status, 'application/json');
            const auth = inject();
            await auth.sessionReady;

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringMatching(/\/auth\/refresh$/),
                expect.objectContaining({ method: 'POST' }),
            );
            expect(auth.isSignedIn()).toBe(false);
            expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
        });

        it.each([502, 530, 503, 500, 429])(
            'keeps the tokens on a %i HTML error page — the server never looked at them',
            async status => {
                const fetchMock = answerEverything(status, 'text/html');
                const auth = inject();
                await auth.sessionReady;

                expect(fetchMock).toHaveBeenCalledWith(
                    expect.stringMatching(/\/auth\/refresh$/),
                    expect.objectContaining({ method: 'POST' }),
                );
                expect(auth.isSignedIn(), 'an outage is not a sign-out').toBe(true);
                expect(JSON.parse(localStorage.getItem('pmd-auth-tokens') ?? 'null')).toEqual(EXPIRED);
                // …and the next call tries the refresh again rather than
                // having nothing left to try with.
                expect(await auth.getValidAccessToken()).toBeNull();
                expect(fetchMock).toHaveBeenCalledTimes(2);
            },
        );
    });
});


const GOOGLE_IDENTITY = { provider: GeneratedProvider.Google, displayName: 'Private Google name',
    email: 'owner@example.com', emailVerified: true, linkedAt: '2026-10-14' };
const TWITCH_IDENTITY = { ...GOOGLE_IDENTITY, provider: GeneratedProvider.Twitch, displayName: 'Streamer', email: null };
const ACCOUNT = { ...CURRENT_USER, identities: [GOOGLE_IDENTITY, TWITCH_IDENTITY],
    links: { twitch: { login: 'streamer', displayName: 'Streamer' } } };

describe('PmdAuthService private sign-in methods', () => {
    let auth: PmdAuthService;
    let http: HttpTestingController;
    let redirect: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        localStorage.setItem('pmd-auth-tokens', JSON.stringify(TOKENS));
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ACCOUNT })));
        redirect = vi.fn();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
            { provide: AUTH_BROWSER_REDIRECT, useValue: redirect }] });
        auth = TestBed.inject(PmdAuthService);
        http = TestBed.inject(HttpTestingController);
        await auth.sessionReady;
    });

    afterEach(() => {
        http.verify();
        vi.unstubAllGlobals();
        localStorage.clear();
        TestBed.resetTestingModule();
    });

    it('keeps provider profile details separate from the game user and clears them on signout', () => {
        expect(auth.user()).toEqual(USER);
        expect(auth.identities()).toEqual(ACCOUNT.identities);
        auth.signOut();
        expect(auth.identities()).toBeNull();
        expect(auth.twitchLink()).toBeNull();
    });

    it('never invents identities when current-user omits them', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CURRENT_USER })));
        await (auth as unknown as { fetchCurrentUser(): Promise<void> }).fetchCurrentUser();
        expect(auth.identities()).toBeNull();
        expect(await auth.unlinkProvider('google')).toBe('unavailable');
        http.expectNone('/api/auth/identities/google');
    });

    it('uses generated DELETE with actual bearer Authorization and updates identities and links', async () => {
        const action = auth.unlinkProvider('twitch');
        expect(await auth.unlinkProvider('twitch')).toBe('unavailable');
        const request = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
        expect(request.request.method).toBe('DELETE');
        expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKENS.accessToken}`);
        expect(request.request.transferCache).toBe(false);
        request.flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
        expect(await action).toBe('unlinked');
        expect(auth.identities()).toEqual([GOOGLE_IDENTITY]);
        expect(auth.twitchLink()).toBeNull();
        expect(await auth.unlinkProvider('google')).toBe('last_identity');
        expect(await auth.unlinkProvider('twitch')).toBe('unavailable');
    });

    for (const code of ['last_identity', 'twitch_pokemon_away'] as const) {
        it(`preserves the identity list on ${code}`, async () => {
            const identities = auth.identities();
            const action = auth.unlinkProvider('twitch');
            const request = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
            request.flush({ code }, { status: 409, statusText: 'Conflict' });
            expect(await action).toBe(code);
            expect(auth.identities()).toBe(identities);
            expect(auth.twitchLink()?.login).toBe('streamer');
        });
    }

    it('preserves the list offline and permits retry', async () => {
        const action = auth.unlinkProvider('twitch');
        const request = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
        request.error(new ProgressEvent('error'));
        expect(await action).toBe('unavailable');
        expect(auth.identities()).toEqual(ACCOUNT.identities);
        const retry = auth.unlinkProvider('twitch');
        (await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch')))
            .flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
        expect(await retry).toBe('unlinked');
    });

    for (const replacement of ['signout', 'signin'] as const) {
        it(`ignores unlink responses after ${replacement}`, async () => {
            const action = auth.unlinkProvider('twitch');
            const request = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
            if (replacement === 'signout') auth.signOut();
            if (replacement === 'signin') {
                vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, json: async () => TOKENS })
                    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 8, email: 'new@example.com', identities: [TWITCH_IDENTITY] }) }));
                await (auth as unknown as { exchangeCredential(token: string): Promise<void> }).exchangeCredential('new-login');
            }
            const identities = auth.identities();
            request.flush({ ...CURRENT_USER, identities: [GOOGLE_IDENTITY] });
            expect(await action).toBe('stale');
            expect(auth.identities()).toBe(identities);
        });
    }

    it.each(['success', 'refusal'] as const)('keeps a same-account unlink %s after an ordinary refresh completes', async outcome => {
        const action = auth.unlinkProvider('twitch');
        const request = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
        const epoch = auth.accountVersion;
        const clock = vi.spyOn(Date, 'now').mockReturnValue((4102444800 - 10) * 1000);
        const fresh = { ...TOKENS, accessToken: `x.${btoa(JSON.stringify({ exp: 4202444800 }))}.y` };
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => fresh })));
        try {
            expect(await auth.getValidAccessToken()).toBe(fresh.accessToken);
            expect(auth.accountVersion).toBe(epoch);
            if (outcome === 'success') request.flush({ ...ACCOUNT, identities: [GOOGLE_IDENTITY] });
            else request.flush({ code: 'twitch_pokemon_away' }, { status: 409, statusText: 'Conflict' });
            expect(await action).toBe(outcome === 'success' ? 'unlinked' : 'twitch_pokemon_away');
            expect(auth.identities()).toEqual(outcome === 'success' ? [GOOGLE_IDENTITY] : ACCOUNT.identities);
        } finally { clock.mockRestore(); }
    });
    it('a new account can unlink while an old reply is pending, and that reply cannot unlock the new action', async () => {
        const old = auth.unlinkProvider('twitch');
        const oldRequest = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
        const next = { ...TOKENS, accessToken: TOKENS.accessToken + '-next' };
        const newAccount = { ...ACCOUNT, id: 8, email: 'new@example.com' };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, json: async () => next })
            .mockResolvedValueOnce({ ok: true, json: async () => newAccount }));
        await (auth as unknown as { exchangeCredential(token: string): Promise<void> }).exchangeCredential('new-login');
        const current = auth.unlinkProvider('google');
        try {
            const currentRequest = await vi.waitFor(() => http.expectOne('/api/auth/identities/google'));
            expect(currentRequest.request.headers.get('Authorization')).toBe(`Bearer ${next.accessToken}`);
            oldRequest.flush({ ...ACCOUNT, identities: [GOOGLE_IDENTITY] });
            expect(await old).toBe('stale');
            expect(await auth.unlinkProvider('twitch')).toBe('unavailable');
            currentRequest.flush({ ...newAccount, identities: [TWITCH_IDENTITY] });
            expect(await current).toBe('unlinked');
            expect(auth.user()?.id).toBe(8);
        } finally {
            if (!oldRequest.cancelled) { try { oldRequest.flush(ACCOUNT); } catch { /* already flushed */ } }
            await old;
        }
    });
    it('does not issue unlink when signout happens during token resolution', async () => {
        const action = auth.unlinkProvider('twitch');
        auth.signOut();
        expect(await action).toBe('stale');
        http.expectNone('/api/auth/identities/twitch');
    });

    it('leaves provider capabilities false until complete readiness is explicitly true', async () => {
        for (const readiness of [undefined, false, true]) {
            const loading = auth.loadAuthProviders();
            http.expectOne('/api/auth/providers').flush({ google: true, twitch: true, browserBearerSignin: readiness });
            await loading;
            expect(auth.googleLinkAvailable()).toBe(readiness === true);
            expect(auth.twitchAvailable()).toBe(readiness === true);
        }
        const loading = auth.loadAuthProviders();
        http.expectOne('/api/auth/providers').flush({ google: false, twitch: false, browserBearerSignin: true });
        await loading;
        expect(auth.googleLinkAvailable()).toBe(false);
        expect(auth.twitchAvailable()).toBe(false);
        await auth.linkGoogle();
        http.expectNone('/api/auth/google/link');
    });

    it('does not redirect an authenticated Google link reply after signout', async () => {
        const loading = auth.loadAuthProviders();
        http.expectOne('/api/auth/providers').flush({ google: true, twitch: true, browserBearerSignin: true });
        await loading;
        const linking = auth.linkGoogle();
        const request = await vi.waitFor(() => http.expectOne(request => request.url === '/api/auth/google/link'));
        auth.signOut();
        request.flush({ url: 'https://accounts.google.com/o/oauth2/v2/auth?state=proof' });
        await linking;
        expect(redirect).not.toHaveBeenCalled();
    });
});


describe('PmdAuthService account ownership producer', () => {
    beforeEach(() => { localStorage.clear(); });
    afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

    it('invalidates reactive account consumers immediately on actual signOut', () => {
        const auth = inject();
        const observed = computed(() => auth.accountVersion);
        const original = observed();
        auth.signOut();
        expect(observed()).toBe(original + 1);
        expect(auth.accountVersion).toBe(original + 1);
    });

    it('invalidates on the actual first GIS credential exchange before its HTTP response', async () => {
        const pending = deferredFetch();
        const auth = inject();
        const observed = computed(() => auth.accountVersion);
        const original = observed();
        let credentialCallback!: (response: { credential: string }) => void;
        vi.spyOn(auth, 'signInAvailable', 'get').mockReturnValue(true);
        vi.spyOn(auth as unknown as { loadGsi(): Promise<boolean> }, 'loadGsi').mockResolvedValue(true);
        const google = { accounts: { id: {
            initialize: (options: { callback: typeof credentialCallback }) => { credentialCallback = options.callback; },
            renderButton: vi.fn(),
        } } };
        vi.stubGlobal('google', google);
        expect(await auth.renderSignInButton(document.createElement('div'))).toBe(true);
        credentialCallback({ credential: 'native-gis-credential' });
        expect(pending.fetchMock).toHaveBeenCalledOnce();
        expect(observed()).toBe(original + 1);
        auth.signOut();
        expect(observed()).toBe(original + 2);
        await pending.answer(TOKENS);
        expect(auth.isSignedIn()).toBe(false);
        expect(auth.user()).toBeNull();
        expect(pending.fetchMock).toHaveBeenCalledOnce();
    });
});
