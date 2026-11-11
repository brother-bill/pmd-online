import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { EMPTY, firstValueFrom } from 'rxjs';
import { catchError, finalize, map } from 'rxjs/operators';
import { AuthService as GeneratedAuthService } from '@singularity/contracts/angular';
import type { AuthFlowResult, AuthIdentity, AuthProviderName, PendingLink } from '@singularity/contracts';
import { AuthService, SessionStore, SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import type { CurrentUser, GoogleSignInAuthResult, SessionEndpoints, SessionStatus } from '@singularity/ngx-auth';
import { environment } from '../../../../environments/environment';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';

/**
 * pmd-online's account session (design doc 09 §3), the cookie session every
 * other app in the monorepo uses (owner, 2026-11-10, LIB-05). ngx-auth's
 * `SessionStore` owns it: the restore from the httpOnly cookies, its retries
 * through an outage, the 10-minute renewal and the end of it. ngx-auth's
 * `AuthService` owns the sign-in flows. This service is the game's view of
 * that session, under the names the game already reads (`isSignedIn`, `user`,
 * `sessionReady`, `accountVersion`), and it never holds a credential: no
 * token is stored, read or attached anywhere in this app.
 *
 * Requests: HttpClient goes through ngx-auth's `authInterceptor`
 * (`withCredentials`, one refresh and retry on a 401). The game's own
 * `fetch` calls go through `pmdApiFetch` (`credentials: 'include'`), handing
 * it this service as the `PmdApiSession` that renews on a 401.
 *
 * The session starts in `start()`, which `providePmdAuth()` runs as an app
 * initializer, so a spec that only injects this service builds none of the
 * session machinery and reads as signed out.
 */

/**
 * The signed-in player's own account, as this app is willing to hold it.
 *
 * **There is no `name`, on purpose** (owner, 2026-09-22). `/auth/current-user`
 * still returns the Google profile's display name — other apps in the
 * monorepo show it to their own users — and this service deliberately drops it
 * on the floor, because a field that is never stored cannot be rendered by
 * accident. Who the player is to OTHER players is their pseudonym
 * (`PlayerAliasService`); who they are to themselves is the email below, on
 * the account line of the sign-in dialog and nowhere else.
 */
export interface PmdUser {
    id: number;
    email: string;
}

/**
 * The Twitch account linked to this player's account, as `current-user`'s
 * `links.twitch` reports it (brobot migration plan §3). The login is shown to
 * the player on their own settings row and nowhere else — the same rule as
 * the email above; the Twitch id itself is api-time's business, not the app's.
 */
export interface PmdTwitchLink {
    login: string;
    displayName: string;
}

interface GsiButtonHost {
    accounts: {
        id: {
            initialize(config: {
                client_id: string;
                callback: (response: { credential: string }) => void;
            }): void;
            renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
        };
    };
}

/**
 * Where the bearer build kept its token pair. The cookie build never writes
 * it: on the first load that finds it, it is deleted and the player starts
 * signed out (owner, 2026-11-10: a one-time sign-out, no token exchange).
 */
export const LEGACY_TOKEN_STORAGE_KEY = 'pmd-auth-tokens';

/**
 * The last account this device was signed in to, as `{ id }` and nothing
 * else: never a credential, never the email. It is what keeps a returning
 * player signed in while the restore has no answer yet (`restoring`) or
 * cannot get one (`unreachable`: offline, an outage), as the stored bearer
 * session used to. Written when the server names a user, removed when it
 * says nobody is signed in, on a refused refresh and on sign-out.
 */
export const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface LastUserHint {
    id: number;
}

/** `links.twitch`, when it is the shape A1 serves; anything else is unlinked. */
function twitchLinkOf(
    link: { login?: unknown; displayName?: unknown } | undefined,
): PmdTwitchLink | null {
    if (!link || typeof link.login !== 'string' || link.login === '') return null;
    const displayName = typeof link.displayName === 'string' ? link.displayName : link.login;
    return { login: link.login, displayName };
}

/** Deletes the bearer build's token pair. True when there was one. */
function dropLegacyTokens(): boolean {
    try {
        if (localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY) === null) return false;
        localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
}

function readHint(): LastUserHint | null {
    try {
        const raw = localStorage.getItem(LAST_USER_HINT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { id?: unknown };
        return typeof parsed.id === 'number' && Number.isSafeInteger(parsed.id) ? { id: parsed.id } : null;
    } catch {
        return null;
    }
}

function writeHint(hint: LastUserHint | null): void {
    try {
        if (hint) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: hint.id }));
        else localStorage.removeItem(LAST_USER_HINT_KEY);
    } catch {
        /* storage unavailable: the hint only lasts this page */
    }
}

function refusalCode(error: unknown): unknown {
    if (!(error instanceof HttpErrorResponse)) return undefined;
    const body = error.error as { code?: unknown } | null | undefined;
    return body && typeof body === 'object' ? body.code : undefined;
}

@Injectable({ providedIn: 'root' })
export class PmdAuthService implements PmdApiSession {
    private readonly injector = inject(Injector);

    /** Set by `start()`; null in a spec that never starts the session. */
    private readonly store = signal<SessionStore<CurrentUser> | null>(null);
    private flows: AuthService | null = null;

    readonly twitchAvailable = signal(false);
    readonly googleLinkAvailable = signal(false);
    private googleBrowserAvailable = false;
    private readonly _identities = signal<readonly AuthIdentity[] | null>(null);
    /** Provider profile details belong only in the private Settings list. Null means unknown. */
    readonly identities = this._identities.asReadonly();
    private unlinking?: { intent: number; version: number; userId: number };

    /**
     * Bumped by every explicit sign-in or sign-out, and whenever the account
     * behind the session changes. A reply begun under one value is stale
     * under another. A renewal or a restore of the same account does not
     * move it.
     */
    get accountVersion(): number {
        // Track explicit intent changes without changing the request-version arithmetic.
        this.authIntentEpoch();
        return this.authIntent + this.accountSession();
    }
    readonly flowResult = signal<AuthFlowResult | null>(null);
    readonly pendingLink = signal<PendingLink | null>(null);
    readonly flowBusy = signal(false);

    /** Only an explicit new sign-in or sign-out supersedes interactive authentication. */
    private authIntent = 0;
    private readonly authIntentEpoch = signal(0);
    private readonly accountSession = signal(0);
    /** The last account id the server named this page; a different one bumps `accountSession`. */
    private lastUserId: number | null = null;
    private gsiReady: Promise<boolean> | null = null;
    private renewing: Promise<boolean> | null = null;
    private settleWaiters: ((status: SessionStatus) => void)[] = [];
    private resolveReady!: () => void;
    /** This load found the bearer build's tokens (and deleted them). */
    private readonly legacySignOut: boolean;

    private readonly _user = signal<PmdUser | null>(null);
    private readonly _twitchLink = signal<PmdTwitchLink | null>(null);
    private readonly _hint = signal<LastUserHint | null>(null);
    /**
     * Signed out on this page by the player, whatever the server has yet to
     * confirm: Sign out takes effect at once, offline too, as it always has.
     * Cleared by the next interactive sign-in.
     */
    private readonly signedOutHere = signal(false);

    /** The session's status (ngx-auth's `SessionStatus`); `restoring` until `start()`. */
    readonly status = computed<SessionStatus>(() => this.store()?.status() ?? 'restoring');

    /** The signed-in player's profile, or null until the server has named them. */
    readonly user = this._user.asReadonly();
    /**
     * The linked Twitch account, or null — unlinked, signed out, or
     * `current-user` has not answered yet. Read alongside `user()`: null with
     * a null user means "not known", not "not linked".
     */
    readonly twitchLink = this._twitchLink.asReadonly();
    /**
     * True while the session restore has no answer yet. Only surfaces that
     * show the profile ITSELF need this; a gate asking "does this player
     * have an account" wants `isSignedIn`.
     */
    readonly resolving = computed(() => this.status() === 'restoring');

    /**
     * Is there an account behind this player?
     *
     * Deliberately not `user() !== null`. That is the bug that told a
     * signed-in owner to sign in (playtest 2026-09-12): the profile arrives a
     * network round trip after boot, so every dialog opened inside that
     * window showed its guest branch to a player who had been signed in for
     * weeks, and with api-time unreachable it never resolved at all.
     *
     * So: the server's answer when it has given one, and until then (the
     * restore still running, or `unreachable`) the account this device was
     * last signed in to. Only the server saying nobody is signed in, a
     * refused refresh or the player's own sign-out turns it off — an outage
     * never does.
     */
    readonly isSignedIn = computed(() => {
        if (this.signedOutHere()) return false;
        switch (this.status()) {
            case 'signed-in':
                return true;
            case 'signed-out':
                return false;
            default:
                return this._hint() !== null;
        }
    });

    /** Callbacks fired after a successful interactive sign-in (sync flow). */
    onSignedIn?: () => void;

    /**
     * Resolves once the restore has settled — immediately when this device
     * remembers no account.
     *
     * The awaitable twin of `resolving`, and it exists for save sync:
     * reconciliation has to run on a SILENT restore too, and it must not run
     * before we know whether the server still accepts this session. Settled
     * includes `unreachable`: an outage resolves it with the player still
     * signed in, because it is not evidence of anything. It never rejects.
     */
    readonly sessionReady: Promise<void>;

    constructor() {
        // The bearer build's tokens: deleted, never exchanged, and the player
        // starts this build signed out — so no hint either.
        this.legacySignOut = dropLegacyTokens();
        if (this.legacySignOut) writeHint(null);
        this._hint.set(this.legacySignOut ? null : readHint());
        this.sessionReady = new Promise<void>(resolve => {
            this.resolveReady = resolve;
        });
        if (!this._hint()) this.resolveReady();
    }

    /**
     * Starts the session: restores it from the cookies. Idempotent.
     * `providePmdAuth()` calls it once at boot.
     */
    start(): void {
        if (this.store()) return;
        const store = this.injector.get<SessionStore<CurrentUser>>(SessionStore);
        this.flows = this.injector.get(AuthService);
        this.store.set(store);
        store.currentUser$.subscribe(user => this.publish(user));
        store.sessionEnded$.subscribe(() => this.forgetAccount());
        if (!this.legacySignOut) {
            store.init();
            return;
        }
        // The one-time sign-out: a cookie session the bearer build's sign-in
        // may also have left is cleared before the first restore, so this
        // load starts signed out whatever the browser holds. Offline, the
        // logout fails and the restore that follows answers for itself.
        void firstValueFrom(this.injector.get(GeneratedAuthService).logout(), { defaultValue: null })
            .catch(() => null)
            .finally(() => store.init());
    }

    /**
     * The endpoints `SessionStore` drives, as `providePmdAuth()` installs
     * them: api-time's, through the generated client, with two changes.
     *
     * - Each restore tells this service when it has settled (`finalize` runs
     *   after the store has published the answer, or `unreachable`).
     * - A logout never errors (below).
     *
     * The refresh is ngx-auth's own and errors as it does: `authInterceptor`
     * answers a restore's 401 with it, and needs its 401 (signed out) or its
     * outage (`unreachable`) to reach the store.
     */
    sessionEndpoints(): SessionEndpoints<CurrentUser> {
        const api = this.injector.get(GeneratedAuthService);
        return {
            currentUser: () => api.getCurrentUser().pipe(finalize(() => this.afterRestoreAttempt())),
            refresh: () => api.refreshToken({}, 'body', false, { context: new HttpContext().set(SKIP_SESSION_REFRESH, true) }),
            // A logout that cannot reach api-time still ends the session on
            // this page (published signed out, no more renewals); the store
            // would otherwise leave it standing and report the error unhandled.
            logout: () =>
                api.logout().pipe(
                    catchError(() => {
                        this.store()?.expireSession();
                        return EMPTY;
                    }),
                ),
        };
    }

    get signInAvailable(): boolean {
        return !!environment.googleClientId;
    }

    async loadAuthProviders(): Promise<void> {
        try {
            if (!this.flows) throw new Error('session not started');
            const providers = await firstValueFrom(this.flows.getAuthProviders());
            this.googleBrowserAvailable = providers.google === true;
            this.googleLinkAvailable.set(this.googleBrowserAvailable);
            this.twitchAvailable.set(providers.twitch === true);
        } catch {
            this.googleBrowserAvailable = false;
            this.googleLinkAvailable.set(false);
            this.twitchAvailable.set(false);
        }
    }

    signInWithTwitch(): void {
        if (this.twitchAvailable()) this.leaveFor(flows => flows.signInWithTwitch());
    }

    continuePendingLink(provider: AuthProviderName): void {
        if (!this.pendingLink()?.existingProviders.includes(provider)) return;
        if (provider === 'google' ? !this.googleBrowserAvailable : !this.twitchAvailable()) {
            this.flowResult.set('not_configured');
            return;
        }
        this.leaveFor(flows => (provider === 'google' ? flows.signInWithGoogle(this.returnUrl()) : flows.signInWithTwitch()));
    }

    /**
     * Links Google to the signed-in account. The cookies travel with the
     * navigation, so this is ngx-auth's link flow; it returns with `?auth=`.
     */
    linkGoogle(): void {
        if (!this.googleLinkAvailable()) {
            this.flowResult.set('not_configured');
            return;
        }
        if (!this.isSignedIn() || !this.user()) return;
        this.leaveFor(flows => flows.linkProvider('google'));
    }

    /** Leaves for a browser-redirect flow; the cookies it sets come back with it. */
    private leaveFor(go: (flows: AuthService) => void): void {
        if (this.flowBusy()) return;
        try {
            if (!this.flows) throw new Error('session not started');
            go(this.flows);
        } catch {
            this.flowResult.set('provider_unavailable');
        }
    }

    /** This page's address without a flow result in it: where a flow returns. */
    private returnUrl(): string {
        const url = new URL(window.location.href);
        url.searchParams.delete('auth');
        return url.pathname + url.search + url.hash;
    }

    async unlinkProvider(provider: AuthProviderName): Promise<'unlinked' | 'last_identity' | 'twitch_pokemon_away' | 'unavailable' | 'stale'> {
        const identities = this.identities();
        const user = this.user();
        if ((this.unlinking?.version === this.accountVersion && this.unlinking.userId === user?.id) || !user || !identities?.some(identity => identity.provider === provider)) return 'unavailable';
        if (identities.length <= 1) return 'last_identity';
        const action = { intent: this.authIntent, version: this.accountVersion, userId: user.id };
        this.unlinking = action;
        const stale = () => action.intent !== this.authIntent || action.version !== this.accountVersion || action.userId !== this.user()?.id;
        try {
            if (!this.flows) return 'unavailable';
            // Republishes the user through the store, which `publish` applies.
            await firstValueFrom(this.flows.unlinkProvider(provider));
            if (stale()) return 'stale';
            return 'unlinked';
        } catch (error) {
            if (stale()) return 'stale';
            const code = refusalCode(error);
            if (error instanceof HttpErrorResponse && error.status === 409 && (code === 'last_identity' || code === 'twitch_pokemon_away')) return code;
            return 'unavailable';
        } finally {
            if (this.unlinking === action) this.unlinking = undefined;
        }
    }

    async cancelPendingLink(): Promise<boolean> {
        this.flowBusy.set(true);
        try {
            if (!this.flows) throw new Error('session not started');
            // Nothing pending (the API's 404) completes normally too.
            await firstValueFrom(this.flows.cancelPendingLink(), { defaultValue: undefined });
            this.pendingLink.set(null);
            this.flowResult.set(null);
            return true;
        } catch {
            this.flowResult.set('provider_unavailable');
            return false;
        } finally {
            this.flowBusy.set(false);
        }
    }

    /**
     * A browser-redirect flow came back with `?auth=<result>`. A success set
     * the session cookies on its way back, so it is confirmed by restoring
     * the session from them: only an account the server then names counts.
     */
    async handleAuthFlowResult(result: AuthFlowResult): Promise<void> {
        this.pendingLink.set(null);
        if (result === 'signed_in' || result === 'linked' || result === 'link_mismatch') {
            this.flowBusy.set(true);
            const intent = this.advanceAuthIntent();
            try {
                const store = this.store();
                if (!store) throw new Error('session not started');
                const signedIn = await this.acceptInteractive(intent, () => {
                    store.restore();
                    return Promise.resolve();
                });
                if (this.authIntent !== intent) return;
                this.flowResult.set(signedIn ? result : 'provider_unavailable');
            } catch {
                if (this.authIntent === intent) this.flowResult.set('provider_unavailable');
            } finally {
                this.flowBusy.set(false);
            }
            return;
        }
        this.flowResult.set(result);
        if (result !== 'link_required') return;
        this.flowBusy.set(true);
        try {
            if (!this.flows) throw new Error('session not started');
            const pending = await firstValueFrom(this.flows.getPendingLink());
            if (pending) this.pendingLink.set(pending);
            else this.flowResult.set('link_mismatch');
        } catch {
            this.flowResult.set('provider_unavailable');
        } finally {
            this.flowBusy.set(false);
        }
    }

    /**
     * Render the official GIS button into a host element (most reliable
     * cross-browser sign-in surface). Resolves false when GIS can't load
     * or no client id is configured.
     */
    async renderSignInButton(host: HTMLElement): Promise<boolean> {
        if (!this.signInAvailable) return false;
        const loaded = await this.loadGsi();
        if (!loaded) return false;

        const google = (window as unknown as { google?: GsiButtonHost }).google;
        if (!google) return false;

        google.accounts.id.initialize({
            client_id: environment.googleClientId,
            callback: response => void this.exchangeCredential(response.credential),
        });
        google.accounts.id.renderButton(host, {
            theme: 'filled_blue',
            size: 'large',
            shape: 'pill',
            text: 'signin_with',
            width: 300,
        });
        return true;
    }

    /**
     * The GIS credential, through ngx-auth's id-token sign-in: api-time
     * answers by setting the session cookies, and the session is then
     * restored from them (doc 09 §3). `authResult` says whether the sign-in
     * confirmed a pending link.
     */
    private async exchangeCredential(idToken: string): Promise<void> {
        const intent = this.advanceAuthIntent();
        const flows = this.flows;
        if (!flows) return;
        let authResult: GoogleSignInAuthResult | undefined;
        let signedIn: boolean;
        try {
            signedIn = await this.acceptInteractive(intent, async () => {
                authResult = await flows.signInWithIdToken(idToken, { includeAuthResult: true });
            });
        } catch (error) {
            if (this.authIntent !== intent) return;
            const code = refusalCode(error);
            if (error instanceof HttpErrorResponse && (error.status === 409 || error.status === 403) &&
                (code === 'link_required' || code === 'email_unverified')) {
                await this.handleAuthFlowResult(code);
            }
            // Anything else: sign-in failed; the established session stands for a retry.
            return;
        }
        if (this.authIntent !== intent || !signedIn) return;
        this.pendingLink.set(null);
        if (authResult === 'linked' || authResult === 'link_mismatch') this.flowResult.set(authResult);
    }

    /**
     * Runs an interactive sign-in (`begin` sets the cookies, or restores from
     * cookies a redirect set) and waits for the session it leaves. True when
     * the server then names an account, which counts as a new account
     * session; `onSignedIn` fires for it.
     */
    private async acceptInteractive(intent: number, begin: () => Promise<void>): Promise<boolean> {
        this.signedOutHere.set(false);
        await begin();
        const status = await this.settled();
        if (this.authIntent !== intent) return false;
        if (status !== 'signed-in' || !this._user()) return false;
        this.accountSession.update(version => version + 1);
        this.onSignedIn?.();
        return true;
    }

    /**
     * Renews the session cookies after a request was refused with a 401
     * (`pmdApiFetch`). True when they were renewed and the request is worth
     * one retry. A refused renewal ends the session; an unreachable one
     * changes nothing. Concurrent callers share one renewal.
     */
    renewSession(): Promise<boolean> {
        const store = this.store();
        if (!store || !this.isSignedIn()) return Promise.resolve(false);
        this.renewing ??= firstValueFrom(store.refresh().pipe(map(() => true)), { defaultValue: false })
            .catch((error: unknown) => {
                // Refused: the session is over. Anything else is an outage.
                if (error instanceof HttpErrorResponse && error.status === 401) store.expireSession();
                return false;
            })
            .finally(() => {
                this.renewing = null;
            });
        return this.renewing;
    }

    signOut(): void {
        this.advanceAuthIntent();
        this.signedOutHere.set(true);
        this.forgetAccount();
        // Clears the cookies. A logout that cannot reach api-time leaves
        // them, and the player signed out on this page all the same.
        this.store()?.logout();
    }

    // ─── internals ───

    /** Publish ownership retirement before an interactive request can await. */
    private advanceAuthIntent(): number {
        const intent = ++this.authIntent;
        this.authIntentEpoch.set(intent);
        return intent;
    }

    /** The store published a user (or nobody: the seed, an answer, an end). */
    private publish(user: CurrentUser | null): void {
        if (!user) {
            this._user.set(null);
            this._twitchLink.set(null);
            this._identities.set(null);
            return;
        }
        if (this.signedOutHere()) return;
        if (this.lastUserId !== null && this.lastUserId !== user.id) this.accountSession.update(version => version + 1);
        const hinted = this._hint();
        if (hinted && hinted.id !== user.id && this.lastUserId === null) this.accountSession.update(version => version + 1);
        this.lastUserId = user.id;
        this._user.set({ id: user.id, email: user.email });
        this._twitchLink.set(twitchLinkOf(user.links?.twitch));
        // Old/offline responses without identities cannot establish a last-identity count.
        this._identities.set(user.identities?.length ? user.identities.map(identity => ({ ...identity })) : null);
        const hint = { id: user.id };
        this._hint.set(hint);
        writeHint(hint);
    }

    /** The session ended (sign-out, a refused refresh) or the server named nobody. */
    private forgetAccount(): void {
        this.lastUserId = null;
        this._user.set(null);
        this._twitchLink.set(null);
        this._identities.set(null);
        this._hint.set(null);
        writeHint(null);
    }

    /** A restore's request finished; the store has published what it learned. */
    private afterRestoreAttempt(): void {
        const status = this.store()?.status() ?? 'restoring';
        if (status === 'restoring') return; // superseded by a newer restore
        if (status === 'signed-out') this.forgetAccount();
        this.resolveReady();
        const waiters = this.settleWaiters;
        this.settleWaiters = [];
        for (const waiter of waiters) waiter(status);
    }

    /** The status once the current restore has settled (now, if it has). */
    private settled(): Promise<SessionStatus> {
        const status = this.status();
        if (status !== 'restoring') return Promise.resolve(status);
        return new Promise(resolve => this.settleWaiters.push(resolve));
    }

    private loadGsi(): Promise<boolean> {
        this.gsiReady ??= new Promise<boolean>(resolve => {
            if ((window as unknown as { google?: GsiButtonHost }).google) {
                resolve(true);
                return;
            }
            const script = document.createElement('script');
            script.src = GSI_SCRIPT_URL;
            script.async = true;
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.head.appendChild(script);
        });
        return this.gsiReady;
    }
}
