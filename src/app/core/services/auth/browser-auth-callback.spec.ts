import { captureBrowserAuthCallback, takeBrowserAuthCallback } from './browser-auth-callback';
import { clearBrowserVerifier, takeBrowserVerifier } from './browser-pkce';

afterEach(() => { takeBrowserAuthCallback(); clearBrowserVerifier(); window.history.replaceState({}, '', '/'); });

it('removes reserved callback values before bootstrap and keeps unrelated query, route and fragment', () => {
    window.history.replaceState({}, '', '/wiki?auth=signed_in&authCode=opaque&keep=yes#part');
    captureBrowserAuthCallback();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/wiki?keep=yes#part');
    captureBrowserAuthCallback();
    expect(takeBrowserAuthCallback()).toBe('/wiki?auth=signed_in&authCode=opaque&keep=yes#part');
    expect(takeBrowserAuthCallback()).toBeNull();
});

it('strips an unrecognized result/code without altering legacy Twitch-link results', () => {
    window.history.replaceState({}, '', '/?auth=unknown&authCode=opaque&twitchLink=linked');
    captureBrowserAuthCallback();
    expect(window.location.search).toBe('?twitchLink=linked');
});

it('discards malformed or consumed per-tab verifiers without sending them to the server', () => {
    sessionStorage.setItem('pmd-browser-auth-verifier', 'too-short');
    expect(takeBrowserVerifier()).toBeNull(); expect(sessionStorage.length).toBe(0);
    sessionStorage.setItem('pmd-browser-auth-verifier', 'a'.repeat(43));
    expect(takeBrowserVerifier()).toBe('a'.repeat(43)); expect(takeBrowserVerifier()).toBeNull();
});
