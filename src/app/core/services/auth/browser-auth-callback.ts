/** Capture once before the gate/app loads. Never leave a completion code in history. */
let initialCallback: string | null = null;

export function captureBrowserAuthCallback(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('auth') && !url.searchParams.has('authCode')) return;
    initialCallback ??= url.pathname + url.search + url.hash;
    url.searchParams.delete('auth');
    url.searchParams.delete('authCode');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

export function takeBrowserAuthCallback(): string | null {
    const callback = initialCallback;
    initialCallback = null;
    return callback;
}
