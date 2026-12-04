import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The suite's copy of the asset CDN, on the runner's disk.
 *
 * Every page the suite boots pulls a few hundred files from
 * `assets.tahatime.com`. The page asks for them on its own origin, as
 * `/assets-local/<key>` (`environment.e2e.ts`), and they are fetched from the
 * CDN by Node, never by the browser: by this mirror (`route.fetch`, with the
 * page's `Origin` and `Referer` dropped), or by the e2e server
 * (`scripts/lib/asset-proxy.mjs`) for a request no mirror answered. That is
 * what keeps the suite working once the CDN refuses any `Origin` but
 * pmd-online.com (epic 77): no request the suite makes to the CDN carries
 * one, and `asset-mirror.ts` fails a test whose page asks the CDN directly.
 * The disk copy is keyed on the CDN URL, as it always was.
 *
 * On 2026-10-28 that host was
 * the deploy's single point of failure: build-sites runs 40656350368 and
 * 40667441749 failed 47 and 65 specs at boot ("Sprite resource failed
 * json:Charge_Anim_0004_0000 timeout", the worker boot out of its 120s) while
 * the same commit passed 107/108 that afternoon. The CDN answered every file
 * DYNAMIC, with no Cache-Control, 0.5-1.4s each, during a Cloudflare incident
 * window. Nothing was wrong with the app.
 *
 * So every context the suite opens routes the CDN through here:
 *
 * - **The first request for a URL in a worker process goes to the real
 *   CDN.** A 200 is written to the disk cache and served. The suite keeps
 *   testing what is on the CDN today, not a copy from last week: an asset
 *   re-uploaded under the same path is picked up on the next run.
 * - **Every later request for it in that process is replayed from disk.**
 *   That covers the reloads, `freshSave`'s two, a recycled page every twelve
 *   tests and a cold `{ page }` spec, none of which can reuse the browser's
 *   HTTP cache, because Playwright turns that cache off for a context with a
 *   route.
 * - **If the CDN fails (a timeout, a network error, a 5xx) and the disk
 *   has a copy, the copy is served.** A URL the disk already has is given
 *   only `REVALIDATE_TIMEOUT_MS` to answer, and after one failure the mirror
 *   stops asking for `OUTAGE_MS` and replays whatever it has. A wobble then
 *   costs a few seconds instead of a deploy.
 * - **A 404 (any 4xx) is passed through as itself.** A missing asset is a
 *   real bug, and an old copy must not hide it. A URL the disk has never
 *   seen goes to the CDN and fails as it would have without the mirror.
 * - **Nothing waits out the miss deadline while the CDN is known to be
 *   failing** (2026-11-18, nightly run 44364007468). A URL with no copy
 *   (a file new today, or one the CDN answers 404 and so is never stored)
 *   used to be given `MISS_TIMEOUT_MS` even inside an outage window, so
 *   each such request on a resetting edge held its scene for up to 30s,
 *   once per Phaser retry. Now a failed CDN answer opens the window
 *   whether or not the disk had a copy, a miss inside the window gets
 *   `REVALIDATE_TIMEOUT_MS`, and a definite 4xx is remembered for the
 *   process like a 200 is (`remembered`), so a 404 is asked about once
 *   a worker, not once a page load. It is still answered as a 404.
 *
 * The disk is `PMD_E2E_ASSET_CACHE`, or `~/.cache/pmd-online-e2e-assets`.
 * That is outside the checkout on purpose, beside Playwright's browsers in
 * `~/.cache/ms-playwright`, so a self-hosted runner keeps it from run to run.
 * Entries nothing has refreshed for `PRUNE_AFTER_MS` are deleted when a worker
 * starts. Deleting the folder is always safe; the next run refills it.
 *
 * `PMD_E2E_ASSETS=live` turns the mirror off for a whole run. One @smoke test
 * (`dungeon-run`) turns it off for itself with
 * `test.use({ assetSource: 'live' })`, so the deploy tier still boots one page
 * against the real CDN end to end. `square-v5`'s fingerprint check reads the
 * live contract through `page.request`, which no route sees.
 *
 * This file is the policy, over a structural route, with nothing imported
 * from Playwright, so `src/testing/asset-mirror.spec.ts` drives it without a
 * browser (automated agent jobs cannot run Playwright) and the spec program never sees
 * Playwright's types. `asset-mirror.ts` is the one function that puts it on a
 * `BrowserContext`.
 */

/** The asset CDN the production build loads from (`environment.prod.ts`'s `assetBaseUrl`). */
export const CDN_ORIGIN = 'https://assets.tahatime.com';

/**
 * The same-origin path the e2e, dev and community builds read assets from
 * (`environment.e2e.ts`'s `assetBaseUrl`): `/assets-local/<key>` is the CDN's
 * `<key>`. `scripts/lib/asset-proxy.mjs` holds the same constant for the
 * server side.
 */
export const LOCAL_ASSET_PATH = '/assets-local';

/** `<origin>/assets-local/<key>?<query>` as the CDN URL of the same key, the one the disk copy is keyed on. */
export function cdnUrlFor(localUrl: string): string {
    const url = new URL(localUrl);
    return `${CDN_ORIGIN}${url.pathname.slice(LOCAL_ASSET_PATH.length)}${url.search}`;
}

/** Whether `url` is a page's own `/assets-local/<key>` request, on this machine. */
export function isLocalAssetUrl(url: URL): boolean {
    return (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
        url.pathname.startsWith(`${LOCAL_ASSET_PATH}/`);
}

/**
 * How long a URL the disk already has may take to answer from the CDN before
 * the copy is served instead. A healthy answer took 0.5-1.4s on 2026-10-28.
 * Four seconds sits well clear of that and well inside the game's own bound
 * on a sprite file (`BALANCE.spriteRequestTimeoutMs`, 20s).
 */
export const REVALIDATE_TIMEOUT_MS = 4_000;

/**
 * How long a URL the disk has never seen may take while the CDN is healthy.
 * There is no copy to fall back on, so this is only a backstop under the
 * game's own bounds (20s for a sprite file, 30s for a boot file): the game
 * gives up first and reports its own error, as it would without the mirror.
 * Inside an outage window a miss gets `REVALIDATE_TIMEOUT_MS` instead.
 */
export const MISS_TIMEOUT_MS = 30_000;

/**
 * After one failed CDN answer, how long the mirror stops asking about URLs
 * it has a copy of. The first failure costs `REVALIDATE_TIMEOUT_MS`; without
 * this, every file of a boot would pay the same again.
 */
export const OUTAGE_MS = 60_000;

/** An entry nothing has refreshed for this long is deleted at a worker's start. */
export const PRUNE_AFTER_MS = 30 * 24 * 60 * 60_000;

/**
 * The CDN answers that say something definite about a file, and so are
 * remembered for the process: every 4xx but the two that mean "try again".
 */
function isDefiniteRefusal(status: number): boolean {
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** The response headers worth keeping. Encoding and length describe the wire copy, not the body on disk. */
const KEPT_HEADERS = ['content-type', 'etag', 'last-modified'] as const;

/**
 * Request headers never sent to the CDN: the ones that would ask for
 * something other than the whole, current file, and the ones that name the
 * page. `origin` and `referer` are what the CDN's origin guard reads (epic 77),
 * and a page on localhost is not pmd-online.com; `cookie` and `host` are the
 * page's own origin's.
 */
const DROPPED_REQUEST_HEADERS = new Set([
    'range', 'if-range', 'if-none-match', 'if-modified-since',
    'origin', 'referer', 'cookie', 'host',
]);

/** One file as the CDN served it, with a 200. */
export interface CachedAsset {
    url: string;
    headers: Record<string, string>;
    body: Buffer;
    storedAt: number;
}

/** The part of `CachedAsset` that is stored as the entry's first line. */
interface EntryHeader {
    url: string;
    headers: Record<string, string>;
    length: number;
    storedAt: number;
}

/**
 * The disk half: one file per URL, named by its SHA-256, under a two-letter
 * folder so no folder holds thousands of entries.
 *
 * An entry is one JSON line (`EntryHeader`) followed by the body bytes, so one
 * `rename` publishes it whole. Workers, and parts of the suite on one runner,
 * share the folder, so nothing is ever written in place: a reader sees the
 * old entry or the new one, never half of either. An entry that does not
 * parse, names another URL or has the wrong length is treated as absent.
 */
export class AssetDiskCache {
    constructor(readonly dir: string) {}

    fileFor(url: string): string {
        const key = createHash('sha256').update(url).digest('hex');
        return path.join(this.dir, key.slice(0, 2), `${key}.asset`);
    }

    async read(url: string): Promise<CachedAsset | null> {
        let bytes: Buffer;
        try {
            bytes = await readFile(this.fileFor(url));
        } catch {
            return null;
        }
        const newline = bytes.indexOf(0x0a);
        if (newline < 0) return null;
        let header: EntryHeader;
        try {
            header = JSON.parse(bytes.subarray(0, newline).toString('utf8')) as EntryHeader;
        } catch {
            return null;
        }
        const body = bytes.subarray(newline + 1);
        if (header?.url !== url || header.length !== body.length) return null;
        return { url, headers: header.headers ?? {}, body, storedAt: header.storedAt };
    }

    async write(asset: CachedAsset): Promise<void> {
        const file = this.fileFor(asset.url);
        await mkdir(path.dirname(file), { recursive: true });
        const header: EntryHeader = {
            url: asset.url,
            headers: asset.headers,
            length: asset.body.length,
            storedAt: asset.storedAt,
        };
        const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
        try {
            await writeFile(temp, Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`, 'utf8'), asset.body]));
            await rename(temp, file);
        } catch (error) {
            await rm(temp, { force: true });
            throw error;
        }
    }

    /** Mark an unchanged entry as just confirmed, so pruning keeps it. */
    async touch(url: string, at: number): Promise<void> {
        const when = new Date(at);
        await utimes(this.fileFor(url), when, when);
    }

    /** Delete entries (and stray temp files) older than `maxAgeMs`; returns how many went. */
    async prune(maxAgeMs: number, now: number): Promise<number> {
        let removed = 0;
        let shards: string[];
        try {
            shards = await readdir(this.dir);
        } catch {
            return 0;
        }
        for (const shard of shards) {
            let names: string[];
            try {
                names = await readdir(path.join(this.dir, shard));
            } catch {
                continue;
            }
            for (const name of names) {
                const file = path.join(this.dir, shard, name);
                try {
                    if (now - (await stat(file)).mtimeMs > maxAgeMs) {
                        await rm(file, { force: true });
                        removed++;
                    }
                } catch {
                    // Another worker pruned or replaced it first.
                }
            }
        }
        return removed;
    }
}

/** What the mirror needs of Playwright's `Request`. */
export interface MirrorRequest {
    url(): string;
    method(): string;
    headers(): Record<string, string>;
}

/** What the mirror needs of Playwright's `APIResponse`. */
export interface MirrorResponse {
    status(): number;
    headers(): Record<string, string>;
    body(): Promise<Buffer>;
    dispose(): Promise<void>;
}

/** What the mirror needs of Playwright's `Route`. */
export interface MirrorRoute {
    request(): MirrorRequest;
    fetch(options: { url?: string; method: string; headers: Record<string, string>; timeout: number }): Promise<MirrorResponse>;
    fulfill(options: { status: number; headers: Record<string, string>; body?: Buffer }): Promise<void>;
    abort(errorCode?: string): Promise<void>;
    fallback(): Promise<void>;
}

/** Where a response came from, for the stats line and the `x-pmd-asset-mirror` header. */
export type AssetSourceKind = 'live' | 'replay' | 'fallback';

type Resolution =
    | { kind: 'asset'; asset: CachedAsset; source: AssetSourceKind }
    | { kind: 'answer'; status: number; headers: Record<string, string>; body: Buffer }
    | { kind: 'failed'; error: unknown };

export interface AssetMirrorOptions {
    cache: AssetDiskCache;
    revalidateTimeoutMs?: number;
    missTimeoutMs?: number;
    outageMs?: number;
    now?: () => number;
    log?: (line: string) => void;
}

export interface AssetMirrorStats {
    /** Fetched from the CDN with a 200 and written to disk. */
    live: number;
    /** Served from disk, already confirmed against the CDN by this process. */
    replay: number;
    /** Served from disk because the CDN failed. */
    fallback: number;
    /** A CDN answer other than 200, passed through as it was (or replayed: a definite 4xx is asked about once). */
    passed: number;
    /** The CDN failed and the disk had no copy. */
    failed: number;
}

/**
 * The policy, over any route. One per worker process (`processAssetMirror`),
 * shared by every context the worker opens, because "already confirmed this
 * run" is a fact about the process, not about a page.
 */
export class AssetMirror {
    readonly stats: AssetMirrorStats = { live: 0, replay: 0, fallback: 0, passed: 0, failed: 0 };
    private readonly confirmed = new Set<string>();
    /** Definite non-200 answers (`isDefiniteRefusal`) this process has had, replayed as they came. */
    private readonly remembered = new Map<string, Extract<Resolution, { kind: 'answer' }>>();
    private readonly pending = new Map<string, Promise<Resolution>>();
    private readonly revalidateTimeoutMs: number;
    private readonly missTimeoutMs: number;
    private readonly outageMs: number;
    private readonly now: () => number;
    private readonly log: (line: string) => void;
    private outageUntil = 0;
    private writeFailed = false;

    constructor(private readonly options: AssetMirrorOptions) {
        this.revalidateTimeoutMs = options.revalidateTimeoutMs ?? REVALIDATE_TIMEOUT_MS;
        this.missTimeoutMs = options.missTimeoutMs ?? MISS_TIMEOUT_MS;
        this.outageMs = options.outageMs ?? OUTAGE_MS;
        this.now = options.now ?? Date.now;
        this.log = options.log ?? (line => console.warn(line));
    }

    /**
     * The route handler. GET and HEAD are mirrored; anything else goes on
     * untouched. `url` is the CDN URL the request stands for (`cdnUrlFor` of
     * the page's `/assets-local` URL); it is what the CDN is asked for and
     * what the disk copy is keyed on.
     */
    async handle(route: MirrorRoute, url: string = route.request().url()): Promise<void> {
        const request = route.request();
        const method = request.method();
        if (method !== 'GET' && method !== 'HEAD') return route.fallback();
        let resolution = this.pending.get(url);
        if (!resolution) {
            resolution = this.resolve(route, url).finally(() => this.pending.delete(url));
            this.pending.set(url, resolution);
        }
        await answer(route, request, await resolution);
    }

    /** One line for a worker's log: where this process's CDN files came from. */
    summary(): string {
        const { live, replay, fallback, passed, failed } = this.stats;
        return `[asset-mirror] ${live} live, ${replay} replayed, ${fallback} from disk while the CDN failed, ` +
            `${passed} non-200 passed through, ${failed} failed with no copy (${this.options.cache.dir})`;
    }

    private async resolve(route: MirrorRoute, url: string): Promise<Resolution> {
        const { cache } = this.options;
        const refusal = this.remembered.get(url);
        if (refusal) {
            this.stats.passed++;
            return refusal;
        }
        const cached = await cache.read(url);
        if (cached && this.confirmed.has(url)) {
            this.stats.replay++;
            return { kind: 'asset', asset: cached, source: 'replay' };
        }
        const inOutage = this.now() < this.outageUntil;
        if (cached && inOutage) return this.fallBack(cached);

        let response: MirrorResponse;
        try {
            response = await route.fetch({
                url,
                method: 'GET',
                headers: forwardedHeaders(route.request().headers()),
                // With no copy there is nothing to fall back on, so a healthy
                // CDN gets the long deadline. Inside an outage window it does
                // not: the game's own bound would only be waited out.
                timeout: cached || inOutage ? this.revalidateTimeoutMs : this.missTimeoutMs,
            });
        } catch (error) {
            if (cached) return this.fallBack(cached, error);
            return this.failWithoutCopy(url, error);
        }
        try {
            const status = response.status();
            if (status === 200) {
                const asset: CachedAsset = {
                    url,
                    headers: keptHeaders(response.headers()),
                    body: await response.body(),
                    storedAt: this.now(),
                };
                await this.store(asset, cached);
                this.confirmed.add(url);
                this.stats.live++;
                return { kind: 'asset', asset, source: 'live' };
            }
            if (cached && (status >= 500 || status === 429)) return this.fallBack(cached, `HTTP ${status}`);
            if (status >= 500 || status === 429) this.openOutage(url, `HTTP ${status}`);
            this.stats.passed++;
            const answered: Extract<Resolution, { kind: 'answer' }> = {
                kind: 'answer', status, headers: keptHeaders(response.headers()), body: await response.body(),
            };
            if (isDefiniteRefusal(status)) this.remembered.set(url, answered);
            return answered;
        } catch (error) {
            if (cached) return this.fallBack(cached, error);
            return this.failWithoutCopy(url, error);
        } finally {
            await response.dispose().catch(() => {});
        }
    }

    private fallBack(cached: CachedAsset, cause?: unknown): Resolution {
        if (cause !== undefined) this.openOutage(cached.url, cause);
        this.stats.fallback++;
        return { kind: 'asset', asset: cached, source: 'fallback' };
    }

    /** The CDN failed on a file the disk has no copy of: the network's own failure, and an outage. */
    private failWithoutCopy(url: string, error: unknown): Resolution {
        this.openOutage(url, error);
        this.stats.failed++;
        return { kind: 'failed', error };
    }

    /** Start (or extend) the outage window after a failed CDN answer, saying so when it opens. */
    private openOutage(url: string, cause: unknown): void {
        const reopened = this.now() >= this.outageUntil;
        this.outageUntil = this.now() + this.outageMs;
        if (reopened) {
            this.log(`[asset-mirror] ${CDN_ORIGIN} failed on ${url} (${describe(cause)}); ` +
                `for ${Math.round(this.outageMs / 1000)}s serving the disk copy of every file it has, ` +
                `and giving a file it has not ${Math.round(this.revalidateTimeoutMs / 1000)}s`);
        }
    }

    private async store(asset: CachedAsset, cached: CachedAsset | null): Promise<void> {
        const { cache } = this.options;
        try {
            if (cached && cached.body.equals(asset.body) && sameHeaders(cached.headers, asset.headers)) {
                await cache.touch(asset.url, asset.storedAt);
            } else {
                await cache.write(asset);
            }
        } catch (error) {
            // A full or read-only disk costs the mirror, never the test.
            if (!this.writeFailed) {
                this.writeFailed = true;
                this.log(`[asset-mirror] could not write ${cache.dir} (${describe(error)}); serving without a disk copy`);
            }
        }
    }
}

/** Answer one request from a resolution: HEAD without a body, a Range as a 206. */
async function answer(route: MirrorRoute, request: MirrorRequest, resolution: Resolution): Promise<void> {
    try {
        if (resolution.kind === 'failed') {
            await route.abort(/timeout/i.test(describe(resolution.error)) ? 'timedout' : 'failed');
            return;
        }
        const head = request.method() === 'HEAD';
        if (resolution.kind === 'answer') {
            await route.fulfill({
                status: resolution.status,
                headers: corsHeaders(resolution.headers),
                body: head ? undefined : resolution.body,
            });
            return;
        }
        const { asset, source } = resolution;
        const headers = { ...corsHeaders(asset.headers), 'accept-ranges': 'bytes', 'x-pmd-asset-mirror': source };
        const range = parseRange(request.headers()['range'], asset.body.length);
        if (range === 'unsatisfiable') {
            await route.fulfill({ status: 416, headers: { ...headers, 'content-range': `bytes */${asset.body.length}` } });
        } else if (range) {
            await route.fulfill({
                status: 206,
                headers: { ...headers, 'content-range': `bytes ${range.start}-${range.end}/${asset.body.length}` },
                body: head ? undefined : asset.body.subarray(range.start, range.end + 1),
            });
        } else {
            await route.fulfill({
                status: 200,
                headers: head ? { ...headers, 'content-length': String(asset.body.length) } : headers,
                body: head ? undefined : asset.body,
            });
        }
    } catch (error) {
        // The page navigated or closed while the file was on its way.
        if (!/already handled|closed|Invalid InterceptionId|Target page/i.test(describe(error))) throw error;
    }
}

/**
 * One `bytes=` range, as an inclusive span, or null when there is none to
 * honour. A media element asks for `bytes=0-`; a multi-range request is
 * answered whole, which HTTP allows.
 */
export function parseRange(
    header: string | undefined,
    size: number,
): { start: number; end: number } | 'unsatisfiable' | null {
    if (!header) return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match) return null;
    const [, from, to] = match;
    if (from === '' && to === '') return null;
    if (from === '') {
        const suffix = Number(to);
        if (suffix === 0 || size === 0) return 'unsatisfiable';
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(from);
    if (start >= size) return 'unsatisfiable';
    const end = to === '' ? size - 1 : Math.min(Number(to), size - 1);
    if (end < start) return null;
    return { start, end };
}

/** The request's own headers, minus the ones that would get a partial or 304 answer back, or name the page. */
function forwardedHeaders(headers: Record<string, string>): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
        if (!DROPPED_REQUEST_HEADERS.has(name.toLowerCase())) kept[name] = value;
    }
    return kept;
}

function keptHeaders(headers: Record<string, string>): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const name of KEPT_HEADERS) {
        const value = headers[name];
        if (value !== undefined) kept[name] = value;
    }
    return kept;
}

/**
 * The page's own `/assets-local` is same-origin and needs no CORS header,
 * and the CDN sends none to the mirror's requests (they carry no `Origin`).
 * Every answer still carries the bucket's wildcard (docs/asset-cdn.md), so a
 * page that asked the CDN URL directly (which `asset-mirror.ts` fails the
 * test for) still gets a readable answer and the failure names the request,
 * not a CORS error.
 */
function corsHeaders(headers: Record<string, string>): Record<string, string> {
    return { ...headers, 'access-control-allow-origin': '*' };
}

function sameHeaders(a: Record<string, string>, b: Record<string, string>): boolean {
    return KEPT_HEADERS.every(name => a[name] === b[name]);
}

function describe(cause: unknown): string {
    if (cause instanceof Error) return cause.message.split('\n')[0];
    return String(cause);
}

/** The mirror's folder for this environment, or null when the run asked for the live CDN. */
export function assetMirrorDir(env: NodeJS.ProcessEnv = process.env): string | null {
    if (env['PMD_E2E_ASSETS'] === 'live') return null;
    const explicit = env['PMD_E2E_ASSET_CACHE'];
    if (explicit) return path.resolve(explicit);
    const cacheHome = env['XDG_CACHE_HOME'] || path.join(homedir(), '.cache');
    return path.join(cacheHome, 'pmd-online-e2e-assets');
}

let processMirror: AssetMirror | null | undefined;

/**
 * This worker process's mirror, made on first use, or null under
 * `PMD_E2E_ASSETS=live`. Making it starts a prune of stale entries in the
 * background; a prune that fails is only logged.
 */
export function processAssetMirror(): AssetMirror | null {
    if (processMirror !== undefined) return processMirror;
    const dir = assetMirrorDir();
    if (!dir) {
        processMirror = null;
        return null;
    }
    const cache = new AssetDiskCache(dir);
    processMirror = new AssetMirror({ cache });
    cache.prune(PRUNE_AFTER_MS, Date.now()).catch((error: unknown) =>
        console.warn(`[asset-mirror] could not prune ${dir}: ${describe(error)}`));
    return processMirror;
}
