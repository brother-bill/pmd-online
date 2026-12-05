/**
 * Which build a tab is running, and whether the server serves the same one
 * (the update prompt's question, Discord report 2026-12-02: "Reload" kept
 * coming back on a tab that was already on the newest build, and only a hard
 * refresh or a private window made it go away).
 *
 * Two names exist for a build, and they are not equally trustworthy:
 *
 * - **The main bundle** (`main-<hash>.js`). It is the code itself: index.html
 *   loads it, its name is a hash of its content and, through the chunk names
 *   it imports, of every lazy chunk under it. The deploy records it in
 *   `version.json` as `build.main` (`scripts/deploy/served-build.mjs stamp`),
 *   and the running page reads its own from the `<script>` that loaded it.
 *   Equal names mean the same code, whatever else differs.
 * - **The version string** (`2026.12.04+2589b43`). The page has no copy of
 *   its own: `BuildVersionService.version()` is the `version.json` the SERVER
 *   answered at boot. A tab the service worker answered from its cache runs
 *   the cached bundle and still reads the newer server's version, so on that
 *   tab "booted equals served" says nothing. It is also new on every deploy,
 *   even one whose code did not change.
 *
 * So the bundle decides whenever both sides name one, and the version strings
 * are only the fallback (a stamp from before `build.main`, a page whose script
 * could not be read).
 */

/** A build as the update prompt compares it; either name may be unknown. */
export interface BuildIdentity {
    /** `version.json`'s `version`, or null when there is none (dev, offline). */
    readonly version: string | null;
    /** The main bundle's file name, `main-<hash>.js`, or null when unknown. */
    readonly main: string | null;
}

/**
 * - `same`: the running build is the one the server serves; a reload changes
 *   nothing, so no prompt.
 * - `other`: the server serves another build; a reload brings it.
 * - `unknown`: nothing to compare (offline, an unstamped server).
 */
export type BuildVerdict = 'same' | 'other' | 'unknown';

export interface BuildComparison {
    readonly verdict: BuildVerdict;
    /**
     * True when the main bundles decided. A `same` from the version strings
     * alone is weak (a cached tab reads the server's version), so a caller
     * that would act on it says how much it trusts it.
     */
    readonly byBundle: boolean;
}

const MAIN_BUNDLE = /^main-[^/]+\.js$/;

/**
 * The main bundle's file name out of a `src`, an `href` or the stamp's
 * `build.main` (`main-5XQJZYP6.js`, `/main-5XQJZYP6.js`,
 * `https://pmd-online.com/main-5XQJZYP6.js?x`): its last path segment
 * without a query or fragment, or null when that is not a hashed main
 * bundle. An unhashed `main.js` (the dev server) is not one: its name says
 * nothing about its content.
 */
export function mainBundleName(ref: string | null | undefined): string | null {
    if (typeof ref !== 'string') return null;
    const path = ref.trim().split(/[?#]/, 1)[0] ?? '';
    const name = path.slice(path.lastIndexOf('/') + 1);
    return MAIN_BUNDLE.test(name) ? name : null;
}

/** The main bundle this document loaded (index.html's `<script type="module" src="main-….js">`), or null. */
export function runningMainBundle(doc: Pick<Document, 'querySelectorAll'> | null | undefined): string | null {
    if (!doc) return null;
    for (const script of Array.from(doc.querySelectorAll('script[src]'))) {
        const name = mainBundleName(script.getAttribute('src'));
        if (name) return name;
    }
    return null;
}

/**
 * Is the build this tab runs the one the server serves? The main bundles
 * decide when both are known; otherwise the version strings, when both are
 * known; otherwise `unknown`.
 */
export function compareBuilds(running: BuildIdentity, served: BuildIdentity | null): BuildComparison {
    if (!served) return { verdict: 'unknown', byBundle: false };
    if (running.main && served.main) {
        return { verdict: running.main === served.main ? 'same' : 'other', byBundle: true };
    }
    if (running.version && served.version) {
        return { verdict: running.version === served.version ? 'same' : 'other', byBundle: false };
    }
    return { verdict: 'unknown', byBundle: false };
}
