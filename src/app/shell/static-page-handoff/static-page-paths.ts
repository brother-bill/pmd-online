import type { UrlMatchResult, UrlSegment } from '@angular/router';

/**
 * The static pages beside the game (#5123): plain HTML files the build writes
 * into the site output, which nginx serves as files. The game must never
 * answer for them, so this list is held in two places that must agree:
 *
 * - **The service worker** (`ngsw-config.json`'s `navigationUrls`) excludes
 *   them, so a player who has loaded the game once still gets the real page
 *   from the network. `ngsw-config.spec.ts` holds the config's negatives
 *   equal to {@link staticPageNavigationExclusions}.
 * - **The router** sends them to `StaticPageHandoffComponent`
 *   ({@link matchStaticPage}), for a worker from before that exclusion (it
 *   still answers with the cached shell) and for a path nginx has no file
 *   for (it falls back to `index.html` with a 200).
 *
 * Kept free of Angular runtime imports: `app.routes.ts` is on the boot path,
 * and the component behind it is a lazy chunk.
 */

/** First segments whose every page is static, the section's own index included (`/about`, `/about/…`). */
export const STATIC_PAGE_SECTIONS = ['about', 'privacy', 'guide', 'es', 'ja'] as const;

/**
 * First segments that are the game's own page (`/wiki`, `/wiki/`, `/wiki#x`),
 * while every page UNDER them is static (`/wiki/contents/`, the static wiki
 * home, and `/wiki/<page>/`).
 */
export const STATIC_PAGE_SUBTREES = ['wiki'] as const;

/**
 * The negative `navigationUrls` globs for those paths, in the worker's glob
 * syntax: a trailing `/**` is any rest, `?` one character other than `/`, `*`
 * any run of them. So `/wiki/?*` is a non-empty page name under `/wiki/`.
 */
export function staticPageNavigationExclusions(): string[] {
    return [
        ...STATIC_PAGE_SECTIONS.flatMap(section => [`!/${section}`, `!/${section}/**`]),
        ...STATIC_PAGE_SUBTREES.flatMap(subtree => [`!/${subtree}/?*`, `!/${subtree}/?*/**`]),
    ];
}

/**
 * True for the path segments of a static page. Empty segments do not count:
 * `Location` strips a trailing slash from the first URL, but a navigation to
 * `/wiki/` by URL keeps one, and that is still the wiki's own page.
 */
export function isStaticPagePath(pathSegments: readonly string[]): boolean {
    const segments = pathSegments.filter(segment => segment !== '');
    const [first] = segments;
    if (first === undefined) return false;
    if ((STATIC_PAGE_SECTIONS as readonly string[]).includes(first)) return true;
    return (STATIC_PAGE_SUBTREES as readonly string[]).includes(first) && segments.length > 1;
}

/** The route's `matcher`: the whole URL, when it is a static page's, and nothing otherwise. */
export function matchStaticPage(segments: UrlSegment[]): UrlMatchResult | null {
    return isStaticPagePath(segments.map(segment => segment.path)) ? { consumed: segments } : null;
}
