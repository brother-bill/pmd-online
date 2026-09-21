import { isDevMode } from '@angular/core';

/**
 * What one scene entry asked the CDN for, in sprite files.
 *
 * This is the instrumentation that made the sprite-narrowing numbers, kept
 * so the next person can re-measure instead of rebuilding it. It counts at
 * the only place that knows the truth — `PokemonSpriteManager`, as it
 * queues files — so it sees every caller (loader service, HubWorldPlayer,
 * cutscene stage) without any of them knowing it exists.
 *
 * Dev builds always; production only with `?debug`, the same opt-in as
 * `__pmdTestApi` and the floor-skip hotkeys. Disabled, every method is a
 * couple of early returns.
 *
 * Read it with `__pmdTestApi.spriteLoadStats()`; the offline twin that
 * measures a cast you describe rather than one you played is
 * `scripts/measure-sprite-load.ts`.
 */

export interface SpriteLoadReport {
    /** Scene key this scope covers (e.g. 'HubWorldScene'). */
    scope: string;
    /** Files queued — what the scene ASKED for, deduped by URL. */
    requests: number;
    /**
     * Of those, the ones that actually went to the network during this
     * scope. Phaser skips a file whose cache key it already holds, so a
     * second manager of a species re-asks and fetches nothing.
     */
    fetched: number;
    /**
     * Transferred bytes for the fetched files. Browsers report 0 for a
     * cross-origin resource whose server omits `Timing-Allow-Origin`, which
     * the asset CDN currently does — when that is the case this stays 0 and
     * `bytesUnavailable` counts the files it could not weigh. `weigh()`
     * gets the number the slow, certain way.
     */
    bytes: number;
    /** Fetched files whose size the browser would not disclose. */
    bytesUnavailable: number;
    /** Per-species breakdown, so one greedy cast member is visible. */
    bySpecies: Record<string, { requests: number; fetched: number }>;
}

/** Bytes transferred for a URL fetched at or after `since`, if knowable. */
export type SpriteByteSource = (url: string, since: number) => number | undefined;

/**
 * Default byte source: PerformanceResourceTiming, filtered to entries that
 * started inside the scope so a re-request of an already-cached file is not
 * counted again against the scene that merely asked for it.
 */
const resourceTimingBytes: SpriteByteSource = (url, since) => {
    if (typeof performance?.getEntriesByName !== 'function') return undefined;
    const entries = performance.getEntriesByName(url, 'resource') as PerformanceResourceTiming[];
    const entry = entries.find(e => e.startTime >= since);
    if (!entry) return undefined;
    // 0 means "not disclosed" far more often than it means "free": a
    // cross-origin response without Timing-Allow-Origin zeroes both fields.
    return entry.transferSize || entry.encodedBodySize || undefined;
};

interface Scope {
    scope: string;
    /** performance.now() when the scene entry began. */
    startedAt: number;
    /** Queued files by URL — first species to ask wins the attribution. */
    requests: Map<string, string>;
}

/** How many scene entries are kept before the oldest is dropped. */
const MAX_SCOPES = 12;

/** Parallel HEADs while weighing a scope (see `weigh`). */
const WEIGH_CONCURRENCY = 12;

class SpriteLoadMeter {
    private enabled = false;
    private byteSource: SpriteByteSource = resourceTimingBytes;
    private readonly scopes: Scope[] = [];
    /** Every URL any scope has queued — how `fetched` tells re-asks apart. */
    private readonly seenUrls = new Set<string>();

    /**
     * Turn the meter on. Called once at startup; pass a value to force it
     * (the specs do), omit it for the standard dev-or-?debug gate.
     */
    install(enabled = isDevMode() || hasDebugParam()): void {
        this.enabled = enabled;
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    /** Swap the byte source — the specs use this to stay off the network. */
    setByteSource(source: SpriteByteSource): void {
        this.byteSource = source;
    }

    /**
     * Start counting a new scene entry. Re-entering a scene opens a fresh
     * scope: "what the hub costs to walk into" is a per-entry question.
     */
    beginScope(scope: string, now = performance.now()): void {
        if (!this.enabled) return;
        this.scopes.push({ scope, startedAt: now, requests: new Map() });
        if (this.scopes.length > MAX_SCOPES) this.scopes.shift();
    }

    /**
     * One file queued by a species' manager. Cheap, and called a lot.
     *
     * `scene` is the queueing scene's key, and it is what makes the numbers
     * trustworthy across a handoff: Phaser starts the incoming scene before
     * the outgoing one shuts down, and a scene's loads keep landing while
     * it tears down, so "newest scope wins" would file the tail of a hub
     * visit under the dungeon that followed it. Named, each file goes to
     * its own scene's open scope. Unnamed (a test double with no
     * ScenePlugin) falls back to the newest.
     */
    record(species: string, url: string, scene?: string): void {
        if (!this.enabled) return;
        const target = scene
            ? ([...this.scopes].reverse().find(s => s.scope === scene) ??
              this.scopes[this.scopes.length - 1])
            : this.scopes[this.scopes.length - 1];
        if (!target) return;
        if (!target.requests.has(url)) target.requests.set(url, species);
    }

    /** The newest scope's report, or a named scope's most recent one. */
    report(scope?: string): SpriteLoadReport | undefined {
        const found = scope
            ? [...this.scopes].reverse().find(s => s.scope === scope)
            : this.scopes[this.scopes.length - 1];
        return found && this.summarise(found);
    }

    /** Every scope still held, oldest first. */
    reports(): SpriteLoadReport[] {
        return this.scopes.map(s => this.summarise(s));
    }

    /**
     * Weigh a scope the certain way: HEAD every file it queued and sum
     * Content-Length.
     *
     * Explicitly opt-in because it is one request per file — the point of
     * the meter is that the request COUNT is free and exact, while bytes
     * cost something to learn.
     *
     * `unknown` is not noise, it is most of the atlas JSON: the CDN
     * brotli-encodes those and sends the response chunked, with no
     * Content-Length to read. The PNGs — which are incompressible and are
     * the bulk of the real weight — all report, so the total is a firm
     * LOWER bound rather than an estimate. When you want the whole figure,
     * `scripts/measure-sprite-load.ts` downloads each file and counts the
     * encoded bytes for real.
     */
    async weigh(scope?: string): Promise<{ files: number; bytes: number; unknown: number }> {
        const found = scope
            ? [...this.scopes].reverse().find(s => s.scope === scope)
            : this.scopes[this.scopes.length - 1];
        if (!found) return { files: 0, bytes: 0, unknown: 0 };

        let bytes = 0;
        let unknown = 0;
        const urls = [...found.requests.keys()];
        // Batched, because a floor entry is ~800 files and one-at-a-time is
        // minutes of waiting for a number you asked for interactively.
        for (let i = 0; i < urls.length; i += WEIGH_CONCURRENCY) {
            const lengths = await Promise.all(
                urls.slice(i, i + WEIGH_CONCURRENCY).map(async url => {
                    try {
                        const res = await fetch(url, { method: 'HEAD' });
                        return res.ok ? res.headers.get('content-length') : null;
                    } catch {
                        return null;
                    }
                }),
            );
            for (const length of lengths) {
                if (length) bytes += Number(length);
                else unknown++;
            }
        }
        return { files: urls.length, bytes, unknown };
    }

    /**
     * Back to the state a fresh page load has — scopes, seen URLs, AND the
     * two switches (`install`, `setByteSource`), because those are the half
     * of this object a test changes and the half a leftover of would be
     * hardest to explain: a meter another spec file left switched on with a
     * fixture byte source reads as the real thing.
     */
    reset(): void {
        this.scopes.length = 0;
        this.seenUrls.clear();
        this.enabled = false;
        this.byteSource = resourceTimingBytes;
    }

    private summarise(scope: Scope): SpriteLoadReport {
        const bySpecies: SpriteLoadReport['bySpecies'] = {};
        let fetched = 0;
        let bytes = 0;
        let bytesUnavailable = 0;

        for (const [url, species] of scope.requests) {
            const tally = (bySpecies[species] ??= { requests: 0, fetched: 0 });
            tally.requests++;

            const size = this.byteSource(url, scope.startedAt);
            const wentOut = size !== undefined || !this.seenUrls.has(url);
            if (!wentOut) continue;

            fetched++;
            tally.fetched++;
            if (size === undefined) bytesUnavailable++;
            else bytes += size;
        }

        return {
            scope: scope.scope,
            requests: scope.requests.size,
            fetched,
            bytes,
            bytesUnavailable,
            bySpecies,
        };
    }

    /** Mark a scope's URLs as seen once it is closed (see `fetched`). */
    closeScope(): SpriteLoadReport | undefined {
        const current = this.scopes[this.scopes.length - 1];
        if (!current) return undefined;
        const report = this.summarise(current);
        for (const url of current.requests.keys()) this.seenUrls.add(url);
        return report;
    }
}

function hasDebugParam(): boolean {
    return (
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).has('debug')
    );
}

/** One meter for the whole game — the managers reach it directly. */
export const spriteLoadMeter = new SpriteLoadMeter();

/** `176 requests / 318.0 KB` — the one-line form both readouts print. */
export function formatSpriteLoadReport(report: SpriteLoadReport): string {
    const kb = (report.bytes / 1024).toFixed(1);
    const weighed =
        report.bytesUnavailable > 0
            ? ` (${report.bytesUnavailable} of ${report.fetched} files unweighable — the CDN sends no Timing-Allow-Origin; use __pmdTestApi.weighSpriteLoad())`
            : '';
    return `${report.scope}: ${report.requests} sprite files requested, ${report.fetched} fetched, ${kb} KB${weighed}`;
}
