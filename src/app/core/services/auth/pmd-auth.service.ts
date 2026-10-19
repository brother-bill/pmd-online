import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService as GeneratedAuthService, AuthProviderName as GeneratedProvider, Configuration } from '@singularity/contracts/angular';
import type { AuthIdentity, UserPublic, GoogleSignInResponse } from '@singularity/contracts/angular';
import { createBrowserPkce, takeBrowserVerifier, clearBrowserVerifier } from './browser-pkce';
import type { AuthFlowResult, AuthProviderName, PendingLink } from '@singularity/contracts';
// The shared redirect hook is not yet part of ngx-auth's public barrel.
// Browser redirects use this local adapter; gameplay retains PMD's bearer session.
import { AUTH_BROWSER_REDIRECT } from '../../../../../../../libs/ngx-auth/src/lib/auth-redirect.token';
import { environment } from '../../../../environments/environment';
import { bearerHeader, pmdApiUrl } from '../../../shared/lib/http/pmd-api';

/**
 * Bearer-token auth for pmd-online (design doc 09 §3). Google Identity
 * Services keeps its id-token exchange. Browser OAuth uses same-origin
 * cookies plus per-tab PKCE to redeem an opaque code for the same TokenPair.
 * Other apps' cookie authentication and gameplay's bearer session stay separate.
 *
 * Storage: localStorage (refresh token lives 7 days — a game save session,
 * not a banking session). Sign-in is disabled gracefully when
 * environment.googleClientId is unset.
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

interface StoredTokens {
    accessToken: string;
    refreshToken: string;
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

const TOKEN_STORAGE_KEY = 'pmd-auth-tokens';
const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
/** Refresh the access token when fewer than this many ms remain. */
const REFRESH_MARGIN_MS = 2 * 60 * 1000;
/**
 * The `/auth/refresh` answers that mean the server REJECTED the refresh token —
 * the only ones that sign the player out. Anything else is api-time (or the
 * Cloudflare edge in front of it: a 502/530 HTML page, a 503) failing to
 * answer, which says nothing about the session; signing out on those deleted
 * the tokens on nearly every returning visit during an outage.
 */
const REFRESH_REJECTED_STATUSES: ReadonlySet<number> = new Set([400, 401, 403]);

function decodeJwtExpiryMs(token: string): number | null {
    try {
        const payload = JSON.parse(atob(token.split('.')[1])) as { exp?: number };
        return payload.exp ? payload.exp * 1000 : null;
    } catch {
        return null;
    }
}

/** `links.twitch`, when it is the shape A1 serves; anything else is unlinked. */
function twitchLinkOf(
    link: { login?: unknown; displayName?: unknown } | undefined,
): PmdTwitchLink | null {
    if (!link || typeof link.login !== 'string' || link.login === '') return null;
    const displayName = typeof link.displayName === 'string' ? link.displayName : link.login;
    return { login: link.login, displayName };
}

@Injectable({ providedIn: 'root' })
export class PmdAuthService {
    private readonly injector = inject(Injector);
    private browserAuth: GeneratedAuthService | null = null;
    private browserBearerSignin = false;
    private googleBrowserAvailable = false;
    private browserCompletion?: { code: string; promise: Promise<void> };
    readonly twitchAvailable = signal(false);
    readonly googleLinkAvailable = signal(false);
    private readonly _identities = signal<readonly AuthIdentity[] | null>(null);
    /** Provider profile details belong only in the private Settings list. Null means unknown. */
    readonly identities = this._identities.asReadonly();
    private unlinking?: { intent: number; version: number; userId: number };
    /** Explicit auth or accepted interactive sessions invalidate UI replies; refresh does not. */
    get accountVersion(): number {
        // Track explicit intent changes without changing the request-version arithmetic.
        this.authIntentEpoch();
        return this.authIntent + this.accountSession();
    }
    readonly flowResult = signal<AuthFlowResult | null>(null);
    readonly pendingLink = signal<PendingLink | null>(null);
    readonly flowBusy = signal(false);

    /** Browser-bound cookies never leave this app's same-origin API proxy. */
    private oauth(): GeneratedAuthService {
        this.browserAuth ??= new GeneratedAuthService(this.injector.get(HttpClient), '/api',
            new Configuration({ basePath: '/api', withCredentials: true }));
        return this.browserAuth;
    }

    async loadAuthProviders(): Promise<void> {
        try {
            const providers = await firstValueFrom(this.oauth().getAuthProviders());
            this.browserBearerSignin = providers.browserBearerSignin === true;
            this.googleBrowserAvailable = providers.google === true;
            this.googleLinkAvailable.set(this.googleBrowserAvailable && this.browserBearerSignin);
            this.twitchAvailable.set(providers.twitch === true && this.browserBearerSignin);
        } catch {
            this.browserBearerSignin = false;
            this.googleBrowserAvailable = false;
            this.googleLinkAvailable.set(false);
            this.twitchAvailable.set(false);
        }
    }

    async signInWithTwitch(): Promise<void> {
        if (this.twitchAvailable()) await this.startBrowserSignin('twitch');
    }

    async continuePendingLink(provider: AuthProviderName): Promise<void> {
        if (!this.pendingLink()?.existingProviders.includes(provider)) return;
        if (!this.browserBearerSignin || (provider === 'google' ? !this.googleBrowserAvailable : !this.twitchAvailable())) {
            this.flowResult.set('not_configured'); return;
        }
        await this.startBrowserSignin(provider);
    }

    private async startBrowserSignin(provider: AuthProviderName): Promise<void> {
        if (this.flowBusy()) return;
        this.flowBusy.set(true);
        try {
            const challenge = await createBrowserPkce();
            const returnUrl = new URL(window.location.href);
            returnUrl.searchParams.delete('auth'); returnUrl.searchParams.delete('authCode');
            const query = new URLSearchParams({ origin: window.location.origin,
                returnUrl: returnUrl.pathname + returnUrl.search + returnUrl.hash,
                responseMode: 'bearer', codeChallenge: challenge, codeChallengeMethod: 'S256' });
            this.injector.get(AUTH_BROWSER_REDIRECT)(`/api/auth/${provider}?${query}`);
        } catch {
            clearBrowserVerifier();
            this.flowResult.set('provider_unavailable');
        } finally { this.flowBusy.set(false); }
    }

    /** Authenticated JSON start preserves the bearer session; navigation cannot carry Authorization. */
    async linkGoogle(): Promise<void> {
        if (!this.googleLinkAvailable()) { this.flowResult.set('not_configured'); return; }
        const intent = this.authIntent;
        const user = this.user();
        if (!user) return;
        const token = await this.getValidAccessToken();
        if (!token || token !== this.tokens?.accessToken || intent !== this.authIntent || user.id !== this.user()?.id) return;
        const version = this.tokenVersion;
        try {
            const sdk = new GeneratedAuthService(this.injector.get(HttpClient), '/api',
                new Configuration({ basePath: '/api', withCredentials: true, credentials: { bearerAuth: token } }));
            const result = await firstValueFrom(sdk.startGoogleLink({ origin: window.location.origin,
                returnUrl: window.location.pathname + window.location.search + window.location.hash },
                'body', false, { transferCache: false }));
            if (version !== this.tokenVersion || intent !== this.authIntent) return;
            const url = new URL(result.url);
            if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com') throw new Error('Invalid provider redirect');
            this.injector.get(AUTH_BROWSER_REDIRECT)(url.href);
        } catch {
            if (version === this.tokenVersion && intent === this.authIntent) this.flowResult.set('provider_unavailable');
        }
    }

    /** Unlink with this game's bearer session, never a second cookie-session user. */
    async unlinkProvider(provider: AuthProviderName): Promise<'unlinked' | 'last_identity' | 'twitch_pokemon_away' | 'unavailable' | 'stale'> {
        const identities = this.identities();
        const user = this.user();
        if ((this.unlinking?.version === this.accountVersion && this.unlinking.userId === user?.id) || !user || !identities?.some(identity => identity.provider === provider)) return 'unavailable';
        if (identities.length <= 1) return 'last_identity';
        const action = { intent: this.authIntent, version: this.accountVersion, userId: user.id };
        this.unlinking = action;
        const intent = action.intent;
        try {
            const token = await this.getValidAccessToken();
            if (intent !== this.authIntent || action.version !== this.accountVersion || action.userId !== this.user()?.id) return 'stale';
            if (!token || token !== this.tokens?.accessToken) return 'unavailable';
            const sdk = new GeneratedAuthService(this.injector.get(HttpClient), '/api',
                new Configuration({ basePath: '/api', credentials: { bearerAuth: token } }));
            const user = await firstValueFrom(sdk.unlinkIdentity({ provider: provider === 'google' ? GeneratedProvider.Google : GeneratedProvider.Twitch }, 'body', false, { transferCache: false }));
            if (intent !== this.authIntent || action.version !== this.accountVersion || action.userId !== this.user()?.id) return 'stale';
            this.applyCurrentUser(user);
            return 'unlinked';
        } catch (error) {
            if (intent !== this.authIntent || action.version !== this.accountVersion || action.userId !== this.user()?.id) return 'stale';
            const refusal = error as { status?: number; error?: { code?: unknown } };
            if (refusal.status === 409 && (refusal.error?.code === 'last_identity' || refusal.error?.code === 'twitch_pokemon_away')) return refusal.error.code;
            return 'unavailable';
        } finally { if (this.unlinking === action) this.unlinking = undefined; }
    }

    private applyCurrentUser(body: Pick<UserPublic, 'id' | 'email' | 'links' | 'identities'>): void {
        this._user.set({ id: body.id, email: body.email });
        this._twitchLink.set(twitchLinkOf(body.links?.twitch));
        // Old/offline responses without identities cannot establish a last-identity count.
        this._identities.set(body.identities?.length ? body.identities.map(identity => ({ ...identity })) : null);
    }

    async cancelPendingLink(): Promise<boolean> {
        this.flowBusy.set(true);
        try {
            await firstValueFrom(this.oauth().cancelPendingLink());
            this.pendingLink.set(null);
            this.flowResult.set(null);
            return true;
        } catch (error) {
            if ((error as { status?: number }).status === 404) {
                this.pendingLink.set(null); this.flowResult.set(null); return true;
            }
            this.flowResult.set('provider_unavailable');
            return false;
        } finally {
            this.flowBusy.set(false);
        }
    }

    async handleAuthFlowResult(result: AuthFlowResult, code?: string): Promise<void> {
        if (code && this.browserCompletion?.code === code) return this.browserCompletion.promise;
        if (code && ['signed_in', 'linked', 'link_mismatch'].includes(result)) {
            const promise = this.completeBrowserSignin(result, code);
            this.browserCompletion = { code, promise };
            return promise;
        }
        clearBrowserVerifier();
        this.flowResult.set(result === 'signed_in' ? 'provider_unavailable' : result);
        this.pendingLink.set(null);
        if (result !== 'link_required') return;
        this.flowBusy.set(true);
        try {
            this.pendingLink.set(await firstValueFrom(this.oauth().getPendingLink()));
        } catch (error) {
            this.flowResult.set((error as { status?: number }).status === 404 ? 'link_mismatch' : 'provider_unavailable');
        } finally { this.flowBusy.set(false); }
    }

    private async completeBrowserSignin(result: AuthFlowResult, code: string): Promise<void> {
        this.flowBusy.set(true);
        this.pendingLink.set(null);
        const intent = this.advanceAuthIntent();
        try {
            const verifier = takeBrowserVerifier();
            if (!verifier) throw new Error('No browser proof');
            const tokens = await firstValueFrom(this.oauth().completeBrowserAuth({ origin: window.location.origin,
                browserAuthCompleteRequest: { code, codeVerifier: verifier } }, 'body', false, { transferCache: false }));
            if (this.authIntent !== intent) return;
            await this.acceptInteractiveTokens(tokens, intent);
            if (this.authIntent !== intent) return;
            this.flowResult.set(this.isSignedIn() ? result : 'provider_unavailable');
        } catch {
            if (this.authIntent === intent) this.flowResult.set('provider_unavailable');
        } finally { this.flowBusy.set(false); }
    }

    private async acceptInteractiveTokens(tokens: StoredTokens, intent: number): Promise<void> {
        if (typeof tokens.accessToken !== 'string' || !tokens.accessToken ||
            typeof tokens.refreshToken !== 'string' || !tokens.refreshToken) throw new Error('Invalid token pair');
        this.accountSession.update(version => version + 1);
        this.storeTokens({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
        this._user.set(null); this._twitchLink.set(null); this._identities.set(null);
        const version = this.tokenVersion;
        await this.fetchCurrentUser();
        if (this.tokenVersion === version && this.authIntent === intent && this._user()) this.onSignedIn?.();
    }

    /** Only an explicit new sign-in or sign-out supersedes interactive authentication. */
    private authIntent = 0;
    private readonly authIntentEpoch = signal(0);

    /** Publish ownership retirement before an interactive request can await. */
    private advanceAuthIntent(): number {
        const intent = ++this.authIntent;
        this.authIntentEpoch.set(intent);
        return intent;
    }

    private readonly accountSession = signal(0);
    /** Every token replacement still invalidates stale profile/refresh responses. */
    private tokenVersion = 0;
    private tokens: StoredTokens | null = null;
    private gsiReady: Promise<boolean> | null = null;
    private refreshInFlight: Promise<string | null> | null = null;

    private readonly _user = signal<PmdUser | null>(null);
    /**
     * Does this device hold an account session? True the instant stored
     * tokens are read — before `/auth/current-user` has answered for them.
     */
    private readonly _session = signal(false);
    private readonly _resolving = signal(false);

    private readonly _twitchLink = signal<PmdTwitchLink | null>(null);

    /** The signed-in player's profile, or null until it has been fetched. */
    readonly user = this._user.asReadonly();
    /**
     * The linked Twitch account, or null — unlinked, signed out, or
     * `current-user` has not answered yet. Read alongside `user()`: null with
     * a null user means "not known", not "not linked".
     */
    readonly twitchLink = this._twitchLink.asReadonly();
    /**
     * True while a restored session is still being validated. Only surfaces
     * that show the profile ITSELF need this; a gate asking "does this player
     * have an account" wants `isSignedIn`.
     */
    readonly resolving = this._resolving.asReadonly();

    /**
     * Is there an account behind this player?
     *
     * Deliberately the SESSION, not the profile. Reading `user() !== null`
     * here is the bug that told a signed-in owner to sign in (playtest
     * 2026-09-12): the profile arrives from `/auth/current-user` a network
     * round trip after boot, so every dialog opened inside that window — the
     * coin toss, the Post, the board, the register, the road sign — showed
     * its guest branch to a player who had been signed in for weeks, and with
     * api-time unreachable it never resolved at all.
     *
     * A stored session IS signed in until the server says otherwise, and
     * `fetchCurrentUser` signing out on a 401 is what makes that "until"
     * real: an expired refresh token clears the session, an unreachable
     * server does not.
     */
    readonly isSignedIn = computed(() => this._session() || this._user() !== null);

    /** Callbacks fired after a successful interactive sign-in (sync flow). */
    onSignedIn?: () => void;

    /**
     * Resolves once a restored session has been validated — immediately when
     * there was nothing stored to restore.
     *
     * This is the awaitable twin of `resolving`, and it exists for save sync:
     * reconciliation has to run on a SILENT restore too (the refresh token
     * lives 7 days, so the sign-in dialog — the only thing that used to
     * trigger it — never opens on a normal returning visit), and it must not
     * run before we know whether the server still accepts this session. It
     * never rejects: `fetchCurrentUser` swallows its own failures, and an
     * unreachable api-time is not evidence of anything.
     */
    readonly sessionReady: Promise<void>;

    constructor() {
        this.tokens = this.readStoredTokens();
        this._session.set(this.tokens !== null);
        if (this.tokens) {
            // Session restore: validate silently. A 401 signs out; a network
            // failure leaves the session standing, because it is not evidence.
            this._resolving.set(true);
            this.sessionReady = this.fetchCurrentUser().finally(() => this._resolving.set(false));
        } else {
            this.sessionReady = Promise.resolve();
        }
    }

    get signInAvailable(): boolean {
        return !!environment.googleClientId;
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

    /** POST the GIS credential for a bearer TokenPair (doc 09 §3). */
    private async exchangeCredential(idToken: string): Promise<void> {
        const intent = this.advanceAuthIntent();
        try {
            const res = await fetch('/api/auth/google/id-token', {
                method: 'POST', credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken, ...(this.browserBearerSignin ? { includeAuthResult: true } : {}) }),
            });
            if (this.authIntent !== intent) return;
            if (!res.ok) {
                if (res.status === 409 || res.status === 403) {
                    const refusal = await res.json() as { code?: unknown };
                    if (this.authIntent !== intent) return;
                    if (refusal.code === 'link_required' || refusal.code === 'email_unverified') await this.handleAuthFlowResult(refusal.code);
                }
                return;
            }
            const response = await res.json() as GoogleSignInResponse;
            if (this.authIntent !== intent) return;
            await this.acceptInteractiveTokens(response, intent);
            if (this.authIntent !== intent) return;
            this.pendingLink.set(null);
            if (response.authResult === 'linked' || response.authResult === 'link_mismatch') this.flowResult.set(response.authResult);
        } catch { /* sign-in failed; preserve the established session for retry */ }
    }

    /**
     * Valid bearer token for API calls, refreshing when close to expiry.
     *
     * **Null is not proof of a signed-out player.** It is equally what a
     * refresh that could not reach api-time returns — the session survives
     * that on purpose (see `refreshTokens`). Callers that merely make a
     * request should degrade and say nothing; a caller that puts WORDS on
     * screen must ask `isSignedIn()` before telling anyone to sign in,
     * because "sign in" at someone who already did is a dead end with no
     * action behind it.
     *
     * `minValidityMs` asks for a token that will still be valid that much
     * later, refreshing early when it would not. It is for work the server
     * binds to the token itself: the Minecraft link's challenge is tied to a
     * hash of the token it was started with, so a refresh inside its window
     * would void it (`MinecraftLinkStore.start`).
     */
    async getValidAccessToken(minValidityMs = 0): Promise<string | null> {
        if (!this.tokens) return null;
        const expiry = decodeJwtExpiryMs(this.tokens.accessToken);
        if (expiry !== null && Date.now() < expiry - Math.max(REFRESH_MARGIN_MS, minValidityMs)) {
            return this.tokens.accessToken;
        }
        // Single-flight refresh so concurrent callers don't race the endpoint
        this.refreshInFlight ??= this.refreshTokens();
        const token = await this.refreshInFlight;
        this.refreshInFlight = null;
        return token;
    }

    signOut(): void {
        this.advanceAuthIntent();
        clearBrowserVerifier();
        this.clearSession();
    }

    /** Rejecting the old account is not a cancellation of a newer sign-in/proof. */
    private clearSession(): void {
        this.tokenVersion++;
        this.tokens = null;
        this._session.set(false);
        this._user.set(null);
        this._twitchLink.set(null);
        this._identities.set(null);
        try {
            localStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
            /* storage unavailable */
        }
    }

    // ─── internals ───

    private async refreshTokens(): Promise<string | null> {
        if (!this.tokens) return null;
        const version = this.tokenVersion;
        try {
            const res = await fetch(pmdApiUrl('/auth/refresh'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // Body refresh token = 'native' mode: tokens return in the body
                body: JSON.stringify({ refreshToken: this.tokens.refreshToken }),
            });
            if (this.tokenVersion !== version) return this.tokens?.accessToken ?? null;
            if (!res.ok) {
                if (REFRESH_REJECTED_STATUSES.has(res.status)) this.clearSession();
                return null;
            }
            const tokens = (await res.json()) as StoredTokens;
            if (this.tokenVersion !== version) return this.tokens?.accessToken ?? null;
            this.storeTokens(tokens);
            return tokens.accessToken;
        } catch {
            return null; // transient network failure — keep tokens for retry
        }
    }

    private async fetchCurrentUser(): Promise<void> {
        const token = await this.getValidAccessToken();
        if (!token || token !== this.tokens?.accessToken) return;
        const version = this.tokenVersion;
        try {
            const res = await fetch(pmdApiUrl('/auth/current-user'), {
                headers: bearerHeader(token),
            });
            if (this.tokenVersion !== version) return;
            if (!res.ok) {
                if (res.status === 401) this.clearSession();
                return;
            }
            // Destructured rather than spread: whatever else the endpoint
            // grows, only these fields enter the app.
            const body = (await res.json()) as UserPublic;
            if (this.tokenVersion !== version) return;
            this.applyCurrentUser(body);
        } catch {
            /* offline — stay signed out until reachable */
        }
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

    private storeTokens(tokens: StoredTokens): void {
        this.tokenVersion++;
        this.tokens = tokens;
        this._session.set(true);
        try {
            localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
        } catch {
            /* storage unavailable — session-only auth */
        }
    }

    private readStoredTokens(): StoredTokens | null {
        try {
            const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw) as StoredTokens;
            return parsed.accessToken && parsed.refreshToken ? parsed : null;
        } catch {
            return null;
        }
    }
}
