import { computed, inject, InjectionToken, signal, type Signal } from '@angular/core';
import { ConnectionHealthService, type ConnectionHealthState } from '@singularity/ngx-ui';

/**
 * How the player's connection looks right now, as the loading curtain asks
 * it (doc 66 §3): `good`, `slow` (it is getting there, but slowly) or
 * `offline` (the browser says there is no network at all).
 *
 * The default is ngx-ui's `ConnectionHealthService` (the connection-health
 * work, 2026-10-28: the CDN's and the API's own timings, the same signal the
 * connection banner shows), with `unreachable` read as offline, joined to
 * what the browser volunteers itself: `navigator.onLine` (which that service
 * leaves to `ApiAvailabilityService`) and the Network Information API's
 * `effectiveType`. Whichever is worse wins. A token rather than a direct
 * read, so a spec can hand the curtain any health it likes.
 */
export type ConnectionHealth = 'good' | 'slow' | 'offline';

export const CONNECTION_HEALTH = new InjectionToken<Signal<ConnectionHealth>>('CONNECTION_HEALTH', {
    providedIn: 'root',
    factory: () => {
        const browser = browserConnectionHealth(typeof window === 'undefined' ? undefined : window);
        const measured = inject(ConnectionHealthService).state;
        return computed(() => worseHealth(browser(), fromMeasured(measured())));
    },
});

const RANK: Readonly<Record<ConnectionHealth, number>> = { good: 0, slow: 1, offline: 2 };

/** The worse of two readings. */
export function worseHealth(a: ConnectionHealth, b: ConnectionHealth): ConnectionHealth {
    return RANK[a] >= RANK[b] ? a : b;
}

/** ngx-ui's measured state in the curtain's terms: nothing answering is offline to a player. */
export function fromMeasured(state: ConnectionHealthState): ConnectionHealth {
    return state === 'unreachable' ? 'offline' : state === 'slow' ? 'slow' : 'good';
}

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
