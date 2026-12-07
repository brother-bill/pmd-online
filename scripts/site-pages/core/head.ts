/**
 * Every static page's `<head>`, and the JSON-LD builders a page can use for
 * its own nodes (#5123).
 *
 * Each JSON-LD node is its own `<script type="application/ld+json">` with its
 * own `@context`, which is data, not a script: the browser never runs it and
 * the site's CSP allows it. Its text has `<` and `>` (and U+2028/2029) written
 * as JSON escapes, so no string in the game's data can close the element.
 */
import { html, raw, type Html } from './html.ts';
import type { JsonLdNode, SitePage } from './page.ts';
import { DEFAULT_SHARE_IMAGE, SITE_NAME, SITE_ORIGIN } from './site.ts';

export const SCHEMA_CONTEXT = 'https://schema.org';

/** `theme-color`: the page background (site.css `--site-bg`). */
export const THEME_COLOR = '#0b1422';

/** One step of a breadcrumb trail: the site root first, the page itself last. */
export interface Crumb {
    name: string;
    /** Absolute URL. */
    url: string;
}

/** One entry of an ItemList: a name and the absolute URL it points at. */
export interface ListEntry {
    name: string;
    url: string;
    description?: string;
}

/** A node with `@context` first, ready for its own script element. */
export function withContext(node: JsonLdNode): JsonLdNode {
    const { '@context': _context, ...rest } = node;
    return { '@context': SCHEMA_CONTEXT, ...rest };
}

/** JSON for inside a `<script>` element: nothing in it can end the element. */
export function jsonForScript(value: unknown): string {
    return JSON.stringify(value, null, 4)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replaceAll(String.fromCharCode(0x2028), '\\u2028')
        .replaceAll(String.fromCharCode(0x2029), '\\u2029');
}

/** One `<script type="application/ld+json">` for one node, `@context` added. */
export function jsonLdScript(node: JsonLdNode): Html {
    return raw(`<script type="application/ld+json">\n${jsonForScript(withContext(node))}\n</script>`);
}

/** The page's WebPage node, part of the PMD Online site. */
export function webPageNode(page: SitePage, origin = SITE_ORIGIN): JsonLdNode {
    return {
        '@type': 'WebPage',
        name: page.title,
        description: page.description,
        url: origin + page.path,
        inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${origin}/` },
    };
}

/** A BreadcrumbList over a trail, positions from 1. */
export function breadcrumbListNode(trail: readonly Crumb[]): JsonLdNode {
    return {
        '@type': 'BreadcrumbList',
        itemListElement: trail.map((crumb, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: crumb.name,
            item: crumb.url,
        })),
    };
}

/** An ItemList over entries, positions from 1. */
export function itemListNode(name: string, entries: readonly ListEntry[]): JsonLdNode {
    return {
        '@type': 'ItemList',
        name,
        numberOfItems: entries.length,
        itemListElement: entries.map((entry, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: entry.name,
            url: entry.url,
            ...(entry.description ? { description: entry.description } : {}),
        })),
    };
}

/** An Article node for a page whose `ogType` is `article`. */
export function articleNode(page: SitePage, origin = SITE_ORIGIN): JsonLdNode {
    return {
        '@type': 'Article',
        headline: page.h1,
        description: page.description,
        url: origin + page.path,
        image: (page.image ?? DEFAULT_SHARE_IMAGE).url,
        inLanguage: 'en',
        author: { '@type': 'Organization', name: SITE_NAME, url: `${origin}/` },
        publisher: { '@type': 'Organization', name: SITE_NAME, url: `${origin}/` },
    };
}

/** A FAQPage over question/answer pairs (answers are plain text). */
export function faqPageNode(entries: readonly { question: string; answer: string }[]): JsonLdNode {
    return {
        '@type': 'FAQPage',
        mainEntity: entries.map(entry => ({
            '@type': 'Question',
            name: entry.question,
            acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
    };
}

export interface HeadOptions {
    /** The breadcrumb trail, root first; a BreadcrumbList is written when the page has a parent. */
    trail: readonly Crumb[];
    /** The stylesheet's site path (`/static/site.<hash>.css`). */
    stylesheet: string;
    /** The page's module script's site path (`/static/<name>.<hash>.js`), when it has one. */
    script?: string;
    /** The page's own nodes, already resolved. */
    ownNodes: readonly JsonLdNode[];
    origin?: string;
}

/** The JSON-LD nodes of a page, in order: WebPage, BreadcrumbList (with a parent), then its own. */
export function pageNodes(page: SitePage, options: HeadOptions): JsonLdNode[] {
    const origin = options.origin ?? SITE_ORIGIN;
    return [
        webPageNode(page, origin),
        ...(page.parent ? [breadcrumbListNode(options.trail)] : []),
        ...options.ownNodes,
    ];
}

/** The whole `<head>`. */
export function renderHead(page: SitePage, options: HeadOptions): Html {
    const origin = options.origin ?? SITE_ORIGIN;
    const url = origin + page.path;
    const image = page.image ?? DEFAULT_SHARE_IMAGE;
    const size = page.image ? null : DEFAULT_SHARE_IMAGE;
    return html`<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title}</title>
<meta name="description" content="${page.description}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="${THEME_COLOR}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="${page.ogType ?? 'website'}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="en_US">
<meta property="og:image" content="${image.url}">
${size && html`<meta property="og:image:width" content="${size.width}">
<meta property="og:image:height" content="${size.height}">
`}<meta property="og:image:alt" content="${image.alt}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="${options.stylesheet}">
${options.script && html`<script type="module" src="${options.script}"></script>
`}${pageNodes(page, options).map(node => html`${jsonLdScript(node)}
`)}</head>`;
}
