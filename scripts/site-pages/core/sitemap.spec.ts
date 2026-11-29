import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SITEMAP_SEED } from './site.ts';
import { IMAGE_NAMESPACE, readSitemapLocs, renderSitemap, sitemapUrls } from './sitemap.ts';

const ORIGIN = 'https://example.com';

test('the root first, then the seed, then the pages, each once and absolute', () => {
    const urls = sitemapUrls(ORIGIN, ['/a/', '/b/', '/a/'], [`${ORIGIN}/`, `${ORIGIN}/status.html`, `${ORIGIN}/b/`]);
    assert.deepEqual(urls, [`${ORIGIN}/`, `${ORIGIN}/status.html`, `${ORIGIN}/b/`, `${ORIGIN}/a/`]);
});

test('the written sitemap reads back to the same URLs; bare URLs carry no lastmod and no image namespace', () => {
    const urls = sitemapUrls(ORIGIN, ['/wiki/contents/', '/q/?a=1&b=2/']);
    const xml = renderSitemap(urls);
    assert.deepEqual(readSitemapLocs(xml), urls);
    assert.ok(!xml.includes('lastmod'));
    assert.ok(!xml.includes('xmlns:image'));
    assert.ok(xml.includes('&amp;b=2'), 'an & in a URL is escaped');
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n/);
});

test('an entry writes its lastmod and its images, and an image is never read back as a page', () => {
    const xml = renderSitemap([
        { loc: `${ORIGIN}/`, lastmod: '2026-11-29', images: [`${ORIGIN}/og-image.png`] },
        { loc: `${ORIGIN}/a/`, lastmod: '2026-11-01' },
        `${ORIGIN}/b/`,
    ]);
    assert.ok(xml.includes(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="${IMAGE_NAMESPACE}">`));
    assert.match(xml, /<loc>https:\/\/example\.com\/<\/loc>\n {8}<lastmod>2026-11-29<\/lastmod>\n {8}<image:image>\n {12}<image:loc>https:\/\/example\.com\/og-image\.png<\/image:loc>/);
    assert.deepEqual(readSitemapLocs(xml), [`${ORIGIN}/`, `${ORIGIN}/a/`, `${ORIGIN}/b/`]);
    assert.equal(xml.match(/<lastmod>/g)?.length, 2);
});

test('a commented-out loc in the seed is not kept', () => {
    assert.deepEqual(readSitemapLocs('<urlset><!-- <loc>https://x/old</loc> --><url><loc> https://x/ </loc></url></urlset>'), ['https://x/']);
});

test('the hand-written seed (#5122) is read, and lists the root', () => {
    assert.ok(existsSync(SITEMAP_SEED), `${SITEMAP_SEED} is the seed for URLs the generator does not write; keep it`);
    assert.ok(readSitemapLocs(readFileSync(SITEMAP_SEED, 'utf8')).includes('https://pmd-online.com/'));
});
