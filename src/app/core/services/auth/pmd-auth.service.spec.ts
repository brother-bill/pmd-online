import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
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
