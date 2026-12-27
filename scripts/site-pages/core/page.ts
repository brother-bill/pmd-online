/**
 * The page contract (#5123): what a page module under `pages/<name>/page.ts`
 * exports, and what the core hands back to it while rendering.
 *
 * A page module exports `pages(): SitePage[]`. The build finds it by reading
 * the `pages/` directory, so a page ticket adds a folder and never edits a
 * file in `core/`. See `../README.md`.
 */
import type { Html } from './html.ts';

/** A path on the site: `/x/y/`, always with the trailing slash. */
export type SitePath = string;

/** A rendered value that may need the whole site first (links to pages that may not exist yet). */
export type SiteValue<T> = T | ((site: SiteContext) => T);

/** A JSON-LD node: a plain object with `@type` (the core adds `@context`). */
export type JsonLdNode = Record<string, unknown>;

export interface SitePage {
    /** `/x/y/`: leading and trailing slash. The page is written to `<path>index.html`. */
    path: SitePath;
    /** The `<title>` and `og:title`, as is (10–60 characters, unique on the site). */
    title: string;
    /** The meta description and `og:description` (70–160 characters, unique). */
    description: string;
    /** The one `<h1>`. */
    h1: string;
    /** The page above this one in the breadcrumbs (a generated page's path). None: directly under PMD Online. */
    parent?: SitePath;
    /**
     * Listed on the wiki's start page (`/wiki/contents/`) under this name:
     * where the table of groups puts it (`features/wiki/wiki-groups.ts`), or
     * below the nearest hub above it, by `order` then `label`. A hub that is
     * in neither fails `pages/contents/page.spec.ts`.
     */
    hub?: { label: string; order?: number };
    /** The page has a search form of its own in its body, so its header has none. */
    ownSearch?: true;
    /** `og:type`; `website` when absent. */
    ogType?: 'website' | 'article';
    /** The share image (absolute https). The site's default when absent. */
    image?: { url: string; alt: string };
    /** The page's own JSON-LD nodes, after the WebPage and BreadcrumbList the core writes. */
    jsonLd?: SiteValue<JsonLdNode[]>;
    /** Everything inside `<main>` after the `<h1>`. Build it with `html`; see `html.ts`. */
    body: SiteValue<Html>;
    /**
     * A module script the page loads: the absolute path of its source, a
     * `.ts` (types stripped) or `.js` file in the page's own folder that
     * imports nothing. The build writes it once as
     * `/static/<name>.<hash>.js` and the head loads it with
     * `<script type="module" src>`, a same-origin file the site's CSP allows
     * as `'self'` (an inline script would need its hash in the policy). The
     * page must still read whole without it. See `../README.md`.
     */
    script?: string;
    /**
     * True for a page whose table rows are things a player looks up by name
     * (the moves of a type): each `<tr id>` that starts with a
     * `<th scope="row">` is a search result of its own, which opens the page
     * at that row (`search-index.ts`). A row whose name links to a page of
     * its own is left to that page. Every row weighs on
     * `SEARCH_INDEX_BUDGET`.
     */
    searchRows?: boolean;
    /**
     * True for a page about one of many things a player looks up by name (one
     * move): the search finds it by its h1 as it finds a named row, spaces
     * and hyphens aside, and lists it after the pages that cover more.
     */
    searchByName?: boolean;
    /**
     * Data the page's script fetches when it needs it, too big to sit in the
     * page. The build writes it as `/static/<name>.<hash>.json` and hands the
     * page its path as {@link SiteContext.data}.
     */
    data?: PageData;
}

/** A page's data file. */
export interface PageData {
    /** Lowercase letters, digits and hyphens; one page's alone. */
    name: string;
    /** What the file holds, as `JSON.stringify` takes it. */
    json(): unknown;
}

/** A page module: `pages/<name>/page.ts`. */
export interface PageModule {
    pages(): SitePage[] | Promise<SitePage[]>;
}

/** What a page's `body` and `jsonLd` functions are given. */
export interface SiteContext {
    /** `https://pmd-online.com`, no trailing slash. */
    readonly origin: string;
    /** Every generated page, in module order. */
    readonly pages: readonly SitePage[];
    /** The page at a path, or undefined. */
    page(path: SitePath): SitePage | undefined;
    /** True for a generated page, or one of the game's own URLs a static page may link to (`/`, `/wiki`, `/wiki#<section>`). */
    has(href: string): boolean;
    /**
     * `<a href>` when `href` is a page that exists (see `has`), the label as
     * plain text otherwise, so a page can name a sibling ticket's page before
     * that ticket lands.
     */
    link(href: string, label: string | Html): Html;
    /** The absolute URL of a site path. */
    url(path: SitePath): string;
    /**
     * The search index's site path (`/static/search-index.<hash>.json`,
     * `search-index.ts`). Given only while the search page renders: the index
     * is built from every other page's output first.
     */
    readonly searchIndex?: string;
    /** The site path of the page's own data file ({@link SitePage.data}). Given only while the build renders that page. */
    readonly data?: string;
}
