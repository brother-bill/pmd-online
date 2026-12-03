import {
    TWITCH_REDIRECT_PENDING_KEY, captureBrowserAuthCallback, clearTwitchRedirect, markTwitchRedirect, takeBrowserAuthCallback,
    takeTwitchReturn,
} from './browser-auth-callback';

afterEach(() => { takeBrowserAuthCallback(); takeTwitchReturn(); window.history.replaceState({}, '', '/'); });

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
