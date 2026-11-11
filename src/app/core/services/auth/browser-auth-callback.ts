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

/** Whether this load is a bare return from Google sign-in; set by `captureBrowserAuthCallback`. */
let bareGoogleReturn = false;

export function captureBrowserAuthCallback(): void {
    const url = new URL(window.location.href);
    const leftForGoogle = takeGoogleRedirectMark();
    if (!url.searchParams.has('auth')) {
        bareGoogleReturn ||= leftForGoogle;
        return;
    }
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

/** Marks this tab as leaving for Google sign-in (`PmdAuthService.continuePendingLink`). */
export function markGoogleRedirect(): void {
    try {
        sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
    } catch {
        /* storage unavailable: the return then reads as a plain load */
    }
}

/** Clears the mark: the flow did not leave after all. */
export function clearGoogleRedirect(): void {
    takeGoogleRedirectMark();
}

function takeGoogleRedirectMark(): boolean {
    try {
        const marked = sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) !== null;
        sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        return marked;
    } catch {
        return false;
    }
}
