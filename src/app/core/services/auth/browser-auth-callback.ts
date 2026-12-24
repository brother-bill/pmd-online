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

/**
 * Set in this tab's sessionStorage as the page leaves for Discord, holding
 * which flow it left for: `sign-in` (`PmdAuthService.signInWithDiscord`) or
 * `link` (`PmdAuthService.linkDiscord`). A `?auth=email_unverified` or
 * `identity_in_use` coming back is then known to be Discord's
 * (`takeDiscordReturn`), so the dialog can say what to do about Discord in
 * particular. A sign-in that comes back with no `?auth=` at all is checked
 * against the session, as a bare Google return is.
 */
export const DISCORD_REDIRECT_PENDING_KEY = 'pmd-auth-discord-redirect';

/** Which Discord flow the tab left for. */
export type DiscordRedirect = 'sign-in' | 'link';

/** Whether this load is a bare return from Google sign-in; set by `captureBrowserAuthCallback`. */
let bareGoogleReturn = false;
/** Whether this load's `?auth=` result came back from Twitch; set by `captureBrowserAuthCallback`. */
let twitchReturn = false;
/** Whether this load's `?auth=` result came back from Discord; set by `captureBrowserAuthCallback`. */
let discordReturn = false;

export function captureBrowserAuthCallback(): void {
    const url = new URL(window.location.href);
    const leftForGoogle = takeRedirectMark(GOOGLE_REDIRECT_PENDING_KEY);
    const leftForTwitch = takeRedirectMark(TWITCH_REDIRECT_PENDING_KEY);
    const leftForDiscord = takeDiscordMark();
    if (!url.searchParams.has('auth')) {
        // A bare return is a sign-in's to confirm; a link always says how it went.
        bareGoogleReturn ||= leftForGoogle || leftForDiscord === 'sign-in';
        return;
    }
    if (initialCallback === null) {
        twitchReturn = leftForTwitch;
        discordReturn = leftForDiscord !== null;
    }
    initialCallback ??= url.pathname + url.search + url.hash;
    url.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

/**
 * Puts back what `captureBrowserAuthCallback` took, for a page that reloads
 * before the app has read any of it (`core/boot/boot-code-reload.ts`): the
 * `?auth=` result on the address bar and the marks beside it, so the reloaded
 * page captures them again instead of losing how the sign-in went.
 */
export function returnBrowserAuthCallback(): void {
    // A bare return is one flag, whichever flow set it, so one mark brings it back.
    if (bareGoogleReturn) markGoogleRedirect();
    if (initialCallback === null) return;
    if (twitchReturn) markTwitchRedirect();
    // With a result on the URL only "left for Discord" is read, not which flow.
    if (discordReturn) markDiscordRedirect('sign-in');
    window.history.replaceState(window.history.state, '', initialCallback);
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

/**
 * True, once, when this load's `?auth=` result came back from Discord, signing
 * in or linking (the tab was marked by `markDiscordRedirect` as it left).
 */
export function takeDiscordReturn(): boolean {
    const discord = discordReturn;
    discordReturn = false;
    return discord;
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

/** Marks this tab as leaving for Discord, to sign in or to link it (`PmdAuthService`). */
export function markDiscordRedirect(flow: DiscordRedirect): void {
    markRedirect(DISCORD_REDIRECT_PENDING_KEY, flow);
}

/** Clears the mark: the flow did not leave after all. */
export function clearDiscordRedirect(): void {
    takeRedirectMark(DISCORD_REDIRECT_PENDING_KEY);
}

function takeDiscordMark(): DiscordRedirect | null {
    try {
        const flow = sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY);
        sessionStorage.removeItem(DISCORD_REDIRECT_PENDING_KEY);
        if (flow === null) return null;
        return flow === 'link' ? 'link' : 'sign-in';
    } catch {
        return null;
    }
}

function markRedirect(key: string, value = '1'): void {
    try {
        sessionStorage.setItem(key, value);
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
