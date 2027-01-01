import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';

/** The newest files kept. */
const KEPT = 6;

/** The parts of a `PerformanceResourceTiming` read here. */
export interface ResourceRow {
    readonly name: string;
    readonly initiatorType: string;
    /** 0 when no answer came: a blocker, a dropped link, a wait given up. Missing in older browsers. */
    readonly responseStatus?: number;
}

/** What the page's own address and the CDN's are, to tell an opaque answer from none. */
export interface RequestOrigins {
    readonly page: string;
    readonly assets: string;
}

/**
 * A short name for a request that got no answer, or null for one that did,
 * that cannot be told, or that is not ours to name.
 *
 * Only the game's own files are named, by path and never with a query. An
 * API call keeps its first plain words (`/api/pmd/save`): the rest may be an
 * id or a share code. An `<img>` from another origin reads 0 whatever
 * happened to it, so only the page's own origin and `fetch`/XHR count.
 */
export function unansweredRequest(row: ResourceRow, origins: RequestOrigins): string | null {
    if (row.responseStatus !== 0) return null;
    let url: URL;
    try {
        url = new URL(row.name);
    } catch {
        return null;
    }
    const own = url.origin === origins.page;
    if (!own && row.initiatorType !== 'fetch' && row.initiatorType !== 'xmlhttprequest') return null;
    if (own && url.pathname.startsWith('/api/')) {
        const words = url.pathname.split('/').slice(1, 5);
        const plain = words.findIndex(word => !/^[a-z-]+$/.test(word));
        return `/${words.slice(0, plain === -1 ? words.length : plain).join('/')}`;
    }
    if (own) return url.pathname;
    return url.origin === origins.assets ? `cdn${url.pathname}` : null;
}

/**
 * The game's files that never arrived this session, for the bug report: what
 * a browser's own ad blocker refuses, or a link drops, throws nothing the
 * crash tracker hears, and the files that matter most fall back in silence
 * (in-game reports 2026-12-29: `version.json` had not been read, and nothing
 * said so). Read off Resource Timing by an observer, because the browser's
 * own list stops at 250 rows and a boot is longer than that. Memory only.
 */
@Injectable({ providedIn: 'root' })
export class FailedRequestsService {
    private readonly window = inject(DOCUMENT).defaultView;
    private readonly names: string[] = [];
    private total = 0;
    private observer?: PerformanceObserver;

    /** Listen from here on, and read what the page loaded before. Started once, by the game host. */
    start(): void {
        const Observer = this.window?.PerformanceObserver;
        if (this.observer || !Observer) return;
        try {
            this.observer = new Observer(list => {
                for (const row of list.getEntries()) this.note(row as unknown as ResourceRow);
            });
            this.observer.observe({ type: 'resource', buffered: true });
        } catch {
            /* no Resource Timing here: the report says nothing about requests */
        }
    }

    /** How many got no answer, and the newest few by name, oldest first. */
    summary(): { readonly total: number; readonly newest: readonly string[] } {
        return { total: this.total, newest: [...this.names] };
    }

    /** One Resource Timing row; specs hand in their own. */
    note(row: ResourceRow): void {
        const name = unansweredRequest(row, { page: this.window?.location.origin ?? '', assets: assetOrigin() });
        if (name === null) return;
        this.total++;
        const earlier = this.names.indexOf(name);
        if (earlier !== -1) this.names.splice(earlier, 1);
        this.names.push(name);
        if (this.names.length > KEPT) this.names.shift();
    }
}

function assetOrigin(): string {
    try {
        return new URL(environment.assetBaseUrl).origin;
    } catch {
        return ''; // served by the page's own origin
    }
}
