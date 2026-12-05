import { computed, inject, Injectable, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { isRecord } from '../../../shared/lib/util/is-record';
import { mainBundleName, runningMainBundle, type BuildIdentity } from './build-identity';

/**
 * The commits a deployed build was cut from, as `version.json` records them.
 * Either may be absent: a local build stamps neither, and `pmd-online` is only
 * written when the app is checked out as a submodule of singularity.
 */
export interface BuildRevision {
    readonly singularity: string | null;
    readonly app: string | null;
}

/** What `version()` reads when there is no stamped build to report. */
export const DEV_BUILD_VERSION = 'dev';

/**
 * `path` under one build's stamp: `<path>?v=<version>`, or the bare path
 * when there is no stamp to add (`ng serve`, the unit specs, the e2e build).
 * Every deploy then asks for a URL no browser or CDN edge has cached yet.
 * The language packs (`translationUrl`) and the CDN's manifests that keep
 * their URL across uploads (`objects/manifest.json` and the other sheet
 * manifests, `models/manifest.json`) use it: the CDN serves them with
 * `max-age=3600, stale-while-revalidate=86400`, so a bare URL could read a
 * copy from before the last upload for a day (2026-11-18: no flower rows).
 */
export function withBuildStamp(path: string, version: string): string {
    if (version === DEV_BUILD_VERSION) return path;
    return `${path}${path.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`;
}

/** Where the deploy writes the stamp — the root of the browser output. */
export const BUILD_VERSION_URL = '/version.json';

const SHORT_SHA_LENGTH = 7;

interface BuildInfo {
    readonly version: string;
    readonly revision: BuildRevision | null;
    readonly builtAt: string | null;
    /** `build.main`: the main bundle the deploy recorded, or null. */
    readonly main: string | null;
}

const DEV_BUILD: BuildInfo = { version: DEV_BUILD_VERSION, revision: null, builtAt: null, main: null };

/**
 * Which build this browser is running, read from the `version.json` the
 * deploy's "Stamp frontend builds" step writes next to `index.html`:
 *
 * ```
 * { app, version: "YYYY.MM.DD+<singularity sha7>",
 *   revision: { singularity, "pmd-online": <submodule sha> },
 *   built_at, deps_digest,
 *   build: { index_sha256, main: "main-<hash>.js" } }
 * ```
 *
 * `public/version.json` ships the local placeholder (`version: "dev"`), which
 * the stamp overwrites in `dist/` after the build — so `ng serve`, the unit
 * specs and the e2e build all see the same file shape a deploy does.
 *
 * Fail-soft by construction: until the fetch lands, and forever if it does
 * not (404, a network error, a file that is not JSON or not this shape), the
 * answer is `'dev'`. A version label is never worth an error in the console
 * or a wait on the loading screen, so `load()` is fired from an app
 * initializer that does not return its promise. The one thing that does
 * await it is the translation loader (`build-stamped-translate-loader.ts`),
 * which fetches the language packs under this version so a deploy's new keys
 * never meet the previous deploy's cached en.json — and it gives up after
 * `BALANCE.titleSequence.buildStampCapMs`.
 *
 * This is the deploy's own record of what shipped, and the one version string
 * in the app: the unlock ledger stamps it on every flush as `clientVersion`
 * (it replaced a hand-bumped `environment.clientVersion` that never moved off
 * `pmd-0.0.1`, 2026-09-23).
 */
@Injectable({ providedIn: 'root' })
export class BuildVersionService {
    private readonly info = signal<BuildInfo>(DEV_BUILD);
    private loading: Promise<void> | null = null;
    /** Read once: the `<script>` that loaded this page does not change under it. */
    private readonly mainBundle = runningMainBundle(inject(DOCUMENT, { optional: true }));

    /** The stamped `version` string, e.g. `2026.09.23+abc1234`; `'dev'` locally. */
    readonly version = computed(() => this.info().version);

    /** The full commit SHAs, or null when the file records none. */
    readonly revision = computed(() => this.info().revision);

    /** The stamp's `built_at` (ISO 8601, UTC), or null when it has none. */
    readonly builtAt = computed(() => this.info().builtAt);

    /** How the version reads on screen: `v2026.09.23+abc1234`, or plain `dev`. */
    readonly label = computed(() => {
        const version = this.version();
        return version === DEV_BUILD_VERSION ? version : `v${version}`;
    });

    /** The revision cut to short SHAs, for a bug report; null when unknown. */
    readonly shortRevision = computed<BuildRevision | null>(() => {
        const revision = this.revision();
        if (!revision) return null;
        return {
            singularity: revision.singularity?.slice(0, SHORT_SHA_LENGTH) ?? null,
            app: revision.app?.slice(0, SHORT_SHA_LENGTH) ?? null,
        };
    });

    /**
     * Fetch the stamp. Idempotent — every call after the first returns the
     * same promise — and it never rejects.
     */
    load(): Promise<void> {
        this.loading ??= this.fetchInfo().then(info => this.info.set(info));
        return this.loading;
    }

    /**
     * The build the server is serving NOW (not the one this tab booted):
     * null when it cannot say (offline, a dev server with no stamp). What
     * `AppUpdateService.chunkFailed` compares with `version()`.
     */
    async servedVersion(): Promise<string | null> {
        return (await this.servedBuild())?.version ?? null;
    }

    /**
     * The build the server is serving NOW, by both its names (version and
     * main bundle, `build-identity.ts`), or null when it cannot say. What
     * the update prompt compares with {@link running}.
     */
    async servedBuild(): Promise<BuildIdentity | null> {
        const info = await this.fetchInfo();
        if (info.version === DEV_BUILD_VERSION) return null;
        return { version: info.version, main: info.main };
    }

    /**
     * The main bundle this page is running (`main-<hash>.js`, read from the
     * `<script>` that loaded it), or null (the dev server's unhashed
     * `main.js`, a spec). Unlike {@link version}, which is what the server
     * said at boot, this is the code in this tab: a tab the service worker
     * answered from its cache names its cached bundle here.
     */
    runningMain(): string | null {
        return this.mainBundle;
    }

    /** This tab's build as the update prompt compares it. */
    running(): BuildIdentity {
        const version = this.version();
        return { version: version === DEV_BUILD_VERSION ? null : version, main: this.runningMain() };
    }

    private async fetchInfo(): Promise<BuildInfo> {
        try {
            // no-store: the file keeps its URL across deploys, so a cached
            // copy would name the build before this one.
            const res = await fetch(BUILD_VERSION_URL, { cache: 'no-store' });
            if (!res.ok) return DEV_BUILD;
            return parseBuildInfo(await res.json());
        } catch {
            return DEV_BUILD;
        }
    }
}

function parseBuildInfo(raw: unknown): BuildInfo {
    if (!isRecord(raw)) return DEV_BUILD;
    const version = nonEmptyString(raw['version']);
    if (!version) return DEV_BUILD;
    return {
        version,
        revision: parseRevision(raw['revision']),
        builtAt: nonEmptyString(raw['built_at']),
        main: isRecord(raw['build']) ? mainBundleName(nonEmptyString(raw['build']['main'])) : null,
    };
}

function parseRevision(raw: unknown): BuildRevision | null {
    if (!isRecord(raw)) return null;
    const singularity = nonEmptyString(raw['singularity']);
    const app = nonEmptyString(raw['pmd-online']);
    return singularity || app ? { singularity, app } : null;
}

function nonEmptyString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
