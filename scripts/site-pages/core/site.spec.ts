import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseHtml } from './check.ts';
import { API_POST_PREFIX, APP_ROOT, DEFAULT_SHARE_IMAGE, discussPath, FOOTER_NOTICE, SITE_ORIGIN, spaLinkTargets } from './site.ts';

test("the default share image is the one src/index.html (#5122) names, at its real size and at least 1200px wide", () => {
    const doc = parseHtml(readFileSync(join(APP_ROOT, 'src/index.html'), 'utf8'));
    const meta = (property: string) => doc.querySelector(`meta[property="${property}"]`)?.getAttribute('content');
    assert.equal(DEFAULT_SHARE_IMAGE.url, meta('og:image'));
    assert.equal(DEFAULT_SHARE_IMAGE.alt, meta('og:image:alt'));
    assert.equal(String(DEFAULT_SHARE_IMAGE.width), meta('og:image:width'));
    assert.equal(String(DEFAULT_SHARE_IMAGE.height), meta('og:image:height'));

    const file = join(APP_ROOT, 'public', new URL(DEFAULT_SHARE_IMAGE.url).pathname);
    const png = readFileSync(file);
    assert.equal(png.toString('latin1', 12, 16), 'IHDR', `${file} is a PNG`);
    assert.equal(png.readUInt32BE(16), DEFAULT_SHARE_IMAGE.width);
    assert.equal(png.readUInt32BE(20), DEFAULT_SHARE_IMAGE.height);
    assert.ok(DEFAULT_SHARE_IMAGE.width >= 1200);
});

test('the origin is https with no trailing slash, and the notice is word for word', () => {
    assert.match(SITE_ORIGIN, /^https:\/\/[^/]+$/);
    assert.equal(
        FOOTER_NOTICE,
        'PMD Online is a free, unofficial fan game. It is not affiliated with, endorsed or sponsored by Nintendo, Game Freak, Creatures, The Pokémon Company or Spike Chunsoft.',
    );
});

test("the game's linkable URLs are the root and the wiki's sections", async () => {
    const targets = await spaLinkTargets();
    assert.deepEqual(Object.keys(targets), ['/', '/wiki']);
    assert.deepEqual(targets['/'], []);
    assert.ok(targets['/wiki'].includes('items') && targets['/wiki'].includes('features'));
});

test('a Discuss button posts to api-time’s route, under the one API prefix, which robots.txt closes to crawlers', () => {
    assert.equal(discussPath('move', 'flamethrower'), '/api/pmd/wiki/discuss/move/flamethrower');
    assert.equal(discussPath('ability', 'colorchange'), '/api/pmd/wiki/discuss/ability/colorchange');
    assert.ok(discussPath('move', 'x').startsWith(API_POST_PREFIX));
    assert.ok(readFileSync(join(APP_ROOT, 'public/robots.txt'), 'utf8').split('\n').includes(`Disallow: ${API_POST_PREFIX}`));
});
