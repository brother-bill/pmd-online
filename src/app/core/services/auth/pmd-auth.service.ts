import { Injectable, computed, signal } from '@angular/core';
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

export interface PmdUser {
    id: number;
    email: string;
    name: string;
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

function decodeJwtExpiryMs(token: string): number | null {
    try {
        const payload = JSON.parse(atob(token.split('.')[1])) as { exp?: number };
        return payload.exp ? payload.exp * 1000 : null;
    } catch {
        return null;
    }
}

@Injectable({ providedIn: 'root' })
export class PmdAuthService {
    private tokens: StoredTokens | null = null;
    private gsiReady: Promise<boolean> | null = null;
    private refreshInFlight: Promise<string | null> | null = null;

    private readonly _user = signal<PmdUser | null>(null);
    readonly user = this._user.asReadonly();
    readonly isSignedIn = computed(() => this._user() !== null);

    /** Callbacks fired after a successful interactive sign-in (sync flow). */
    onSignedIn?: () => void;

    constructor() {
        this.tokens = this.readStoredTokens();
        if (this.tokens) {
            // Session restore: validate silently; failures just sign out
            void this.fetchCurrentUser();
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
     * Null when signed out (callers degrade to offline behavior).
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
        this._user.set(null);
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
                this.signOut();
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
            const user = (await res.json()) as PmdUser;
            this._user.set({ id: user.id, email: user.email, name: user.name });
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
