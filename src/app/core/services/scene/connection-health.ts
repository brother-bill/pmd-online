import { InjectionToken, signal, type Signal } from '@angular/core';

/**
 * How the player's connection looks right now, as the loading curtain asks
 * it (doc 66 §3): `good`, `slow` (it is getting there, but slowly) or
 * `offline` (the browser says there is no network at all).
 *
 * A token rather than a service, because the real signal belongs to the
 * connection-health work (the party link's RTT and loss, the CDN's own
 * timings), and that work replaces the provider without the curtain
 * changing. Until then the default reads the only two things a browser
 * volunteers: `navigator.onLine` and the Network Information API's
 * `effectiveType`, where Chromium has one.
 */
export type ConnectionHealth = 'good' | 'slow' | 'offline';

export const CONNECTION_HEALTH = new InjectionToken<Signal<ConnectionHealth>>('CONNECTION_HEALTH', {
    providedIn: 'root',
    factory: () => browserConnectionHealth(typeof window === 'undefined' ? undefined : window),
});

interface NetworkInformationLike extends EventTarget {
    readonly effectiveType?: string;
}

/** `effectiveType` values Chromium reports for a link too slow to load a map briskly. */
const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g']);

export function browserConnectionHealth(win: Window | undefined): Signal<ConnectionHealth> {
    const read = (): ConnectionHealth => {
        if (!win) return 'good';
        if (win.navigator?.onLine === false) return 'offline';
        const info = (win.navigator as { connection?: NetworkInformationLike } | undefined)?.connection;
        return info?.effectiveType && SLOW_EFFECTIVE_TYPES.has(info.effectiveType) ? 'slow' : 'good';
    };
    const health = signal(read());
    if (win) {
        const update = () => health.set(read());
        win.addEventListener('online', update);
        win.addEventListener('offline', update);
        (win.navigator as { connection?: NetworkInformationLike } | undefined)
            ?.connection?.addEventListener?.('change', update);
    }
    return health.asReadonly();
}
