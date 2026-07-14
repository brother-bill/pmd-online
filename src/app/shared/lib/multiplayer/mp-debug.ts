/**
 * Netcode debug logging (doc 10). Enabled by the ?debug URL param (same
 * opt-in as the test API / floor-skip hotkeys) or at runtime from the
 * console via `window.__mpDebug = true` (set false to silence again).
 *
 * Every line is prefixed `[MPSync:<tag>]` with a session-relative ms
 * timestamp, so two clients' logs can be pasted side by side and lined up.
 * Keep call sites single-line and cheap — args are only stringified by the
 * console itself when logging is on.
 */

const origin = Date.now();
let urlEnabled: boolean | null = null;

function enabled(): boolean {
    const w = typeof window !== 'undefined' ? (window as { __mpDebug?: boolean }) : undefined;
    if (w?.__mpDebug !== undefined) return w.__mpDebug === true;
    if (urlEnabled === null) {
        urlEnabled =
            typeof window !== 'undefined' &&
            /[?&]debug(?:[=&]|$)/.test(window.location?.search ?? '');
    }
    return urlEnabled;
}

export function mplog(tag: string, ...args: unknown[]): void {
    if (!enabled()) return;
    const t = ((Date.now() - origin) / 1000).toFixed(3);
    console.log(`[MPSync:${tag}] +${t}s`, ...args);
}

/** Short peer id for log lines — never throws on unexpected shapes. */
export function sid(id: unknown): string {
    return typeof id === 'string' ? id.slice(0, 6) : String(id);
}
