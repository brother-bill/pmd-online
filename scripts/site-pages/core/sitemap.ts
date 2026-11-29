/**
 * The site's `sitemap.xml` (#5123): `/`, every URL the hand-written seed
 * (`public/sitemap.xml`, #5122) lists, then every generated page. Absolute,
 * each once, in that order.
 *
 * Each URL may carry a `lastmod` and image entries (owner 2026-11-29). The
 * date comes from `lastmod.ts`, which moves it only when the page's text
 * changes: a date that moves on every build teaches a crawler to ignore it.
 * The images are Google's image extension: the share image of `/` and of any
 * page that has its own.
 *
 * The seed stays the place to list a URL the generator does not write.
 */
import { escapeHtml } from './html.ts';

/** Every `<loc>` in a sitemap's text, entities decoded, in order. */
export function readSitemapLocs(xml: string): string[] {
    const withoutComments = xml.replace(/<!--[\s\S]*?-->/g, '');
    return [...withoutComments.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map(match => decodeXml(match[1]));
}

function decodeXml(text: string): string {
    return text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

/** The URLs, in order, each once: the root, the seed's, the generated pages'. */
export function sitemapUrls(origin: string, pagePaths: readonly string[], seedLocs: readonly string[] = []): string[] {
    const urls = [`${origin}/`, ...seedLocs, ...pagePaths.map(path => origin + path)];
    return [...new Set(urls)];
}

/** One `<url>`: its address, and optionally when it last changed and the images on it. */
export interface SitemapEntry {
    loc: string;
    /** `YYYY-MM-DD`. */
    lastmod?: string;
    /** Absolute image URLs, each an `<image:image>`. */
    images?: readonly string[];
}

/** Google's image sitemap namespace. */
export const IMAGE_NAMESPACE = 'http://www.google.com/schemas/sitemap-image/1.1';

function renderEntry(entry: string | SitemapEntry): string {
    const { loc, lastmod, images = [] } = typeof entry === 'string' ? { loc: entry } : entry;
    return (
        '    <url>\n' +
        `        <loc>${escapeHtml(loc)}</loc>\n` +
        (lastmod ? `        <lastmod>${escapeHtml(lastmod)}</lastmod>\n` : '') +
        images.map(image => `        <image:image>\n            <image:loc>${escapeHtml(image)}</image:loc>\n        </image:image>\n`).join('') +
        '    </url>\n'
    );
}

/** The sitemap's text. */
export function renderSitemap(entries: readonly (string | SitemapEntry)[]): string {
    const images = entries.some(entry => typeof entry !== 'string' && (entry.images?.length ?? 0) > 0);
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<!-- Written by scripts/site-pages/core/build.ts: the game, every URL public/sitemap.xml lists, and every static page. -->\n' +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${images ? ` xmlns:image="${IMAGE_NAMESPACE}"` : ''}>\n` +
        entries.map(renderEntry).join('') +
        '</urlset>\n'
    );
}
