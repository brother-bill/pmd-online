/**
 * The site-wide facts every static page shares (#5123). One copy each:
 * the head, the layout and the check all read them from here.
 */
import { fileURLToPath, URL } from 'node:url';

import { isStaticPagePath } from '../../../src/app/shell/static-page-handoff/static-page-paths.ts';

/** The site's origin: canonical URLs, `og:url`, the sitemap. No trailing slash. */
export const SITE_ORIGIN = 'https://pmd-online.com';

/** `og:site_name`, and the first breadcrumb (the game itself, at `/`). */
export const SITE_NAME = 'PMD Online';

/**
 * The notice in every page's footer. `check.ts` fails a page without it, word
 * for word.
 */
export const FOOTER_NOTICE =
    'PMD Online is a free, unofficial fan game. It is not affiliated with, endorsed or sponsored by Nintendo, Game Freak, Creatures, The Pokémon Company or Spike Chunsoft.';

/**
 * The share image when a page names none: the one #5122 put in
 * `src/index.html` (`public/og-image.png`, shot from the game by
 * `scripts/og-image`). `site.spec.ts` holds it equal to that head and to the
 * file's real size.
 */
export const DEFAULT_SHARE_IMAGE = Object.freeze({
    url: `${SITE_ORIGIN}/og-image.png`,
    alt: 'The PMD Online logo over the town square at night, lamps lit, with a crowd of Pokémon standing in it',
    width: 1200,
    height: 630,
});

/**
 * The search page (`pages/search/`). The header's search form is drawn only
 * while a module emits it, and the search index leaves it out.
 */
export const SEARCH_PATH = '/wiki/search/';

/**
 * The one API prefix a static page may name: api-time's Discuss route,
 * `<prefix><kind>/<id>`. A press redirects to the topic's Discord post and
 * creates the post if it is the first, so `check.ts` accepts the prefix only
 * as where a form posts, never in a link, and `public/robots.txt` disallows it.
 */
export const API_POST_PREFIX = '/api/pmd/wiki/discuss/';

/** What a Discuss button can be about. */
export type DiscussKind = 'move' | 'ability';

/** Where the Discuss button of a move (`moveAnchor(name)`) or an ability (its id) posts. Draw it with `discussButton` (`discuss-button.ts`). */
export function discussPath(kind: DiscussKind, id: string): string {
    return `${API_POST_PREFIX}${kind}/${id}`;
}

/** The About page (`pages/about/`), linked from every page's footer. */
export const ABOUT_PATH = '/about/';

/** The Privacy page (`pages/privacy/`), linked from every page's footer and from the game's Settings. */
export const PRIVACY_PATH = '/privacy/';

/** The app root (`apps/pmd-online/`). */
export const APP_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** The sitemap's lastmod record (`lastmod.ts`): per path, the hash of its text and the day it last changed. */
export const PAGE_DATES = fileURLToPath(new URL('../data/page-dates.json', import.meta.url));

/** The page modules: one folder each, `pages/<name>/page.ts`. */
export const PAGES_DIR = fileURLToPath(new URL('../pages/', import.meta.url));

/** The hand-written sitemap seed (#5122): every URL it lists stays in the written sitemap. */
export const SITEMAP_SEED = fileURLToPath(new URL('../../../public/sitemap.xml', import.meta.url));

/**
 * The game's own URLs a static page may link to, with the fragments each
 * takes: the game at `/` (none), and the in-game wiki at `/wiki`, one
 * fragment per section of `WIKI_SECTIONS` (its `<h2 [id]>`). Read from the
 * wiki's own content, so a renamed section fails the check instead of
 * leaving a dead anchor.
 */
export async function spaLinkTargets(): Promise<Record<string, readonly string[]>> {
    const { WIKI_SECTIONS } = await import('../../../src/app/features/wiki/wiki.content.ts');
    return { '/': [], '/wiki': WIKI_SECTIONS.map(section => section.id) };
}

/**
 * True for a pathname the static pages own: one of the static sections
 * (`/about`, `/privacy`, `/guide`, `/es`, `/ja` and below) or a page under `/wiki/`, but
 * not `/wiki` itself, the game's reader. The app's own rule
 * (`static-page-paths.ts`), the one the service worker and the router follow,
 * so the check asks about exactly the paths the game hands to these pages.
 */
export function isStaticSitePath(pathname: string): boolean {
    return isStaticPagePath(pathname.split('/'));
}
