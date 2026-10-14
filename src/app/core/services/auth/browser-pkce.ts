/** RFC 7636: per-tab proof stays out of URLs, localStorage and telemetry. */
const KEY = 'pmd-browser-auth-verifier';
const valid = (value: string) => /^[A-Za-z0-9._~-]{43,128}$/.test(value);
const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function createBrowserPkce(): Promise<string> {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(KEY, verifier);
    return base64url(new Uint8Array(hash));
}

export function clearBrowserVerifier(): void {
    try { sessionStorage.removeItem(KEY); } catch { /* unavailable storage means no browser flow */ }
}

export function takeBrowserVerifier(): string | null {
    try {
        const verifier = sessionStorage.getItem(KEY);
        sessionStorage.removeItem(KEY);
        return verifier && valid(verifier) ? verifier : null;
    } catch { return null; }
}
