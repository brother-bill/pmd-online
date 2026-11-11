/**
 * A browser-redirect auth flow's `?auth=<result>`, captured once before the
 * gate and the app load, and taken off the address bar so a reload does not
 * report it again. The result is all the URL carries: the session itself
 * came back as cookies.
 */
let initialCallback: string | null = null;

export function captureBrowserAuthCallback(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('auth')) return;
    initialCallback ??= url.pathname + url.search + url.hash;
    url.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

export function takeBrowserAuthCallback(): string | null {
    const callback = initialCallback;
    initialCallback = null;
    return callback;
}
