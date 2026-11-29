/**
 * The site's `sitemap.xml` (#5123): `/`, every URL the hand-written seed
 * (`public/sitemap.xml`, #5122) lists, then every generated page. Absolute,
 * each once, in that order, and no `lastmod`: nothing here knows when a page's
 * facts last changed, and a date that moves on every build teaches a crawler
 * to ignore it.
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

/** The sitemap's text. */
export function renderSitemap(urls: readonly string[]): string {
    const entries = urls.map(url => `    <url>\n        <loc>${escapeHtml(url)}</loc>\n    </url>\n`).join('');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<!-- Written by scripts/site-pages/core/build.ts: the game, every URL public/sitemap.xml lists, and every static page. -->\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        entries +
        '</urlset>\n'
    );
}
