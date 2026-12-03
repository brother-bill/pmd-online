/**
 * A browser-redirect auth flow's `?auth=<result>`, captured once before the
 * gate and the app load, and taken off the address bar so a reload does not
 * report it again. The result is all the URL carries: the session itself
 * came back as cookies.
 */
let initialCallback: string | null = null;

/**
 * Set in this tab's sessionStorage as the page leaves for Google sign-in.
 * api-time's cookie-mode Google callback returns a plain success to the bare
 * return URL, with no `?auth=` at all (only a pending-link result, or a
 * failure, carries one), so this is the only way the page that comes back
 * knows it is the end of a sign-in. Every failure does carry `?auth=`.
 */
export const GOOGLE_REDIRECT_PENDING_KEY = 'pmd-auth-google-redirect';

/**
 * Set in this tab's sessionStorage as the page leaves for Twitch sign-in.
 * `?auth=not_configured` comes back from Google's redirect as well as
 * Twitch's, so only this says the result is Twitch's (`takeTwitchReturn`).
 */
export const TWITCH_REDIRECT_PENDING_KEY = 'pmd-auth-twitch-redirect';

/** Whether this load is a bare return from Google sign-in; set by `captureBrowserAuthCallback`. */
let bareGoogleReturn = false;
/** Whether this load's `?auth=` result came back from Twitch; set by `captureBrowserAuthCallback`. */
let twitchReturn = false;

export function captureBrowserAuthCallback(): void {
    const url = new URL(window.location.href);
    const leftForGoogle = takeRedirectMark(GOOGLE_REDIRECT_PENDING_KEY);
    const leftForTwitch = takeRedirectMark(TWITCH_REDIRECT_PENDING_KEY);
    if (!url.searchParams.has('auth')) {
        bareGoogleReturn ||= leftForGoogle;
        return;
    }
    if (initialCallback === null) twitchReturn = leftForTwitch;
    initialCallback ??= url.pathname + url.search + url.hash;
    url.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

export function takeBrowserAuthCallback(): string | null {
    const callback = initialCallback;
    initialCallback = null;
    return callback;
}

/**
 * True, once, when this load came back from Google sign-in with no result in
 * the URL: the sign-in succeeded and set the cookies, or the player backed
 * out of Google's page. Only the session can tell which.
 */
export function takeBareGoogleReturn(): boolean {
    const bare = bareGoogleReturn;
    bareGoogleReturn = false;
    return bare;
}

/**
 * True, once, when this load's `?auth=` result came back from Twitch sign-in
 * (the tab was marked by `markTwitchRedirect` as it left).
 */
export function takeTwitchReturn(): boolean {
    const twitch = twitchReturn;
    twitchReturn = false;
    return twitch;
}

/** Marks this tab as leaving for Google sign-in (`PmdAuthService.continuePendingLink`). */
export function markGoogleRedirect(): void {
    markRedirect(GOOGLE_REDIRECT_PENDING_KEY);
}

/** Clears the mark: the flow did not leave after all. */
export function clearGoogleRedirect(): void {
    takeRedirectMark(GOOGLE_REDIRECT_PENDING_KEY);
}

/** Marks this tab as leaving for Twitch sign-in (`PmdAuthService.signInWithTwitch`). */
export function markTwitchRedirect(): void {
    markRedirect(TWITCH_REDIRECT_PENDING_KEY);
}

/** Clears the mark: the flow did not leave after all. */
export function clearTwitchRedirect(): void {
    takeRedirectMark(TWITCH_REDIRECT_PENDING_KEY);
}

function markRedirect(key: string): void {
    try {
        sessionStorage.setItem(key, '1');
    } catch {
        /* storage unavailable: the return then reads as a plain load */
    }
}

function takeRedirectMark(key: string): boolean {
    try {
        const marked = sessionStorage.getItem(key) !== null;
        sessionStorage.removeItem(key);
        return marked;
    } catch {
        return false;
    }
}
