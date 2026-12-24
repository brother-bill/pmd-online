import {
    DISCORD_REDIRECT_PENDING_KEY, TWITCH_REDIRECT_PENDING_KEY, captureBrowserAuthCallback, clearDiscordRedirect, clearTwitchRedirect,
    markDiscordRedirect, markGoogleRedirect, markTwitchRedirect, returnBrowserAuthCallback, takeBareGoogleReturn, takeBrowserAuthCallback,
    takeDiscordReturn, takeTwitchReturn,
} from './browser-auth-callback';

afterEach(() => {
    takeBrowserAuthCallback();
    takeTwitchReturn();
    takeDiscordReturn();
    takeBareGoogleReturn();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
});

it('removes the flow result before bootstrap and keeps unrelated query, route and fragment', () => {
    window.history.replaceState({}, '', '/wiki?auth=signed_in&keep=yes#part');
    captureBrowserAuthCallback();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/wiki?keep=yes#part');
    captureBrowserAuthCallback();
    expect(takeBrowserAuthCallback()).toBe('/wiki?auth=signed_in&keep=yes#part');
    expect(takeBrowserAuthCallback()).toBeNull();
});

it('strips an unrecognized result without altering legacy Twitch-link results', () => {
    window.history.replaceState({}, '', '/?auth=unknown&twitchLink=linked');
    captureBrowserAuthCallback();
    expect(window.location.search).toBe('?twitchLink=linked');
});

it('leaves an address with no flow result alone', () => {
    window.history.replaceState({}, '', '/wiki?keep=yes');
    captureBrowserAuthCallback();
    expect(window.location.search).toBe('?keep=yes');
    expect(takeBrowserAuthCallback()).toBeNull();
});

it('knows a result came back from Twitch only when the tab was marked as it left', () => {
    markTwitchRedirect();
    window.history.replaceState({}, '', '/?auth=not_configured');
    captureBrowserAuthCallback();
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(TWITCH_REDIRECT_PENDING_KEY), 'the mark is spent').toBeNull();
    expect(takeTwitchReturn()).toBe(true);
    expect(takeTwitchReturn()).toBe(false);
    takeBrowserAuthCallback();

    // Unmarked (Google's redirect, a stale link): not Twitch's.
    window.history.replaceState({}, '', '/?auth=not_configured');
    captureBrowserAuthCallback();
    expect(takeTwitchReturn()).toBe(false);
    takeBrowserAuthCallback();

    // A flow that never left clears its mark.
    markTwitchRedirect();
    clearTwitchRedirect();
    window.history.replaceState({}, '', '/?auth=not_configured');
    captureBrowserAuthCallback();
    expect(takeTwitchReturn()).toBe(false);
});

it('knows a result came back from Discord, signing in or linking, only when the tab was marked as it left', () => {
    markDiscordRedirect('link');
    expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY)).toBe('link');
    window.history.replaceState({}, '', '/?auth=identity_in_use');
    captureBrowserAuthCallback();
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY), 'the mark is spent').toBeNull();
    expect(takeDiscordReturn()).toBe(true);
    expect(takeDiscordReturn()).toBe(false);
    expect(takeTwitchReturn()).toBe(false);
    takeBrowserAuthCallback();

    markDiscordRedirect('sign-in');
    window.history.replaceState({}, '', '/?auth=email_unverified');
    captureBrowserAuthCallback();
    expect(takeDiscordReturn()).toBe(true);
    takeBrowserAuthCallback();

    // Unmarked: not Discord's. A flow that never left clears its mark.
    markDiscordRedirect('sign-in');
    clearDiscordRedirect();
    window.history.replaceState({}, '', '/?auth=email_unverified');
    captureBrowserAuthCallback();
    expect(takeDiscordReturn()).toBe(false);
});

it('checks the session after a bare return from Discord sign-in, never from a Discord link', () => {
    markDiscordRedirect('sign-in');
    captureBrowserAuthCallback();
    expect(takeBareGoogleReturn()).toBe(true);

    markDiscordRedirect('link');
    captureBrowserAuthCallback();
    expect(takeBareGoogleReturn()).toBe(false);
    expect(sessionStorage.getItem(DISCORD_REDIRECT_PENDING_KEY), 'the mark is spent').toBeNull();
});

describe('returnBrowserAuthCallback, before a reload the app never read the result ahead of', () => {
    /** The page goes away with what this module held in memory, and the next load captures. */
    const reload = () => {
        returnBrowserAuthCallback();
        takeBrowserAuthCallback();
        takeTwitchReturn();
        takeDiscordReturn();
        takeBareGoogleReturn();
        captureBrowserAuthCallback();
    };

    it('puts the result back on the address, with whose it was', () => {
        markTwitchRedirect();
        window.history.replaceState({}, '', '/wiki?auth=not_configured&keep=yes#part');
        captureBrowserAuthCallback();
        reload();
        expect(window.location.search, 'captured again').toBe('?keep=yes');
        expect(takeBrowserAuthCallback()).toBe('/wiki?auth=not_configured&keep=yes#part');
        expect(takeTwitchReturn()).toBe(true);
        expect(takeDiscordReturn()).toBe(false);
    });

    it('keeps a Discord result Discord\'s', () => {
        markDiscordRedirect('link');
        window.history.replaceState({}, '', '/?auth=identity_in_use');
        captureBrowserAuthCallback();
        reload();
        expect(takeBrowserAuthCallback()).toBe('/?auth=identity_in_use');
        expect(takeDiscordReturn()).toBe(true);
    });

    it('keeps a bare return from Google sign-in, which has no result to put back', () => {
        markGoogleRedirect();
        captureBrowserAuthCallback();
        reload();
        expect(takeBareGoogleReturn()).toBe(true);
    });

    it('leaves a plain load alone', () => {
        window.history.replaceState({}, '', '/?keep=yes');
        captureBrowserAuthCallback();
        reload();
        expect(window.location.search).toBe('?keep=yes');
        expect(takeBareGoogleReturn()).toBe(false);
        expect(takeBrowserAuthCallback()).toBeNull();
    });
});
