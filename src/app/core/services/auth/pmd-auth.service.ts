import { DestroyRef, Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AUTH_CONFIG, AuthService } from '@singularity/ngx-auth';
import { AuthService as GeneratedAuthService, Configuration } from '@singularity/contracts/angular';
import type { AuthFlowResult, AuthProviderName, PendingLink } from '@singularity/contracts';
// The shared redirect hook is not yet part of ngx-auth's public barrel.
// Keep the cross-origin adaptation here, separate from PMD's bearer session.
import { AUTH_BROWSER_REDIRECT } from '../../../../../../../libs/ngx-auth/src/lib/auth-redirect.token';
import { environment } from '../../../../environments/environment';

/**
 * Bearer-token Google auth for pmd-online (design doc 09 §3): the game runs
 * cross-origin from api-time, so instead of the cookie flow the other apps
 * use, it exchanges a Google Identity Services credential via
 * POST /api/auth/google/id-token and carries the TokenPair itself.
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
    private readonly destroyRef = inject(DestroyRef);
    private browserAuth: AuthService | null = null;
    readonly twitchAvailable = signal(false);
    readonly flowResult = signal<AuthFlowResult | null>(null);
    readonly pendingLink = signal<PendingLink | null>(null);
    readonly flowBusy = signal(false);

    /** Only the OAuth flow cookie is used here; gameplay keeps its bearer tokens. */
    private oauth(): AuthService {
        if (this.browserAuth) return this.browserAuth;
        const child = Injector.create({
            parent: this.injector,
            providers: [
                AuthService,
                { provide: AUTH_CONFIG, useValue: { apiBaseUrl: environment.apiBaseUrl, tokenMode: 'bearer' } },
                { provide: GeneratedAuthService, useFactory: () => new GeneratedAuthService(
                    this.injector.get(HttpClient), environment.apiBaseUrl,
                    new Configuration({ basePath: environment.apiBaseUrl, withCredentials: true }),
                ) },
                { provide: AUTH_BROWSER_REDIRECT, useValue: (path: string) => {
                    window.location.assign(this.apiUrl(path.replace(/^\/api/, '')));
                } },
            ],
        });
        this.destroyRef.onDestroy(() => child.destroy());
        // Do not call initAuth: ngx-auth must not restore or refresh PMD's session.
        this.browserAuth = child.get(AuthService);
        return this.browserAuth;
    }

    async loadAuthProviders(): Promise<void> {
        try {
            const providers = await firstValueFrom(this.oauth().getAuthProviders());
            this.twitchAvailable.set(providers.twitch === true);
        } catch {
            this.twitchAvailable.set(false);
        }
    }

    signInWithTwitch(): void {
        if (this.twitchAvailable()) this.oauth().signInWithTwitch();
    }

    continuePendingLink(provider: AuthProviderName): void {
        if (!this.pendingLink()?.existingProviders.includes(provider)) return;
        if (provider === 'google') this.oauth().signInWithGoogle();
        else this.oauth().signInWithTwitch();
    }

    async cancelPendingLink(): Promise<boolean> {
        this.flowBusy.set(true);
        try {
            await firstValueFrom(this.oauth().cancelPendingLink());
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

    async handleAuthFlowResult(result: AuthFlowResult): Promise<void> {
        this.flowResult.set(result);
        this.pendingLink.set(null);
        if (result !== 'link_required') return;
        this.flowBusy.set(true);
        try {
            const pending = await firstValueFrom(this.oauth().getPendingLink());
            this.pendingLink.set(pending);
            if (!pending) this.flowResult.set('link_mismatch');
        } catch {
            this.flowResult.set('provider_unavailable');
        } finally {
            this.flowBusy.set(false);
        }
        // Redirect success does not contain a TokenPair. Never turn a query
        // parameter or a cookie session into a PMD bearer session.
    }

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

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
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
        try {
            const res = await fetch(this.apiUrl('/auth/google/id-token'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
            });
            if (!res.ok) return;
            const tokens = (await res.json()) as StoredTokens;
            this.storeTokens(tokens);
            await this.fetchCurrentUser();
            if (this._user()) {
                this.onSignedIn?.();
            }
        } catch {
            /* sign-in failed; button remains for retry */
        }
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
     */
    async getValidAccessToken(): Promise<string | null> {
        if (!this.tokens) return null;
        const expiry = decodeJwtExpiryMs(this.tokens.accessToken);
        if (expiry !== null && Date.now() < expiry - REFRESH_MARGIN_MS) {
            return this.tokens.accessToken;
        }
        // Single-flight refresh so concurrent callers don't race the endpoint
        this.refreshInFlight ??= this.refreshTokens();
        const token = await this.refreshInFlight;
        this.refreshInFlight = null;
        return token;
    }

    signOut(): void {
        this.tokens = null;
        this._session.set(false);
        this._user.set(null);
        this._twitchLink.set(null);
        try {
            localStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
            /* storage unavailable */
        }
    }

    // ─── internals ───

    private async refreshTokens(): Promise<string | null> {
        if (!this.tokens) return null;
        try {
            const res = await fetch(this.apiUrl('/auth/refresh'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // Body refresh token = 'native' mode: tokens return in the body
                body: JSON.stringify({ refreshToken: this.tokens.refreshToken }),
            });
            if (!res.ok) {
                if (REFRESH_REJECTED_STATUSES.has(res.status)) this.signOut();
                return null;
            }
            const tokens = (await res.json()) as StoredTokens;
            this.storeTokens(tokens);
            return tokens.accessToken;
        } catch {
            return null; // transient network failure — keep tokens for retry
        }
    }

    private async fetchCurrentUser(): Promise<void> {
        const token = await this.getValidAccessToken();
        if (!token) return;
        try {
            const res = await fetch(this.apiUrl('/auth/current-user'), {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) {
                if (res.status === 401) this.signOut();
                return;
            }
            // Destructured rather than spread: whatever else the endpoint
            // grows, only these fields enter the app.
            const body = (await res.json()) as PmdUser & {
                links?: { twitch?: { login?: unknown; displayName?: unknown } };
            };
            const { id, email } = body;
            this._user.set({ id, email });
            this._twitchLink.set(twitchLinkOf(body.links?.twitch));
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
