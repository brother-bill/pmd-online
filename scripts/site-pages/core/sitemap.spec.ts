import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SITEMAP_SEED } from './site.ts';
import { readSitemapLocs, renderSitemap, sitemapUrls } from './sitemap.ts';

const ORIGIN = 'https://example.com';

test('the root first, then the seed, then the pages, each once and absolute', () => {
    const urls = sitemapUrls(ORIGIN, ['/a/', '/b/', '/a/'], [`${ORIGIN}/`, `${ORIGIN}/status.html`, `${ORIGIN}/b/`]);
    assert.deepEqual(urls, [`${ORIGIN}/`, `${ORIGIN}/status.html`, `${ORIGIN}/b/`, `${ORIGIN}/a/`]);
});

test('the written sitemap reads back to the same URLs, with no lastmod', () => {
    const urls = sitemapUrls(ORIGIN, ['/wiki/contents/', '/q/?a=1&b=2/']);
    const xml = renderSitemap(urls);
    assert.deepEqual(readSitemapLocs(xml), urls);
    assert.ok(!xml.includes('lastmod'));
    assert.ok(xml.includes('&amp;b=2'), 'an & in a URL is escaped');
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n/);
});

test('a commented-out loc in the seed is not kept', () => {
    assert.deepEqual(readSitemapLocs('<urlset><!-- <loc>https://x/old</loc> --><url><loc> https://x/ </loc></url></urlset>'), ['https://x/']);
});

test('the hand-written seed (#5122) is read, and lists the root', () => {
    assert.ok(existsSync(SITEMAP_SEED), `${SITEMAP_SEED} is the seed for URLs the generator does not write; keep it`);
    assert.ok(readSitemapLocs(readFileSync(SITEMAP_SEED, 'utf8')).includes('https://pmd-online.com/'));
});
