import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Subject, firstValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';
import { finalize, map, timeout } from 'rxjs/operators';
import { DiscordLinkStartResponse } from '@singularity/auth-contract';
import type { AuthFlowResult, AuthIdentity, AuthProviderName, PendingLink } from '@singularity/auth-contract';
import { AUTH_BROWSER_REDIRECT, SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import type { AuthService, SessionStore, CurrentUser, GoogleSignInAuthResult, LogoutState, SessionAccountChange, SessionEndpoints, SessionStatus } from '@singularity/ngx-auth';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';
import { apiBase, apiConfigured } from '../../../shared/lib/http/online-features';
import { pmdRequest } from '../../../shared/lib/http/pmd-request';
import { isRecord } from '../../../shared/lib/util/is-record';
import { clearDiscordRedirect, clearGoogleRedirect, clearTwitchRedirect, markDiscordRedirect, markGoogleRedirect, markTwitchRedirect } from './browser-auth-callback';
import type { DiscordRedirect } from './browser-auth-callback';
import type { PmdAuthApi } from './pmd-auth-api';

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
            /**
             * Stops Google choosing an account for this site by itself (One
             * Tap's auto-select) until the player picks one again.
             */
            disableAutoSelect(): void;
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
 * says nobody is signed in, on a refused refresh and on a sign-out the
 * server confirmed.
 *
 * Its absence also says "probably a guest": the restore's `current-user`
 * goes without the interceptor's refresh-and-retry then, so a guest's boot
 * costs one 401, not two. The cost is a device whose storage was cleared
 * while the cookies lived on AND whose 15-minute access cookie has lapsed:
 * it reads as signed out until the player signs in again.
 */
export const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

/**
 * localStorage: the last session on this device was ended ON PURPOSE (a Sign
 * out api-time confirmed, here or in another tab, or the logout half of
 * Switch account), and nobody has signed in since. Its value is when (ISO).
 * Written the moment the logout is confirmed, before any other tab can hear
 * of it, and removed when the next account is published.
 *
 * What tells an expiry from a sign-out: both reach another tab as the same
 * change to nobody (ngx-auth's `accountChanged$`), and only a sign-out moves
 * the saves (`SyncService.leaveAccountSave`; doc `account-management.md` §7:
 * an expired session leaves the account's save on screen, its cloud save
 * paused). It is also what a page opened later reads to finish a sign-out
 * that a closed tab never got to (`signedOutOnPurpose`).
 */
export const SIGNED_OUT_ON_PURPOSE_KEY = 'pmd-auth-signed-out';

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

function readSignedOutMarker(): boolean {
    try {
        return localStorage.getItem(SIGNED_OUT_ON_PURPOSE_KEY) !== null;
    } catch {
        return false;
    }
}

function writeSignedOutMarker(on: boolean): void {
    try {
        if (on) localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
        else localStorage.removeItem(SIGNED_OUT_ON_PURPOSE_KEY);
    } catch {
        /* storage unavailable: a page opened later cannot tell a sign-out from an expiry */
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

/** An absolute http(s) URL: the only kind a link start may send the page to. */
function isWebUrl(url: string): boolean {
    try {
        const protocol = new URL(url).protocol;
        return protocol === 'https:' || protocol === 'http:';
    } catch {
        return false;
    }
}

function refusalCode(error: unknown): unknown {
    if (!(error instanceof HttpErrorResponse)) return undefined;
    const body = error.error as { code?: unknown } | null | undefined;
    return body && typeof body === 'object' ? body.code : undefined;
}

/**
 * Leaves for Twitch sign-in, marking the tab first: a `?auth=not_configured`
 * coming back is then known to be Twitch's (`takeTwitchReturn`).
 */
function leaveForTwitch(flows: AuthService): void {
    markTwitchRedirect();
    try {
        flows.signInWithTwitch();
    } catch (error) {
        clearTwitchRedirect();
        throw error;
    }
}

/**
 * How a Link Discord press ended without leaving the page
 * (`PmdAuthService.linkDiscord`), or `navigating` when it left for Discord.
 * `identity_in_use` is api-time refusing the start because that Discord
 * account is someone else's; it normally says so on the way back instead.
 */
export type DiscordLinkStart = 'navigating' | 'not_configured' | 'signed-out' | 'offline' | 'identity_in_use' | 'unavailable';

/** What `start()` runs on: ngx-auth's store and flows, and the session's own auth routes. */
export interface PmdAuthSession {
    store: SessionStore<CurrentUser>;
    flows: AuthService;
    api: PmdAuthApi;
}

@Injectable({ providedIn: 'root' })
export class PmdAuthService implements PmdApiSession {

    /** Set by `start()`; null in a spec that never starts the session. */
    private readonly store = signal<SessionStore<CurrentUser> | null>(null);
    private flows: AuthService | null = null;

    readonly twitchAvailable = signal(false);
    /** `GET /auth/providers` said `discord: true`: Discord sign-in and Link Discord are offered. */
    readonly discordAvailable = signal(false);
    readonly googleLinkAvailable = signal(false);
    /** Leaves the page for a browser-redirect flow; a spec provides a spy. */
    private readonly redirect = inject(AUTH_BROWSER_REDIRECT);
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
    private readonly sessionStarts = new Subject<void>();

    /** Set by `startOffline()`: this build has no server, so there is no session to restore. */
    private readonly offlineBuild = signal(false);

    /**
     * The session's status (ngx-auth's `SessionStatus`); `restoring` until
     * `start()`, and `signed-out` for good after `startOffline()`.
     */
    readonly status = computed<SessionStatus>(() =>
        this.offlineBuild() ? 'signed-out' : this.store()?.status() ?? 'restoring');

    /**
     * Where the player's last Sign out is (ngx-auth's `LogoutState`):
     * `signing-out` until api-time answers, `failed` when it could not be
     * reached. A failed sign-out leaves the cookies set, so the player is
     * still signed in — on screen too, because a reload would sign them
     * straight back in (Settings → Account says so and offers a retry).
     */
    readonly logoutState = computed<LogoutState>(() => this.store()?.logoutState() ?? 'idle');

    /**
     * Emits each time the server names an account this page was not already
     * holding a session for: the first answer after boot, an interactive
     * sign-in, a switch of account, and a session found again after one
     * ended or after an offline start. Never for a renewal, a retry through
     * an outage or a re-restore of the same account. Fired after the user is
     * published, so a listener reads `isSignedIn()` and `user()` already
     * answered. It is what `SyncService` reconciles the cloud save on: every
     * new account session owes one before any push.
     */
    readonly sessionStarted$: Observable<void> = this.sessionStarts.asObservable();

    /**
     * Emits when ANOTHER TAB of this browser changed whose session the cookies
     * hold: it signed out, or signed in to a different account (the last-user
     * hint, `LAST_USER_HINT_KEY`, now names someone this page is not
     * holding). The cookies are shared, so from that moment every request this
     * page sends goes out under the other tab's session, while `user()` still
     * names the old account. Emitted synchronously, before the restore this
     * page then starts (status `restoring` until it answers); the account that
     * restore finds is announced on `sessionStarted$` as usual. `SyncService`
     * treats it as a new, unreconciled session at once (review of #1388,
     * item 2), and waits for `whenSettled()` before it asks the server again.
     */
    readonly sessionChangedElsewhere$: Observable<void>;
    private readonly sessionChanges = new Subject<void>();

    /**
     * ngx-auth's `accountChanged$`, forwarded: the restore that followed
     * another tab's change (or `recheckSession`) has ANSWERED, and named
     * another account than this page held (`account`), or nobody (null).
     * Emitted after the new user is published, so `user()` and
     * `isSignedIn()` already read the new state. Never for this page's own
     * sign-in, sign-out, switch or expiry, and never for an outage.
     *
     * Where `sessionChangedElsewhere$` is the warning (sent before the
     * restore, so the save stops pushing at once), this is the answer:
     * what the player is told, and the cue to reload what belongs to the
     * account (`AccountElsewhereService`).
     */
    readonly accountChangedElsewhere$: Observable<SessionAccountChange>;
    private readonly accountChanges = new Subject<SessionAccountChange>();

    /**
     * Emits when the player signed out ON PURPOSE, and the page is now signed
     * out: this page's Sign out once api-time confirmed it, another tab's
     * (the change to nobody reaches this one with `SIGNED_OUT_ON_PURPOSE_KEY`
     * already written), or Switch account whose sign-in dialog closed with no
     * new sign-in (`signInClosed`). While Switch account's dialog is open it
     * waits: the account signing in next is what decides the save.
     *
     * Never for a session that expired or a server that cannot be reached:
     * that is a lost connection, not a change of player. `SyncService` keeps
     * the account's save on the device and brings the guest's back on it.
     */
    readonly signedOut$: Observable<void>;
    private readonly signedOuts = new Subject<void>();
    /**
     * Switch account was asked for, and no account has been published since:
     * its confirmed logout does not announce `signedOut$` yet, because the
     * sign-in that follows decides the save (`signInClosed`).
     */
    private switchPending = false;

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
     * refused refresh or a sign-out the server confirmed turns it off — an
     * outage never does, and neither does a Sign out api-time never heard
     * (`logoutState`).
     */
    readonly isSignedIn = computed(() => {
        switch (this.status()) {
            case 'signed-in':
                return true;
            case 'signed-out':
                return false;
            default:
                return this._hint() !== null;
        }
    });

    /**
     * The signed-in account's id, also while `user()` is still null because
     * the server has not named anybody this page (`isSignedIn` on the last
     * user's hint: a boot in progress, offline, an outage). Null signed out.
     * For what this device keeps per account, never for a request.
     */
    readonly lastKnownUserId = computed(() =>
        this.isSignedIn() ? this._user()?.id ?? this._hint()?.id ?? null : null);

    /** Callbacks fired after a successful interactive sign-in (sync flow). */
    onSignedIn?: () => void;

    /**
     * Resolves once the first restore after `start()` has settled, hint or
     * no hint: a device that remembers no account can still hold a cookie
     * session (storage cleared, a legacy logout that failed, a sign-out
     * api-time never heard, a Google return with no result in the URL), and
     * only the server's answer says so.
     *
     * The awaitable twin of `resolving`, and it exists for save sync:
     * reconciliation has to run on a SILENT restore too, and it must not run
     * before we know whether the server still accepts this session. Settled
     * includes `unreachable`: an outage resolves it with the player still
     * signed in on the hint, because it is not evidence of anything, and a
     * session found by a later retry is announced on `sessionStarted$`. It
     * never rejects, and in a spec that never calls `start()` it never
     * resolves.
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
        this.sessionChangedElsewhere$ = this.sessionChanges.asObservable();
        this.accountChangedElsewhere$ = this.accountChanges.asObservable();
        this.signedOut$ = this.signedOuts.asObservable();
        inject(DestroyRef).onDestroy(() => {
            if (typeof window !== 'undefined') window.removeEventListener('storage', this.onStorage);
        });
    }

    /**
     * Starts the session: restores it from the cookies. Idempotent.
     * `providePmdAuth()` calls it once at boot (`startPmdAuth`), and hands it
     * the session: the store is built from this service's endpoints, so this
     * service cannot inject the store itself.
     */
    start(session: PmdAuthSession): void {
        if (this.store()) return;
        const { store } = session;
        this.flows = session.flows;
        this.store.set(store);
        store.currentUser$.subscribe(user => this.publish(user));
        store.sessionEnded$.subscribe(reason => {
            this.forgetAccount();
            if (reason === 'logout') this.loggedOut();
        });
        session.flows.accountChanged$.subscribe(change => {
            // Another tab's sign-out, told from its expiry by the marker it
            // wrote. Announced first, so the save's move is under way before
            // anything that waits for the save to settle hears of the change.
            if (!change.account && readSignedOutMarker()) this.signedOuts.next();
            this.accountChanges.next(change);
        });
        if (typeof window !== 'undefined') window.addEventListener('storage', this.onStorage);
        if (!this.legacySignOut) {
            store.init();
            return;
        }
        // The one-time sign-out: a cookie session the bearer build's sign-in
        // may also have left is cleared before the first restore, so this
        // load starts signed out whatever the browser holds. Offline, the
        // logout fails and the restore that follows answers for itself (a
        // session it finds is reconciled like any other). Bounded, because
        // the restore and `sessionReady` wait on it.
        const logout = session.api.logout().pipe(timeout(BALANCE.legacyLogoutTimeoutMs));
        void firstValueFrom(logout, { defaultValue: null })
            .catch(() => null)
            .finally(() => store.init());
    }

    /**
     * The community build's start (no server, `ONLINE_FEATURES` false): a
     * guest for good. Nothing is restored, renewed or asked, `sessionReady`
     * resolves at once, and a last-user hint left by another build is read
     * as nobody (it is not deleted: this device may run that build again).
     */
    startOffline(): void {
        if (this.store() || this.offlineBuild()) return;
        this.offlineBuild.set(true);
        this.resolveReady();
    }

    /**
     * The endpoints `SessionStore` drives, as `providePmdAuth()` installs
     * them: api-time's, through their route definitions (`PmdAuthApi`), with two changes.
     *
     * - Each restore tells this service when it has settled (`finalize` runs
     *   after the store has published the answer, or `unreachable`).
     * - With no last-user hint, `current-user` goes without the
     *   interceptor's refresh-and-retry (`LAST_USER_HINT_KEY` says why).
     *
     * The refresh is ngx-auth's own and errors as it does: `authInterceptor`
     * answers a hinted restore's 401 with it, and needs its 401 (signed out)
     * or its outage (`unreachable`) to reach the store. So does the logout:
     * a failed one is the store's `logoutState` `failed`, with the session
     * still standing, never a local sign-out over live cookies.
     */
    sessionEndpoints(api: PmdAuthApi): SessionEndpoints<CurrentUser> {
        return {
            currentUser: () => {
                const context = this._hint() ? undefined : new HttpContext().set(SKIP_SESSION_REFRESH, true);
                return api.getCurrentUser(context).pipe(finalize(() => this.settleIfAnswered()));
            },
            refresh: () => api.refreshToken(new HttpContext().set(SKIP_SESSION_REFRESH, true)),
            logout: () => api.logout(),
        };
    }

    /**
     * Resolves once no restore is running: now, unless one is (a sign-in, a
     * cross-tab change, a retry), and then when it answers or finds the
     * server unreachable. Like `sessionReady`, it never resolves in a spec
     * that never calls `start()`.
     */
    async whenSettled(): Promise<void> {
        await this.settled();
    }

    /** Google sign-in is configured, and there is a server to sign in to. */
    get signInAvailable(): boolean {
        return !!environment.googleClientId && apiConfigured();
    }

    async loadAuthProviders(): Promise<void> {
        try {
            if (!this.flows) throw new Error('session not started');
            const providers = await firstValueFrom(this.flows.getAuthProviders());
            this.googleBrowserAvailable = providers.google === true;
            this.googleLinkAvailable.set(this.googleBrowserAvailable);
            this.twitchAvailable.set(providers.twitch === true);
            this.discordAvailable.set(providers.discord === true);
        } catch {
            this.googleBrowserAvailable = false;
            this.googleLinkAvailable.set(false);
            this.twitchAvailable.set(false);
            this.discordAvailable.set(false);
        }
    }

    signInWithTwitch(): void {
        if (this.twitchAvailable()) this.leaveFor(leaveForTwitch);
    }

    /**
     * Leaves for Discord sign-in: the same cookie-mode browser redirect as
     * Twitch's (`GET /auth/discord?origin&returnUrl`, ngx-auth has no Discord
     * method of its own), marking the tab first so the result that comes back
     * is known to be Discord's (`takeDiscordReturn`).
     */
    signInWithDiscord(): void {
        if (this.discordAvailable()) this.leaveFor(() => this.leaveForDiscord('sign-in', this.discordStartUrl('/auth/discord')));
    }

    continuePendingLink(provider: AuthProviderName): void {
        if (!this.pendingLink()?.existingProviders.includes(provider)) return;
        const available = provider === 'google' ? this.googleBrowserAvailable
            : provider === 'discord' ? this.discordAvailable() : this.twitchAvailable();
        if (!available) {
            this.flowResult.set('not_configured');
            return;
        }
        this.leaveFor(flows => {
            if (provider === 'discord') {
                this.leaveForDiscord('sign-in', this.discordStartUrl('/auth/discord'));
                return;
            }
            if (provider !== 'google') {
                leaveForTwitch(flows);
                return;
            }
            // A plain success comes back with no `?auth=` (see
            // `GOOGLE_REDIRECT_PENDING_KEY`); the mark is how the next load
            // knows to check the session and say so.
            markGoogleRedirect();
            try {
                flows.signInWithGoogle(this.returnUrl());
            } catch (error) {
                clearGoogleRedirect();
                throw error;
            }
        });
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

    /**
     * Links Discord to the signed-in account, so its server roles can show as
     * badges on the player card. Asks `GET /auth/discord/link` for the
     * authorize URL as JSON (`DiscordLinkStartResponse`), then navigates to
     * it; the flow comes back with `?auth=linked`, or `identity_in_use` when
     * that Discord account belongs to another player. Resolves to how it
     * ended when it did not leave the page.
     */
    async linkDiscord(): Promise<DiscordLinkStart> {
        if (!this.discordAvailable()) return 'not_configured';
        if (!this.isSignedIn()) return 'signed-out';
        if (this.flowBusy()) return 'unavailable';
        const answer = await pmdRequest({
            path: this.discordStartPath('/auth/discord/link'),
            headers: { Accept: 'application/json' },
            schema: DiscordLinkStartResponse,
            timeoutMs: BALANCE.discordLinkStartTimeoutMs,
            session: this,
        });
        if (!answer.ok) {
            if (answer.status === null) return 'offline';
            if (answer.refusal === 'signed-out') return 'signed-out';
            const code = isRecord(answer.body) ? answer.body['code'] : undefined;
            if (code === 'identity_in_use') return 'identity_in_use';
            if (code === 'not_configured') return 'not_configured';
            return 'unavailable';
        }
        const { url } = answer.data;
        if (!isWebUrl(url)) return 'unavailable';
        try {
            this.leaveForDiscord('link', url);
        } catch {
            return 'unavailable';
        }
        return 'navigating';
    }

    /** `path` on api-time with this page as where the flow returns. */
    private discordStartPath(path: string): string {
        const query = new URLSearchParams({ origin: window.location.origin, returnUrl: this.returnUrl() });
        return `${path}?${query.toString()}`;
    }

    private discordStartUrl(path: string): string {
        return `${apiBase()}${this.discordStartPath(path)}`;
    }

    /** Marks the tab, then leaves; the mark is taken back if leaving throws. */
    private leaveForDiscord(flow: DiscordRedirect, url: string): void {
        markDiscordRedirect(flow);
        try {
            this.redirect(url);
        } catch (error) {
            clearDiscordRedirect();
            throw error;
        }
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
        if (this.authIntent !== intent) return;
        if (!signedIn) {
            // api-time said yes, and the cookies it should have set are not
            // there (a cross-origin answer, a proxy that dropped them): the
            // player pressed the button and is still signed out, so say so.
            this.flowResult.set('provider_unavailable');
            return;
        }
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
     * changes nothing. Concurrent callers share one renewal, and so do
     * other tabs: `SessionStore.refresh` holds a Web Lock across tabs, so a
     * rotated refresh cookie (api-time #620) is never presented twice.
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

    /**
     * Signs out through api-time, which clears the session cookies. The
     * player is signed out once it answers (the store publishes it, and
     * `forgetAccount` drops the hint). Until then `logoutState` is
     * `signing-out`; when api-time cannot be reached it is `failed` and the
     * player is still signed in, because the cookies are, and calling this
     * again is the retry. `accountVersion` moves at once all the same: a
     * reply begun before the press is stale whichever way it ends.
     */
    signOut(): void {
        this.advanceAuthIntent();
        // A plain Sign out, even after a Switch account whose logout failed.
        this.switchPending = false;
        this.store()?.logout();
        // One Tap must not sign the same account straight back in.
        void this.disableGoogleAutoSelect();
    }

    /**
     * Switch account (the account menu's): ends this app's session, then
     * asks for a sign-in with Google's account chooser. Never signs the
     * player out of Google itself, and touches no other site's session.
     *
     * ngx-auth's `switchAccount` logs out through the store first, so the
     * old session's refresh token is revoked rather than left valid under a
     * new sign-in. Once api-time has confirmed it, `PMD_AUTH_CONFIG`'s
     * `onSwitchAccount` runs instead of leaving for a redirect, because this
     * app signs in with Google Identity Services: it turns Google's
     * auto-select off and shows the sign-in dialog, whose button opens
     * Google's account picker (`AuthFlowHostService.openSwitchAccount`).
     *
     * Until then `logoutState` is `signing-out`, as for `signOut`; when
     * api-time cannot be reached it is `failed`, the player is still signed
     * in, and nothing opens. `accountVersion` moves at once.
     */
    switchAccount(): void {
        const flows = this.flows;
        if (!flows || !this.isSignedIn()) return;
        this.advanceAuthIntent();
        this.switchPending = true;
        flows.switchAccount(this.returnUrl());
    }

    /**
     * Was the last session on this device ended on purpose, with nobody
     * signed in since (`SIGNED_OUT_ON_PURPOSE_KEY`)? Read at boot by
     * `SyncService`: a sign-out a closed tab never finished moving the save
     * for is finished then.
     */
    signedOutOnPurpose(): boolean {
        return !this.isSignedIn() && readSignedOutMarker();
    }

    /**
     * A sign-in dialog closed (`SignInDialogComponent`). After Switch account
     * with nobody signed in, that is where the switch ends: signed out, which
     * is announced on `signedOut$` as a Sign out is. A failed logout (still
     * signed in) or a sign-in announces nothing.
     */
    signInClosed(): void {
        if (!this.switchPending) return;
        this.switchPending = false;
        if (this.status() === 'signed-out') this.signedOuts.next();
    }

    /**
     * `google.accounts.id.disableAutoSelect()`: Google no longer picks this
     * site's account for the player by itself. Loads Google Identity
     * Services first when sign-in is configured and it is not loaded yet;
     * does nothing (and never rejects) without it.
     */
    async disableGoogleAutoSelect(): Promise<void> {
        if (!this.signInAvailable || typeof window === 'undefined') return;
        if (!(await this.loadGsi())) return;
        try {
            (window as unknown as { google?: GsiButtonHost }).google?.accounts.id.disableAutoSelect();
        } catch {
            /* an older or broken GIS: the button still asks */
        }
    }

    // ─── internals ───

    /** Publish ownership retirement before an interactive request can await. */
    private advanceAuthIntent(): number {
        const intent = ++this.authIntent;
        this.authIntentEpoch.set(intent);
        return intent;
    }

    /**
     * An api-time answer said the shared cookies are signed in to an account
     * other than `user()` (a save answer's `accountId`, or a PUT refused
     * `save.accountMismatch`: ticket #4061). Another tab moved them, and this
     * page has not heard yet (its `storage` event is a round trip behind), or
     * never will (a sign-in that wrote no hint). Treated exactly like that
     * event: announced on `sessionChangedElsewhere$` at once, so `SyncService`
     * stops pushing and owes a reconcile, then a restore asks whose they are;
     * the account it finds is announced on `sessionStarted$` as usual.
     */
    recheckSession(): void {
        const store = this.store();
        if (!store) return;
        this.sessionChanges.next();
        store.restore();
    }

    /**
     * Another tab wrote the last-user hint (the `storage` event never fires
     * in the tab that wrote). A hint naming the account this page holds is
     * that tab restoring the same session, and changes nothing. Anything
     * else (signed out there, another account, storage cleared) means the
     * shared cookies are no longer this page's session: say so, then ask
     * the server whose they are.
     */
    private readonly onStorage = (event: StorageEvent): void => {
        if (event.key !== LAST_USER_HINT_KEY && event.key !== null) return;
        const store = this.store();
        if (!store) return;
        const now = readHint()?.id ?? null;
        const held = this.lastUserId ?? this._hint()?.id ?? null;
        if (now === held) return;
        this.sessionChanges.next();
        store.restore();
    };

    /**
     * A logout api-time confirmed (Sign out, or Switch account's first half):
     * recorded for every tab, then announced, unless Switch account's sign-in
     * is still to come.
     */
    private loggedOut(): void {
        writeSignedOutMarker(true);
        if (!this.switchPending) this.signedOuts.next();
    }

    /** The store published a user (or nobody: the seed, an answer, an end). */
    private publish(user: CurrentUser | null): void {
        if (!user) {
            this.lastUserId = null;
            this._user.set(null);
            this._twitchLink.set(null);
            this._identities.set(null);
            this.settleIfAnswered();
            return;
        }
        const started = this.lastUserId !== user.id;
        if (this.lastUserId !== null && this.lastUserId !== user.id) this.accountSession.update(version => version + 1);
        const hinted = this._hint();
        if (hinted && hinted.id !== user.id && this.lastUserId === null) this.accountSession.update(version => version + 1);
        this.lastUserId = user.id;
        // Somebody is signed in: no sign-out is waiting to move the save.
        this.switchPending = false;
        writeSignedOutMarker(false);
        this._user.set({ id: user.id, email: user.email });
        this._twitchLink.set(twitchLinkOf(user.links?.twitch));
        // Old/offline responses without identities cannot establish a last-identity count.
        this._identities.set(user.identities?.length ? user.identities.map(identity => ({ ...identity })) : null);
        const hint = { id: user.id };
        this._hint.set(hint);
        writeHint(hint);
        this.settleIfAnswered();
        if (started) this.sessionStarts.next();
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

    /**
     * Settles `sessionReady` and every `settled()` waiter once the session
     * has an answer. Called when a restore's request finishes (`finalize`)
     * and whenever the store publishes, because those are not the same
     * moments: a sign-out that lands while a restore is in flight cancels
     * that restore (its `finalize` runs with the status still `restoring`)
     * and then publishes signed-out, with no request left to finish.
     */
    private settleIfAnswered(): void {
        const status = this.store()?.status() ?? 'restoring';
        if (status === 'restoring') return; // a newer restore owns the answer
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
